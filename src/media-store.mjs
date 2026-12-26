import {lstat,rename} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {rememberConversion} from './conversion-cache.mjs';
import {removeUnreferenced} from './managed-files.mjs';

export async function removeManagedFiles(root,settings,files){
 const groups={media:[],staging:[]};
 for(const file of new Set(files)){
  if(typeof file!=='string'||path.isAbsolute(file)||!/^(media|staging)[\\/][^\\/:]+\.(mp4|webm|webp|png|jpg|jpeg|gif)$/i.test(file))continue;
  const [folder,name]=file.split(/[\\/]/);
  try{
   const info=await lstat(path.join(root,file),{bigint:true});
   if(info.isFile())groups[folder.toLowerCase()].push({name,info});
  }catch(error){if(error.code!=='ENOENT')throw error;}
 }
 let removed=0;
 for(const [folder,candidates] of Object.entries(groups))removed+=(await removeUnreferenced(root,settings,folder,candidates)).length;
 return removed;
}
export async function removeManagedFile(root,settings,file){
 return (await removeManagedFiles(root,settings,[file]))>0;
}

// Promote to a fresh name first. The caller owns the configuration and
// presentation transaction. A failed adoption releases only our new output.
export async function adoptConverted(root,settings,converted,previous,adopt){
 const {destination,cacheKey,direct,...media}=converted;
 try{
  if(destination&&!direct){
   const final='media/wallpaper-'+randomUUID()+path.extname(destination);
   await rename(path.join(root,media.file),path.join(root,final));
   media.file=final;
  }
  await adopt(media);
 }catch(error){
  if(!direct)await removeManagedFile(root,settings,media.file).catch(()=>{});
  throw error;
 }
 // Saving is the commit point. A cleanup failure cannot roll back persisted state.
 if(!direct)await rememberConversion(root,cacheKey,media.file,settings).catch(()=>{});
 if(previous?.file&&previous.file!==media.file)await removeManagedFile(root,settings,previous.file).catch(()=>{});
}

export function commitConverted(root,settings,entry,converted,previous,apply,save){
 return adoptConverted(root,settings,converted,previous,async media=>{
  try{Object.assign(entry,media);await apply();await save(root,settings);}
  catch(error){
   for(const key of Object.keys(entry))delete entry[key];
   Object.assign(entry,previous);
   await apply().catch(()=>{});
   throw error;
  }
 });
}
