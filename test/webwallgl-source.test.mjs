import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createProjectReader,firstScenePackage} from '../src/webwallgl-source.mjs';
import {codexRuntimeSource} from '../src/webwallgl-runtime.mjs';
test('package preparation follows loose and explicit entries without charging speculative metadata',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-package-'));
 await writeFile(path.join(root,'project.json'),'{"type":"scene","file":"scene.json"}');
 await writeFile(path.join(root,'scene.pkg'),'pack');
 const reader=await createProjectReader(root),before=reader.bytes;
 assert.equal((await firstScenePackage(reader)).name,'scene.pkg');
 await writeFile(path.join(root,'scene.json'),'{}');
 assert.equal(await firstScenePackage(reader),null);
 reader.project.file='custom.pkg';
 assert.equal(await firstScenePackage(reader),null);
 await writeFile(path.join(root,'custom.pkg'),'custom');
 assert.equal((await firstScenePackage(reader)).name,'custom.pkg');
 assert.equal(reader.bytes,before);
 assert.equal(await firstScenePackage({project:{},metadata:async()=>({size:64*1024*1024+1})}),null);
});
test('the scene clock skips missed slots without drifting on a high-refresh screen',()=>{
 const tick='return this.armed?e+qo.EPS_MS<this.nextAt?!1:(this.nextAt+=n,this.nextAt<e-n&&(this.nextAt=e+n),!0):(this.armed=!0,this.nextAt=e,!0)';
 const runtime=codexRuntimeSource(tick);
 assert(runtime.paced);
 const step=Function('e','n','qo',runtime.source);
 const clock={},draw=ms=>step.call(clock,ms,1000/30,{EPS_MS:.5});
 assert.deepEqual([0,6,33.4,85,91,118.5,302,308].map(draw),[true,false,true,true,false,true,true,false]);
 for(const hz of [60,144,165]){
  const fresh={};
  const drawn=Array.from({length:hz*5},(_,i)=>step.call(fresh,i*1000/hz,1000/30,{EPS_MS:.5})).filter(Boolean);
  assert.equal(drawn.length,150);
 }
 assert.equal(codexRuntimeSource(tick+tick).source,tick+tick);
 assert.equal(codexRuntimeSource('other build').source,'other build');
});
test('a wallpaper resource capability cannot read outside its own project',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-assets-'));await writeFile(path.join(root,'project.json'),'{"type":"scene"}');await writeFile(path.join(root,'owned.txt'),'owned');const source=await createProjectReader(root);assert.equal((await source.read('owned.txt')).toString(),'owned');assert.equal(await source.read('missing.txt'),null);const firstTag=(await source.metadata('owned.txt')).etag;await writeFile(path.join(root,'owned.txt'),'changed length');assert.notEqual((await source.metadata('owned.txt')).etag,firstTag);
 const local=await source.localFile('owned.txt');assert.equal(local.path,await realpath(path.join(root,'owned.txt')));assert.equal(local.size,14);assert.equal(await source.localFile('missing.txt'),null);
 for(const name of ['../secret','..\\secret','C:/secret','/secret','https://example.com','bad\0name']){await assert.rejects(source.read(name));await assert.rejects(source.localFile(name));}
});
