import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {setImmediate} from 'node:timers/promises';
import {isConversionCacheFile} from './conversion-cache.mjs';
import {isUncPath} from './media-file-source.mjs';
import {within,libraryReferenceFields,assertPhysicalPath} from './storage-paths.mjs';

// Only these data directories are in scope. Never walk a project, browser
// profile or path supplied by a library record. The order also breaks ties
// when one file has several names in different categories.
const directories=['media','staging','versions','updates','capture-cache','engines'];
const ids=['media','conversion','versions','installers','capture','other'];
const totals=()=>({files:0,bytes:0,uniqueBytes:0,reclaimableBytes:0,candidateCount:0});
const statOptions={bigint:true};
const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n;

function classify(folder,name,depth){
 if(folder==='media'||folder==='versions')return folder;
 if(folder==='capture-cache')return 'capture';
 if(folder==='staging'&&depth===0&&isConversionCacheFile(name))return 'conversion';
 if(folder==='updates'&&/^CodexWallpaperBridge-\d+\.\d+\.\d+-Setup\.exe(?:\.part)?$/i.test(name))return 'installers';
 return 'other';
}

// Include custom display tiers and saved originals, even for hidden entries.
// Only cache names can become candidates, so retain no external path strings.
async function references(root,settings,realRoot){
 const names=new Set(),staging=path.join(root,'staging'),realStaging=realRoot?path.join(realRoot,'staging'):null;
 const insideRoot=file=>within(root,file)||(realRoot&&within(realRoot,file));
 const coversStaging=file=>within(file,staging)||(realStaging&&within(file,realStaging));
 const library=settings?.library;
 if(!Array.isArray(library)||library.length>3000)throw Error('Invalid library');
 const length=library.length;
 let externalCount=0,protectedDirectory=false;
 for(let i=0;i<length;i++){
  if(i&&i%64===0)await setImmediate();
  const entry=library[i];
  let external=false;
  for(const holder of [entry,entry.customDisplay]){
   if(!holder)continue;
   for(const key of libraryReferenceFields){
    const value=holder[key];
    if(!value)continue;
    if(typeof value!=='string')throw Error('Invalid reference');
    // A directory alias may point back to staging. Conservatively protect a
    // matching cache name without resolving or opening external references.
    const name=path.basename(value).toLowerCase();
    if(isConversionCacheFile(name))names.add(name);
    if(isUncPath(value)){external=true;continue;}
    const file=path.resolve(root,value);
    if(!insideRoot(file))external=true;
    if(key==='projectRoot'&&coversStaging(file))protectedDirectory=true;
   }
  }
  if(external)externalCount++;
 }
 if(settings.library!==library||library.length!==length)throw Error('Changed library');
 return {externalCount,protects:name=>protectedDirectory||names.has(name)};
}

async function checkDirectory(directory){
 const {info,realPath}=await assertPhysicalPath(directory,statOptions);
 if(!info.isDirectory()||!info.ino)throw Error('Unsafe directory');
 return Object.assign(info,{realPath});
}

// Read-only open detects exclusive sharing violations on Windows. Compare
// the opened object and current name to the original enumeration snapshot.
async function checkCandidate(file,before){
 const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  for(const info of [await handle.stat(statOptions),await fs.lstat(file,statOptions)]){
   if(!info.isFile()||!sameFile(info,before)||info.nlink!==1n||info.size!==before.size||
      info.mtimeNs!==before.mtimeNs||info.ctimeNs!==before.ctimeNs)throw Error('Changed cache');
  }
 }finally{await handle.close();}
}

export async function inspectStorage(root,settings){
 const rows=Object.fromEntries(ids.map(id=>[id,{id,...totals()}]));
 const report={...totals(),versionCount:0,externalCount:0,incomplete:false,skipped:0,categories:Object.values(rows)};
 const skip=()=>{report.incomplete=true;report.skipped++;};
 const shared=new Map(),candidates=[];
 let entries=0,staging;
 function count(folder,name,depth,info){
  const row=rows[classify(folder,name,depth)],bytes=Number(info.size);
  if(!Number.isSafeInteger(report.bytes+bytes)||bytes<0)return skip();
  row.files++;row.bytes+=bytes;report.files++;report.bytes+=bytes;
  if(!info.ino||info.nlink<1n)return skip();
  if(info.nlink>1n){
   const key=info.dev+':'+info.ino,first=shared.get(key);
   if(first){
    if(first.bytes!==bytes)return skip();
    if(ids.indexOf(row.id)<ids.indexOf(first.row.id)){
     first.row.uniqueBytes-=bytes;row.uniqueBytes+=bytes;first.row=row;
    }
    return;
   }
   if(shared.size>=65536)return skip();
   shared.set(key,{row,bytes});
  }else if(row.id==='conversion'&&bytes>0&&bytes<=256*1024*1024){
   if(candidates.length<128)candidates.push({name,info});
   else skip();
  }
  row.uniqueBytes+=bytes;report.uniqueBytes+=bytes;
 }

 // Bound open handles by depth and asynchronous stats by batch size. Retain
 // identities only for multiply linked files, never an entire directory tree.
 async function walk(folder,directory,depth){
  if(depth>48)return skip();
  let before;
  try{before=await checkDirectory(directory);}
  catch(error){if(depth!==0||error.code!=='ENOENT')skip();return;}
  if(folder==='versions'&&depth===1)report.versionCount++;
  if(folder==='staging'&&depth===0)staging=before;
  let batch=[];
  async function flush(){
   await Promise.all(batch.map(async name=>{
    try{
     const info=await fs.lstat(path.join(directory,name),statOptions);
     if(info.isFile())count(folder,name,depth,info);
     else skip();
    }catch{skip();}
   }));
   batch=[];
  }
  try{
   for await(const entry of await fs.opendir(directory)){
    if(++entries>250000){skip();return;}
    if(entry.isDirectory())await walk(folder,path.join(directory,entry.name),depth+1);
    else if(entry.isFile())batch.push(entry.name);
    else skip();
    if(batch.length===8)await flush();
   }
   await flush();
   const after=await checkDirectory(directory);
   if(!sameFile(before,after)||before.mtimeNs!==after.mtimeNs)skip();
  }catch{skip();}
 }

 try{
  if(!path.isAbsolute(root)||isUncPath(root)||path.resolve(root)===path.parse(root).root)throw Error('Invalid data directory');
  root=path.resolve(root);
  const base=await checkDirectory(root),initial=await references(root,settings,base.realPath);
  report.externalCount=initial.externalCount;
  for(const folder of directories)await walk(folder,path.join(root,folder),0);
  if(report.incomplete||!candidates.length)return report;

  const directory=path.join(root,'staging');
  if(!sameFile(staging,await checkDirectory(directory)))throw Error('Changed staging');
  for(const {name,info} of candidates){
   if(initial.protects(name))continue;
   try{await checkCandidate(path.join(directory,name),info);}catch{skip();}
  }
  if(report.incomplete)return report;
  if(!sameFile(base,await checkDirectory(root))||!sameFile(staging,await checkDirectory(directory)))throw Error('Changed root');
  const current=await references(root,settings,base.realPath);
  for(const {name,info} of candidates){
   if(initial.protects(name)||current.protects(name))continue;
   report.candidateCount++;report.reclaimableBytes+=Number(info.size);
  }
  rows.conversion.candidateCount=report.candidateCount;
  rows.conversion.reclaimableBytes=report.reclaimableBytes;
 }catch{skip();}
 return report;
}
