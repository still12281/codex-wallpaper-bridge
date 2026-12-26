// Local, explicit maintenance. Backups contain private paths and media; never publish them.
import {readFile,writeFile,mkdir,realpath,stat,readdir,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {describeProject} from '../src/realtime-source.mjs';
import {hashMedia} from '../src/library-preview.mjs';
import {mediaReferenceFields,libraryReferenceFields} from '../src/storage-paths.mjs';
import {acquireDataLock} from '../src/data-lock.mjs';
import {readSettings,settingsStore} from '../src/settings-store.mjs';
import {validateLibrary,referenceHolders,backupFileLimit} from '../src/library-references.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const absolute=p=>{if(!p||!path.isAbsolute(p))throw Error('Provide explicit absolute directories.');return path.resolve(p);};
const inside=(root,file)=>{const relative=path.relative(root,file);return relative&&!relative.startsWith('..')&&!path.isAbsolute(relative);};
const isUnc=value=>typeof value==='string'&&/^(?:\\\\|\/\/)/.test(value);
const hasTraversal=value=>typeof value==='string'&&value.split(/[\\/]/).includes('..');
const owned=relative=>/^(media|staging)\/[A-Za-z0-9._/-]+$/.test(relative)&&!relative.split('/').includes('..');
async function emptyDestination(directory){try{if((await readdir(directory)).length)throw Error('Destination must be empty; existing data will not be overwritten.');}catch(e){if(e.code!=='ENOENT')throw e;}await mkdir(directory,{recursive:true});}
async function configAt(root){const bytes=await readFile(path.join(root,'settings.json'));const settings=JSON.parse(bytes.toString('utf8'));validateLibrary(settings);return {bytes,settings};}
async function canonicalFile(root,relative){const candidate=await realpath(path.resolve(root,relative));if(!inside(root,candidate))throw Error('File escapes its directory: '+relative);return candidate;}
async function copyExclusive(from,to){await mkdir(path.dirname(to),{recursive:true});await copyFile(from,to,constants.COPYFILE_EXCL);}
async function backup(dataRoot,destination){
 dataRoot=await realpath(absolute(dataRoot));destination=absolute(destination);if(destination===dataRoot||inside(dataRoot,destination))throw Error('Backup must be outside the data directory.');
 const original=await configAt(dataRoot),settings=structuredClone(original.settings),files=new Map();
 const resolvedPaths=new Map();
 for(const entry of settings.library)for(const holder of referenceHolders(entry))for(const key of mediaReferenceFields){
  const value=holder[key];if(!value)continue;
  if(isUnc(value))throw Error('Unsupported network media reference: '+value);
  if(path.isAbsolute(value)&&hasTraversal(value))throw Error('Unsupported relative traversal in media reference: '+value);
  if(resolvedPaths.has(value)){holder[key]=resolvedPaths.get(value);continue;}
  let resolved=path.resolve(dataRoot,value);
  try{resolved=await realpath(resolved);}
  catch(error){
   if(!['ENOENT','ENOTDIR'].includes(error.code)||!path.isAbsolute(value)||inside(dataRoot,resolved))throw error;
  }
  const relative=path.relative(dataRoot,resolved).replaceAll('\\','/');
  // Only media/ and staging/ are managed. An absolute user source elsewhere
  // stays a reference even when the user saved it next to settings.json.
  if(!inside(dataRoot,resolved)||!/^(media|staging)\//i.test(relative)){
   if(!path.isAbsolute(value))throw Error('Invalid relative media reference.');
   resolvedPaths.set(value,value);continue;
  }
  if(!owned(relative))throw Error('Unsupported owned asset reference: '+relative);
  files.set(relative,resolved);resolvedPaths.set(value,relative);holder[key]=relative;
 }
 await emptyDestination(destination);const records=[];
 for(const [relative,source]of files){const info=await stat(source),sha256=await hashMedia(source),target=path.join(destination,relative);await copyExclusive(source,target);const after=await stat(source);if(after.size!==info.size||after.mtimeMs!==info.mtimeMs||after.ctimeMs!==info.ctimeMs||(await stat(target)).size!==info.size||await hashMedia(target)!==sha256)throw Error('Asset changed during backup: '+relative);records.push({path:relative,bytes:info.size,sha256});}
 if(hash((await configAt(dataRoot)).bytes)!==hash(original.bytes))throw Error('Settings changed during backup; this partial snapshot is not accepted. Retry into a new directory.');
 const bytes=Buffer.from(JSON.stringify(settings,null,2)+'\n');await writeFile(path.join(destination,'settings.json'),bytes,{flag:'wx'});records.push({path:'settings.json',bytes:bytes.length,sha256:hash(bytes)});
 await writeFile(path.join(destination,'backup-manifest.json'),JSON.stringify({format:'codex-wallpaper-backup',version:1,createdAt:new Date().toISOString(),externalProjects:'references-only',externalMedia:'references-only',files:records},null,2),{flag:'wx'});
 return {backup:destination,files:records.length,externalProjects:'references-only',externalMedia:'references-only'};
}
async function restore(snapshot,destination){
 snapshot=await realpath(absolute(snapshot));destination=absolute(destination);if(destination===snapshot||inside(snapshot,destination))throw Error('Restore must use a separate empty directory.');
 const manifest=JSON.parse(await readFile(path.join(snapshot,'backup-manifest.json'),'utf8'));if(manifest.format!=='codex-wallpaper-backup'||manifest.version!==1||!Array.isArray(manifest.files))throw Error('Unsupported backup.');
 const {settings,bytes}=await configAt(snapshot);
 if(manifest.files.length>backupFileLimit(settings))throw Error('Invalid backup file count.');
 const seen=new Set(),verified=[];
 for(const row of manifest.files){if(typeof row.path!=='string'||(row.path!=='settings.json'&&!owned(row.path))||seen.has(row.path))throw Error('Invalid or duplicate backup path.');seen.add(row.path);const source=await canonicalFile(snapshot,row.path);if((await stat(source)).size!==row.bytes||await hashMedia(source)!==row.sha256)throw Error('Backup checksum mismatch: '+row.path);if(row.path==='settings.json'&&hash(bytes)!==row.sha256)throw Error('Settings changed during restore.');verified.push({path:row.path,source,sha256:row.sha256});}
 if(!seen.has('settings.json'))throw Error('Backup has no settings.');
 for(const entry of settings.library)for(const holder of referenceHolders(entry))for(const key of mediaReferenceFields){const value=holder[key];if(!value)continue;if(isUnc(value))throw Error('Unsupported network media reference: '+value);if(path.isAbsolute(value)&&hasTraversal(value))throw Error('Unsupported relative traversal in media reference: '+value);if(!path.isAbsolute(value)&&!seen.has(value.replaceAll('\\','/')))throw Error('Backup omits referenced asset: '+value);}
 await emptyDestination(destination);for(const row of verified.filter(f=>f.path!=='settings.json')){const target=path.join(destination,row.path);await copyExclusive(row.source,target);if(await hashMedia(target)!==row.sha256)throw Error('Asset changed during restore: '+row.path);}await writeFile(path.join(destination,'settings.json'),bytes,{flag:'wx'});
 return {restored:destination,files:verified.length,externalProjects:'references-only',externalMedia:'references-only',activation:'Set CODEX_WALLPAPER_DATA_DIR and rebuild the launcher; current session was not changed.'};
}
async function diagnose(dataRoot){
 dataRoot=await realpath(absolute(dataRoot));const {settings}=await configAt(dataRoot),missing=[];
 for(const entry of settings.library)for(const holder of referenceHolders(entry))for(const key of libraryReferenceFields)if(holder[key]){try{await stat(path.resolve(dataRoot,holder[key]));}catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')throw e;missing.push({id:entry.id,field:(holder===entry?'':'customDisplay.')+key,path:holder[key]});}}
 return {libraryCount:settings.library.length,selectedId:settings.selectedId,missing};
}
async function relocate(dataRoot,id,newRoot){
 dataRoot=await realpath(absolute(dataRoot));
 const release=await acquireDataLock(dataRoot,'host',0);
 try{
  // Also protect older hosts which predate the lifetime lock.
  try{
   const runtime=JSON.parse(await readFile(path.join(dataRoot,'runtime-status.json'),'utf8'));
   if(runtime.phase!=='stopped'){
    let alive=false;
    if(Number.isSafeInteger(runtime.pid)&&runtime.pid>0){
     try{process.kill(runtime.pid,0);alive=true;}catch(error){if(error.code!=='ESRCH')throw error;}
    }
    if(alive||Date.now()-Date.parse(runtime.updatedAt)<30000)throw Error('Stop the wallpaper host before changing references; do not close Codex.');
   }
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const settings=validateLibrary(await readSettings(dataRoot));
  const entry=settings.library.find(e=>e.id===id);
  if(!entry||!['realtime','webwallgl'].includes(entry.mode))throw Error('Select a saved native/WebGL project entry.');
  const project=await describeProject(absolute(newRoot));
  if(!['scene','web'].includes(project.type)||(entry.mode==='webwallgl'&&project.type!=='scene'))throw Error('Project type does not match this renderer.');
  Object.assign(entry,{projectRoot:project.root,sourceKey:project.sourceKey,workshopId:project.workshopId});
  const saved=await settingsStore(dataRoot,settings).commit(settings,{backup:true});
  return {relocated:id,previousSettings:saved};
 }finally{await release();}
}
try{const [command,source,destination,newRoot]=process.argv.slice(2);let result;if(command==='backup')result=await backup(source,destination);else if(command==='restore')result=await restore(source,destination);else if(command==='diagnose')result=await diagnose(source);else if(command==='relocate')result=await relocate(source,destination,newRoot);else throw Error('Usage: library-maintenance.mjs backup <data-dir> <new-backup-dir> | restore <backup-dir> <empty-data-dir> | diagnose <data-dir> | relocate <offline-data-dir> <entry-id> <new-project-dir>');console.log(JSON.stringify(result,null,2));}catch(error){console.error(error.message);process.exitCode=1;}
