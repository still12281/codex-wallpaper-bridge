import {createReadStream,constants} from 'node:fs';
import {readFile,writeFile,mkdir,rename,rm,rmdir,copyFile,readdir,lstat} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const repo='still12281/codex-wallpaper-bridge',base='https://github.com/'+repo;
const latest='https://api.github.com/repos/'+repo+'/releases/latest';
const installedMessage='更新已安装。保存工作并正常退出 Codex，再从壁纸入口打开，新版本即生效。';
export const pendingInstallMessage='启动入口已切换，安装步骤尚未完成。若安装已中断，请在原数据目录重新运行安装向导。';
const stable=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const operationId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function newerVersion(candidate,current){
 if(!stable.test(candidate)||!stable.test(current))return false;
 const a=candidate.split('.').map(BigInt),b=current.split('.').map(BigInt);
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];return false;
}
export function releaseUpdate(release,current){
 const version=String(release.tag_name||'').replace(/^v/,'');
 if(release.draft||release.prerelease||!stable.test(version))throw Error('GitHub 未返回有效的正式版本。');
 const name='CodexWallpaperBridge-'+version+'-Setup.exe',url=base+'/releases/download/v'+version+'/'+name;
 const asset=release.assets?.find(a=>a.name===name),checksum=release.assets?.find(a=>a.name===name+'.sha256');
 if(!asset||asset.browser_download_url!==url||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>128*1024*1024||!checksum||checksum.browser_download_url!==url+'.sha256')throw Error('该版本缺少有效的安装包或校验文件。');
 const digest=asset.digest?.match(/^sha256:([a-f0-9]{64})$/i)?.[1]?.toLowerCase();
 return {version,name,url,size:asset.size,digest,checksumUrl:url+'.sha256',releaseUrl:base+'/releases/tag/v'+version,available:newerVersion(version,current)};
}
function allowed(url){const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname==='api.github.com'||u.hostname==='github.com'||u.hostname==='release-assets.githubusercontent.com'||u.hostname==='objects.githubusercontent.com');}
async function download(url,limit,{request=fetch,signal,onChunk}={}){
 for(let n=0;n<6;n++){
  if(!allowed(url))throw Error('更新下载地址不受信任。');
  const response=await request(url,{redirect:'manual',signal,headers:{'User-Agent':'CodexWallpaperBridge','Accept':url===latest?'application/vnd.github+json':'application/octet-stream'}});
  if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');await response.body?.cancel();if(!location)throw Error('下载重定向无效。');url=new URL(location,url).href;continue;}
  if(!response.ok)throw Error('GitHub 请求失败（HTTP '+response.status+'）。请稍后重试或检查网络。');
  if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw Error('更新文件超出大小限制。');}
  let length=0;const chunks=[];
  for await(const chunk of response.body){length+=chunk.length;if(length>limit)throw Error('更新文件超出大小限制。');if(onChunk)await onChunk(chunk);else chunks.push(chunk);}
  return onChunk?length:Buffer.concat(chunks);
 }
 throw Error('更新下载重定向次数过多。');
}
// Keep each attempt's installer and receipt together. Copy an older verified
// package into the new attempt so the process never depends on the old folder.
async function reuseInstaller(directory,selected,expected,temp){
 const entries=await readdir(path.dirname(directory),{withFileTypes:true});
 for(const entry of entries){
  if(!entry.isDirectory()||!operationId.test(entry.name)||entry.name===path.basename(directory))continue;
  const candidate=path.join(path.dirname(directory),entry.name,selected.name);
  const info=await lstat(candidate).catch(()=>null);
  if(!info?.isFile()||info.size!==selected.size)continue;
  try{await copyFile(candidate,temp,constants.COPYFILE_EXCL);}
  catch(error){if(error.code==='ENOENT')continue;throw error;}
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(temp))hash.update(chunk);
  if(hash.digest('hex')===expected)return true;
  await rm(temp);
 }
 return false;
}
const alive=pid=>{if(!Number.isSafeInteger(pid)||pid<1)return true;try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};
const busy=error=>['EPERM','EACCES','EBUSY'].includes(error.code);
const optional=async file=>{
 try{return await readFile(file,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;return null;}
};
const optionalRecord=async file=>{
 const raw=await optional(file);
 if(raw===null)return null;
 const record=JSON.parse(raw);
 if(!record||typeof record!=='object'||Array.isArray(record))throw new SyntaxError();
 return record;
};
// A crash can separate activation from the final Inno receipt. Reconcile the
// actual version with this operation before offering another installer.
export async function installedTransaction(root,id,version){
 const plan=await optionalRecord(path.join(root,'install-transaction.json'));
 if(!plan||plan.panelUpdateId!==id||['prepared','rolled-back','check-failed'].includes(plan.phase))return null;
 const matches=(a,b)=>typeof a==='string'&&path.isAbsolute(a)&&!path.relative(a,b);
 if(plan.schemaVersion!==1||!matches(plan.root,root)||!/^[a-f0-9]{64}$/.test(plan.manifest))throw new SyntaxError();
 const source=path.join(root,'versions','release-'+plan.manifest.slice(0,16));
 const script=path.join(source,'windows','Start-CodexWallpaper.ps1');
 const pointer=(await optional(path.join(root,'launch-script.txt')))?.trim();
 if(plan.phase==='activating'&&pointer!==plan.candidate)return null;
 if(!matches(pointer,script)||!matches(plan.candidate,script))throw new SyntaxError();
 if(!['integrated','complete'].includes(plan.phase))return 'pending';
 const request=await optionalRecord(path.join(root,'updates',id,'request.json'));
 const status=await optionalRecord(path.join(root,'install-status.json'));
 const manifest=await readFile(path.join(source,'release-manifest.json'));
 const metadata=await readFile(path.join(source,'package.json'));
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const actual=JSON.parse(metadata).version;
 if(!stable.test(actual)||(version&&actual!==version)||request?.id!==id||!matches(request.dataDirectory,root)||
    !matches(request.installer,path.join(root,'updates',id,'CodexWallpaperBridge-'+actual+'-Setup.exe'))||
    !status?.installed||!matches(status.source,source)||hash(manifest)!==plan.manifest||
    JSON.parse(manifest).files.find(f=>f.path==='package.json')?.sha256!==hash(metadata))throw new SyntaxError();
 const bootstrap=await readFile(script);
 if(JSON.parse(manifest).files.find(f=>f.path==='windows/Start-CodexWallpaper.ps1')?.sha256!==hash(bootstrap))throw new SyntaxError();
 return 'installed';
}
// Serialize pointer changes across hosts, including the compare/remove in forget.
// Publish a nonempty directory atomically. A crashed owner's unique marker is
// safe to unlink even if another host has already acquired the lock.
async function changeActive(folder,change){
 await mkdir(folder,{recursive:true});
 const lock=path.join(folder,'active.lock'),token=process.pid+'-'+randomUUID();
 let mine=lock+'-'+token;
 await mkdir(mine);
 try{
  await writeFile(path.join(mine,token),'');
  for(const wait of [0,15,35,75,150,250]){
   if(wait)await delay(wait);
   try{await rename(mine,lock);mine=lock;break;}
   catch(error){if(!busy(error)&&!['EEXIST','ENOTEMPTY'].includes(error.code))throw error;}
   const entries=await readdir(lock).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
   const owner=entries.length===1&&entries[0].match(/^(\d+)-([a-f0-9-]+)$/);
   if(entries.length){
    if(!owner||!operationId.test(owner[2])||alive(Number(owner[1])))continue;
    await rm(path.join(lock,entries[0]),{force:true});
   }
   await rmdir(lock).catch(()=>{}); // Only an empty lock can be removed.
  }
  if(mine!==lock)throw Error('更新记录正被占用，请稍后重试。');
  return await change();
 }finally{
  await rm(path.join(mine,token),{force:true});
  await rmdir(mine).catch(()=>{});
 }
}
async function readActive(file){
 for(const wait of [0,25,75]){
  if(wait)await delay(wait);
  try{
   const raw=await optional(file);
   if(raw===null)return null;
   let saved;
   try{saved=JSON.parse(raw);}catch(error){if(!(error instanceof SyntaxError))throw error;}
   if(typeof saved?.id==='string'&&operationId.test(saved.id)&&typeof saved.version==='string'&&stable.test(saved.version)&&Number.isFinite(saved.createdAt))return {saved};
   if(wait===75)return {invalid:true,saved};
  }catch(error){if(!busy(error)||wait===75)throw error;}
 }
}
export function createBridgeUpdater({root,currentVersion,request=fetch,launch,now=Date.now}){
 let release=null,checking=null,operation=null,lastCheck=0;
 let statusIO=Promise.resolve();
 let state={currentVersion,phase:'idle',available:false};
 const folder=path.join(root,'updates'),activeFile=path.join(folder,'active.json');
 let recordIssue=false,polling=null;
 const snapshot=()=>({...state});
 const readRelease=async()=>releaseUpdate(JSON.parse(await download(latest,1024*1024,{request,signal:AbortSignal.timeout(15000)})),currentVersion);
 const forget=id=>changeActive(folder,async()=>{
  const record=await readActive(activeFile);
  if(record&&!record.invalid&&record.saved.id===id)await rm(activeFile);
 });
 // Keep this process's status polls from holding the file open during replace.
 const accessStatus=task=>{
  const result=statusIO.then(task);
  statusIO=result.catch(()=>{});
  return result;
 };
 const readStatusFile=file=>accessStatus(async()=>JSON.parse(await readFile(file,'utf8')));
 const saveResult=(op,phase,message)=>accessStatus(async()=>{
  const temp=op.statusFile+'.next-'+randomUUID();
  await writeFile(temp,JSON.stringify({id:op.id,ownerPid:op.ownerPid,phase,message}));
  try{
   // The separate installer process or a scanner can still hold the file.
   const waits=[0,25,75,150,250];
   for(const wait of waits){
    if(wait)await delay(wait);
    try{await rename(temp,op.statusFile);return;}
    catch(error){if(process.platform!=='win32'||!busy(error)||wait===waits.at(-1))throw error;}
   }
  }catch(error){await rm(temp,{force:true}).catch(()=>{});throw error;}
 });
 const readInstallerResult=async op=>{
  const file=path.join(folder,op.id,'setup-complete');
  const receipt=await optional(file);
  if(receipt!==null)return receipt.trim()===op.id;
  const transaction=await installedTransaction(root,op.id,op.version);
  if(transaction==='pending')throw Error(pendingInstallMessage);
  return transaction==='installed';
 };
 // A damaged pointer cannot identify the running attempt. Look only in local
 // UUID folders and bind every status, PID and completion receipt to its ID.
 const repairActive=()=>changeActive(folder,async()=>{
  const record=await readActive(activeFile);
  if(!record?.invalid)return record;
  const unknown=Error('更新记录损坏，无法确认上次安装是否结束。请检查 updates 下的安装日志，已阻止重复安装。');
  const saved=record.saved;
  let matched=false;
  for(const entry of await readdir(folder,{withFileTypes:true})){
   const id=entry.name;
   if(!operationId.test(id))continue;
   if(!entry.isDirectory())throw unknown;
   const file=name=>path.join(folder,id,name);
   const receipt=await optional(file('setup-complete'));
   const activation=receipt===null?await installedTransaction(root,id):null;
   if(activation==='pending')throw unknown;
   const result=receipt===null?await optionalRecord(file('status.json')):null;
   if(saved?.id===id)matched=true;
   if(receipt?.trim()===id||activation==='installed'||(result?.id===id&&result.phase==='installed')){
    const request=await optionalRecord(file('request.json'));
    const version=request?.id===id&&path.win32.basename(String(request.installer)).match(/^CodexWallpaperBridge-(\d+\.\d+\.\d+)-Setup\.exe$/)?.[1];
    if(!version||!stable.test(version))throw unknown;
    if(newerVersion(version,currentVersion))return {installed:version};
    continue;
   }
   if(receipt!==null||result?.id!==id)throw unknown;
   const runner=await optionalRecord(file('runner.json'));
   if(runner){
    if(runner.id!==id||alive(runner.pid))throw unknown;
    if(await optional(file('setup-complete'))!==null)throw unknown; // Published during this scan. Re-evaluate on retry.
   }else if(result.phase!=='error'){
    if(result.phase!=='downloading'||alive(result.ownerPid)||(await optional(file('request.json')))!==null)throw unknown;
   }
  }
  if(!matched&&(operationId.test(saved?.id)||(saved?.ownerPid!=null&&alive(saved.ownerPid))))throw unknown;
  const backup='active.corrupt-'+randomUUID()+'.json';
  await rename(activeFile,path.join(folder,backup));
  throw Error('更新记录损坏，原文件已保存到 updates/'+backup+'。请重新检查更新。');
 });
 const installError=async(op,code)=>{
  const directory=path.dirname(op.statusFile),backend=path.join(directory,'setup-backend.log');
  const component=await readFile(path.join(directory,'setup-failure-component'),'utf8').catch(()=>null);
  const label=new Map([['spectrum','系统频谱'],['gpu','GPU 壁纸'],['capture','Wallpaper Engine 原版采集']]).get(component?.trim());
  const log=(await lstat(backend).catch(()=>null))?.isFile()?'setup-backend.log':'installer.log';
  return (label?label+'准备失败':'安装器未完成')+(code==null?'':'（'+code+'）')+'。安装日志位于 updates/'+op.id+'/'+log+'。';
 };
 const check=async(force=false)=>{
  if(checking)return checking;
  if(!operation&&state.phase!=='installed'&&(force||!lastCheck||now()-lastCheck>=60*60*1000))state={...state,phase:'checking',message:'正在检查 GitHub 正式版本…'};
  await status();
  if(checking)return checking;
  if(recordIssue||operation||state.phase==='installed'||(!force&&lastCheck&&now()-lastCheck<60*60*1000))return snapshot();
  state={...state,phase:'checking',message:'正在检查 GitHub 正式版本…'};
  checking=(async()=>{try{
   release=await readRelease();if(operation||recordIssue||state.phase==='installed')return snapshot();lastCheck=now();
   state={currentVersion,phase:'idle',available:release.available,latestVersion:release.version,releaseUrl:release.releaseUrl,checkedAt:new Date(now()).toISOString()};
  }catch(error){if(!operation&&!recordIssue&&state.phase!=='installed'){lastCheck=now();state={...state,phase:'error',message:error.message};}}return snapshot();})().finally(()=>{checking=null;});
  return checking;
 };
 const status=()=>polling??=poll().catch(error=>{
  recordIssue=true;lastCheck=0;
  const message=error instanceof SyntaxError?'更新任务文件损坏，无法确认安装状态，已阻止重复安装。':error.code?'暂时无法访问更新记录（'+error.code+'），请稍后重试。':error.message;
  state={...state,phase:'error',message};return snapshot();
 }).finally(()=>{polling=null;});
 const poll=async()=>{
  recordIssue=false;
  if(!operation){
   let record=await readActive(activeFile);
   if(record?.invalid)record=await repairActive();
   if(!record)return snapshot();
   if(record.installed){state={...state,phase:'installed',latestVersion:record.installed,message:installedMessage};return snapshot();}
   const {saved}=record;
   if(!newerVersion(saved.version,currentVersion)){
    // The new host can start between pointer publication and integration.
    // Keep the operation until its pending transaction has been resolved.
    if(saved.version===currentVersion&&saved.runner==='inno')await readInstallerResult(saved);
    await forget(saved.id);
    if(state.message===pendingInstallMessage)state={currentVersion,phase:'idle',available:false};
    return snapshot();
   }
   if(operation)return snapshot();
   operation={...saved,statusFile:path.join(root,'updates',saved.id,'status.json')};
   state={...state,available:true,latestVersion:saved.version,phase:'installing',message:'正在读取上次更新的状态…'};
  }
  const reading=operation;
  let failed=false;
  if(reading?.statusFile)try{
   const result=await readStatusFile(reading.statusFile);
   if(operation===reading&&result.id===reading.id&&['downloading','installing','installed','error'].includes(result.phase)){
    state={...state,phase:result.phase,message:result.message};
    failed=result.phase==='error';
   }
  }catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError)){state={...state,message:'暂时无法读取安装状态：'+error.message};}}
  if(!reading?.statusFile||operation!==reading||state.phase==='installed')return snapshot();
  const runnerFile=path.join(folder,reading.id,'runner.json');
  // A restored status file can lag behind the handoff to the detached
  // installer. Losing its former host alone is never proof of installer exit.
  let abandoned=state.phase==='downloading'&&!alive(reading.ownerPid);
  if(abandoned&&(await optional(runnerFile)!==null||await optional(path.join(folder,reading.id,'request.json'))!==null)){
   abandoned=false;
   state={...state,phase:'installing',message:'正在核对上次安装的进程和回执…'};
  }
  if(reading.runner==='inno'&&['installing','error'].includes(state.phase)){
   try{
    const installed=await readInstallerResult(reading);
    if(operation!==reading)return snapshot();
    if(installed){state={...state,phase:'installed',message:installedMessage};return snapshot();}
   }catch(error){
    if(operation===reading)state={...state,message:'暂时无法读取安装回执：'+error.message};
    return snapshot();
   }
  }
  if(failed){
   const runner=await optionalRecord(runnerFile);
   if(runner&&(runner.id!==reading.id||alive(runner.pid))){
    state={...state,phase:'installing',message:'正在确认安装器是否已退出，已阻止重复安装。'};return snapshot();
   }
   await forget(reading.id);if(operation===reading)operation=null;
   return snapshot();
  }
  const timedOut=now()-reading.createdAt>20*60*1000;
  if(timedOut)state={...state,message:'更新耗时超过 20 分钟，请查看数据目录 updates 下的安装日志。当前任务保留，避免重复安装。'};
  if(state.phase==='installing'){
   const runner=await optionalRecord(runnerFile);
   if(operation!==reading||state.phase!=='installing')return snapshot();
   abandoned=runner?.id===reading.id&&!alive(runner.pid);
   // The installer can publish its receipt between the first read and exit.
   if(abandoned&&reading.runner==='inno'&&await readInstallerResult(reading)){
    state={...state,phase:'installed',message:installedMessage};return snapshot();
   }
   if(!runner&&reading.runner==='inno'&&timedOut&&!alive(reading.ownerPid))state={...state,message:'无法确认安装器是否已退出，请查看 updates 下的安装日志。已阻止重复安装。'};
  }
  if(abandoned){
   const message=reading.runner==='inno'?await installError(reading):'上次更新进程已退出，可重新点击更新。';
   await saveResult(reading,'error',message);await forget(reading.id);
   if(operation===reading){operation=null;state={...state,phase:'error',message};}
  }
  return snapshot();
 };
 const start=async()=>{
  await status();if(recordIssue||operation||state.phase==='installed')return snapshot();
  // Recheck before execution; never accept a URL, version or path from the page.
  const id=randomUUID(),directory=path.join(root,'updates',id);
  const op={id,ownerPid:process.pid,createdAt:now(),statusFile:path.join(directory,'status.json'),...(launch?{}:{runner:'inno'})};
  operation={id};state={...state,phase:'checking',message:'正在核对最新正式版本…'};
  void (async()=>{let temp,claimed=false;
   try{
    const selected=await readRelease();if(!selected.available){release=selected;operation=null;state={currentVersion,phase:'idle',available:false,latestVersion:selected.version};return;}
    op.version=selected.version;
    await changeActive(folder,async()=>{
     if(await readActive(activeFile))return;
     await mkdir(directory);
     await saveResult(op,'downloading','正在下载并校验安装包…');
     try{await writeFile(activeFile,JSON.stringify(op),{flag:'wx'});claimed=true;}
     catch(error){if(error.code!=='EEXIST')throw error;await saveResult(op,'error','已有其他更新任务。');}
    });
    if(!claimed){operation=null;state={...state,phase:'error',message:'更新任务已变化，请重新检查。'};await status();return;}
    operation=op;
    state={...state,latestVersion:selected.version,phase:'downloading',message:'正在下载并校验安装包…'};
    const installer=path.join(directory,selected.name);temp=installer+'.part';
    const checksum=(await download(selected.checksumUrl,4096,{request,signal:AbortSignal.timeout(15000)})).toString('utf8').trim();
    const match=checksum.match(/^([a-f0-9]{64})\s+\*?([^\r\n]+)$/i);
    if(!match||match[2]!==selected.name)throw Error('安装包校验文件格式无效。');
    const expected=match[1].toLowerCase();if(selected.digest&&selected.digest!==expected)throw Error('GitHub 安装包摘要与校验文件不一致。');
    const reused=await reuseInstaller(directory,selected,expected,temp);
    if(!reused){
     const hash=createHash('sha256');const {open}=await import('node:fs/promises');const file=await open(temp,'wx');let size;
     try{size=await download(selected.url,selected.size,{request,signal:AbortSignal.timeout(120000),onChunk:async chunk=>{hash.update(chunk);await file.writeFile(chunk);}});}finally{await file.close();}
     if(size!==selected.size||hash.digest('hex')!==expected)throw Error('安装包校验失败，已停止更新。');
    }
    await rename(temp,installer);temp=null;
    const statusFile=path.join(directory,'status.json'),requestFile=path.join(directory,'request.json');
    await writeFile(requestFile,JSON.stringify({id,installer,sha256:expected,dataDirectory:root,statusFile}));
    state={...state,phase:'installing',message:reused?'已复用并校验安装包，正在安装更新…':'正在安装更新…'};await saveResult(op,state.phase,state.message);
    if(launch)await launch(requestFile);else{
     const child=spawn(installer,[
      '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NOCLOSEAPPLICATIONS','/SP-',
      '/UPDATE=keep','/LOGIN=keep','/DATADIR='+root,'/BRIDGEUPDATE='+id,
      '/LOG='+path.join(directory,'installer.log')
     ],{windowsHide:true,detached:true,stdio:'ignore'});
     const started=new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
     child.once('exit',code=>{
      void (async()=>{
       if(await readInstallerResult(op))return;
       await saveResult(op,'error',await installError(op,code));
      })().catch(()=>{});
     });
     await started;
     try{await writeFile(path.join(directory,'runner.json'),JSON.stringify({id,pid:child.pid}),{flag:'wx'});}
     catch{state={...state,message:'安装器已启动，暂时无法保存进程信息。正在等待安装回执…'};}
     finally{child.unref();}
    }
   }catch(error){
    if(temp)await rm(temp,{force:true}).catch(()=>{});
    if(claimed){
     await saveResult(op,'error',error.message).catch(()=>{});
     await forget(id).catch(()=>{});
    }
    operation=null;state={...state,phase:'error',message:error.message};
   }
  })();
  return snapshot();
 };
 return {check,status,start};
}
