import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createPreviewReader} from '../src/preview-reader.mjs';
import {removeManagedFile} from '../src/media-store.mjs';
import {canIsolate,showWindowFallback,fallbackExpired} from '../src/window-fallback.mjs';

const owner=()=>({ws:{readyState:1},loaderId:'first',token:'first'});
const entry={id:'a',file:'media/a.png',mime:'image/png'};
const snapshot=()=>Object.freeze({library:[Object.freeze({...entry})],selectedId:'a'});
const preview=id=>({selectedId:'a',id});
async function until(test){
 for(let i=0;i<100;i++){if(test())return;await delay(10);}
 assert.fail('Timed out waiting for preview');
}

test('a committed preview holds the managed file until consumption, then drops a deleted result',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-preview-'));
 await mkdir(path.join(root,'media'));
 const file=path.join(root,entry.file);
 await writeFile(file,'fixture');
 const store={snapshot:snapshot()},before=store.snapshot,gate=Promise.withResolvers();
 const data=Promise.withResolvers(),started=Promise.withResolvers(),replies=[];
 const reader=createPreviewReader(root,store,{read:async(_,item,{settings})=>{
  assert.equal(settings,before);assert.equal(item,before.library[0]);
  started.resolve();await gate.promise;
  data.resolve(await readFile(file,'utf8'));return {preview:'obsolete'};
 }});
 reader.request(owner(),preview(7),r=>replies.push(r));
 await started.promise;
 store.snapshot={library:[]};
 await writeFile(path.join(root,'settings.json'),JSON.stringify(store.snapshot));
 let removed=false;
 const clean=removeManagedFile(root,store.snapshot,entry.file).then(value=>removed=value);
 await delay(100);assert.equal(removed,false);
 gate.resolve();await clean;
 assert.equal(await data.promise,'fixture');assert.equal(removed,true);
 assert.equal(replies[0].code,'CWB_STALE_PREVIEW');
 assert.equal(replies[0].preview,undefined);
});

test('previews respect the concurrency bound and discard stale owners, documents and request ids',async()=>{
 const store={snapshot:snapshot()},gates=[],responses=[];
 let running=0,peak=0;
 const reader=createPreviewReader('.',store,{read:async()=>{
  peak=Math.max(++running,peak);
  const gate=Promise.withResolvers();gates.push(gate);
  const preview=await gate.promise;running--;return {preview};
 }});
 const first=owner(),second=owner(),third=owner();
 const request=(c,id)=>reader.request(c,preview(id),r=>responses.push(r.preview));
 request(first,1);request(second,1);request(third,1);request(second,1);request(second,2);
 assert.equal(gates.length,2);reader.dispose(third);first.loaderId='second';
 gates[0].resolve('other document');gates[1].resolve('old id');
 await until(()=>gates.length===4);
 store.snapshot={...snapshot(),selectedId:null};
 gates[2].resolve('new id');gates[3].resolve('separate request');
 await until(()=>responses.length===2);
 assert.deepEqual(responses,['new id','separate request']);
 request(first,3);first.ws.readyState=3;gates[4].resolve('closed');
 await delay(10);
 assert.equal(responses.length,2);assert.equal(peak,2);
 assert.equal(reader.stats.cancelled,2);
 assert.equal(reader.stats.completed,2);
});

test('only a healthy peer qualifies for local fallback, blocked media cannot become a temporary choice',async()=>{
 const primary={installed:true,ws:{readyState:1},activeKey:'gpu',webPlayer:{entryId:'gpu',id:'p'},evaluate:async()=>true};
 const args={primary,key:'gpu',selectedId:'gpu',secondary:true};
 assert.equal(await canIsolate(args),true);
 assert.equal(await canIsolate({...args,secondary:false}),false);
 primary.evaluate=async()=>false;
 assert.equal(await canIsolate(args),false);
 const c=owner(),settings={selectedId:'gpu',realtimeFallbackId:'blocked',hiddenWallpaperIds:['hidden'],library:[
  {id:'gpu',mode:'webwallgl'},{...entry,id:'hidden'},{...entry,id:'blocked',needsRunConfirmation:true},entry
 ]};
 const observed=[];
 await showWindowFallback(c,settings,'lost',async e=>{observed.push(e?.id);if(e)throw Error('decode');},()=>true);
 assert.deepEqual(observed,['a',undefined]);assert.equal(c.localFallback.displayedId,null);
 assert.equal(settings.selectedId,'gpu');assert.equal(settings.realtimeFallbackId,'blocked');
 await showWindowFallback(c,settings,'lost',async()=>{},()=>true);
 assert.equal(c.localFallback.displayedId,'a');
 assert.equal(fallbackExpired(c.localFallback,settings),false);
 assert.equal(fallbackExpired(c.localFallback,{...settings,hiddenWallpaperIds:['hidden','a']}),true);
});
