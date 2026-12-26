import {libraryGroups} from './library-model.mjs';
import {normalizedCollections} from './library-collections.mjs';
import {resolveAuthorizedMedia} from './media-file-source.mjs';
import {effectiveEntry} from './display-tiers.mjs';

export const isMedia=entry=>!!entry?.file&&!['realtime','webwallgl'].includes(entry.mode)&&entry.needsRunConfirmation!==true;
const terminal=new Set(['CWB_SELECTION_SUPERSEDED','CWB_SELECTION_SAVE_FAILED','CWB_SELECTION_RESTORE_FAILED',
 'CWB_NO_VISIBLE_TARGET','CWB_CONFIG_CONFLICT','IMPORT_CANCELLED']);
export const selectionStopped=error=>terminal.has(error.code);
const failure=(code,message,cause)=>Object.assign(Error(message,{cause}),{code});

function replace(target,source){
 for(const key of Object.keys(target))if(!Object.hasOwn(source,key))delete target[key];
 Object.assign(target,source);
}

// During presentation the legacy renderer reads the working object. Readers
// outside that boundary use the frozen committed snapshot. Keep original entry
// identities for existing renderer callbacks on rollback.
function checkpoint(settings){
 const before=structuredClone(settings),entries=settings.library.slice();
 return ()=>{
  for(let i=0;i<entries.length;i++)replace(entries[i],before.library[i]);
  replace(settings,{...before,library:entries});
 };
}

function rememberSelection(settings,entry,manual){
 const fallback=settings.realtimeFallbackId;
 if(isMedia(entry))settings.realtimeFallbackId=entry.id;
 else if(!entry)delete settings.realtimeFallbackId;
 let changed=fallback!==settings.realtimeFallbackId;
 if(!manual||!entry)return changed;
 const groups=libraryGroups(settings.library,entry.id);
 const group=groups.find(group=>group.id===entry.id);
 if(!group)return changed;
 const collections=normalizedCollections(settings,new Set(),groups);
 if(collections.recent[0]!==group.logicalId){
  collections.recent=[group.logicalId,...collections.recent.filter(id=>id!==group.logicalId)];
  settings.collections=collections;
  changed=true;
 }
 for(const variant of group.entries){
  if(variant!==entry&&variant.preferredRenderer===true){delete variant.preferredRenderer;changed=true;}
 }
 if(entry.preferredRenderer!==true){entry.preferredRenderer=true;changed=true;}
 return changed;
}

export function fallbackCandidates(settings){
 const hidden=new Set(settings.hiddenWallpaperIds||[]);
 const candidates=libraryGroups(settings.library,settings.selectedId)
  .filter(group=>!group.entries.some(e=>[e.id,e.sourceKey,e.workshopId].some(key=>hidden.has(key))))
  .flatMap(group=>group.entries.filter(isMedia));
 const preferred=candidates.findIndex(e=>e.id===settings.realtimeFallbackId);
 if(preferred>0)candidates.unshift(...candidates.splice(preferred,1));
 return candidates;
}

export function createSelectionCoordinator({root,settings,store,apply,assertCurrent}){
 async function run(work){
  assertCurrent();
  const restore=checkpoint(settings),baseVersion=store.version;
  let attempted=false,committed=false;
  async function save(){
   try{
    await store.commit(settings,{baseVersion,guard:assertCurrent});
    committed=true;
   }catch(error){
    if(selectionStopped(error)||!attempted)throw error;
    throw failure('CWB_SELECTION_SAVE_FAILED','壁纸设置保存失败：'+error.message,error);
   }
  }
  async function select(entry,{manual=true,recovering=false,alreadyShowing=false,authorize=false}={}){
   assertCurrent();
   settings.selectedId=entry?.id??null;
   if(!alreadyShowing){
    attempted=true;
    await apply({recovering});
    assertCurrent();
   }
   if(authorize)delete entry.needsRunConfirmation;
   const changed=rememberSelection(settings,entry,manual);
   if(!alreadyShowing||changed)await save();
  }
  async function fallback(){
   const candidates=fallbackCandidates(settings);
   const skipped=[];
   for(const entry of candidates){
    assertCurrent();
    try{
     await resolveAuthorizedMedia(root,settings,effectiveEntry(entry).file);
     // A failed renderer may have sampled a palette before reporting
     // failure. Do not carry that metadata to the next fallback.
     const undo=checkpoint(settings);
     try{await select(entry,{manual:false,recovering:true});}
     catch(error){undo();throw error;}
     return {selectedId:entry.id,skipped,message:'已恢复可用的图片或视频背景。'};
    }catch(error){
     if(selectionStopped(error))throw error;
     skipped.push({id:entry.id,error:error.message});
    }
   }
   await select(null,{manual:false,recovering:true});
   return {selectedId:null,skipped,message:'没有可用的图片或视频，已恢复原生背景。'};
  }
  try{return await work({select,save,fallback});}
  catch(error){
   if(committed)throw error;
   restore();
   if(attempted&&error.code!=='CWB_SELECTION_SUPERSEDED'){
    try{await apply({rollback:true});}
    catch(reason){
     if(reason.code==='CWB_SELECTION_SUPERSEDED')throw failure(reason.code,error.message+'；恢复已由新选择接管：'+reason.message,error);
     throw failure('CWB_SELECTION_RESTORE_FAILED',error.message+'；旧背景恢复未确认：'+reason.message,error);
    }finally{restore();}
   }
   throw error;
  }
 }
 return {run,recover:()=>run(tx=>tx.fallback())};
}
