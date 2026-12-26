import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {defaultSettings} from '../src/runtime-paths.mjs';
import {createActions} from '../src/wallpaper-actions.mjs';
import {createEngineCatalog} from '../src/engine-library.mjs';
import {inspectStorage} from '../src/storage-inventory.mjs';
import {clearConversionCache,rememberConversion} from '../src/conversion-cache.mjs';
import {removeManagedFile} from '../src/media-store.mjs';
import {backupFileLimit} from '../src/library-references.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const key=i=>i.toString(16).padStart(64,'0');
const cache=i=>'staging/conversion-'+key(i)+'.png';
async function fixture(){
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'cwb-protect-'));
 const root=path.join(temp,'data'),settings=defaultSettings(),file=name=>path.join(root,name);
 await fs.mkdir(file('media'),{recursive:true});
 await fs.mkdir(file('staging'));
 const put=(name,bytes=png)=>fs.writeFile(file(name),bytes);
 const save=()=>put('settings.json',JSON.stringify(settings));
 return {temp,root,settings,file,put,save};
}

test('legacy originals and custom variants survive both eviction and cleanup, unused hard links free no bytes',async()=>{
 const {root,file,put,settings,save}=await fixture();
 await put('media/kept.png');
 await put(cache(0));await put(cache(1));
 settings.library=[{sourcePath:file(cache(0)),customDisplay:{staticFile:cache(1),sourceFile:'media/kept.png'}}];
 await save();
 await fs.utimes(file(cache(0)),1,1);await fs.utimes(file(cache(1)),2,2);
 for(let i=2;i<19;i++)await put(cache(i));
 await rememberConversion(root,key(19),'media/kept.png');
 assert.equal((await inspectStorage(root,settings)).candidateCount,15);
 assert.equal(await clearConversionCache(root,{library:[]}),16);
 for(const i of [0,1])assert.deepEqual(await fs.readFile(file(cache(i))),png);
 assert.equal(await removeManagedFile(root,{library:[]},'media/kept.png'),false);
 assert.equal((await inspectStorage(root,settings)).reclaimableBytes,0);
 settings.library=[{projectRoot:root}];await save();
 assert.equal(await clearConversionCache(root),0);
 settings.library=[{customDisplay:{sourceFile:42}}];await save();
 await assert.rejects(clearConversionCache(root),/reference/);
 await fs.access(file(cache(0)));
});

test('cleanup rechecks disk and file identity after enumeration and before unlink',async t=>{
 const {root,file,put,save,settings}=await fixture();
 await put(cache(0));await save();
 const open=fs.open;
 const spy=t.mock.method(fs,'open',async(name,...args)=>{
  if(name===file(cache(0))){settings.library.push({file:cache(0)});await save();}
  return open(name,...args);
 });
 assert.equal(await clearConversionCache(root),0);
 await fs.access(file(cache(0)));
 settings.library=[];await save();
 spy.mock.mockImplementation(async(name,...args)=>{
  if(name===file(cache(0))){await fs.rename(name,file('staging/old'));await put(cache(0));}
  return open(name,...args);
 });
 await assert.rejects(clearConversionCache(root),/Changed/);
 await fs.access(file(cache(0)));
});

test('a newly picked conversion cache cannot become a saved original',async()=>{
 const {root,file,put,settings}=await fixture(),owner={};
 await put(cache(0));
 const actions=createActions(root,settings,async()=>{},undefined,{pickMediaFile:async()=>({file:file(cache(0))})});
 const {projectToken}=await actions(owner,{action:'media-pick'});
 await assert.rejects(actions(owner,{action:'wallpaper-engine',projectToken,apply:false}),/临时转换缓存/);
 assert.deepEqual(settings.library,[]);
 await fs.access(file(cache(0)));
});

test('saved library has no search limit, including real import 3001 and v1 backup round trips',async()=>{
 const {root,temp,file,put,settings,save}=await fixture(),owner={};
 const cli=(...args)=>promisify(execFile)(process.execPath,['tools/library-maintenance.mjs',...args],{windowsHide:true});
 await put('media/main.png');await put('media/custom.png');await put('new.png');
 settings.library=Array.from({length:2999},(_,i)=>({id:String(i),file:'media/main.png',customDisplay:{file:'media/custom.png'}}));
 for(const n of [2999,3000,3001]){
  if(n===3000)settings.library.push({...settings.library[0],id:'2999'});
  if(n<3001)await save();
  else{
   const actions=createActions(root,settings,async()=>{},undefined,{pickMediaFile:async()=>({file:file('new.png')})});
   const {projectToken}=await actions(owner,{action:'media-pick'});
   await actions(owner,{action:'wallpaper-engine',projectToken,apply:false});
  }
  assert.equal(settings.library.length,n);
  assert.equal((await inspectStorage(root,settings)).incomplete,false);
  assert(backupFileLimit(settings)>12001);
  const snapshot=path.join(temp,'backup-'+n),restored=path.join(temp,'restored-'+n);
  await cli('backup',root,snapshot);
  await cli('restore',snapshot,restored);
  const after=JSON.parse(await fs.readFile(path.join(restored,'settings.json')));
  assert.deepEqual(after,JSON.parse(JSON.stringify(settings)));
  assert.deepEqual(await fs.readFile(path.join(restored,'media/custom.png')),png);
 }
});

test('independent batches, windows and searches keep only their own capabilities',async()=>{
 const {root,file,put,settings}=await fixture(),a={},b={};
 await put('one.png');await put('two.png');
 const scan={action:'engine-list',scope:'folder',folder:root,kind:'media'};
 const actions=createActions(root,settings,async()=>{},undefined,{pickMediaFile:async()=>({files:[file('one.png'),file('two.png')]})});
 const pick=operationId=>actions(a,{action:'media-pick',operationId});
 const old=await pick('old'),next=await pick('next');
 const first=(await actions(a,scan)).wallpapers[0].token;
 for(let i=0;i<6;i++)await actions(b,scan);
 await actions(a,{action:'engine-inspect',projectToken:first});
 await assert.rejects(actions(b,{action:'engine-preview',projectToken:first}),/过期/);
 await actions(a,scan);
 await assert.rejects(actions(a,{action:'engine-inspect',projectToken:first}),/过期/);
 await actions(a,{action:'import-cancel',operationId:'old'});
 const use=projectToken=>actions(a,{action:'wallpaper-engine',projectToken,apply:false});
 await assert.rejects(use(old.items[0].projectToken),/过期/);
 await use(next.items[0].projectToken);
 await assert.rejects(use(next.items[0].projectToken),/过期/);
 await put('two.png',Buffer.concat([png,png]));
 await assert.rejects(use(next.items[1].projectToken),/已改变/);
 assert.equal(settings.library.length,1);
});

test('out-of-order and disconnected catalog results never revive old capabilities',async()=>{
 const {root,put}=await fixture(),catalog=createEngineCatalog(),owner={};
 await put('one.png');
 const search=()=>catalog.search({scope:'folder',folder:root,kind:'media'},owner);
 const old=assert.rejects(search(),/过期/);
 const latest=await search();await old;
 const token=latest.wallpapers[0].token;
 await catalog.resolve(token,owner);
 const pending=assert.rejects(search(),/过期/);
 catalog.releaseOwner(owner);
 await pending;await assert.rejects(catalog.resolve(token,owner),/过期/);
});
