import path from 'node:path';
import {setImmediate} from 'node:timers/promises';
import {isUncPath} from './media-file-source.mjs';
import {within,libraryReferenceFields,mediaReferenceFields} from './storage-paths.mjs';

export const isConversionCacheFile=name=>/^conversion-[a-f0-9]{64}\.(mp4|png|jpg|webp)$/.test(name);

// There is no item quota on persisted libraries. Search and per-request
// limits are separate. Backup v1 stores at most one file per media field.
export function validateLibrary(settings){
 if(!Array.isArray(settings?.library))throw Error('Invalid wallpaper library.');
 for(const entry of settings.library){
  if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Invalid wallpaper entry.');
  for(const holder of referenceHolders(entry)){
   if(typeof holder!=='object'||Array.isArray(holder))throw Error('Invalid display variant.');
   for(const key of libraryReferenceFields){
    const value=holder[key];
    if(value!=null&&(typeof value!=='string'||value.includes('\0')))throw Error('Invalid media reference.');
   }
  }
 }
 return settings;
}
export function referenceHolders(entry){
 return entry.customDisplay==null?[entry]:[entry,entry.customDisplay];
}
export const backupFileLimit=settings=>1+settings.library.length*2*mediaReferenceFields.length;

// Never enumerate a project or open an external file for a storage estimate.
// Match basenames conservatively across aliases. A project may own an entire
// managed subtree. An unresolved DOS short filename cannot exclude any file.
export async function libraryReferences(root,settings,realRoot=root){
 const {library}=validateLibrary(settings),length=library.length;
 const names=new Set(),projects=new Set();
 let unknown=false,externalCount=0;
 for(let i=0;i<length;i++){
  if(i&&i%64===0)await setImmediate();
  let external=false;
  for(const holder of referenceHolders(library[i])){
   for(const field of libraryReferenceFields){
    const value=holder[field];
    if(!value)continue;
    const name=path.basename(value).toLowerCase().replace(/[. ]+$/,'');
    names.add(name);
    if(/~[0-9]+(?:\.|$)/.test(name))unknown=true;
    if(isUncPath(value)){external=true;continue;}
    const file=path.resolve(root,value);
    if(!within(root,file)&&!within(realRoot,file))external=true;
    if(field==='projectRoot')projects.add(file);
   }
  }
  if(external)externalCount++;
 }
 if(settings.library!==library||library.length!==length)throw Error('Changed library');
 const covered=new Set();
 for(const folder of ['media','staging']){
  for(const project of projects){
   if(within(project,path.join(root,folder))||within(project,path.join(realRoot,folder)))covered.add(folder);
  }
 }
 return {externalCount,projects,protects:(folder,name)=>unknown||covered.has(folder)||names.has(name.toLowerCase())};
}
