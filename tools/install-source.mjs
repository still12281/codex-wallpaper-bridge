import {readFile,writeFile,mkdir,lstat,realpath,mkdtemp,rename,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical,digest,repoRoot,releaseBytes} from './release-files.mjs';
import {reviewedImages} from './release-images.mjs';

import {within} from '../src/storage-paths.mjs';
async function resolveCreationPath(directory){
 const tail=[];let current=directory;
 for(;;){try{return path.join(await realpath(current),...tail)}catch(error){if(error.code!=='ENOENT')throw error;const parent=path.dirname(current);if(parent===current)throw error;tail.unshift(path.basename(current));current=parent;}}
}
async function safeDirectory(directory){
 const parsed=path.parse(directory);let current=parsed.root;
 for(const part of directory.slice(parsed.root.length).split(path.sep).filter(Boolean)){
  current=path.join(current,part);try{await mkdir(current)}catch(error){if(error.code!=='EEXIST')throw error;}
  const entry=await lstat(current);if(!entry.isDirectory()||entry.isSymbolicLink())throw Error('Installation directory contains a link or non-directory');
 }
}
async function verifyDirectory(directory,expected,legacy=false){
 try{await lstat(directory)}catch(error){if(error.code==='ENOENT')return false;throw error}
 const outstanding=new Map(expected);
 const changed=file=>{throw Error('Installed version was modified; preserving it: '+file)};
 async function visit(folder,prefix){
  const info=await lstat(folder);
  if(info.isSymbolicLink()||!info.isDirectory())changed(prefix);
  for(const item of await readdir(folder,{withFileTypes:true})){
   const file=prefix+item.name,target=path.join(folder,item.name);
   if(item.isDirectory()){await visit(target,file+'/');continue}
   const bytes=outstanding.get(file);
   if(!bytes||!item.isFile()||item.isSymbolicLink())changed(file);
   const existing=await readFile(target);
   if(!existing.equals(bytes)&&(!legacy||reviewedImages.has(file)||!releaseBytes(file,existing).equals(bytes)))changed(file);
   outstanding.delete(file);
  }
 }
 await visit(directory,'');
 if(outstanding.size)changed(outstanding.keys().next().value);
 return true;
}
async function readRelease(sourceRoot){
 const manifestFile=path.join(sourceRoot,'release-manifest.json');
 if(!(await lstat(manifestFile)).isFile())throw Error('Invalid source manifest');
 const original=await readFile(manifestFile),manifestBytes=releaseBytes('release-manifest.json',original),manifest=JSON.parse(manifestBytes);
 const legacy=manifest.schemaVersion===1;
 if((!legacy&&manifest.schemaVersion!==2)||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Invalid source manifest');
 const checked=new Map(),seen=new Set(['release-manifest.json']);
 for(const record of manifest.files){
  if(typeof record.path!=='string'||/[\\:<>"|?*\x00-\x1f]/.test(record.path)||record.path.split('/').some(p=>!p||/[. ]$/.test(p)||/^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(p))||seen.has(record.path.toLowerCase()))throw Error('Unsafe or duplicate manifest path');
  seen.add(record.path.toLowerCase());
  const file=path.join(sourceRoot,record.path),resolved=await realpath(file);
  if(!within(sourceRoot,resolved)||(await lstat(file)).isSymbolicLink())throw Error('Source file escapes the checkout');
  const raw=reviewedImages.has(record.path);
  if(record.hashMode!==(raw?'raw-bytes':undefined))throw Error('Unexpected release file type: '+record.path);
  const source=await readFile(file),bytes=releaseBytes(record.path,source),input=legacy&&!raw?Buffer.from(canonical(source)):bytes;
  if(digest(input)!==record.sha256||input.length!==(raw?record.bytes:record.utf8Bytes))throw Error('Source checksum mismatch: '+record.path);
  checked.set(record.path,bytes);
 }
 checked.set('release-manifest.json',manifestBytes);
 return {legacy,original,manifestBytes,checked};
}
export async function verifyInstalled(directory){
 const {legacy,original,manifestBytes,checked}=await readRelease(directory);
 const hash=legacy?digest(original):digest(manifestBytes);
 const migrated=legacy&&path.basename(directory)==='release-'+digest('installed-v2\n'+digest(manifestBytes)).slice(0,16);
 if(!migrated&&path.basename(directory)!=='release-'+hash.slice(0,16))throw Error('Installed release identity mismatch');
 await verifyDirectory(directory,checked,legacy&&!migrated);
 return {directory,sha256:hash};
}
export async function installSource(sourceRoot,dataRoot){
 if(!path.isAbsolute(dataRoot)||path.parse(dataRoot).root===path.resolve(dataRoot))throw Error('Use an absolute, non-root data directory');
 sourceRoot=await realpath(sourceRoot);dataRoot=await resolveCreationPath(path.resolve(dataRoot));
 if(within(sourceRoot,dataRoot)||within(dataRoot,sourceRoot))throw Error('Data directory and source checkout must be separate');
 const {legacy,original,manifestBytes,checked}=await readRelease(sourceRoot);
 const versions=path.join(dataRoot,'versions'),location=hash=>path.join(versions,'release-'+hash.slice(0,16));
 await safeDirectory(versions);
 // Old installers wrote the checkout verbatim. Never rewrite that directory.
 if(legacy){
  for(const hash of new Set([digest(original),digest(manifestBytes)]))await verifyDirectory(location(hash),checked,true);
 }
 const directory=location(legacy?digest('installed-v2\n'+digest(manifestBytes)):digest(manifestBytes));
 if(!await verifyDirectory(directory,checked)){
  const stage=await mkdtemp(path.join(versions,'.preparing-'));
  for(const [file,bytes] of checked){
   const target=path.join(stage,file);
   await mkdir(path.dirname(target),{recursive:true});
   await writeFile(target,bytes,{flag:'wx'});
  }
  await rename(stage,directory);
 }
 return {directory,files:checked.size};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='--verify-installed'){
  console.log(JSON.stringify(await verifyInstalled(path.resolve(process.argv[3]))));
 }else{
  const index=process.argv.indexOf('--data-dir');if(index<0||!process.argv[index+1])throw Error('Use --data-dir <absolute directory>');
  console.log(JSON.stringify(await installSource(repoRoot,process.argv[index+1])));
 }
}
