import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rename,access,realpath} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createActions,normalizeLibrary,saveConfig} from '../src/wallpaper-actions.mjs';
import {projectKey} from '../src/engine-library.mjs';
import {hashMedia} from '../src/library-preview.mjs';
import {defaultSettings} from '../src/runtime-paths.mjs';
import {resolveAuthorizedMedia} from '../src/media-file-source.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
async function fixture(){
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-recovery-')),settings=defaultSettings(),owner={},calls=[];
 await mkdir(path.join(root,'media'));
 normalizeLibrary(settings);
 const old=path.join(root,'old.png'),moved=path.join(root,'new.png');
 await writeFile(old,png);
 const state={file:old};
 const actions=createActions(root,settings,async()=>{
  const id=settings.selectedId;
  calls.push(id);
  const entry=settings.library.find(e=>e.id===id);
  if(entry?.file)await resolveAuthorizedMedia(root,settings,entry.file);
  if(state.reject===id)throw Error('decoder rejected '+id);
  if(state.cancel!=null&&state.cancel===id)throw Object.assign(Error('superseded'),{code:'CWB_SELECTION_SUPERSEDED'});
 },undefined,{pickMediaFile:async()=>state.file?{file:state.file}:{cancelled:true}});
 const send=req=>actions(owner,req);
 const pick=async()=> (await send({action:'media-pick'})).projectToken;
 const add=async(apply=true,duplicatePolicy)=>send({action:'wallpaper-engine',projectToken:await pick(),apply,duplicatePolicy});
 const relocate=async(apply=false)=>send({action:'media-relocate',selectedId:settings.library[0].id,projectToken:await pick(),apply});
 const saved=async()=>JSON.parse(await readFile(path.join(root,'settings.json'),'utf8'));
 const move=async()=>{await rename(old,moved);state.file=moved;};
 const scene=async()=>{
  for(const id of ['a','b'])await writeFile(path.join(root,'media',id+'.png'),png);
  settings.library=[{id:'a',file:'media/a.png',mime:'image/png'},{id:'b',file:'media/b.png',mime:'image/png'},{id:'g',mode:'webwallgl',projectRoot:'scene'},{id:'pending',mode:'realtime',needsRunConfirmation:true,projectRoot:'pending'}];
  settings.selectedId='a';settings.realtimeFallbackId='a';settings.rotation.ids=['a','b','g'];
  await saveConfig(root,settings);
 };
 return {root,old,moved,move,add,relocate,owner,actions,pick,send,settings,state,calls,saved,scene};
}

test('moved local media offers relocation, never reuses a broken path or silently changes a batch',async()=>{
 const f=await fixture();await f.add();
 const entry=f.settings.library[0];assert.equal((await f.add()).duplicate.existingId,entry.id);
 f.settings.rotation.ids=[entry.id];entry.userProperties={contrast:7};entry.customDisplay={file:entry.file};
 await f.move();
 const before=structuredClone(f.settings);
 assert.equal((await f.add(false,'skip')).relocationPending,entry.name);
 const result=await f.add();
 assert.equal(result.relocation.existingId,entry.id);
 assert.deepEqual(f.settings,before);
 await f.send({action:'media-relocate',selectedId:entry.id,projectToken:result.relocation.projectToken,apply:true});
 const saved=await f.saved(),moved=await realpath(f.moved);
 assert.equal(saved.library.length,1);
 assert.equal(saved.library[0].id,entry.id);assert.equal(saved.library[0].file,moved);
 assert.equal(saved.library[0].sourcePath,moved);assert.equal(saved.library[0].customDisplay.file,moved);
 assert.deepEqual(saved.rotation.ids,[entry.id]);assert.equal(saved.library[0].userProperties.contrast,7);
 assert.ok((await f.send({action:'library-preview',selectedId:entry.id})).preview);
 assert.equal((await f.add()).duplicate.existingId,entry.id);
});

test('scene failure restores the latest successful selection, including rotation and imports',async()=>{
 const f=await fixture();await f.scene();
 const select=selectedId=>f.send({action:'select',selectedId});
 await select('b');await select('g');
 assert.equal((await f.saved()).realtimeFallbackId,'b');
 await f.actions.recover();
 assert.equal((await f.saved()).selectedId,'b');
 await select('a');await f.send({action:'rotation-next'});
 assert.equal(f.settings.realtimeFallbackId,'b');
 await f.add();assert.equal(f.settings.realtimeFallbackId,f.settings.selectedId);
 await select('g');await f.move();await f.actions.recover();
 assert.equal(f.settings.selectedId,'a');
});

test('delete skips unavailable media and all removed variants, preserving originals and shared files',async()=>{
 const f=await fixture();await f.scene();const {settings:s}=f;
 s.library[0].file='media/gone.png';s.selectedId='g';
 s.library[2].sourceKey='scene';s.library.push({id:'v',sourceKey:'scene',file:'media/b.png',sourcePath:f.old});
 s.rotation.ids.push('v');
 await f.send({action:'delete',selectedId:'g',allVersions:true});
 assert.equal((await f.saved()).selectedId,'b');assert.deepEqual(s.rotation.ids,['a','b']);
 await access(f.old);await access(path.join(f.root,'media','b.png'));
 const r=await f.send({action:'delete-batch',ids:['b']});
 assert.equal(s.selectedId,null);assert.match(r.message,/原生|默认/);assert.ok(!f.calls.includes('pending'));
});

test('fallback prioritizes remembered media and stops on supersession or failed save',async()=>{
 const f=await fixture();await f.scene();const {settings:s}=f;
 s.selectedId='g';s.realtimeFallbackId='b';
 const snapshot=structuredClone(s);
 f.state.cancel='b';
 await assert.rejects(f.send({action:'delete',selectedId:'g'}),{code:'CWB_SELECTION_SUPERSEDED'});
 assert.deepEqual(s,snapshot);assert.deepEqual(f.calls,['b']);
 f.state.cancel=null;
 await mkdir(path.join(f.root,'settings.next.json'));
 await assert.rejects(f.send({action:'delete',selectedId:'g'}));assert.deepEqual(s,snapshot);
 assert.deepEqual(f.calls.slice(-2),['b','g']);
 await assert.rejects(f.send({action:'select',selectedId:'a'}));assert.deepEqual(s,snapshot);
});

test('relocation checks owner, fingerprint, decoder, cancellation and selection before commit',async()=>{
 const f=await fixture();await f.add(false);await f.move();
 const entry=f.settings.library[0],before=structuredClone(f.settings),disk=await f.saved();
 const token=await f.pick();
 const request={action:'media-relocate',projectToken:token,selectedId:entry.id,apply:false};
 await assert.rejects(f.actions({},request),/过期/);
 await assert.rejects(f.send({...request,expectedSelection:'different'}),/切换/);
 await f.send({action:'import-cancel'});
 await assert.rejects(f.send(request),/过期/);
 const hash=entry.contentHash;
 delete entry.contentHash;
 await assert.rejects(f.relocate(),/指纹/);
 entry.contentHash=hash;
 await writeFile(f.moved,'wrong file');
 await assert.rejects(f.relocate(),/内容与原文件不一致/);
 entry.contentHash=await hashMedia(f.moved);
 await assert.rejects(f.relocate(),/预检|图像|解码/);
 entry.contentHash=hash;await writeFile(f.moved,png);
 f.state.cancel=entry.id;
 await assert.rejects(f.relocate(true),{code:'CWB_SELECTION_SUPERSEDED'});
 f.state.cancel=null;
 await mkdir(path.join(f.root,'settings.next.json'));
 await assert.rejects(f.relocate(true),error=>error.code==='CWB_SELECTION_SAVE_FAILED'&&error.cause.syscall==='open');
 assert.deepEqual(f.settings,before);assert.deepEqual(await f.saved(),disk);
});

test('relocating a source preserves its playable managed variant without switching',async()=>{
 const f=await fixture();await f.add(false);await f.move();
 const entry=f.settings.library[0];
 entry.file='media/kept.png';entry.customDisplay={file:entry.file};entry.staticFile=entry.file;
 await writeFile(path.join(f.root,entry.file),png);
 const preview=await f.send({action:'library-preview',selectedId:entry.id});
 assert.ok(preview.sourceMissing&&preview.preview);
 await f.relocate();
 const next=(await f.saved()).library[0];
 assert.equal(next.file,entry.file);assert.equal(next.customDisplay.file,entry.file);
 assert.equal(next.staticFile,entry.file);assert.equal(next.sourcePath,await realpath(f.moved));
 assert.equal(f.settings.selectedId,null);assert.deepEqual(f.calls,[]);
 await access(path.join(f.root,entry.file));
});

test('automatic recovery skips failed decodes, hidden and pending media, then restores native',async()=>{
 const f=await fixture();await f.scene();
 const s=f.settings;s.selectedId='g';s.realtimeFallbackId='b';f.state.reject='b';
 const result=await f.actions.recover();
 assert.equal(result.skipped[0].id,'b');assert.deepEqual(f.calls,['b','a']);
 assert.equal((await f.saved()).realtimeFallbackId,'a');
 s.selectedId='g';s.hiddenWallpaperIds=['a'];s.library.push({id:'blocked',file:'media/a.png',needsRunConfirmation:true});
 assert.equal((await f.actions.recover()).selectedId,null);
 assert.deepEqual(f.calls,['b','a','b',null]);assert.equal((await f.saved()).realtimeFallbackId,undefined);
});

test('deleting the last wallpaper disables an exhausted explicit rotation and retains the file on save failure',async()=>{
 const f=await fixture();await f.scene();
 const s=f.settings;s.library=s.library.slice(0,1);s.rotation={...s.rotation,enabled:true,ids:['a']};
 await saveConfig(f.root,s);
 const before=structuredClone(s);
 await mkdir(path.join(f.root,'settings.next.json'));
 await assert.rejects(f.send({action:'delete-all',confirmed:true}));
 assert.deepEqual(s,before);await access(path.join(f.root,'media','a.png'));
 await rename(path.join(f.root,'settings.next.json'),path.join(f.root,'obstruction'));
 await f.send({action:'delete',selectedId:'a'});
 assert.equal(s.selectedId,null);assert.equal(s.rotation.enabled,false);
 assert.deepEqual(s.library,[]);assert.deepEqual(s.rotation.ids,[]);
});

test('a different image at the old path cannot be applied as a duplicate or merge two identities',async()=>{
 const f=await fixture();await f.add(false);await f.move();
 const entry=f.settings.library[0];
 await writeFile(f.old,Buffer.concat([png,Buffer.from('different')]));
 const result=await f.add();
 assert.equal(result.relocation.existingId,entry.id);
 await assert.rejects(f.send({action:'duplicate-use',existingId:entry.id,apply:true}),/定位/);
 const other={id:'other',file:f.moved,sourcePath:f.moved,sourceKey:projectKey(f.moved),contentHash:'other'};
 f.settings.library.push(other);
 await assert.rejects(f.relocate(),/另一张壁纸/);
 assert.equal(f.settings.library[0],entry);
 f.settings.library.pop();
 await f.relocate(true);
 assert.equal((await f.saved()).library[0].file,await realpath(f.moved));
});

test('a missing managed playback file is regenerated from a verified original',async()=>{
 const f=await fixture();await f.add(false);await f.move();
 const entry=f.settings.library[0];entry.file='media/gone.png';entry.customDisplay={file:entry.file};
 await f.relocate();
 const saved=await f.saved(),next=saved.library[0];
 assert.equal(next.file,await realpath(f.moved));assert.equal(next.customDisplay.file,next.file);
 assert.equal(saved.selectedId,null);
 await resolveAuthorizedMedia(f.root,saved,next.file);
});

test('relocation rejects managed media targets even when the data root uses a Windows short path',async()=>{
 const f=await fixture();await f.add(false);await f.move();
 const managed=path.join(f.root,'media','inside.png');
 await writeFile(managed,png);
 f.state.file=managed;
 await assert.rejects(f.relocate(),/应用管理目录以外/);
});
