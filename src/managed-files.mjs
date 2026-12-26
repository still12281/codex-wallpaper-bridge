import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {withDataLock} from './data-lock.mjs';
import {libraryReferences} from './library-references.mjs';
import {assertPhysicalPath,within} from './storage-paths.mjs';

const statOptions={bigint:true};
export const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n;
export async function checkDirectory(directory){
 const {info,realPath}=await assertPhysicalPath(directory,statOptions);
 if(!info.isDirectory()||!info.ino)throw Error('Unsafe directory');
 return Object.assign(info,{realPath});
}
function unchanged(info,before){
 return info.isFile()&&sameFile(info,before)&&info.nlink===before.nlink&&info.nlink>0n&&
  info.size===before.size&&info.mtimeNs===before.mtimeNs&&info.ctimeNs===before.ctimeNs;
}
export async function checkCandidate(file,before){
 const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  if(!unchanged(await handle.stat(statOptions),before)||!unchanged(await fs.lstat(file,statOptions),before))
   throw Error('Changed managed file');
 }finally{await handle.close();}
}

// Register before the first await, while the caller still owns the committed
// entry. Cleanup waits outside the write lock and then revalidates the disk.
// A queued preview acquires its lease only after checking the latest snapshot.
const readers=new Set();
export async function withManagedRead(root,entry,read){
 let release;
 const lease={root,entry,done:new Promise(resolve=>{release=resolve;})};
 readers.add(lease);
 try{return await read();}
 finally{readers.delete(lease);release();}
}
async function waitForReaders(root,base,folder,files){
 for(const lease of [...readers]){
  if(lease.root!==root)continue;
  const view=await libraryReferences(root,{library:[lease.entry]},base.realPath);
  if(view.projects.size||files.some(file=>view.protects(folder,file.name)))await lease.done;
 }
}

async function diskSettings(root){
 try{return await fs.readFile(path.join(root,'settings.json'),'utf8');}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
}

// A hard link can safely lose an unused name but is never counted as freed
// space. Complete the scan before the first unlink. Fail closed on uncertainty.
export async function removeUnreferenced(root,settings,folder,candidates){
 if(!candidates.length)return [];
 if(!['media','staging'].includes(folder)||candidates.some(({name})=>!name||path.basename(name)!==name||/[:\\/]/.test(name)))throw Error('Invalid managed name');
 const directory=path.join(root,folder),base=await checkDirectory(root),parent=await checkDirectory(directory);
 const disk=await diskSettings(root),live=settings&&JSON.stringify(settings.library);
 if(disk===null&&!settings)throw Error('无法确认素材引用，未清理缓存');
 const views=await Promise.all([...(disk===null?[]:[JSON.parse(disk)]),...(settings?[settings]:[])].map(view=>libraryReferences(root,view,base.realPath)));
 for(const project of new Set(views.flatMap(view=>[...view.projects]))){
  try{if(within(await fs.realpath(project),parent.realPath))return [];}
  catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;}
 }
 const safe=candidates.filter(({name})=>!views.some(view=>view.protects(folder,name)));
 for(const {name,info} of safe)await checkCandidate(path.join(directory,name),info);
 if(!safe.length)return [];
 await waitForReaders(root,base,folder,safe);
 const removed=[];
 // Bound each write section. A changed library or a replacement directory
 // invalidates the rest of the plan, also between chunks of a large delete.
 for(let i=0;i<safe.length;i+=16){
  const complete=await withDataLock(root,async()=>{
   if(disk!==await diskSettings(root)||!sameFile(base,await checkDirectory(root)))return false;
   if(settings&&live!==JSON.stringify(settings.library))return false;
   for(const {name,info} of safe.slice(i,i+16)){
    const file=path.join(directory,name);
    if(!sameFile(parent,await checkDirectory(directory)))return false;
    if(!unchanged(await fs.lstat(file,statOptions),info))return false;
    await fs.unlink(file);
    removed.push(name);
   }
   return true;
  });
  if(!complete)break;
 }
 return removed;
}
