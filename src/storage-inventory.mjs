import fs from 'node:fs/promises';
import path from 'node:path';
import {libraryReferences,isConversionCacheFile} from './library-references.mjs';
import {checkDirectory,checkCandidate,sameFile} from './managed-files.mjs';
import {isUncPath} from './media-file-source.mjs';

// Only these data directories are in scope. Never walk a project, browser
// profile or path supplied by a library record. The order also breaks ties
// when one file has several names in different categories.
const directories=['media','staging','versions','updates','capture-cache','engines'];
const ids=['media','conversion','versions','installers','capture','other'];
const totals=()=>({files:0,bytes:0,uniqueBytes:0,reclaimableBytes:0,candidateCount:0});
const statOptions={bigint:true};

function classify(folder,name,depth){
 if(folder==='media'||folder==='versions')return folder;
 if(folder==='capture-cache')return 'capture';
 if(folder==='staging'&&depth===0&&isConversionCacheFile(name))return 'conversion';
 if(folder==='updates'&&/^CodexWallpaperBridge-\d+\.\d+\.\d+-Setup\.exe(?:\.part)?$/i.test(name))return 'installers';
 return 'other';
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
  const base=await checkDirectory(root),initial=await libraryReferences(root,settings,base.realPath);
  report.externalCount=initial.externalCount;
  for(const folder of directories)await walk(folder,path.join(root,folder),0);
  if(report.incomplete||!candidates.length)return report;

  const directory=path.join(root,'staging');
  if(!sameFile(staging,await checkDirectory(directory)))throw Error('Changed staging');
  for(const {name,info} of candidates){
   if(initial.protects('staging',name))continue;
   try{await checkCandidate(path.join(directory,name),info);}catch{skip();}
  }
  if(report.incomplete)return report;
  if(!sameFile(base,await checkDirectory(root))||!sameFile(staging,await checkDirectory(directory)))throw Error('Changed root');
  const current=await libraryReferences(root,settings,base.realPath);
  for(const {name,info} of candidates){
   if(initial.protects('staging',name)||current.protects('staging',name))continue;
   report.candidateCount++;report.reclaimableBytes+=Number(info.size);
  }
  rows.conversion.candidateCount=report.candidateCount;
  rows.conversion.reclaimableBytes=report.reclaimableBytes;
 }catch{skip();}
 return report;
}
