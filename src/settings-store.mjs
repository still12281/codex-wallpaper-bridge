import {createHash,randomUUID} from 'node:crypto';
import {lstat,open,readFile,unlink,writeFile} from 'node:fs/promises';
import {renameSync} from 'node:fs';
import path from 'node:path';
import {withDataLock} from './data-lock.mjs';
import {validateLibrary} from './library-references.mjs';

const stores=new WeakMap();
const digest=bytes=>bytes===null?null:createHash('sha256').update(bytes).digest('hex');
const conflict=()=>Object.assign(Error('配置已由其他进程修改，已停止保存。请重新加载配置后再试。'),{code:'CWB_CONFIG_CONFLICT'});
function freeze(value){
 if(value&&typeof value==='object'){
  for(const child of Object.values(value))freeze(child);
  Object.freeze(value);
 }
 return value;
}
async function readBytes(file){
 try{
  const info=await lstat(file);
  if(!info.isFile()||info.isSymbolicLink())throw Object.assign(Error('Invalid settings file'),{code:'CWB_INVALID_SETTINGS_FILE'});
  return await readFile(file);
 }catch(error){if(error.code==='ENOENT')return null;throw error;}
}

// Exclusive creation never truncates a hard link, a symlink or a temporary
// file left by a different writer. Leave interrupted writes for inspection.
async function stage(file,bytes){
 let temporary=path.join(path.dirname(file),'settings.next.json'),handle;
 try{handle=await open(temporary,'wx');}
 catch(error){
  if(error.code!=='EEXIST'||!(await lstat(temporary)).isFile())throw error;
  temporary=file+'.next-'+randomUUID();
  handle=await open(temporary,'wx');
 }
 try{await handle.writeFile(bytes);await handle.sync();}
 finally{await handle.close();}
 return temporary;
}

function bind(root,working,original){
 const file=path.resolve(root,'settings.json');
 let version=0,expected=original===undefined?undefined:digest(original);
 let snapshot=freeze(structuredClone(working));

 async function commit(next,{guard,backup=false,baseVersion=version}={}){
  const bytes=Buffer.from(JSON.stringify(validateLibrary(next),null,2));
  const published=freeze(JSON.parse(bytes));
  const newDigest=digest(bytes);
  return withDataLock(root,async()=>{
   guard?.();
   if(version!==baseVersion)throw conflict();
   const current=await readBytes(file);
   // Legacy callers can supply an unbound initial settings object. It may
   // create a new file, but cannot adopt an unrelated existing revision.
   if(expected===undefined){
    if(current!==null&&JSON.stringify(JSON.parse(current))!==JSON.stringify(snapshot))throw conflict();
    expected=digest(current);
   }
   if(digest(current)!==expected)throw conflict();
   let saved;
   if(backup){
    if(current===null)throw conflict();
    saved=file+'.before-relocate-'+randomUUID();
    await writeFile(saved,current,{flag:'wx',flush:true});
   }
   const temporary=await stage(file,bytes);
   try{
    if(digest(await readBytes(file))!==expected)throw conflict();
    // No event-loop turn between the final intent check and replacement.
    guard?.();
    renameSync(temporary,file);
   }catch(error){
    await unlink(temporary).catch(()=>{});
    throw error;
   }
   snapshot=published;expected=newDigest;version++;
   return saved;
  });
 }
 const store={file,commit,get version(){return version;},get snapshot(){return snapshot;}};
 stores.set(working,store);
 return store;
}

export function settingsStore(root,settings){
 const store=stores.get(settings);
 if(!store)return bind(root,settings);
 if(path.relative(store.file,path.resolve(root,'settings.json')))throw conflict();
 return store;
}
export function saveConfig(root,settings,guard){
 return settingsStore(root,settings).commit(settings,{guard});
}
export async function readSettings(root,defaults){
 const bytes=await readBytes(path.resolve(root,'settings.json'));
 if(bytes===null&&!defaults)throw Error('Missing settings.json');
 const working=bytes===null?defaults():JSON.parse(bytes);
 const store=bind(root,working,bytes);
 if(bytes===null)await store.commit(working);
 return working;
}
