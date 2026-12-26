import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,unlink,rmdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {installSource} from '../tools/install-source.mjs';
import {canonical,digest,releaseBytes} from '../tools/release-files.mjs';
import {reviewedImages} from '../tools/release-images.mjs';

async function fixture(t){
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-install-')),source=path.join(root,'source'),data=path.join(root,'data'),files=[],directories=[root];
 const directory=async value=>{await mkdir(value,{recursive:true});directories.push(value)};
 const file=async(value,text)=>{await writeFile(value,text);files.push(value)};
 await directory(source);await directory(data);await file(path.join(source,'example.txt'),'source\r\n');
 await file(path.join(source,'release-manifest.json'),JSON.stringify({schemaVersion:2,files:[{path:'example.txt',utf8Bytes:7,sha256:digest(canonical(Buffer.from('source\r\n')))}]})+'\n');
 t.after(async()=>{for(const f of [...new Set(files)].reverse())await unlink(f).catch(e=>{if(e.code!=='ENOENT')throw e});for(const d of [...new Set(directories)].sort((a,b)=>b.length-a.length))await rmdir(d)});
 const track=result=>{directories.push(path.join(data,'versions'),result.directory);files.push(path.join(result.directory,'example.txt'),path.join(result.directory,'release-manifest.json'));return result};
 return {source,data,file,track,directory};
}
test('versioned installation preserves settings and is repeatable',async t=>{
 const f=await fixture(t);await f.file(path.join(f.data,'settings.json'),'private settings');
 const first=f.track(await installSource(f.source,f.data)),second=await installSource(f.source,f.data);
 assert.equal(first.directory,second.directory);assert.equal(await readFile(path.join(f.data,'settings.json'),'utf8'),'private settings');
 assert.equal(await readFile(path.join(first.directory,'example.txt'),'utf8'),'source\n');
 await writeFile(path.join(first.directory,'example.txt'),'modified');await assert.rejects(installSource(f.source,f.data),/modified; preserving/);
});
test('installation rejects changed source checksums and manifest traversal',async t=>{
 const f=await fixture(t);await writeFile(path.join(f.source,'example.txt'),'changed');await assert.rejects(installSource(f.source,f.data),/checksum/);
 await writeFile(path.join(f.source,'release-manifest.json'),JSON.stringify({schemaVersion:2,files:[{path:'../private.txt'}]}));await assert.rejects(installSource(f.source,f.data),/Unsafe/);
});
test('data and source directories cannot contain each other',async t=>{
 const f=await fixture(t);await assert.rejects(installSource(f.source,path.join(f.source,'data')),/separate/);await assert.rejects(installSource(f.source,path.dirname(f.source)),/separate/);
});
test('LF and CRLF sources with optional BOM produce identical versions in either order',async t=>{
 for(const reverse of [false,true]){
  const f=await fixture(t),manifest=path.join(f.source,'release-manifest.json'),text=await readFile(manifest,'utf8');
  let first;
  for(const crlf of [reverse,!reverse,reverse]){
   const encode=value=>crlf?'\uFEFF'+value.replace(/\n/g,'\r\n'):value;
   await writeFile(manifest,encode(text));await writeFile(path.join(f.source,'example.txt'),encode('source\n'));
   const current=f.track(await installSource(f.source,f.data));
   first??=current.directory;assert.equal(current.directory,first);
   assert.equal(await readFile(path.join(first,'example.txt'),'utf8'),'source\n');
  }
  await writeFile(path.join(first,'example.txt'),'source\r\n');
  await assert.rejects(installSource(f.source,f.data),/modified; preserving/);
 }
});
test('legacy checkout bytes are verified before migrating to a separate release',async t=>{
 const f=await fixture(t),manifest=path.join(f.source,'release-manifest.json'),v1=(await readFile(manifest,'utf8')).replace('"schemaVersion":2','"schemaVersion":1');
 await writeFile(manifest,v1);
 const old=path.join(f.data,'versions','release-'+digest(v1).slice(0,16)),file=path.join(old,'example.txt');
 await f.directory(old);await f.file(file,'source\r\n');await f.file(path.join(old,'release-manifest.json'),v1);
 const installed=f.track(await installSource(f.source,f.data));
 assert.notEqual(old,installed.directory);assert.equal(await readFile(file,'utf8'),'source\r\n');
 await writeFile(file,'edited');
 await assert.rejects(installSource(f.source,f.data),/modified; preserving/);
 assert.equal(await readFile(file,'utf8'),'edited');
});
test('Windows sources, binary assets and invalid text have distinct byte rules',()=>{
 for(const name of ['a.ps1','a.cs','a.iss'])assert.equal(releaseBytes(name,Buffer.from('中文\n')).toString(),'\uFEFF中文\r\n');
 assert.equal(releaseBytes('Repair.cmd',Buffer.from('\uFEFFabc\n')).toString(),'abc\r\n');
 const bytes=Buffer.from([0,255,13,10]);
 assert.equal(releaseBytes([...reviewedImages][0],bytes),bytes);
 assert.throws(()=>releaseBytes('file.ps1',bytes),/UTF-8/);
});
