import {libraryPreview} from './library-preview.mjs';
import {withManagedRead} from './managed-files.mjs';

// Only fields consumed by libraryPreview affect a result. A selection or
// preference change can commit while an unrelated thumbnail is decoding.
const identity=e=>e&&JSON.stringify([e.id,e.file,e.sourcePath,e.projectRoot,e.mode,e.engine,e.mime,e.name]);
const stale=()=>Object.assign(Error('壁纸记录已更新，请重试'),{code:'CWB_STALE_PREVIEW'});

export function createPreviewReader(root,store,{read=libraryPreview,limit=2}={}){
 const queue=[],owners=new WeakMap();
 let active=0;
 const stats={completed:0,cancelled:0,failed:0};
 function pump(){
  while(active<limit&&queue.length){
   const job=queue.shift();
   active++;
   job.start().finally(()=>{active--;pump();});
  }
 }
 function dispose(owner){
  const requests=owners.get(owner);
  if(!requests)return;
  owners.delete(owner);
  for(const job of requests.values())job.cancel();
 }
 function request(owner,{id,selectedId},send){
  if(!Number.isSafeInteger(id))return;
  const {token,loaderId}=owner;
  let requests=owners.get(owner);
  if(!requests){requests=new Map();owners.set(owner,requests);}
  requests.get(id)?.cancel();
  if(requests.size>=8||queue.length>=32)return send({ok:false,error:'预览请求过多，请稍后重试。'});
  const entry=store.snapshot.library.find(e=>e.id===selectedId);
  if(!entry)return send({ok:false,error:'壁纸不存在'});
  const signature=identity(entry),queued=performance.now(),controller=new AbortController();
  const current=()=>requests.get(id)===job&&owner.loaderId===loaderId&&owner.token===token&&owner.ws.readyState===1;
  const job={
   cancel(){
    requests.delete(id);
    const index=queue.indexOf(job);
    if(index>=0)queue.splice(index,1);
    controller.abort();stats.cancelled++;
   },
   async start(){
    const timing={queueMs:performance.now()-queued,readMs:0,decodeMs:0};
    try{
     if(!current())return;
     const snapshot=store.snapshot,item=snapshot.library.find(e=>e.id===selectedId);
     if(identity(item)!==signature)throw stale();
     const start=performance.now();
     const result=await withManagedRead(root,item,()=>read(root,item,{settings:snapshot,signal:controller.signal,timing}));
     timing.readMs=Math.max(0,performance.now()-start-timing.decodeMs);
     if(!current())return;
     if(snapshot!==store.snapshot&&identity(store.snapshot.library.find(e=>e.id===selectedId))!==signature)throw stale();
     stats.last=timing;stats.completed++;
     await send({ok:true,...result});
    }catch(error){
     if(current()){stats.failed++;await send({ok:false,error:error.message,code:error.code});}
    }finally{if(requests.get(id)===job)requests.delete(id);}
   }
  };
  requests.set(id,job);queue.push(job);pump();
 }
 return {request,dispose,stats};
}
