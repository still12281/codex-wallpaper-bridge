import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {acquireDataLock} from '../src/data-lock.mjs';
import {readSettings,settingsStore} from '../src/settings-store.mjs';
import {defaultSettings,loadSettings} from '../src/runtime-paths.mjs';
import {createActions,saveConfig} from '../src/wallpaper-actions.mjs';

const run=(...args)=>promisify(execFile)(process.execPath,args,{windowsHide:true});
const temporary=()=>mkdtemp(path.join(os.tmpdir(),'cwb-settings-'));
const visual={action:'appearance',darkOverlay:.56,pauseOnBlur:false};
const select=selectedId=>({action:'select',selectedId});
const conflict={code:'CWB_CONFIG_CONFLICT'};
async function fixture(){
 const root=await temporary();
 const settings=await loadSettings(root);
 for(const id of ['a','b','c']){
  await writeFile(path.join(root,'media',id+'.png'),id);
  settings.library.push({id,file:'media/'+id+'.png',mime:'image/png'});
 }
 settings.selectedId='a';settings.realtimeFallbackId='a';
 await saveConfig(root,settings);
 return {root,settings,disk:()=>readSettings(root)};
}

test('interleaved writes are compared against the captured revision and immutable snapshots',async()=>{
 const {root,settings,disk}=await fixture();
 const stale=await disk(),store=settingsStore(root,settings),initial=store.snapshot;
 const start=store.version;
 const first=store.commit({...settings,darkOverlay:.62});
 const second=store.commit({...settings,darkOverlay:.63});
 const results=await Promise.allSettled([first,second]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.find(r=>r.status==='rejected').reason.code,conflict.code);
 assert.throws(()=>{initial.library[0].file='overwritten';},TypeError);
 assert.equal(initial.darkOverlay,.4);
 assert.equal(store.snapshot.darkOverlay,(await disk()).darkOverlay);
 assert.equal(store.version,start+1);
 await assert.rejects(createActions(root,stale,async()=>{})({},visual),conflict);
 assert.equal(stale.darkOverlay,.4);
});

test('host lifetime and offline relocation exclude each other even when heartbeat is stale',async()=>{
 const root=await temporary(),settings=defaultSettings(),old=path.join(root,'old'),next=path.join(root,'next');
 for(const folder of [old,next]){
  await mkdir(folder);
  await writeFile(path.join(folder,'project.json'),JSON.stringify({title:'Test',type:'scene',file:'scene.json'}));
 }
 settings.library=[{id:'item',mode:'webwallgl',projectRoot:old}];
 await saveConfig(root,settings);
 const file=path.join(root,'settings.json'),original=await readFile(file);
 await writeFile(path.join(root,'runtime-status.json'),JSON.stringify({updatedAt:new Date(0),phase:'background-rendered'}));
 const move=()=>run('tools/library-maintenance.mjs','relocate',root,'item',next);
 const release=await acquireDataLock(root,'host');
 try{await assert.rejects(move(),/正在使用/);}
 finally{await release();}
 assert.deepEqual(await readFile(file),original);
 const result=JSON.parse((await move()).stdout);
 assert.deepEqual(await readFile(result.previousSettings),original);
 // Even a view obtained before the action handler existed must not win.
 await assert.rejects(createActions(root,settings,async()=>{})({},visual),conflict);
 assert.equal(path.basename((await readSettings(root)).library[0].projectRoot),'next');
});

test('process death after staging releases both locks and preserves legacy JSON and interrupted bytes',async()=>{
 const root=await temporary(),file=path.join(root,'settings.json');
 const legacy=JSON.stringify({library:[],selectedId:null,extension:{keep:true}});
 await writeFile(file,legacy);
 const child=[
  "import {acquireDataLock} from './src/data-lock.mjs';",
  "import {readSettings,saveConfig} from './src/settings-store.mjs';",
  "const root=process.argv[1];await acquireDataLock(root,'host');",
  "const s=await readSettings(root);s.marker='interrupted';let calls=0;",
  "await saveConfig(root,s,()=>{if(++calls===2)process.exit(29);});"
 ].join('\n');
 await assert.rejects(run('--input-type=module','-e',child,root),{code:29});
 assert.equal(await readFile(file,'utf8'),legacy);
 const release=await acquireDataLock(root,'host');
 try{
  const loaded=await loadSettings(root);
  loaded.marker='recovered';await saveConfig(root,loaded);
  assert.equal(JSON.parse(await readFile(path.join(root,'settings.next.json'))).marker,'interrupted');
  const restored=JSON.parse(await readFile(file));
  assert.deepEqual(restored,{...JSON.parse(legacy),marker:'recovered'});
 }finally{await release();}
});

test('an uncommitted candidate stays out of reads, newest manual choice wins over older requests',async()=>{
 const {root,settings,disk}=await fixture(),a={},b={};
 const started=Promise.withResolvers(),gate=Promise.withResolvers(),calls=[];
 const actions=createActions(root,settings,async()=>{
  calls.push(settings.selectedId);
  if(settings.selectedId==='b'){started.resolve();await gate.promise;}
 });
 const pending=actions(a,select('b'));
 await started.promise;
 assert.equal(actions.snapshot().selectedId,'a');
 assert.equal((await disk()).selectedId,'a');
 const middle=actions(b,select('a')),last=actions(a,select('c'));
 const results=Promise.allSettled([pending,middle,last]);
 gate.resolve();
 const [one,two,three]=await results;
 for(const result of [one,two])assert.equal(result.reason.code,'CWB_SELECTION_SUPERSEDED');
 assert.equal(three.status,'fulfilled');
 assert.deepEqual(calls,['b','c']);
 assert.equal(actions.snapshot().selectedId,'c');
 assert.equal((await disk()).selectedId,'c');
});

test('disconnect after rendering vetoes commit, restores previous selection and renderer metadata',async()=>{
 const {root,settings,disk}=await fixture(),owner={},calls=[],before=structuredClone(settings);
 const actions=createActions(root,settings,async()=>{
  calls.push(settings.selectedId);
  if(settings.selectedId==='b'){
   settings.library[1].palette={r:5};
   await actions.disposeOwner(owner);
  }
 });
 await assert.rejects(actions(owner,select('b')),{code:'IMPORT_CANCELLED'});
 assert.deepEqual(calls,['b','a']);
 assert.deepEqual(settings,before);
 assert.deepEqual(await disk(),before);
 await actions({},visual);
 assert.equal((await disk()).library[1].palette,undefined);
});

test('a cancelled import confirmation cannot be replayed with a new operation id',async()=>{
 const {root,settings}=await fixture(),owner={};
 const folder=path.join(root,'project');
 await mkdir(folder);
 await writeFile(path.join(folder,'project.json'),JSON.stringify({type:'scene',title:'sample'}));
 const actions=createActions(root,settings,async()=>{});
 const result=await actions(owner,{action:'engine-list',scope:'folder',folder});
 const {confirmation}=await actions(owner,{action:'wallpaper-engine',operationId:'first',projectToken:result.wallpapers[0].token,renderMode:'webwallgl'});
 assert.equal((await actions(owner,{action:'import-cancel',operationId:'first'})).cancelAccepted,true);
 await assert.rejects(actions(owner,{action:'wallpaper-engine-confirm',operationId:'another',confirmationToken:confirmation.token,confirmed:true}),/失效/);
 assert.equal(actions.snapshot().selectedId,'a');
});

test('a rejected fallback leaves no sampled palette in the next saved selection',async()=>{
 const {root,settings,disk}=await fixture();
 settings.selectedId='c';
 await saveConfig(root,settings);
 const actions=createActions(root,settings,async()=>{
  if(settings.selectedId==='a'){
   settings.library[0].palette={r:99};
   throw Error('rejected candidate');
  }
 });
 assert.equal((await actions.recover()).selectedId,'b');
 assert.equal((await disk()).library[0].palette,undefined);
});

test('automatic fallback immediately rolls back on failed save and reports a failed rollback separately',async()=>{
 const {root,settings,disk}=await fixture(),calls=[];
 settings.library.push({id:'gpu',mode:'webwallgl',projectRoot:'scene'});
 settings.selectedId='gpu';await saveConfig(root,settings);
 const before=await disk();
 let broken=false;
 const actions=createActions(root,settings,async({rollback}={})=>{
  calls.push(settings.selectedId);
  if(rollback&&broken)throw Error('old renderer unavailable');
 });
 const block=path.join(root,'settings.next.json');
 await mkdir(block);
 await assert.rejects(actions.recover(),{code:'CWB_SELECTION_SAVE_FAILED'});
 assert.deepEqual(calls,['a','gpu']);
 broken=true;
 await assert.rejects(actions.recover(),e=>e.code==='CWB_SELECTION_RESTORE_FAILED'&&e.cause.code==='CWB_SELECTION_SAVE_FAILED');
 assert.deepEqual(calls,['a','gpu','a','gpu']);
 assert.deepEqual(await disk(),before);
 assert.deepEqual(settings,before);
 await rename(block,path.join(root,'unblocked'));
 broken=false;
 await actions.recover();
 assert.equal((await disk()).selectedId,'a');
});
