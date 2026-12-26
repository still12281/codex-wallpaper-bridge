import {mkdir,stat,lstat,readdir,link,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {isConversionCacheFile} from './library-references.mjs';
import {checkDirectory,removeUnreferenced} from './managed-files.mjs';

export {isConversionCacheFile};
const access=new Map(),maxBytes=256*1024*1024;
const target=(root,key,ext)=>{
 if(!/^[a-f0-9]{64}$/.test(key)||!/^\.(mp4|png|jpg|webp)$/.test(ext))throw Error('转换缓存标识无效');
 return path.join(root,'staging','conversion-'+key+ext);
};
function touch(file){
 access.delete(file);access.set(file,Date.now());
 while(access.size>32)access.delete(access.keys().next().value);
}
export async function cachedConversion(root,key,ext){
 const file=target(root,key,ext);
 try{
  await checkDirectory(path.dirname(file));
  const info=await lstat(file);
  if(!info.isFile()||!info.size)return null;
  touch(file);return file;
 }catch{return null;}
}

async function prune(root,settings,all){
 const directory=path.join(root,'staging'),files=[];
 try{await checkDirectory(directory);}
 catch(error){if(error.code==='ENOENT')return 0;throw error;}
 for(const item of await readdir(directory,{withFileTypes:true})){
  if(!isConversionCacheFile(item.name))continue;
  const file=path.join(directory,item.name),info=await lstat(file,{bigint:true});
  if(!item.isFile()||!info.isFile()||!info.ino)throw Error('无法确认转换缓存身份，已保留文件');
  files.push({name:item.name,info,last:access.get(file)||Number(info.mtimeMs)});
 }
 files.sort((a,b)=>b.last-a.last);
 let bytes=0;
 const candidates=all?files:files.filter(({info},i)=>{
  bytes+=Number(info.size);
  return i>=16||bytes>maxBytes;
 });
 const removed=await removeUnreferenced(root,settings,'staging',candidates);
 for(const name of removed)access.delete(path.join(directory,name));
 return removed.length;
}
export async function rememberConversion(root,key,file,settings){
 if(!key||process.env.CODEX_WALLPAPER_AUTO_PRUNE==='0')return;
 const destination=target(root,key,path.extname(file)),directory=path.dirname(destination);
 await mkdir(directory,{recursive:true});
 if((await stat(path.join(root,file))).size>maxBytes)return;
 await checkDirectory(directory);
 touch(destination);
 try{await link(path.join(root,file),destination);}
 catch(error){
  if(error.code!=='EEXIST')await copyFile(path.join(root,file),destination,constants.COPYFILE_EXCL).catch(e=>{if(e.code!=='EEXIST')throw e;});
 }
 await prune(root,settings,false);
}
export const clearConversionCache=(root,settings)=>prune(root,settings,true);
