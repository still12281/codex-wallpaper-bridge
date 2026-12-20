import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rename} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createActions,normalizeLibrary} from '../src/wallpaper-actions.mjs';
import {defaultSettings} from '../src/runtime-paths.mjs';
import {nextRotation,rotationCandidates,rotationSource} from '../src/appearance-model.mjs';

async function fixture(){
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-collections-')),s=defaultSettings(),owner={},calls=[];
 s.library=[
  {id:'a',file:'media/a.png',workshopId:'1'},
  {id:'gpu',mode:'webwallgl',projectRoot:'scene',workshopId:'1',preferredRenderer:true},
  {id:'b',file:'media/b.png'},{id:'c',file:'media/c.png'},
  {id:'pending',mode:'realtime',projectRoot:'pending',needsRunConfirmation:true},
  {id:'invalid',mode:'webwallgl'}
 ];
 s.selectedId='b';
 normalizeLibrary(s);
 const fail=new Set();
 const actions=createActions(root,s,async()=>{
  calls.push(s.selectedId);
  if(fail.has(s.selectedId))throw Error('decode failure');
 });
 const send=req=>actions(owner,req);
 const edit=(op,values)=>send({action:'collection-edit',op,...values});
 const configure=(groupId,ids=[])=>send({action:'rotation-config',groupId,ids,enabled:true,order:'sequential',intervalSeconds:30});
 const saved=async()=>JSON.parse(await readFile(path.join(root,'settings.json'),'utf8'));
 return {root,s,calls,fail,send,edit,configure,saved};
}

test('opening a legacy library preserves its shape until an explicit edit',async()=>{
 const {s,edit,configure,saved}=await fixture();
 delete s.collections;delete s.rotation.groupId;
 const original=structuredClone(s);
 normalizeLibrary(s);
 assert.deepEqual(s,original);
 await edit('favorite',{favorite:true,ids:['a']});
 assert.deepEqual((await saved()).collections.favorites,['a']);
 assert(!Object.hasOwn((await saved()).rotation,'groupId'));
 await configure(null,['a','b']);
 assert.equal((await saved()).rotation.groupId,null);
});

test('collections accept legacy libraries and canonicalize renderer aliases',()=>{
 const s={library:[{id:'one',workshopId:'1'},{id:'two',workshopId:'1'}],collections:null};
 normalizeLibrary(s);
 assert.deepEqual(s.collections,{favorites:[],recent:[],groups:[]});
 assert.equal(s.rotation.groupId,undefined);
 s.collections={favorites:['two','one',null],recent:null,groups:[null,{id:'g',name:'Test',ids:['two','one','expired']}]};
 normalizeLibrary(s);
 assert.deepEqual(s.collections,{favorites:['one'],recent:[],groups:[{id:'g',name:'Test',ids:['one','expired']}]});
});

test('bulk edits are atomic, reject invalid names and unknown IDs, and do not restart playback',async()=>{
 const {s,edit,calls,saved}=await fixture();
 const {groupId}=await edit('create',{name:'  Travel  '});
 const other=await edit('create',{name:'Other',ids:['a','b']});
 assert.equal(s.collections.groups[0].name,'Travel');
 await assert.rejects(edit('create',{name:' TRAVEL '}),/已存在/);
 await assert.rejects(edit('rename',{groupId:other.groupId,name:'travel'}),/已存在/);
 for(const name of [' ','a'.repeat(81),'abc\nx',null])await assert.rejects(edit('create',{name}),/分组名/);
 await assert.rejects(edit('add',{groupId,ids:['a','expired']}),/无效/);
 await assert.rejects(edit('remove',{groupId:'expired',ids:['a']}),/不存在/);
 await assert.rejects(edit('favorite',{ids:['a'],favorite:'false'}),/收藏/);
 assert.deepEqual(s.collections.groups[0].ids,[]);
 await edit('rename',{groupId,name:'New'});
 await edit('add',{groupId,ids:['b','a','a','c']});
 await edit('remove',{groupId,ids:['b','c']});
 await edit('favorite',{ids:['a','b'],favorite:true});
 await edit('favorite',{ids:['b'],favorite:false});
 await edit('delete',{groupId:other.groupId});
 assert.deepEqual((await saved()).collections,{favorites:['a'],recent:[],groups:[{id:groupId,name:'New',ids:['a']}]});
 assert.deepEqual(calls,[]);
});

test('recent follows successful manual applications only, including reselecting an automatic choice',async()=>{
 const {s,send,fail,root,saved}=await fixture();
 const select=selectedId=>send({action:'select',selectedId});
 await select('gpu');
 await select('b');
 await select('a');
 assert.deepEqual(s.collections.recent,['a','b']);
 await send({action:'library-preview',selectedId:'c'});
 fail.add('c');
 await assert.rejects(select('c'),/decode/);
 await send({action:'rotation-next'});
 assert.equal(s.selectedId,'b');
 assert.deepEqual((await saved()).collections.recent,['a','b']);
 await select('b');
 assert.deepEqual(s.collections.recent,['b','a']);
 await mkdir(path.join(root,'settings.next.json'));
 await assert.rejects(select('gpu'),{code:'CWB_SELECTION_SAVE_FAILED'});
 assert.deepEqual(s.collections.recent,['b','a']);
 assert.equal(s.selectedId,'b');
});

test('deleting a renderer retains logical references and group rotation even when manual picks run out',async()=>{
 const {s,edit,configure,send,saved}=await fixture();
 const {groupId}=await edit('create',{name:'Test',ids:['a','c']});
 await edit('favorite',{ids:['a'],favorite:true});
 await configure(groupId,['a']);
 await send({action:'select',selectedId:'gpu'});
 await send({action:'delete',selectedId:'a'});
 assert.deepEqual((await saved()).collections,{favorites:['gpu'],recent:['gpu'],groups:[{id:groupId,name:'Test',ids:['gpu','c']}]});
 assert.equal(s.rotation.enabled,true);
 assert.equal(nextRotation(s).id,'c');
 await send({action:'select',selectedId:'b'});
 await send({action:'delete',selectedId:'gpu'});
 assert.deepEqual(s.collections,{favorites:[],recent:['b'],groups:[{id:groupId,name:'Test',ids:['c']}]});
 assert.equal(nextRotation(s),null);
});

test('a group never falls back to the whole library when empty, small, hidden, stale, pending or deleted',async()=>{
 const {s,calls,edit,configure,send,saved}=await fixture();
 const {groupId}=await edit('create',{name:'Test'});
 const next=()=>send({action:'rotation-next'});
 assert.match((await configure(groupId,['a','b'])).message,/为空/);
 assert.match((await next()).message,/为空/);
 await edit('add',{groupId,ids:['a','pending','invalid']});
 assert.match((await next()).message,/至少需要两个/);
 await send({action:'library-visibility',hidden:true,ids:['1']});
 s.collections.groups[0].ids.push('expired');
 assert.deepEqual(rotationSource(s),{candidates:[],playable:0,hidden:1,missing:2,pending:1,deleted:false});
 assert.match((await next()).message,/隐藏.*待首次确认.*引用失效/);
 await edit('delete',{groupId});
 assert.equal((await saved()).rotation.enabled,false);
 assert.equal(s.rotation.groupId,groupId);
 assert.match((await next()).message,/已删除/);
 await assert.rejects(configure(groupId),/不存在/);
 assert.deepEqual(s.rotation.ids,['a','b']);
 assert.equal(s.selectedId,'b');
 assert.deepEqual(calls,[]);
 await configure(null);
 assert.equal(nextRotation(s).id,'c');
});

test('switching back to the original manual list retains a stale reference without accepting new ones',async()=>{
 const {s,edit,configure}=await fixture();
 const {groupId}=await edit('create',{name:'Case',ids:['a','c']});
 const legacy=['a','expired'];
 s.rotation.ids=[...legacy];
 await configure(groupId,legacy);
 await configure(null,legacy);
 assert.deepEqual(s.rotation.ids,legacy);
 assert.equal(rotationSource(s).missing,1);
 assert.equal(nextRotation(s),null);
 await assert.rejects(configure(null,['a','other-expired']),/参数无效/);
 assert.deepEqual(s.rotation.ids,legacy);
});

test('group rotation honors explicit versions, shuffle, recovery and failed writes',async()=>{
 const {root,s,fail,edit,configure,send}=await fixture();
 const {groupId}=await edit('create',{name:'Test',ids:['c','a']});
 await configure(groupId,['a','b']);
 assert.deepEqual(rotationCandidates(s).map(g=>g.id),['a','c']);
 assert.equal(nextRotation(s).id,'a');
 s.rotation.order='shuffle';
 assert.equal(nextRotation(s,()=>0.99).id,'c');
 fail.add('a');fail.add('c');
 const result=await send({action:'rotation-next'});
 assert.ok(result.rotation.allFailed);
 assert.equal(result.rotation.skipped.length,2);
 assert.equal(s.selectedId,'b');
 assert.deepEqual(s.collections.recent,[]);
 const before=structuredClone(s);
 await mkdir(path.join(root,'settings.next.json'));
 await assert.rejects(edit('delete',{groupId}));
 await assert.rejects(configure(null));
 await assert.rejects(send({action:'delete',selectedId:'a'}));
 assert.deepEqual(s,before);
});

test('relocating a saved original retains group membership without adding it to recent',async()=>{
 const {root,s,edit,saved}=await fixture();
 const file=path.join(root,'old.png'),moved=path.join(root,'new.png');
 await writeFile(file,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
 const state={file},owner={};
 const actions=createActions(root,s,async()=>{},undefined,{pickMediaFile:async()=>state});
 const pick=async()=>(await actions(owner,{action:'media-pick'})).projectToken;
 await actions(owner,{action:'wallpaper-engine',projectToken:await pick(),apply:false});
 const selectedId=s.library.at(-1).id;
 const {groupId}=await edit('create',{name:'Moved',ids:[selectedId]});
 await rename(file,moved);state.file=moved;
 await actions(owner,{action:'media-relocate',projectToken:await pick(),selectedId,apply:false});
 assert.deepEqual((await saved()).collections,{favorites:[],recent:[],groups:[{id:groupId,name:'Moved',ids:[selectedId]}]});
});
