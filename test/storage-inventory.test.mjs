import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inspectStorage} from '../src/storage-inventory.mjs';

const cache=key=>'staging/conversion-'+key.repeat(64)+'.mp4';
const category=(report,id)=>report.categories.find(row=>row.id===id);
async function fixture(){
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'cwb-storage-')),root=path.join(temp,'data');
 const file=name=>path.join(root,name);
 const put=async(name,bytes)=>{
  await fs.mkdir(path.dirname(file(name)),{recursive:true});
  await fs.writeFile(file(name),Buffer.alloc(bytes),{flag:'wx'});
 };
 await fs.mkdir(root);
 return {root,file,put};
}

test('an identity shared by media, cache and installed versions is counted once; outside links never reclaim space',async()=>{
 const {root,file,put}=await fixture();
 await put('media/saved.mp4',21);
 await put(cache('a'),13);
 await put(cache('c'),17);
 await fs.mkdir(file('versions/rollback'),{recursive:true});
 await fs.link(file('media/saved.mp4'),file(cache('b')));
 await fs.link(file(cache('b')),file('versions/rollback/shared'));
 await fs.link(file(cache('c')),file('../outside.mp4'));
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.incomplete,false);
 assert.equal(report.files,5);
 assert.equal(report.bytes,93);
 assert.equal(report.uniqueBytes,51);
 assert.equal(category(report,'media').uniqueBytes,21);
 assert.equal(category(report,'conversion').uniqueBytes,30);
 assert.equal(category(report,'versions').uniqueBytes,0);
 assert.equal(report.candidateCount,1);
 assert.equal(report.reclaimableBytes,13);
 assert.equal(category(report,'conversion').reclaimableBytes,13);
 assert.equal((await fs.stat(file(cache('b')))).nlink,3);
 assert.equal((await fs.stat(file(cache('a')))).size,13);
});

test('protect launch, active and fallback versions, partial updates, dependencies, staging leftovers and unknown files',async()=>{
 const {root,file,put}=await fixture();
 for(const version of ['launch','active','fallback','unknown'])await put('versions/'+version+'/src/video-cdp-host.mjs',3);
 await put('versions/partial',5);
 await put('updates/id/CodexWallpaperBridge-1.2.3-Setup.exe',11);
 await put('updates/id/CodexWallpaperBridge-1.2.4-Setup.exe.part',7);
 await put('updates/active.json',3);
 await put('capture-cache/prepared/python.exe',9);
 await put('engines/media-bridge.exe',7);
 await put('staging/conversion-unverified.png',5);
 await put('staging/nested/'+path.basename(cache('a')),6);
 await put('web-runtime/profile-0/cookies',200);
 await put('private/settings.json',200);
 await put('launch-script.txt',200);
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.incomplete,false);
 assert.equal(report.versionCount,4);
 assert.equal(category(report,'versions').bytes,17);
 assert.equal(category(report,'installers').bytes,18);
 assert.equal(category(report,'capture').bytes,9);
 assert.equal(category(report,'other').bytes,21);
 assert.equal(report.bytes,65);
 assert.equal(report.uniqueBytes,65);
 assert.equal(report.reclaimableBytes,0);
 assert.equal((await fs.stat(file('launch-script.txt'))).size,200);
});

test('protect original, static, custom and project references; external records are counted without inspecting their paths',async t=>{
 const {root,file,put}=await fixture();
 for(const key of 'abcdef0123')await put(cache(key),5);
 const external=file('../private-name.mp4');
 const library=[{file:cache('a'),sourcePath:file(cache('b')),sourceFile:cache('c'),staticFile:cache('d'),
  customDisplay:{file:file(cache('e')),sourcePath:cache('f'),sourceFile:cache('0'),staticFile:cache('1')}},
  {file:external,sourcePath:external},{projectRoot:file('../scene')},{projectRoot:file(cache('2'))}];
 const lstat=fs.lstat;
 const spy=t.mock.method(fs,'lstat',async(...args)=>lstat(...args));
 const report=await inspectStorage(root,{library});
 assert.equal(report.externalCount,2);
 assert.equal(report.candidateCount,1);
 assert.equal(report.reclaimableBytes,5);
 assert.equal(spy.mock.calls.some(call=>call.arguments[0]===external),false);
 assert.doesNotMatch(JSON.stringify(report),/private-name|cwb-storage-|conversion-/);
 assert.equal((await inspectStorage(root,{library:[{projectRoot:file('staging')}]})).candidateCount,0);
 const alias=path.join('..','alias',path.basename(cache('3')));
 assert.equal((await inspectStorage(root,{library:[...library,{sourcePath:alias}]})).candidateCount,0);
});

test('skip directory links, including linked data roots, and withhold estimates on incomplete scans',async()=>{
 const {root,file,put}=await fixture();
 await put('../external/secret',123);
 await put(cache('a'),7);
 await fs.symlink(file('../external'),file('media'),'junction');
 await fs.symlink(root,file('../alias'),'junction');
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.bytes,7);
 assert.equal(report.skipped,1);
 assert.equal(report.incomplete,true);
 assert.equal(report.reclaimableBytes,0);
 const alias=await inspectStorage(file('../alias'),{library:[]});
 assert.equal(alias.files,0);
 assert.equal(alias.incomplete,true);
});

test('a file link with a valid cache name cannot count its external target',async t=>{
 const {root,file,put}=await fixture();
 await put('../external.mp4',123);
 await fs.mkdir(file('staging'));
 try{await fs.symlink(file('../external.mp4'),file(cache('a')),'file');}
 catch(error){
  if(process.platform==='win32'&&error.code==='EPERM')return t.skip('File symlinks unavailable');
  throw error;
 }
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.files,0);
 assert.equal(report.skipped,1);
 assert.equal(report.reclaimableBytes,0);
});

test('an exclusive sharing violation withholds the full estimate without exposing a path',async t=>{
 const {root,file,put}=await fixture();
 await put(cache('a'),15);
 await put(cache('b'),20);
 const open=fs.open;
 t.mock.method(fs,'open',async(name,...args)=>{
  if(name===file(cache('a')))throw Object.assign(Error('locked '+name),{code:'EBUSY'});
  return open(name,...args);
 });
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.incomplete,true);
 assert.equal(report.candidateCount,0);
 assert.equal(report.reclaimableBytes,0);
 assert.doesNotMatch(JSON.stringify(report),/locked|cwb-storage-/);
});

test('a replacement of the same size before open changes the identity',async t=>{
 const {root,file,put}=await fixture();
 await put(cache('b'),20);
 const open=fs.open;
 t.mock.method(fs,'open',async(name,...args)=>{
  await fs.rename(name,file('staging/moved'));
  await put(cache('b'),20);
  return open(name,...args);
 });
 const report=await inspectStorage(root,{library:[]});
 assert.equal(report.incomplete,true);
 assert.equal(report.candidateCount,0);
 assert.equal((await fs.stat(file('staging/moved'))).size,20);
});

test('a cache referenced while the scan was running is kept',async t=>{
 const {root,put}=await fixture(),settings={library:[]};
 await put(cache('b'),20);
 const open=fs.open;
 t.mock.method(fs,'open',async(name,...args)=>{
  settings.library.push({staticFile:cache('b')});
  return open(name,...args);
 });
 const report=await inspectStorage(root,settings);
 assert.equal(report.incomplete,false);
 assert.equal(report.reclaimableBytes,0);
});

test('file metadata requests remain bounded with a large library',async t=>{
 const {root,put}=await fixture();
 for(let i=0;i<25;i++)await put('media/'+i+'.mp4',1);
 const library=Array.from({length:3000},(_,i)=>({file:'media/'+i+'.mp4'}));
 const lstat=fs.lstat;
 let pending=0,peak=0;
 t.mock.method(fs,'lstat',async(...args)=>{
  peak=Math.max(peak,++pending);
  try{return await lstat(...args);}finally{pending--;}
 });
 const report=await inspectStorage(root,{library});
 assert.equal(report.files,25);
 assert.equal(report.incomplete,false);
 assert.ok(peak>0&&peak<=8);
});
