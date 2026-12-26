import {readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {newerVersion,installedTransaction,pendingInstallMessage} from './bridge-update.mjs';
import {effectiveMediaSettings,selectedEntry} from './display-tiers.mjs';
import {wallpaperRenderKey} from './library-model.mjs';
import {isUncPath,resolveAuthorizedMedia} from './media-file-source.mjs';
import {assertPhysicalPath,libraryReferenceFields,within} from './storage-paths.mjs';

// Only fixed messages, validated versions, counts and rates cross the panel
// boundary. In particular, never forward an exception or a renderer sample.
const ok=detail=>({state:'ok',detail});
const info=detail=>({state:'info',detail});
const warning=(detail,action)=>({state:'warning',detail,...(action?{action}:{})});
const error=(detail,action)=>({...warning(detail,action),state:'error'});
const versionNumber=value=>typeof value==='string'&&/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/.test(value);
const rate=value=>Number.isFinite(value)&&value>=0&&value<=1000;
const missing=e=>['ENOENT','ENOTDIR','CWB_MEDIA_MISSING'].includes(e.code);
async function localFile(file){
 const {info,realPath}=await assertPhysicalPath(file,{bigint:true});
 if(!info.isFile()||!info.size)throw Error();
 return {stat:info,realPath};
}
async function record(file){
 if((await localFile(file)).stat.size>65536n)throw Error();
 return (await readFile(file,'utf8')).trim();
}
// Only the live host reads this result. Preserve the launcher's historical
// exit code and use the immutable first main frame, never a later heartbeat.
async function frameRecovery(root,status,settings,sessions){
 const boot=status?.startup,frame=boot?.mainFrame;
 if(!boot?.launchId||!frame||frame.disabled||!frame.selection||frame.selection!==settings.selectedId||
    frame.selection!==boot.selection||status.pid!==process.pid||!sessions?.get(frame.targetId)?.installed)return '';
 const main=status.targets.filter(t=>t.url==='app://-/index.html'&&t.targetId===frame.targetId);
 if(main.length!==1||!main[0].installed||!main[0].ready||main[0].disabled||main[0].error||
    main[0].wallpaperId!==frame.selection||(main[0].mode==='realtime'&&!(main[0].frames>0)))return '';
 try{
  const launch=JSON.parse(await record(path.join(root,'launch-status.json')));
  if(launch.phase!=='first-frame-timeout'||launch.frameState!=='loading'||launch.hostLaunchId!==boot.launchId||
     launch.hostPid!==status.pid||launch.cdpPort!==status.cdpPort||launch.browserId!==status.browserId||
     !boot.clientPid||launch.debugRootPid!==boot.clientPid||!boot.clientStartedAt||launch.rootStartedAtUtc!==boot.clientStartedAt||
     !boot.clientPackage||launch.packageFullName!==boot.clientPackage||launch.selection!==frame.selection||
     (launch.mainTargetId&&launch.mainTargetId!==frame.targetId))return '';
  const ready=Date.parse(frame.at),timeout=Date.parse(launch.timedOutAt);
  if(ready>=timeout&&ready<=Date.parse(status.updatedAt)&&timeout>=Date.parse(launch.startedAt)){
   return ' 首帧曾超时，已在 '+new Date(ready).toLocaleTimeString('zh-CN',{hour12:false})+' 恢复。';
  }
 }catch{}
 return '';
}
async function startup(root,{version,codeRoot}){
 const running=versionNumber(version)?'正在运行 '+version:'运行版本未确认';
 try{
  const script=await record(path.join(root,'launch-script.txt'));
  if(!path.isAbsolute(script)||isUncPath(script)||path.basename(script)!=='Start-CodexWallpaper.ps1')throw Error();
  const {realPath:realScript}=await localFile(script);
  const target=path.dirname(path.dirname(realScript));
  const realRoot=await realpath(root);
  const realCodeRoot=codeRoot?await realpath(codeRoot).catch(async()=>path.join(await realpath(path.dirname(codeRoot)),path.basename(codeRoot))).catch(()=>codeRoot):codeRoot;
  const matches=realCodeRoot&&path.relative(path.join(target,'src'),realCodeRoot)==='';
  if(path.relative(path.join(target,'windows','Start-CodexWallpaper.ps1'),realScript)||
     (!matches&&!within(path.join(realRoot,'versions'),target)))throw Error();
  const next=JSON.parse(await record(path.join(target,'package.json'))).version;
  if(!versionNumber(next))throw Error();
  if(!versionNumber(version)||!codeRoot)return info(running+'，启动入口版本 '+next+'。');
  if(matches&&next===version)return ok(running+'，与启动入口一致。');
  if(newerVersion(next,version))return warning(running+'，新版 '+next+' 待生效。保存工作后正常退出，再从壁纸入口打开。');
  return warning(running+'，启动入口指向另一份版本 '+next+'。请核对启动入口。');
 }catch(e){return warning(running+(missing(e)?'，启动指针、脚本或版本文件缺失。':'，无法核实启动指针，请检查安装。'));}
}

// The updater's status() can repair or remove a record. Inspect the original
// evidence here without acquiring the installer lock or changing ownership.
async function update(root,version,now){
 const folder=path.join(root,'updates');
 const optional=async file=>{try{return await record(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
 try{
  const raw=await optional(path.join(folder,'active.json'));
  if(raw===null)return ok('没有待处理的更新记录。');
  const {id,version:next,createdAt}=JSON.parse(raw);
  if(typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)||!versionNumber(next)||!Number.isFinite(createdAt))throw Error();
  if(versionNumber(version)&&newerVersion(version,next))return info('更新记录对应更早的版本。');
  const receipt=await optional(path.join(folder,id,'setup-complete'));
  if(receipt!==null&&receipt!==id)throw Error();
  const transaction=receipt===null?await installedTransaction(root,id,next):null;
  if(transaction==='pending')return warning(pendingInstallMessage);
  if(next===version)return info('更新记录对应当前版本。');
  const installed=()=>warning('版本 '+next+' 已安装，待下次从壁纸入口启动生效。');
  if(receipt!==null||transaction==='installed')return installed();
  const text=await optional(path.join(folder,id,'status.json'));
  const result=text===null?null:JSON.parse(text);
  if(text!==null&&(result?.id!==id||!['installed','installing','downloading','error'].includes(result.phase)))throw Error();
  if(result?.phase==='installed')return installed();
  if(result?.phase==='error')return warning('上次更新报错，请在更新面板确认安装结果。');
  if(now-createdAt>20*60*1000)return warning('更新记录已超过 20 分钟，尚未确认结果。请查看安装日志，避免重复安装。');
  return info(result?.phase==='downloading'?'已记录下载任务。':result?.phase==='installing'?'已记录安装任务。':'更新任务尚未返回状态。');
 }catch{return warning('更新记录不完整或暂时不可读，请稍后在更新面板重新检查。');}
}

async function reference(root,entry,key,value){
 try{
  if(typeof value!=='string'||!value||isUncPath(value)||value.split(/[\\/]/).includes('..'))return 'invalid';
  if(key==='projectRoot'){
   if(!path.isAbsolute(value))return 'invalid';
   await localFile(path.join(value,'project.json'));
  }else{
   if(!path.isAbsolute(value)&&!/^media[\\/]/i.test(value))return 'invalid';
   await resolveAuthorizedMedia(root,{library:[entry]},value);
  }
  return 'ok';
 }catch(e){return missing(e)?'missing':'invalid';}
}
async function mediaFiles(root,entry){
 if(!entry)return info('未选择壁纸。');
 const project=['webwallgl','realtime'].includes(entry.mode);
 const original=project?entry.projectRoot:entry.sourcePath||entry.sourceFile||entry.file;
 const playing=entry.displayTier==='static'?entry.staticFile:project?entry.projectRoot:entry.file;
 const same=playing===original;
 const source=await reference(root,entry,project?'projectRoot':'source',original);
 const copy=same?source:await reference(root,entry,'file',playing);
 const name=project?'项目清单':'原文件';
 if(source!=='ok'){
  const locate=!project&&source==='missing'&&/^[a-f0-9]{64}$/i.test(entry.contentHash)&&path.isAbsolute(original)&&original===(entry.sourcePath||entry.file);
  const detail=name+(source==='missing'?'缺失':'无法核实')+(same?'':copy==='ok'?'，播放副本仍在':'，播放副本也不可用')+'。'+(locate?'请选择原文件重新定位。':'请检查文件或重新导入。');
  return (copy==='ok'?warning:error)(detail,locate?'locate':undefined);
 }
 if(copy!=='ok')return error('原文件仍在，当前播放副本'+(copy==='missing'?'缺失':'不可用')+'。请重新生成或导入。');
 return ok(same?name+'可访问。':name+'和播放副本均可访问。');
}
async function libraryFiles(root,library,entry){
 const others=library.filter(item=>item!==entry);
 let failed=0,unverified=0;
 const start=performance.now();
 for(let i=0;i<others.length;i+=8){
  if(performance.now()-start>1200){unverified+=others.length-i;break;}
  await Promise.all(others.slice(i,i+8).map(async item=>{
   let invalid=false;
   const seen=new Set();
   for(const holder of [item,item.customDisplay]){
    for(const key of libraryReferenceFields){
     if(!holder?.[key]||seen.has(holder[key]))continue;
     seen.add(holder[key]);
     const state=await reference(root,item,key,holder[key]);
     if(state==='missing'){failed++;return;}
     if(state==='invalid')invalid=true;
    }
   }
   if(!seen.size||invalid)unverified++;
  }));
 }
 if(failed)return warning('另有 '+failed+' 条记录缺少文件，请在“我的壁纸”检查来源或重新导入。'+(unverified?'部分记录未核实。':''));
 if(unverified)return info('另有 '+unverified+' 条记录未核实。');
 return ok('其他 '+others.length+' 条记录未发现缺失引用。');
}

function hostStatus(status,age){
 if(!status||status.phase==='stopped'||['failed','client-exited'].includes(status.browserRecovery?.state))return error('宿主离线，请运行壁纸数据目录中的 Repair.cmd。');
 if(status.phase==='browser-reconnecting'||status.browserRecovery?.state==='reconnecting')return info('正在恢复与客户端的连接，请稍后复查。');
 if(age>12000||age<0)return warning('状态时间异常或超过 12 秒未更新，请稍后复查。','repair');
 if(status.error||status.syncError||status.phase==='waiting-for-cdp')return warning('宿主已响应，客户端连接异常。','repair');
 if(!Number.isFinite(age)||status.phase==='connecting')return info('等待宿主首次报告。');
 return ok('宿主已响应，状态更新正常。');
}
function windows(settings,entry,targets,sessions){
 if(!entry){
  if(settings.selectedId)return error('找不到当前壁纸记录，请重新选择。');
  if(targets.some(t=>t.ready&&!t.disabled))return warning('背景已关闭，仍有窗口报告正在渲染。','repair');
  return info('未选择壁纸，背景已关闭。');
 }
 if(!targets.length)return info('等待目标窗口。');
 const key=wallpaperRenderKey(entry,entry.mode==='webwallgl'?!!settings.systemMedia?.audio:null);
 const mode=entry.displayTier==='static'?'media':entry.mode||'media';
 const title=mode==='webwallgl'?'GPU 场景':mode==='realtime'?'实时场景':entry.displayTier==='static'?'静态画面':entry.mime?.startsWith('image/')?'图片':'视频';
 let pending=0,hidden=0;
 const failed=[],local=[];
 for(const t of targets){
  const c=sessions?.get(t.targetId);
  if(t.phase==='waiting-for-visible-page'||c?.waitingForVisible){hidden++;continue;}
  if(t.localFallback&&t.installed&&(t.ready||t.disabled)&&!t.error){local.push(t);continue;}
  if(t.error||t.deliveryError||t.disabled||c?.captureBlocked||t.phase==='realtime-no-new-frames'){failed.push(t);continue;}
  if(!t.installed||!t.ready||sessions&&!c||t.mode==='realtime'&&!t.frames){pending++;continue;}
  const stale=c&&(c.activeKey!==key||c.installed===false||c.webPlayer&&c.webPlayer.entryId!==entry.id);
  if((t.mode||'media')!==mode||t.wallpaperId!==entry.id||stale)failed.push(t);
 }
 const prefix=title+' · '+targets.length+' 个窗口';
 if(failed.length){
  const detached=failed.filter(t=>t.url?.startsWith('app://-/detached-window.html')).length;
  const scope=detached===failed.length?'分离窗口':failed.every(t=>t.url==='app://-/index.html')?'主窗口':failed.length+' 个窗口';
  return error(prefix+'，'+scope+'渲染异常或与当前选择不一致。','reload');
 }
 if(local.length)return warning(prefix+'，'+local.length+' 个窗口正在临时使用备用背景，原选择已保留。请在对应窗口重载。','reload');
 if(sessions&&sessions.size!==targets.length)return info('窗口数量发生变化，等待下一次采样。');
 if(hidden||pending)return info(prefix+(hidden?'，'+hidden+' 个后台窗口待显示后恢复':'')+(pending?'，'+pending+' 个待验证':'')+'。');
 return ok(prefix+'均已就绪。');
}
function playback(entry,targets){
 if(!entry)return info('未启用壁纸。');
 if(entry.displayTier==='static'||((!entry.mode||entry.mode==='media')&&entry.mime?.startsWith('image/')&&entry.mime!=='image/gif'))return info('静态画面，无需动态帧率。');
 const active=targets.filter(t=>t.ready&&!t.paused&&!t.hidden&&!t.stats?.idle);
 if(!active.length){
  if(targets.some(t=>t.paused||t.hidden))return info('后台或已暂停，恢复播放后再检查帧率。');
  if(targets.some(t=>t.stats?.idle))return info('画面静止待命。');
  return info('尚未取得播放样本。');
 }
 const fps=active.map(t=>t.playback?.fps).filter(rate);
 const configured=entry.limits?.fps??active[0].playback?.configuredFps;
 const cap=rate(configured)?'设置上限 '+configured+' FPS':'未指定帧率上限';
 const samples=[...new Set(fps.map(n=>n.toFixed(1)))];
 const actual=cap+'，'+(entry.mode==='webwallgl'?'GPU 渲染':entry.mode==='realtime'?'画布更新':'视频解码');
 const detail=actual+(samples.length?' '+samples.slice(0,4).join(' / ')+(samples.length>4?' …':'')+' FPS':'待采样')+'。';
 if(active.some(t=>rate(t.playback?.configuredFps)&&rate(configured)&&t.playback.configuredFps!==configured&&!(t.playback.adaptive?.goal===configured&&t.playback.adaptive.limit===t.playback.configuredFps)))return warning(detail+'窗口上限与设置不一致。','reload');
 if(fps.includes(0))return warning(detail+'有窗口本次没有新帧，请复查。','reload');
 return fps.length===active.length?ok(detail):info(detail);
}

function audio(settings,entry,targets,{sessions,media,power,after=0},observedAt){
 if(!settings.systemMedia?.audio)return info('系统频谱已关闭。');
 if(!effectiveMediaSettings(settings).audio)return info('当前画质档位已停用频谱。');
 if(entry?.mode!=='webwallgl')return info('当前壁纸无需系统频谱。');
 const ready=targets.filter(t=>t.ready&&t.mode==='webwallgl');
 if(!ready.length)return info('等待场景就绪。');
 const supported=ready.filter(t=>t.audioResponseEnabled!==false&&sessions?.get(t.targetId)?.mediaActivity?.audio!==false);
 if(!supported.length)return info('场景未启用音频响应。');
 const active=supported.filter(t=>!t.paused&&!t.hidden);
 if(!active.length)return info('场景已暂停，暂无频谱需求。');
 const output=media?.status?.sources?.find(s=>s.name==='audio');
 if(media?.error||power?.error||output&&output.state!=='running')return error('场景需要频谱，音频采集不可用。','audio');
 const idle=media?.now?.hasMedia===false||['paused','stopped'].includes(media?.now?.playback?.state);
 const age=power?.spectrumAgeMs;
 const receiving=power?.audioRunning&&Number.isFinite(age)&&age>=0&&age<1000;
 if(!receiving){
  if(media?.now?.playback?.state==='playing'&&Number.isFinite(age)&&age>=3500)return error('正在播放，频谱接收中断。','audio');
  if(idle)return info('当前没有音乐播放，待播放后验证频谱。');
  return info('场景需要频谱，等待接收样本。');
 }
 if(active.some(t=>after&&!(t.lastSpectrumAt>=after)))return info('等待场景确认新的频谱样本。');
 if(active.some(t=>t.lastSpectrumAt>0&&observedAt-t.lastSpectrumAt>3500))return warning('已采集频谱，部分窗口的音频响应中断。','audio');
 if(!active.every(t=>t.lastSpectrumAt>0&&observedAt>=t.lastSpectrumAt))return info('已采集频谱，等待场景确认接收。');
 return ok((idle?'未识别到音乐播放，':'')+'场景正在接收频谱'+(rate(power.receivedHz)?'，约 '+Math.round(power.receivedHz)+' Hz':'')+'。');
}
function surfaces(settings,automatic){
 if(!settings.selectedId||settings.enabled===false)return info('背景适配已关闭。');
 if(automatic?.error||automatic?.lastScan?.failed)return warning('页面适配出现异常，请重新扫描。','scan');
 if(!automatic?.targets||automatic.lastScan&&!automatic.lastScan.scanned)return info('尚未确认页面适配结果。');
 if(automatic.lastScan?.limited||automatic.lastScan?.skipped)return info('上次扫描有部分内容未能核实。');
 if(settings.surfaceSync?.embedded===false)return info('已关闭嵌入页面适配。');
 return ok('页面适配服务已连接'+(automatic.lastScan?'，上次扫描已完成':'')+'。');
}

export async function checkHealth(root,settings,status,options={}){
 const now=Date.now(),observedAt=Date.parse(status?.updatedAt);
 const host=hostStatus(status,now-observedAt);
 const entry=selectedEntry(settings);
 const targets=status?.targets||[];
 const current=host.state==='ok'&&observedAt>=(options.after??0);
 const unknown=info('等待新的宿主状态。');
 const scene=current?windows(settings,entry,targets,options.sessions):unknown;
 const items=[];
 const add=(id,label,result)=>items.push({id,label,...result});
 add('host','壁纸宿主',host.state==='ok'&&status.statusWriteError?warning('宿主已响应，最近一次状态写入失败。'):host);
 add('windows','场景与窗口',scene);
 const valid=current&&(scene.state==='ok'||scene.state==='info');
 add('playback','播放帧率',valid?playback(entry,targets):info('等待窗口恢复后采样。'));
 add('audio','音频响应',valid?audio(settings,entry,targets,{...options,power:options.power??status.mediaPower},observedAt):info('等待窗口恢复后复查。'));
 add('surfaces','页面适配',host.state==='ok'?surfaces(settings,status.automaticSurfaces):unknown);
 const [version,installation,media,library]=await Promise.all([
  startup(root,options),update(root,options.version,now),mediaFiles(root,entry),libraryFiles(root,settings.library,entry)
 ]);
 add('media','当前素材',media);
 if(settings.library.length>(entry?1:0))add('library','其他壁纸',library);
 if(valid&&version.state==='ok')version.detail+=await frameRecovery(root,status,settings,options.sessions);
 add('version','启动版本',version);
 add('update','更新任务',installation);
 const issues=items.filter(item=>['warning','error'].includes(item.state)).length;
 const waiting=host.state==='info'||scene.state==='info'&&!!entry;
 return {summary:issues?issues+' 项需要处理':waiting?'部分状态待验证':'未发现需要处理的问题',items};
}
