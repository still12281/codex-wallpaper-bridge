import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {stat} from 'node:fs/promises';

// An exclusive OS endpoint, never a timestamp or a PID file. A process crash
// releases it. Directory identity also covers drive aliases and 8.3 spelling.
export async function acquireDataLock(root,scope='write',waitMs=2000){
 const info=await stat(root,{bigint:true});
 if(!info.isDirectory()||!info.ino)throw Error('无法确认数据目录身份');
 const name='cwb-'+scope+'-'+info.dev+'-'+info.ino;
 const address=process.platform==='win32'?'\\\\.\\pipe\\'+name:'\0'+name;
 const deadline=performance.now()+waitMs;
 for(;;){
  const server=createServer(socket=>socket.destroy());
  try{
   await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen({path:address,exclusive:true},resolve);
   });
   server.unref();
   return ()=>new Promise(resolve=>server.close(resolve));
  }catch(error){
   if(error.code!=='EADDRINUSE')throw error;
   if(performance.now()>=deadline)throw Object.assign(Error('数据目录正在使用，请稍后重试。'),{code:'CWB_DATA_BUSY'});
   await delay(25);
  }
 }
}

export async function withDataLock(root,work){
 const release=await acquireDataLock(root);
 try{return await work();}
 finally{await release();}
}
