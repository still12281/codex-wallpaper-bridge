import {prepareStartupStill} from './startup-still.mjs';
import {watchStartup,createExperience,recordExperience} from './startup-metrics.mjs';
import {acquireDataLock} from './data-lock.mjs';
import {canIsolate,showWindowFallback,fallbackExpired,fallbackStatus,syncFallback} from './window-fallback.mjs';
import {maintainWindow} from './window-session.mjs';
import {createPreviewReader} from './preview-reader.mjs';
import {settingsStore} from './settings-store.mjs';
import {getDataRoot,loadSettings} from './runtime-paths.mjs';
import {createBridgeUpdater} from './bridge-update.mjs';
import {createRuntimeStatusWriter} from './runtime-status.mjs';
import {checkHealth} from './health-check.mjs';
import {inspectStorage} from './storage-inventory.mjs';
import {readFile,writeFile,stat,mkdir} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {connectCdp} from './cdp-client.mjs';
import {paintShell,clearShell} from './wallpaper-style.mjs';
import {createAutomaticSurfaces} from './automatic-surfaces.mjs';
import {normalizeLibrary,createActions,saveConfig} from './wallpaper-actions.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startRealtime,nativeFullProfile} from './realtime-source.mjs';
import {startHardwareCapture} from './realtime-h264.mjs';
import {startBrowserWeb} from './browser-web-source.mjs';
import {installRealtime} from './realtime-player.mjs';
import {installFrameFreeze} from './freeze-frame.mjs';
import {createPanelDelivery} from './panel-delivery.mjs';
import {mountWebWallGL} from './webwallgl-player.mjs';
import {upstreamRuntime,decorateShell} from './upstream-adapters.mjs';
import {startSystemMedia} from './system-media.mjs';
import {createMediaPower,installMediaActivity} from './media-power.mjs';
import {wallpaperSettings} from './wallpaper-preferences.mjs';
import {displaySettings as applyDisplayTier,effectiveEntry,effectiveMediaSettings} from './display-tiers.mjs';
import {wallpaperRenderKey} from './library-model.mjs';
import {createPaletteTracker} from './appearance-model.mjs';
import {adjustPlayback} from './adaptive-playback.mjs';
import {playbackMetrics} from './playback-metrics.mjs';
import {installSceneResourceCache,callSceneResourceCache} from './scene-resource-cache.mjs';
import {bindMediaFile,resolveAuthorizedMedia} from './media-file-source.mjs';
import {syncStartupAppearance,clearStartupAppearance} from './startup-appearance.mjs';

const codeRoot=path.dirname(fileURLToPath(import.meta.url));
const preparationClock=performance.now(),preparation=[];
const prepared=phase=>preparation.push({phase,afterMs:performance.now()-preparationClock});
const root=getDataRoot();
const packageVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const updater=createBridgeUpdater({root,currentVersion:packageVersion});
const arg=process.argv.indexOf('--cdp-port'),port=Number(process.argv[arg+1]);
if(arg<0||!Number.isInteger(port)||port<1024||port>65535)throw Error('Expected --cdp-port');
const browserArg=process.argv.indexOf('--browser-id');
const expectedBrowser=browserArg<0?null:process.argv[browserArg+1];
if(browserArg>=0&&!/^[A-Za-z0-9-]+$/.test(expectedBrowser||''))throw Error('Expected --browser-id');
const clientArg=process.argv.indexOf('--client-pid');
const clientPid=clientArg<0?null:Number(process.argv[clientArg+1]);
const launchArg=process.argv.indexOf('--launch-id');
const launchId=launchArg<0?null:process.argv[launchArg+1];
if(launchArg>=0&&(!clientPid||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(launchId)))throw Error('Invalid launcher binding');
if(clientArg>=0&&(!expectedBrowser||!Number.isSafeInteger(clientPid)||clientPid<=0))throw Error('Expected verified --client-pid and --browser-id');
const testArg=process.argv.indexOf('--test-url');const appUrl=testArg>=0?process.argv[testArg+1]:'app://-/index.html';
const sourceFiles=['panel-entry.mjs','panel-delivery.mjs','startup-still.mjs','startup-metrics.mjs','startup-appearance.mjs','scene-resource-cache.mjs','scene-resource-transfer.mjs','webwallgl-source.mjs','video-cdp-host.mjs','wallpaper-style.mjs','automatic-surfaces.mjs','upstream-adapters.mjs','wallpaper-panel.mjs','wallpaper-widgets.mjs','appearance-model.mjs','wallpaper-preferences.mjs','wallpaper-actions.mjs','settings-store.mjs','preview-reader.mjs','library-preview.mjs','window-session.mjs','window-fallback.mjs','selection-coordinator.mjs','data-lock.mjs','library-references.mjs','managed-files.mjs','conversion-cache.mjs','media-store.mjs','engine-library.mjs','runtime-paths.mjs','feature-panel.mjs','panel-window.mjs','library-model.mjs','webwallgl-player.mjs','webwallgl-runtime.mjs','freeze-frame.mjs','media-power.mjs','system-media.mjs','health-check.mjs','adaptive-playback.mjs','playback-metrics.mjs','library-collections.mjs'];
const readBuild=async()=>Object.fromEntries(await Promise.all(sourceFiles.map(async file=>[file,createHash('sha256').update(await readFile(path.join(codeRoot,file))).digest('hex')])));
let build=null;
// Observe fatal Node errors without catching them or changing exit behavior.
// The bounded local record survives a failure during an asynchronous status save.
process.on('uncaughtExceptionMonitor',(error,origin)=>{try{writeFileSync(path.join(root,'host-failure.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString(),origin,message:String(error?.message||error).slice(0,2000),build},null,2));}catch{}});
const versionUrl='http://127.0.0.1:'+port+'/json/version';
let version,browserProbeAttempts=0;
while(!version){
 browserProbeAttempts++;
 let response;
 try{
  response=await fetch(versionUrl,{signal:AbortSignal.timeout(expectedBrowser?2000:5000),redirect:'error'});
  if(!response.ok)throw Error('Codex debugging endpoint returned HTTP '+response.status);
  version=await response.json();
  if(!version)throw new SyntaxError('Codex debugging endpoint returned an empty browser record');
 }catch(error){
  if(!expectedBrowser||browserProbeAttempts===3||(response&&!response.ok)||error instanceof SyntaxError)throw error;
  await new Promise(resolve=>setTimeout(resolve,150));
 }
}
const browserMatch=new RegExp('^ws://127\\.0\\.0\\.1:'+port+'/devtools/browser/([A-Za-z0-9-]+)$').exec(version.webSocketDebuggerUrl);
if(!browserMatch||(expectedBrowser&&browserMatch[1]!==expectedBrowser))throw Error('Codex debugging endpoint does not match the verified browser');
prepared('browser-verified');
// The browser connection is a lifetime signal, not a process-scanning timer.
await mkdir(root,{recursive:true});
const releaseHost=await acquireDataLock(root,'host');
const [settings,adapters,{client:initialBrowser,processAgeAtConnectMs},sourceBuild]=await Promise.all([
 loadSettings(root).then(value=>{prepared('settings-loaded');return value;}),
 upstreamRuntime().then(value=>{prepared('adapters-loaded');return value;}),
 connectCdp(version.webSocketDebuggerUrl).then(client=>({client,processAgeAtConnectMs:performance.now()})),
 readBuild()
]);
build=sourceBuild;
const store=settingsStore(root,settings);
const previews=process.env.CODEX_WALLPAPER_PARALLEL_PREVIEWS==='0'?null:createPreviewReader(root,store);
const savedSettings=JSON.stringify(settings);
normalizeLibrary(settings);const retainPalette=createPaletteTracker(settings);
if(JSON.stringify(settings)!==savedSettings)await saveConfig(root,settings);
prepared('settings-normalized');
const startupClock=performance.now();
const allowStill=process.env.CODEX_WALLPAPER_STARTUP_STILL!=='0';
let firstStill;
const status={pid:process.pid,build,browserId:browserMatch[1],source:'native-video-blob',phase:'connecting',cdpPort:port,wallpaperId:settings.wallpaperId,targets:[],startup:{startedAt:new Date().toISOString(),browserProbeAttempts,preparation,preparedMs:performance.now()-preparationClock,processAgeAtConnectMs,firstReadyMs:null,mainReadyMs:null,events:[]}};
const startupEvent=(phase,targetId)=>{if(status.startup.events.length<24)status.startup.events.push({phase,targetId,afterMs:performance.now()-startupClock});};
const launchField=key=>launchId&&process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:null;
Object.assign(status.startup,{launchId,clientPid,clientStartedAt:launchField('--client-started'),clientPackage:launchField('--client-package'),selection:settings.selectedId});
const mainEvents=new Set();
function markMain(phase,id){
 if(mainEvents.has(phase)||status.startup.mainReadyMs!==null)return;
 mainEvents.add(phase);startupEvent(phase,id);
}
const targetReady=t=>t.installed&&(t.ready||t.disabled)&&(t.mode!=='realtime'||t.frames>0);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const statusWriter=createRuntimeStatusWriter(root,{onFailure:detail=>console.error('Wallpaper runtime snapshot: '+detail)});
const save=()=>{
 if(stopped&&status.phase!=='stopped')return;
 if(!stopped&&status.browserRecovery?.state==='reconnecting')status.phase='browser-reconnecting';
 if(previews)status.previewReads=previews.stats;
 status.mediaPower=mediaPower?.snapshot()??null;status.memory=process.memoryUsage();status.updatedAt=new Date().toISOString();
 if(statusWriter.retries)status.statusWriteRetries=statusWriter.retries;
 if(statusWriter.failures)status.statusWriteFailures=statusWriter.failures;
 if(statusWriter.error)status.statusWriteError=statusWriter.error;else delete status.statusWriteError;
 return statusWriter.save(JSON.stringify(status,null,2));
};
const sessions=new Map();let automaticSurfaces=null,busy=false,stopped=false,acting=false,importPreparing=false,actionQueue=Promise.resolve(),selectionRevision=0,activeSelection=null;
let realtime=null,realtimeKey=null,streamTimer=null,streaming=false,timer=null,rotationTimer=null,mediaPower=null;
let browserLifetime=initialBrowser,surfaceConnecting=false,browserRecovering=false;
const nativeSources=new Set();
const selectionEpoch=randomUUID();
const displaySettings=config=>applyDisplayTier(wallpaperSettings(config));
const startupPalette=()=>settings.library.some(e=>e.id===settings.selectedId)?displaySettings(settings).palette:null;
const syncStartup=async c=>{try{await syncStartupAppearance(c,startupPalette(),appUrl);delete c.startupPaletteError;}catch(error){c.startupPaletteError=error.message;}};
function scheduleStream(delay){clearTimeout(streamTimer);if(stopped)return;streamTimer=setTimeout(stream,delay);streamTimer.unref();}
async function stop(reason='requested'){
 if(stopped)return;stopped=true;
 status.stopReason=reason;
 clearTimeout(timer);clearInterval(rotationTimer);clearTimeout(streamTimer);
 // Native capture cleanup can need 2s for Python plus 8s for its owned engine window.
 const deadline=setTimeout(()=>process.exit(0),12000);deadline.unref();
 const cleanups=[];
 if(automaticSurfaces)cleanups.push(automaticSurfaces.dispose());
 for(const c of sessions.values()){previews?.dispose(c);try{cleanups.push((async()=>{try{await Promise.allSettled([Promise.resolve(c.webPlayer?.dispose()),actions.disposeOwner(c),clearStartupAppearance(c)]);await c.evaluate('('+clearShell.toString()+')();window.__cwbPanelHost?.__cwbDispose?.();window.__cwbPanelHost?.remove();delete window.__cwbPanelHost;window.__codexWallpaperBridge?.dispose?.();document.getElementById("codex-wallpaper-bridge-layer")?.remove();true');}finally{c.close();}})())}catch{c.close()}}
 browserLifetime.close();
 try{await Promise.allSettled([...cleanups,stopRealtime(),mediaPower?.stop(),...[...nativeSources].map(source=>source.then(runtime=>runtime.stop()))]);status.phase='stopped';status.targets=[];await save();await releaseHost();}finally{process.exit(0)}
}
process.on('SIGINT',()=>void stop('SIGINT'));process.on('SIGTERM',()=>void stop('SIGTERM'));
const evaluateAsync=async(c,expression)=>{const result=await c.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result?.value};
async function stopRealtime(){const previous=realtime;realtime=null;realtimeKey=null;if(previous)await previous.stop()}
async function ensureRealtime(entry,isCurrent){
 const key=JSON.stringify([entry.id,entry.engine,entry.projectRoot,entry.limits,entry.userProperties]);if(realtimeKey===key&&realtime&&!realtime.error&&!realtime.closed)return realtime;
 if(entry.engine&&!['wallpaper-engine','wallpaper-engine-h264','chromium-web'].includes(entry.engine))throw Error('未知实时渲染器');
 if(entry.engine==='chromium-web'){
  const next=await startBrowserWeb(entry,root,{isCurrent});next.key=key;return next;
 }
 const pending=startRealtime(entry,root,{isCurrent});nativeSources.add(pending);
 try{
  const next=await pending;next.key=key;next.hardwareRequested=entry.engine==='wallpaper-engine-h264';
  const stop=next.stop;let cleanup;
  next.stop=()=>cleanup??=(async()=>{
   try{await next.hardware?.stop();}
   finally{try{await stop();}finally{nativeSources.delete(pending);}}
  })();
  return next;
 }catch(error){nativeSources.delete(pending);throw error;}
}
async function endHardware(source,error){
 const capture=source.hardware;source.hardware=null;
 if(error){source.hardwareFailure=error;source.setPaused(false);}
 await Promise.allSettled([capture?.stop(),...[...sessions.values()].filter(c=>c.captureSource===source&&c.hardwareDelivery).map(async c=>{
  c.hardwareDelivery=null;
  await c.call('Runtime.callFunctionOn',{objectId:c.captureObjectId,functionDeclaration:'function(){this.endHardware()}'},undefined,1000);
 })]);
 if(error)for(const c of sessions.values())if(c.captureSource===source&&c.installed)void c.evaluate('document.getElementById("codex-wallpaper-controls")?.__cwbRuntimeError?.("硬件传帧不可用，已切换到原版 JPEG。");true').catch(()=>{});
}
function offerHardware(c,source){
 const capture=source.hardware;
 if(!capture?.config||!capture.frames.length||c.capturePaused||c.captureBlocked)return;
 let delivery=c.hardwareDelivery;
 if(delivery?.capture!==capture)delivery=c.hardwareDelivery={capture,sequence:0,ready:false,busy:false};
 if(delivery.busy)return;
 const first=capture.frames[0].sequence;
 const reset=!delivery.sequence||delivery.sequence<first-1;
 const frames=capture.frames.filter(frame=>reset||frame.sequence>delivery.sequence).slice(0,6);
 if(!frames.length)return;
 delivery.busy=true;
 c.call('Runtime.callFunctionOn',{objectId:c.captureObjectId,functionDeclaration:'function(config,frames){return this.drawHardware(config,frames)}',
  arguments:[{value:reset?capture.config:null},{value:frames}],awaitPromise:true,returnByValue:true},undefined,1500)
  .then(result=>{
   if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
   if(c.hardwareDelivery!==delivery||source.hardware!==capture)return;
   const sample=result.result?.value;
   c.capturePaused=sample?.paused!==false;
   delivery.ready=!!sample?.ready;
   delivery.sequence=c.capturePaused?0:frames.at(-1).sequence;
  }).catch(error=>{
   if(c.hardwareDelivery===delivery&&source.hardware===capture&&c.ws.readyState===1)capture.error=error.message;
  }).finally(()=>{delivery.busy=false;if(source===realtime&&source.hardware===capture&&capture.frames.at(-1)?.sequence>delivery.sequence&&!c.capturePaused)scheduleStream(0);});
}
async function stream(){
 if(stopped)return;
 if(streaming||busy||(acting&&!importPreparing)){scheduleStream(8);return}streaming=true;const cycleStart=Date.now();
 try{
  const source=realtime;if(!source)return;let anyActive=false;
  if(source.kind!=='chromium-web'&&!source.hardware&&!source.paused&&Date.now()-Math.max(source.lastFrameAt,source.resumedAt||0)>10000)source.error='原生采集活动期间超过 10 秒没有新画面';
  if(source.error){
   if(!source.recoveryQueued){source.recoveryQueued=true;queueRecovery(source.error,()=>realtime===source);}
   return;
  }
  const targets=[...sessions.values()].filter(c=>c.installed&&c.isRealtime&&c.captureSource===source);
  const active=targets.filter(c=>!c.capturePaused&&!c.captureBlocked);
  if(source.hardwareRequested&&!source.hardwareFailure){
   if(active.length&&!source.hardware){
    try{source.hardware=startHardwareCapture(source.hwnd,source.profile,()=>{if(source===realtime&&!streaming)scheduleStream(0);},{sourceFps:source.desktop?.configuredFps});}
    catch(error){source.hardwareFailure=error.message;}
   }
   const hardware=source.hardware;
   if(hardware){
    if(hardware.error)await endHardware(source,hardware.error);
    else if(!active.length)await endHardware(source);
    else if(Date.now()-(hardware.lastAt||hardware.startedAt)>6500)await endHardware(source,'硬件采集未持续输出画面');
    else for(const c of active)offerHardware(c,source);
   }
  }
  await Promise.all(targets.map(async c=>{
   if(!c.installed||!c.isRealtime)return;
   if(c.captureBlocked){if(!c.sampleInFlight&&Date.now()>=(c.nextCapturePoll||0)){c.sampleInFlight=true;c.nextCapturePoll=Date.now()+1000;const generation=c.captureGeneration;c.call('Runtime.evaluate',{expression:'window.__codexWallpaperBridge?.sample()',returnByValue:true},undefined,1000).then(r=>{const sample=r.result?.value;if(c.captureGeneration===generation&&sample?.decodePending===0){c.captureBlocked=false;delete c.captureError;c.capturePaused=sample.paused!==false;scheduleStream(0);}}).catch(()=>{}).finally(()=>{c.sampleInFlight=false;});}return;}
   if(c.drawInFlight>=2){if(!c.capturePaused)anyActive=true;return;}
   const now=Date.now(),sequence=source.sequence,frame=source.frame;
   if(c.capturePaused||c.hardwareDelivery?.ready||!frame||c.captureSequence===sequence||c.captureSentSequence===sequence){if(now>=(c.nextCapturePoll||0)&&!c.sampleInFlight){c.nextCapturePoll=now+250;c.sampleInFlight=true;const objectId=c.captureObjectId;c.call('Runtime.evaluate',{expression:'window.__codexWallpaperBridge?.sample()',returnByValue:true},undefined,1000).then(r=>{if(c.captureObjectId!==objectId)return;c.capturePaused=r.result?.value?.paused!==false;if(!c.capturePaused)scheduleStream(0);}).catch(()=>{c.capturePaused=true;}).finally(()=>{c.sampleInFlight=false;});}if(!c.capturePaused)anyActive=true;return;}
   if(source.base64Sequence!==sequence){source.base64=frame.toString('base64');source.base64Sequence=sequence;}
   const objectId=c.captureObjectId,generation=c.captureGeneration,started=Date.now();c.drawInFlight=(c.drawInFlight||0)+1;c.captureSentSequence=sequence;anyActive=true;
   c.call('Runtime.callFunctionOn',{objectId,functionDeclaration:'function(frame,info){return this.draw(frame,info)}',arguments:[{value:source.base64},{value:{...source.frameInfo,sequence}}],awaitPromise:true,returnByValue:true},undefined,1500).then(called=>{if(called.exceptionDetails)throw Error(called.exceptionDetails.exception?.description||called.exceptionDetails.text);if(c.captureGeneration!==generation)return;const sample=called.result?.value;c.captureSequence=Math.max(c.captureSequence||0,sequence);c.capturePaused=sample?.paused!==false;c.captureTiming={roundtripMs:Date.now()-started,...sample?.timing};if(!c.captureBlocked)delete c.captureError;}).catch(error=>{if(c.captureGeneration===generation){c.captureError=error.message;c.captureBlocked=true;}}).finally(()=>{if(c.captureGeneration!==generation)return;c.drawInFlight=Math.max(0,(c.drawInFlight||1)-1);if(!c.captureBlocked&&source===realtime&&!c.capturePaused&&source.sequence!==c.captureSentSequence)scheduleStream(0);});
  }));
  const jpegNeeded=anyActive&&(!source.hardware||targets.some(c=>!c.capturePaused&&!c.captureBlocked&&!c.hardwareDelivery?.ready));
  if(!source.error&&source.paused===jpegNeeded)source.setPaused(!jpegNeeded);
 }catch(error){status.streamError=error.message}
 finally{streaming=false;const interval=!realtime?1000:realtime.paused?250:1000/realtime.profile.fps;scheduleStream(Math.max(1,interval-(Date.now()-cycleStart)));}
}
streamTimer=setTimeout(stream,1000);
async function applyAppearance(){
 const {paintShell}=await import('./wallpaper-style.mjs?v='+(await stat(path.join(codeRoot,'wallpaper-style.mjs'))).mtimeMs);
 const {decorateShell}=await import('./upstream-adapters.mjs?v='+(await stat(path.join(codeRoot,'upstream-adapters.mjs'))).mtimeMs);
 for(const c of sessions.values())await syncStartup(c);
 // A disconnected window must not prevent rollback in other windows.
 let failure;
 const paint='(()=>{const config='+JSON.stringify(wallpaperSettings(settings))+';window.__cwbDecorate='+decorateShell.toString()+';window.__codexWallpaperBridge?.setPauseOnBlur?.(config.pauseOnBlur);window.__cwbPanelHost?.__cwbRenderConfig?.(config);return ('+paintShell.toString()+')('+JSON.stringify(displaySettings(settings))+')})()';
 for(const c of sessions.values()){
  try{await c.evaluate(paint);}catch(error){failure??=error;}
 }
 try{await automaticSurfaces?.refresh();}catch(error){failure??=error;}
 if(failure)throw failure;
}
function activeWallpaperKey(){const entry=settings.library.find(e=>e.id===settings.selectedId);return wallpaperRenderKey(entry,entry?.mode==='webwallgl'?!!settings.systemMedia?.audio:null);}
function assertSelectionCurrent(){
 if(stopped||activeSelection!==null&&activeSelection!==selectionRevision)
  throw Object.assign(Error('已跳过先前的选择'),{code:'CWB_SELECTION_SUPERSEDED'});
}
function detachCapture(c){
 c.captureGeneration=(c.captureGeneration||0)+1;
 c.isRealtime=false;c.captureSource=null;c.captureBlocked=false;
 c.hardwareDelivery=null;c.drawInFlight=0;delete c.captureError;
 const objectId=c.captureObjectId;c.captureObjectId=null;
 if(objectId)void c.call('Runtime.releaseObject',{objectId}).catch(()=>{});
}
const panelConfig=()=>wallpaperSettings(acting?store.snapshot:settings);
const panels=createPanelDelivery({config:panelConfig,picker:adapters.picker});
async function syncPanel(c){
 if(c.ws.readyState===1)await c.evaluate('window.__cwbPanelHost?.__cwbRenderConfig?.('+JSON.stringify(panelConfig())+');true').catch(()=>{});
}
let recoveryQueued=false;
function queueRecovery(failure,stillFailed,failedTarget,revision=selectionRevision){
 if(recoveryQueued||revision!==selectionRevision||status.lastRecovery?.from===settings.selectedId&&Date.now()<status.lastRecovery.retryAt)return;
 const from=settings.selectedId;
 recoveryQueued=true;
 actionQueue=actionQueue.then(async()=>{
  while((busy||streaming)&&!stopped)await sleep(25);
  recoveryQueued=false;
  if(stopped||revision!==selectionRevision||settings.selectedId!==from||!stillFailed())return;
  acting=true;activeSelection=revision;
  const record=status.lastRecovery={from,failedTarget,failure,startedAt:new Date().toISOString()};
  try{
   // While every window is hidden, leave the failure pending for the normal
   // visibility check. Never retry at the capture frame rate.
   const visible=await Promise.all([...sessions.values()].map(c=>c.evaluate('!document.hidden').catch(()=>false)));
   if(!visible.some(Boolean)){record.waitingForVisible=true;return;}
   assertSelectionCurrent();
   const result=await actions.recover();
   await Promise.all([...sessions.values()].map(syncPanel));
   Object.assign(record,result,{completedAt:new Date().toISOString()});
   delete status.streamError;
   for(const [id,c]of sessions){
    if(!c.installed||c.ws.readyState!==1)continue;
    await reportMedia(c).catch(()=>{});
    await c.evaluate('window.__cwbPanelHost?.__cwbRuntimeError?.('+JSON.stringify(failure+'。'+result.message)+',"实时壁纸已停止更新",'+(!failedTarget||id===failedTarget)+');true').catch(()=>{});
   }
  }catch(error){
   if(error.code==='CWB_SELECTION_SUPERSEDED')record.superseded=true;
   else{
    record.error=error.message;record.retryAt=Date.now()+5000;
    status.streamError='实时故障恢复失败：'+error.message;
    for(const c of sessions.values())await c.evaluate('window.__cwbPanelHost?.__cwbRuntimeError?.('+JSON.stringify(status.streamError)+');true').catch(()=>{});
   }
  }finally{activeSelection=null;acting=false;if(!record.waitingForVisible)requestTargetTick();}
 });
}
async function applySelected({recovering=false,rollback=false}={}){
 let rollbackError;
 const started=performance.now(),timing=status.lastSwitch={selectedId:settings.selectedId,startedAt:new Date().toISOString(),targets:[]};
 timing.rollback=rollback;
 const selected=effectiveEntry(settings.library.find(e=>e.id===settings.selectedId));
 // A missing source must leave an existing healthy renderer untouched.
 if(selected&&!['webwallgl','realtime'].includes(selected.mode))await resolveAuthorizedMedia(root,settings,selected.file);
 const key=activeWallpaperKey();
 for(const [id,c]of sessions){
  assertSelectionCurrent();
  if(c.ws.readyState!==1)continue;
  const target={targetId:id};timing.targets.push(target);
  try{
   const defer=()=>{detachCapture(c);c.installed=false;c.activeKey=null;c.waitingForVisible=true;c.mediaActivity=null;target.waitingForVisible=true;};
   if((recovering||selected?.mode==='webwallgl')&&await c.evaluate('document.hidden')){defer();continue;}
   c.waitingForVisible=false;
   if(c.installed&&!c.localFallback&&!c.captureBlocked&&c.activeKey===key&&await c.evaluate('!!window.__codexWallpaperBridge?.ready&&!window.__codexWallpaperBridge?.error')){
    c.installed=true;target.reused=true;
    const stamp=selectionEpoch+':'+(activeSelection??selectionRevision);
    await c.evaluate('if(window.__cwbSelectionStamp==='+JSON.stringify(stamp)+')window.__cwbDesiredWallpaperId='+JSON.stringify(settings.selectedId)+';true');
    await syncPanel(c);
   }else{
    c.installed=false;c.activeKey=null;
    if(await mount(c,{id})===false){defer();continue;}
    c.activeKey=key;c.retryAt=0;c.failures=0;
   }
   target.readyAfterMs=performance.now()-started;
   if(recovering)await reportMedia(c).catch(()=>{});
  }catch(error){
   if(c.ws.readyState!==1){target.closed=true;continue;}
   c.installed=false;c.activeKey=null;
   target.error=timing.error=error.message;
   await discardPendingMedia(c);
   if(!rollback||error.code==='CWB_SELECTION_SUPERSEDED')throw error;
   rollbackError??=error;
  }
 }
 assertSelectionCurrent();
 if(rollbackError)throw rollbackError;
 if(selected&&!timing.targets.some(t=>t.readyAfterMs!==undefined))throw Object.assign(Error('未找到可验证壁纸的窗口'),{code:'CWB_NO_VISIBLE_TARGET'});
 timing.completedMs=performance.now()-started;timing.measurement='candidate readiness by target; not physical screen presentation';
 if(!selected)await stopRealtime();
 await configureMedia(settings.systemMedia);await automaticSurfaces?.refresh();
 assertSelectionCurrent();
}
mediaPower=createMediaPower({
 start:options=>startSystemMedia(root,{...options,onSpectrum:()=>mediaPower.spectrum()}),
 idleMs:2000,
 onError:error=>{status.mediaDeliveryError=error.message;},
 sessions:()=>[...sessions.values()].filter(c=>c.ws.readyState===1),
 send:async(c,kind,payload,renderer)=>{
  const packet=kind==='spectrum'&&payload.frames
   ? {frames:payload.frames.map(frame=>Array.isArray(frame)?{audioAvailable:true,bands:frame}:frame)}
   : payload;
  const deadline=Date.now()+750;
  if(kind==='spectrum'&&c.webPlayer?.pushSpectrum){
   if(c.webPlayer.id!==renderer)return false;
   return c.webPlayer.pushSpectrum(packet,deadline);
  }
  const data=JSON.stringify(packet);
  const method={metadata:'setSystemMedia',position:'setSystemPosition',spectrum:'setSystemSpectrum'}[kind];
  const expression=kind==='panel'
   ?'(()=>{const panel=document.getElementById("codex-wallpaper-controls");if(Date.now()>'+deadline+'||!panel?.__cwbSystemMedia)return false;panel.__cwbSystemMedia('+data+');return true})()'
   :'(()=>{const scene=window.__codexWallpaperBridge;if(Date.now()>'+deadline+'||!scene||scene.rendererId!=='+JSON.stringify(renderer)+'||!scene.'+method+')return false;scene.'+method+'('+data+');return true})()';
  const result=await c.call('Runtime.evaluate',{expression,returnByValue:true},undefined,750);
  if(result.exceptionDetails)throw Error(result.exceptionDetails.text||'Wallpaper media delivery failed');
  return result.result?.value===true;
 }
});
const configureMedia=async options=>{const effective=effectiveMediaSettings(wallpaperSettings({...settings,systemMedia:options}));try{await mediaPower.configure(effective);}finally{mediaPower.wake();}};
async function repairWallpaper(c,reloadOnly){
 const target=[...sessions].find(([,session])=>session===c);
 if(!target||await c.evaluate('document.hidden'))throw Error('请在需要恢复的 Codex 窗口里操作');
 try{
  if(await mount(c,{id:target[0]})===false)throw Error('当前壁纸尚未恢复，请稍后重试');
  c.activeKey=activeWallpaperKey();
 }catch(error){
  await discardPendingMedia(c);
  throw error;
 }
 if(reloadOnly)return;
 await reportMedia(c);
 try{await mediaPower.restart();}
 catch(error){throw Error('壁纸已重新加载，系统音频连接失败：'+error.message);}
}
async function maintainAccessories(c){
 return maintainWindow(c,{
  style:()=>c.evaluate('('+paintShell.toString()+')('+JSON.stringify(displaySettings(settings))+')'),
  panel:async()=>{
   previews?.dispose(c);c.token=randomUUID();
   await panels.install(c);
  }
 });
}
async function reportMedia(c){
 if(await c.evaluate('(()=>{const a=window.__cwbMediaActivity;if(a?.token!=='+JSON.stringify(c.token)+'||typeof a.report!=="function")return false;a.report();return true})()'))return;
 await c.evaluate('('+installMediaActivity.toString()+')('+JSON.stringify(c.token)+');true');
}
async function captureStatic(entry){
 const c=[...sessions.values()].find(c=>c.installed&&!c.localFallback);if(!c)throw Error('当前壁纸尚未显示，无法保存静态画面');let data;
 if(c.webPlayer){const old=await c.webPlayer.sample();await c.webPlayer.pause(false);try{await sleep(150);data=await c.webPlayer.signature();}finally{await c.webPlayer.pause(old.paused);}}
 else data=await evaluateAsync(c,'(()=>{const root=document.getElementById("codex-wallpaper-bridge-layer")?.shadowRoot,source=root?.querySelector("video,img,canvas");if(!source)throw Error("当前画面不可用");const canvas=document.createElement("canvas");canvas.width=source.videoWidth||source.naturalWidth||source.width;canvas.height=source.videoHeight||source.naturalHeight||source.height;if(!canvas.width||!canvas.height)throw Error("当前画面尚未加载");canvas.getContext("2d").drawImage(source,0,0);return canvas.toDataURL("image/png")})()');
 if(!data?.startsWith('data:image/png;base64,'))throw Error('静态画面生成失败，当前背景保持不变');const bytes=Buffer.from(data.split(',')[1],'base64');if(bytes.length<64||bytes.length>32*1024*1024)throw Error('静态画面大小异常');
 const file='media/still-'+entry.id+'-'+randomUUID()+'.png';await writeFile(path.join(root,file),bytes,{flag:'wx'});return file;
}
const actions=createActions(root,settings,applySelected,applyAppearance,{updater,assertSelectionCurrent,repairWallpaper,resetAdaptive:async()=>{
 const entry=settings.library.find(e=>e.id===settings.selectedId);
 for(const page of sessions.values())if(page.adaptive)await adjustPlayback(page,entry,null,{enabled:false});
},reconnectAudio:async c=>{
 if(!effectiveMediaSettings(wallpaperSettings(settings)).audio||c.webPlayer?.entryId!==settings.selectedId||c.mediaActivity?.audio===false)throw Error('当前场景未启用系统频谱。');
 await reportMedia(c);await mediaPower.restart();
},scanSurfaces:()=>{if(!automaticSurfaces)throw Error('页面适配服务尚未就绪，请稍后再试');return automaticSurfaces.scan();},configureMedia,captureStatic,updateFrameRate:async fps=>{let applied=false;for(const page of sessions.values())if(page.webPlayer?.entryId===settings.selectedId&&page.installed){await page.webPlayer.setFps(fps);page.adaptive=null;page.activeKey=activeWallpaperKey();applied=true;}return applied;},updateProperties:async values=>{let applied=false;for(const page of sessions.values())if(page.webPlayer?.entryId===settings.selectedId&&page.installed){await page.webPlayer.setProperties(values);page.activeKey=activeWallpaperKey();applied=true;}return applied;},setImportPreparing:value=>{importPreparing=value;},onImportProgress:async(c,progress)=>{if(c?.ws?.readyState===1)await c.evaluate('window.__cwbPanelHost?.__cwbImportProgress?.('+JSON.stringify(progress)+');true');},isSelectedHealthy:async c=>!!c?.installed&&[...sessions.values()].every(page=>page.waitingForVisible||!page.localFallback&&page.activeKey===activeWallpaperKey())&&!c.captureBlocked&&(!c.isRealtime||!!realtime&&!realtime.error&&!realtime.closed)&&await c.evaluate('!!window.__codexWallpaperBridge?.ready&&!window.__codexWallpaperBridge?.error'),nativeProfile:async(c,projectRoot)=>nativeFullProfile(projectRoot),controlMedia:async(command,sourceId)=>{if(!settings.systemMedia.enabled||!mediaPower.backend)throw Error('歌曲信息与播放控制未启用');await mediaPower.backend.control(command,{sourceId});}});
const releaseName=path.basename(path.dirname(codeRoot));
const taskbarHelper=path.join(/^release-[a-f0-9]{16}$/.test(releaseName)&&path.relative(path.join(root,'versions',releaseName),path.dirname(codeRoot))===''
 ?path.join(root,'launchers',releaseName):root,'Align-Taskbar.exe');
async function alignTaskbar(binding){if(appUrl!=='app://-/index.html'||process.platform!=='win32')return false;try{await stat(taskbarHelper)}catch{return false;}try{const args=['--apply','--port',String(port)];if(binding)args.push('--main-target',binding.targetId,'--browser-id',status.browserId,'--geometry',JSON.stringify(binding.geometry));const r=await promisify(execFile)(taskbarHelper,args,{windowsHide:true,timeout:8000});status.taskbar={updatedAt:new Date().toISOString(),result:r.stdout.trim()};return true;}catch(e){status.taskbar={error:e.message};return false;}}
let taskbarRunning=false,pendingMainBinding=null;
function scheduleTaskbar(binding=null){if(binding)pendingMainBinding=binding;if(taskbarRunning||stopped)return;taskbarRunning=true;const requested=pendingMainBinding;pendingMainBinding=null;void alignTaskbar(requested).then(ok=>{const c=requested&&sessions.get(requested.targetId);if(ok&&requested&&c?.loaderId===requested.loaderId)c.mainBindingPending=false;}).finally(()=>{taskbarRunning=false;if(pendingMainBinding&&!stopped)scheduleTaskbar();});}

function prepareLayer(size,mime,candidateId){
 window.__cwbPendingMedia?.dispose?.();document.getElementById('codex-wallpaper-bridge-pending')?.remove();
 const layer=document.createElement('div');layer.id='codex-wallpaper-bridge-pending';layer.setAttribute('aria-hidden','true');
 layer.style.cssText='position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:0';
 const shadow=layer.attachShadow({mode:'open'});
 const video=document.createElement(mime.startsWith('video/')?'video':'img');if(video.tagName==='VIDEO'){video.muted=true;video.loop=true;video.playsInline=true;video.preload='auto';video.disablePictureInPicture=true}video.tabIndex=-1;
 video.style.cssText='width:100%;height:100%;object-fit:cover;display:block;pointer-events:none';shadow.append(video);document.body.prepend(layer);
 const state=window.__cwbPendingMedia={installed:true,ready:false,mime,candidateId,transport:'native-media-blob',bytes:null};
 state.dispose=()=>{if(state.blobUrl)URL.revokeObjectURL(state.blobUrl);};
 state.sample=()=>{const q=video.getVideoPlaybackQuality?.();return {transport:state.transport,ready:state.ready,paused:video.paused,time:video.currentTime,width:video.videoWidth||video.naturalWidth,height:video.videoHeight||video.naturalHeight,quality:q?{total:q.totalVideoFrames,dropped:q.droppedVideoFrames}:null,hidden:document.hidden,focused:document.hasFocus()}};
 return true;
}

function startVideo(config){
 const state=window.__cwbPendingMedia,video=document.getElementById('codex-wallpaper-bridge-pending').shadowRoot.firstElementChild;
 state.blobUrl??=URL.createObjectURL(new Blob([state.bytes],{type:state.mime}));delete state.bytes;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),freeze=window.__cwbFrameFreeze(video,video.parentNode);
 const nextFrame=done=>{
  if(video.requestVideoFrameCallback){const id=video.requestVideoFrameCallback(()=>done());return ()=>video.cancelVideoFrameCallback(id);}
  video.addEventListener('timeupdate',done,{once:true});return ()=>video.removeEventListener('timeupdate',done);
 };
 const visibility=()=>{if(video.tagName!=='VIDEO')return;if(document.hidden||(config.pauseOnBlur&&!document.hasFocus())||reduced.matches){freeze.hold();video.pause();}else{freeze.release(nextFrame);video.play().catch(e=>{if(e.name!=='AbortError')state.error=String(e)})}};
 state.setPauseOnBlur=value=>{config.pauseOnBlur=!!value;visibility()};
 document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',visibility);window.addEventListener('blur',visibility);reduced.addEventListener('change',visibility);
 state.dispose=()=>{freeze.dispose();video.pause?.();video.removeAttribute('src');video.load?.();URL.revokeObjectURL(state.blobUrl);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',visibility);window.removeEventListener('blur',visibility);reduced.removeEventListener('change',visibility)};
 video.addEventListener('error',()=>{state.error=video.error?.message||'Video decode error'});
 video.addEventListener(video.tagName==='VIDEO'?'loadeddata':'load',()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=16;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(video,0,0,16,16);const data=ctx.getImageData(0,0,16,16).data;let r=0,g=0,b=0;for(let i=0;i<data.length;i+=4){r+=data[i];g+=data[i+1];b+=data[i+2]}r/=256;g/=256;b/=256;const l=.2126*r+.7152*g+.0722*b,dark=l<145;const tint=v=>Math.round(dark?v*.18:220+v*.12);state.palette={r:tint(r),g:tint(g),b:tint(b),dark};state.ready=true;visibility()},{once:true});video.src=state.blobUrl;video.load?.();return true;
}

async function discardPendingMedia(c){
 await c.evaluate('window.__cwbPendingMedia?.dispose?.();document.getElementById("codex-wallpaper-bridge-pending")?.remove();delete window.__cwbPendingMedia;true').catch(()=>{});
}
async function isolateFailure(c,target,failure,revision){
 if(process.env.CODEX_WALLPAPER_LOCAL_FALLBACK==='0')return false;
 const main=[...sessions].find(([id,page])=>page.mainWindow&&id===status.startup.mainFrame?.targetId)?.[0]??
  [...sessions].find(([,page])=>page.mainWindow)?.[0];
 const secondary=target.id!==main&&(testArg>=0||target.url.startsWith('app://-/detached-window.html'));
 const key=activeWallpaperKey(),selectedId=store.snapshot.selectedId;
 if(!await canIsolate({secondary,primary:sessions.get(main),selectedId,key}))return false;
 const {token,documentEpoch}=c;
 const current=()=>!stopped&&documentEpoch===c.documentEpoch&&c.ws.readyState===1&&token===c.token&&revision===selectionRevision&&sessions.get(target.id)===c;
 if(!current()||await c.evaluate('document.hidden')||!current())return true;
 await showWindowFallback(c,store.snapshot,failure,async entry=>{
  try{await mount(c,target,{fallback:entry,revision});}
  catch(error){
   if(current())await discardPendingMedia(c);
   throw error;
  }
 },current);
 return true;
}

async function maintainFallback(c,target,hidden,revision){
 const local=c.localFallback;
 if(!local)return;
 if(fallbackExpired(local,store.snapshot)||c.activeKey!==activeWallpaperKey()){
  c.installed=false;
  return;
 }
 // One visible retry. A failed attempt leaves the temporary layer intact.
 if(hidden||!local.retryAt||Date.now()<local.retryAt||revision!==selectionRevision)return;
 local.retryAt=null;
 try{await mount(c,target,{revision});}
 catch(error){
  if(error.code==='CWB_SELECTION_SUPERSEDED')throw error;
  local.reason=String(error.message).slice(0,240);
 }
}

async function mount(c,target,options={}){
 const initial=c.mainWindow&&!acting&&!c.installed&&!c.startupAttempted&&status.startup.mainReadyMs===null&&selectionRevision===0;
 if(initial)c.startupAttempted=true;
 const still=initial&&allowStill?firstStill:null;
 if(c.mainWindow)firstStill=null;
 let result;
 try{result=await mountLayer(c,target,{...options,still,initial});}
 catch(error){
  if(initial&&allowStill)await c.evaluate('window.__cwbStartupAppearance?.clearStill?.();true').catch(()=>{});
  throw error;
 }
 if(result!==false&&options.fallback===undefined&&c.localFallback){
  delete c.localFallback;
  await syncFallback(c).catch(()=>{});
 }
 return result;
}

async function mountLayer(c,target,{reconnect=false,fallback,revision,still,initial}={}){
 c.playbackReading=null;
 const temporary=fallback!==undefined,{documentEpoch}=c;
 await syncStartup(c);
 const ticket=revision??activeSelection??selectionRevision,selectionStamp=selectionEpoch+':'+ticket,token=c.token;
 const isCurrent=()=>!stopped&&ticket===selectionRevision&&c.token===token&&c.ws.readyState===1&&c.documentEpoch===documentEpoch;
 const assertCurrent=()=>{if(!isCurrent())throw Object.assign(Error('已跳过先前的选择'),{code:'CWB_SELECTION_SUPERSEDED'});};assertCurrent();

 const entry=effectiveEntry(temporary?fallback:settings.library.find(e=>e.id===settings.selectedId));
 let preResolved=null;
 if(entry&&!['webwallgl','realtime'].includes(entry.mode)&&c.reportedMissingError){
  preResolved=await resolveAuthorizedMedia(root,settings,entry.file);
 }
 const load=async file=>import('./'+file+'?v='+(await stat(path.join(codeRoot,file))).mtimeMs);
 const [{installNativeWidgets},{paintShell}]=await Promise.all([load('wallpaper-widgets.mjs'),load('wallpaper-style.mjs')]);
 const defer=initial&&entry?.mode==='webwallgl'&&process.env.CODEX_WALLPAPER_DEFER_PANEL!=='0';
 const controls=defer?panels.entry(c):'';
 // Early background paint must not import native app modules before React is
 // ready. The shell transition below activates the terminal adapter later.
 assertCurrent();await c.evaluate(controls+'window.__cwbInstallFx='+adapters.fx+';window.__cwbFrameFreeze='+installFrameFreeze.toString()+';window.__cwbDecorate='+decorateShell.toString()+';('+installSceneResourceCache.toString()+')();window.__cwbApplyWidgets=config=>{if(!document.querySelector("aside.app-shell-left-panel")||!document.querySelector("main[data-app-shell-main-surface],main[class*=\\"_MainContentSurface_\\"],main.main-surface"))return Promise.resolve({phase:"waiting-for-native-shell"});return ('+installNativeWidgets.toString()+')(config)};(()=>{const prefix='+JSON.stringify(selectionEpoch+':')+',stamp='+JSON.stringify(selectionStamp)+';if(!window.__cwbSelectionStamp?.startsWith(prefix)||Number(window.__cwbSelectionStamp.slice(prefix.length))<='+ticket+'){window.__cwbSelectionStamp=stamp;window.__cwbDesiredWallpaperId='+JSON.stringify(settings.selectedId||null)+';}return true})()');
 if(entry?.mode==='webwallgl'){
  const previous=c.webPlayer,next=await mountWebWallGL(c,entry,{dataRoot:root,config:displaySettings(settings),isCurrent,selectionStamp,reconnect,still,initial,allowStill});if(!next)return false;
  c.webPlayer=next;c.adaptive=null;await previous?.dispose();await stopRealtime();detachCapture(c);
  if(!c.localFallback||c.localFallback.selectedId!==entry.id){
   const sampled=next.palette??await c.evaluate('window.__codexWallpaperBridge.palette');
   const beforePalette=JSON.stringify(settings);
   settings.palette=retainPalette(entry.id,sampled);
   if(!acting&&!next.startup.reusedScene&&beforePalette!==JSON.stringify(settings))await saveConfig(root,settings);
  }
  await c.evaluate('('+paintShell.toString()+')('+JSON.stringify(displaySettings(settings))+')');
  if(!defer)await panels.install(c);
  c.installed=true;return;
 }
 if(!entry&&c.webPlayer){await c.webPlayer.dispose();c.webPlayer=null;}
 if(!entry){detachCapture(c);if(!temporary)await stopRealtime();await c.evaluate('window.__cwbDecorations?.dispose();window.__cwbWidgets?.dispose?.();delete window.__cwbWidgets;window.__codexWallpaperBridge?.dispose?.();window.__cwbThemeGuard?.dispose();window.__cwbLayout?.dispose?.();window.__cwbTranscriptPaint?.dispose();delete window.__cwbLayout;document.getElementById("codex-wallpaper-bridge-layer")?.remove();document.getElementById("codex-wallpaper-bridge-style")?.remove();window.__codexWallpaperBridge={disabled:true,sample:()=>({ready:false,disabled:true,paused:true})};true');await panels.install(c);c.installed=true;setImmediate(()=>global.gc?.());return}
 if(entry.mode==='realtime'){
  const source=await ensureRealtime(entry,isCurrent);
  let installed;
  try{
   assertCurrent();installed=await evaluateAsync(c,'('+installRealtime.toString()+')('+JSON.stringify(displaySettings(settings))+','+JSON.stringify(source.frame.toString('base64'))+','+JSON.stringify({name:source.name,fps:source.profile.fps,engine:source.kind||'wallpaper-engine',transport:source.transport||'window-capture-jpeg',selectionStamp,entryId:entry.id})+')');if(installed.superseded)throw Object.assign(Error('已跳过先前的选择'),{code:'CWB_SELECTION_SUPERSEDED'});assertCurrent();
  }catch(error){if(source!==realtime)await source.stop();throw error;}
  if(source!==realtime){const previous=realtime;realtime=source;realtimeKey=source.key;source.onFrame=()=>{if(source===realtime)scheduleStream(0);};if(previous)await previous.stop();}
  if(c.webPlayer){await c.webPlayer.dispose();c.webPlayer=null;}
  if(c.captureObjectId)await c.call('Runtime.releaseObject',{objectId:c.captureObjectId}).catch(()=>{});c.captureObjectId=(await c.call('Runtime.evaluate',{expression:'window.__codexWallpaperBridge',returnByValue:false})).result.objectId;
  settings.palette=retainPalette(entry.id,await c.evaluate('window.__codexWallpaperBridge.palette'));if(!acting)await saveConfig(root,settings);await c.evaluate('('+paintShell.toString()+')('+JSON.stringify(displaySettings(settings))+')');await panels.install(c);
   c.captureGeneration=(c.captureGeneration||0)+1;c.captureSource=source;c.hardwareDelivery=null;c.drawInFlight=0;c.captureBlocked=false;delete c.captureError;c.captureSentSequence=source.sequence;c.captureSequence=source.sequence;c.isRealtime=true;c.capturePaused=installed.paused;c.nextCapturePoll=0;c.reportedCaptureError=false;c.installed=true;return;
 }
 const resolved=preResolved||await resolveAuthorizedMedia(root,settings,entry.file);
 const mediaPath=resolved.path,info=resolved.info,fileBacked=entry.mime?.startsWith('video/'),mediaLimit=fileBacked?Number.MAX_SAFE_INTEGER:Math.min(128*1024*1024,entry.limits?.maxBytes||32*1024*1024);
 if(info.size>mediaLimit)throw Error('Unsupported local media path or size');
 if(!temporary){status.mediaBytes=info.size;status.phase='loading-lightweight-video';delete status.error;void save();}
 assertCurrent();
 const candidateId='media-'+randomUUID();await c.evaluate('('+prepareLayer.toString()+')('+info.size+','+JSON.stringify(entry.mime)+','+JSON.stringify(candidateId)+')');
 const key=createHash('sha256').update(JSON.stringify([mediaPath,info.size,info.mtimeMs,info.ctimeMs])).digest('hex');
 if(fileBacked){await bindMediaFile(c,root,entry.file,candidateId,{isCurrent,settings});}
 else if(!await callSceneResourceCache(c,'cached',[key,info.size,{media:true,candidateId}],{isCurrent})){
  const handle=candidateId;let bytes;
  try{assertCurrent();bytes=await readFile(mediaPath);const after=await resolveAuthorizedMedia(root,settings,entry.file);if(after.path!==mediaPath||after.info.size!==info.size||after.info.mtimeMs!==info.mtimeMs||after.info.ctimeMs!==info.ctimeMs||bytes.length!==info.size)throw Error('壁纸素材在加载时改变，请重试');await c.evaluate('window.__cwbSceneResources.begin('+JSON.stringify(handle)+','+JSON.stringify(key)+','+bytes.length+');true');
   for(let offset=0;offset<bytes.length;offset+=4*1024*1024){assertCurrent();await c.evaluate('window.__cwbSceneResources.receive('+JSON.stringify(handle)+','+JSON.stringify(bytes.subarray(offset,offset+4*1024*1024).toString('base64'))+','+offset+');true');}
   assertCurrent();await callSceneResourceCache(c,'complete',[handle,{media:true,candidateId}],{isCurrent});
  }finally{bytes=null;await c.evaluate('window.__cwbSceneResources?.abort('+JSON.stringify(handle)+');true').catch(()=>{});}
 }
 assertCurrent();
 await c.evaluate('('+startVideo.toString()+')('+JSON.stringify(displaySettings(settings))+')');
 for(let i=0;i<40;i++){
  const current=await c.evaluate('({error:window.__cwbPendingMedia?.error,...window.__cwbPendingMedia?.sample()})');
  if(current.error){await c.evaluate('window.__cwbPendingMedia?.dispose?.();document.getElementById("codex-wallpaper-bridge-pending")?.remove();delete window.__cwbPendingMedia;true');throw Error(current.error);}
  if(current.ready){assertCurrent();const accepted=await c.evaluate('(()=>{if(window.__cwbSelectionStamp!=='+JSON.stringify(selectionStamp)+'||window.__cwbDesiredWallpaperId!=='+JSON.stringify(settings.selectedId)+')return false;const old=window.__codexWallpaperBridge;old?.dispose?.();document.getElementById("codex-wallpaper-bridge-layer")?.remove();const pending=document.getElementById("codex-wallpaper-bridge-pending");pending.id="codex-wallpaper-bridge-layer";window.__codexWallpaperBridge=window.__cwbPendingMedia;delete window.__cwbPendingMedia;return true})()');if(!accepted)throw Object.assign(Error('已跳过先前的选择'),{code:'CWB_SELECTION_SUPERSEDED'});
   if(c.webPlayer){await c.webPlayer.dispose();c.webPlayer=null;}
   detachCapture(c);
   if(!temporary){
    await stopRealtime();
    settings.palette=retainPalette(entry.id,await c.evaluate('window.__codexWallpaperBridge.palette'));
    if(!acting){
     const actual=settings.library.find(e=>e.id===entry.id);
     if(actual?.file&&!['webwallgl','realtime'].includes(actual.mode)&&!actual.needsRunConfirmation)settings.realtimeFallbackId=entry.id;
     await saveConfig(root,settings);
    }
   }
   await c.evaluate('('+paintShell.toString()+')('+JSON.stringify(displaySettings(settings))+')');await panels.install(c);c.installed=true;setImmediate(()=>global.gc?.());return
  }
  await sleep(100);
 }
 await c.evaluate('window.__cwbPendingMedia?.dispose?.();document.getElementById("codex-wallpaper-bridge-pending")?.remove();delete window.__cwbPendingMedia;true');throw Error('Lightweight video did not decode a first frame');
}

// Searches may read in parallel with playback. Only preference writes join
// the same ordered queue as selection, automatic rotation and recovery.
function queueEngineSearch(c,req,reply,fail){
 c.engineSearchQueue=(c.engineSearchQueue||Promise.resolve()).then(async()=>{
  try{
   const {search,result}=await actions.searchEngine(req,c);
   await new Promise((resolve,reject)=>{
    actionQueue=actionQueue.then(async()=>{
     while((busy||streaming)&&!stopped)await sleep(25);
     if(stopped){reject(Error('壁纸宿主已停止'));return;}
     acting=true;
     try{if(c.ws.readyState!==1)throw Error('搜索窗口已断开');await actions.commitEngineSearch(search);resolve();}
     catch(error){reject(error);}
     finally{acting=false;}
    });
   });
   await reply({ok:true,...result});
  }catch(error){await fail(error);}
 });
}

function announceSelection(c,req){
 if(!actions.isSelectionIntent(c,req))return null;
 const ticket=++selectionRevision;
 rotationAt=Date.now()+(settings.rotation.intervalSeconds||60)*1000;
 const desired=req.action==='select'?'window.__cwbDesiredWallpaperId='+JSON.stringify(req.selectedId)+';':'';
 for(const page of sessions.values()){
  page.evaluate('window.__cwbStartupAppearance?.clearStill?.();window.__cwbSelectionStamp='+JSON.stringify(selectionEpoch+':'+ticket)+';'+desired+'true').catch(()=>{});
 }
 return ticket;
}

function queuePanelAction(c,req,reply,fail){
 let queuedImport;
 try{queuedImport=actions.beginImport(c,req);}
 catch(error){void fail(error);return;}
 if(['wallpaper-repair','audio-reconnect'].includes(req.action))void reply({accepted:true});
 // Reserve before enqueueing so a newer selection can supersede work in flight.
 const ticket=announceSelection(c,req);
 actionQueue=actionQueue.then(async()=>{
  while(busy||streaming)await sleep(25);
  if(ticket!==null&&ticket!==selectionRevision){
   actions.discardQueuedImport(queuedImport);
   await reply({ok:true,superseded:true});
   return;
  }
  acting=true;activeSelection=ticket??selectionRevision;
  const before=store.version;
  try{
   const result=await actions(c,req);
   if(['wallpaper-repair','audio-reconnect','surface-rescan','media-relocate'].includes(req.action)&&!result.cancelled){
    result.verifiedAfter=Date.now();
    schedulePoll(450);
   }
   if(store.version!==before&&result.config)await syncPanel(c);
   await reply({ok:true,...result});
  }catch(error){
   if(error.code==='CWB_SELECTION_SUPERSEDED')await reply({ok:true,superseded:true});
   else await fail(error);
  }finally{
   if(store.version!==before)await Promise.all([...sessions.values()].filter(page=>page!==c).map(syncPanel));
   if(ticket!==null||activeSelection!==selectionRevision)requestTargetTick();
   await reportMedia(c).catch(()=>{});
   activeSelection=null;acting=false;
  }
 });
}

let storageScan,observedAt=0;
async function inspectHealth(req){
 const after=Number.isSafeInteger(req.after)&&req.after>0?req.after:0;
 const deadline=Date.now()+(after?6500:1500);
 // A status write is not a new renderer sample. Only a completed poll counts.
 while((acting||busy||observedAt<after)&&Date.now()<deadline)await sleep(60);
 if(acting||busy||observedAt<after)throw Error('等待新的窗口状态，请稍后复查。');
 if(req.selectedId!==undefined&&req.selectedId!==settings.selectedId)throw Error('当前壁纸已切换，请重新检查。');
 return checkHealth(root,wallpaperSettings(settings),status,{
  version:packageVersion,codeRoot,media:mediaPower?.backend?.state,power:mediaPower?.snapshot(),sessions,after
 });
}
function handleBinding(c,targetId,event){
 let message,req;
 try{
  message=JSON.parse(event.data);
  if(message.method!=='Runtime.bindingCalled'||sessions.get(targetId)!==c)return;
  const {name,payload}=message.params;
  if(name!=='__cwbMediaActivitySend'&&name!=='__codexWallpaperSend')return;
  req=JSON.parse(payload);
  if(req?.token!==c.token)return;
  if(name==='__cwbMediaActivitySend'){c.mediaActivity=req;mediaPower.wake();return;}
 }catch{return;}
 if(req.action==='panel-load'){
  void panels.load(c,message.params.executionContextId);return;
 }
 if(req.action==='startup-observation'){
  if(c.experience===status.startup.experience&&c.experience&&['interactive','still','panel'].includes(req.phase)&&
     recordExperience(c.experience,req.phase,performance.now()-startupClock))void save();
  return;
 }
 if(req.action==='library-preview'&&previews){
  const token=c.token,context=message.params.executionContextId;
  previews.request(c,req,result=>{
   if(stopped||sessions.get(targetId)!==c||c.token!==token)return;
   const guard='window.__cwbPanelHost?.__cwbToken==='+JSON.stringify(token);
   void c.evaluate(guard+'&&window.__cwbReply?.('+req.id+','+JSON.stringify(result)+');true',context).catch(()=>{});
  });
  return;
 }
 const token=c.token;
 const reply=result=>{
  if(token!==c.token||sessions.get(targetId)!==c)return;
  const response=result.config?{...result,config:wallpaperSettings(result.config)}:result;
  return c.evaluate('window.__cwbReply?.('+Number(req.id)+','+JSON.stringify(response)+');true',message.params.executionContextId).catch(()=>{});
 };
 const fail=error=>reply({ok:false,error:error.message,code:error.code});
 if(req.action==='health-check'){
  void reply({accepted:true});
  void inspectHealth(req).then(health=>reply({ok:true,health}),()=>fail(Error('暂时无法确认当前壁纸状态，请稍后重新检查。')));
  return;
 }
 if(req.action==='storage-inspect'){
  // Share concurrent reads across windows without occupying the action queue.
  storageScan??=inspectStorage(root,store.snapshot).finally(()=>{storageScan=null;});
  void storageScan.then(storage=>reply({ok:true,storage}),()=>fail(Error('无法读取存储用量，请重试。')));
  return;
 }
 // Cancellation and native pickers must not wait behind the work they control.
 if(req.action==='import-cancel'){
  void actions(c,req).then(result=>reply({ok:true,...result}),fail);
  return;
 }
 if(req.action==='engine-list'){queueEngineSearch(c,req,reply,fail);return;}
 if(req.action==='engine-pick-folder'){
  if(c.pickingFolder){void reply({ok:false,error:'已有文件夹选择窗口正在打开'});return;}
  c.pickingFolder=true;
  void actions.pickEngineFolder().then(result=>reply({ok:true,...result}),fail).finally(()=>{c.pickingFolder=false;});
  return;
 }
 queuePanelAction(c,req,reply,fail);
}


async function tick(){
 if(busy||stopped||acting||streaming)return;busy=true;
 const tickRevision=selectionRevision;
 let heartbeat;
 try{
  const list=await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(2000)})).json();
  const targets=list.filter(t=>t.type==='page'&&(t.url===appUrl||(appUrl==='app://-/index.html'&&t.url.startsWith('app://-/detached-window.html')))).sort((a,b)=>Number(b.url===appUrl)-Number(a.url===appUrl));
  const observations=[];status.targets=observations;
  // On a cold launch, prepare only the saved selection while waiting for
  // the app. A hot attach can reuse a live player without touching its package.
  if(!targets.length){
   if(allowStill&&!firstStill&&!selectionRevision&&status.startup.mainReadyMs===null)
    firstStill=prepareStartupStill(settings.library.find(e=>e.id===settings.selectedId)).catch(()=>null);
   await stopRealtime();
  }
  for(const [id,c]of sessions)if(!targets.some(t=>t.id===id)){await actions.disposeOwner(c);await c.webPlayer?.dispose();c.webPlayer=null;await clearStartupAppearance(c);c.close();sessions.delete(id);mediaPower.wake();}
  for(const target of targets){
   if(target.url===appUrl)markMain('main-target-listed',target.id);
   const targetState={targetId:target.id,url:target.url,installed:false,ready:false,phase:'waiting-for-shell'};observations.push(targetState);
   if(!new RegExp('^ws://127\\.0\\.0\\.1:'+port+'/devtools/page/[A-Za-z0-9-]+$').test(target.webSocketDebuggerUrl))continue;
   let c=sessions.get(target.id);
   if(!c||c.ws.readyState!==1){
    c=await connectCdp(target.webSocketDebuggerUrl,{timeoutMs:1250}).catch(error=>{
     Object.assign(targetState,{phase:'target-reconnecting',error:error.message});return null;
    });
    if(!c)continue;
    if(target.url===appUrl)markMain('main-target-connected',target.id);
    sessions.set(target.id,c);c.token=randomUUID();
    c.ws.addEventListener('close',()=>{previews?.dispose(c);void actions.disposeOwner(c);},{once:true});
    c.ws.addEventListener('message',event=>handleBinding(c,target.id,event));
   }
   c.mainWindow=target.url===appUrl;
   if(!c.startupNavigationObserved){
    c.startupNavigationObserved=true;
    c.ws.addEventListener('message',event=>{let message;try{message=JSON.parse(event.data)}catch{return;}if(message.method==='Page.frameNavigated'&&!message.params.frame.parentId){c.documentEpoch=(c.documentEpoch||0)+1;delete c.pendingPanel;previews?.dispose(c);requestTargetTick();}});
   }
   // Queue independent reads and document setup together. A busy renderer
   // can otherwise delay each round trip by a whole startup task.
   const enablePage=c.pageEnabled?null:c.call('Page.enable').then(()=>{c.pageEnabled=true;});
   // Background/layout/panel adapters all observe later shell additions. Mount
   // as soon as the app document exists instead of waiting for React's sidebar.
   const [page,tree]=await Promise.all([
    c.evaluate('(()=>{const shell=!!document.querySelector("aside.app-shell-left-panel")&&!!document.querySelector("main[data-app-shell-main-surface],main[class*=\\"_MainContentSurface_\\"],main.main-surface");return {url:location.href,hidden:document.hidden,body:!!document.body&&!!document.head,shell,visibleGeometry:shell&&!document.hidden?{x:screenX,y:screenY,width:outerWidth,height:outerHeight,dpr:devicePixelRatio}:null};})()'),
    c.call('Page.getFrameTree'),enablePage,syncStartup(c)
   ]);
   if(!page.body||page.url!==target.url||tree.frameTree.frame.url!==target.url)continue;
   if(target.url===appUrl&&!page.hidden)markMain('main-document-visible',target.id);
   if(c.loaderId!==tree.frameTree.frame.loaderId){
    previews?.dispose(c);c.token=randomUUID();
    await Promise.all(['__cwbMediaActivitySend','__codexWallpaperSend'].map(name=>c.call('Runtime.addBinding',{name})));
    c.loaderId=tree.frameTree.frame.loaderId;c.startupAttempted=false;delete c.lastRepair;delete c.localFallback;c.installed=false;c.captureBlocked=false;c.failed=false;c.retryAt=0;c.failures=0;c.reportedMissingError=false;c.mediaActivity=null;c.needsTaskbar=true;c.mainBindingPending=true;c.shellObserved=false;c.readyObserved=false;startupEvent('page-ready',target.id);
    if(c.mainWindow&&status.startup.mainReadyMs===null){
     c.experience=status.startup.experience=createExperience(target.id);
     void c.evaluate('('+watchStartup.toString()+')('+JSON.stringify(c.token)+');true').catch(()=>{});
    }
   }
   if(c.mainBindingPending&&c.needsTaskbar&&target.url===appUrl&&page.visibleGeometry){
    c.needsTaskbar=false;
    scheduleTaskbar({targetId:target.id,loaderId:c.loaderId,geometry:page.visibleGeometry});
   }
   if(page.shell&&!c.shellObserved){c.shellObserved=true;startupEvent('shell-ready',target.id);if(c.installed)await c.evaluate('window.__cwbApplyWidgets?.('+JSON.stringify(displaySettings(settings))+');window.__cwbPanelHost?.__cwbPlace?.();true');}
   if(c.retryAt&&Date.now()<c.retryAt){Object.assign(targetState,{phase:'background-retrying',error:c.lastError,retryAt:new Date(c.retryAt).toISOString()});continue;}
   try{
    if(c.waitingForVisible&&page.hidden){Object.assign(targetState,{phase:'waiting-for-visible-page',hidden:true});continue;}
    c.waitingForVisible=false;
    await maintainFallback(c,target,page.hidden,tickRevision);
    if(c.installed&&c.activeKey!==activeWallpaperKey())c.installed=false;
    if(!page.hidden&&realtime?.error&&c.captureSource===realtime){
     const source=realtime;
     Object.assign(targetState,{phase:'realtime-source-error',error:source.error,wallpaperId:settings.selectedId});
     queueRecovery(source.error,()=>realtime===source,target.id,tickRevision);
     continue;
    }
    if(c.installed&&c.isRealtime&&c.captureSource===realtime&&c.captureBlocked){
     Object.assign(targetState,{phase:'renderer-quarantined',error:c.captureError});continue;
    }
    if(c.webPlayer&&c.installed){
     const failure=await c.evaluate('window.__codexWallpaperBridge?.error');
     if(failure){
      const player=c.webPlayer;
      const isolated=await isolateFailure(c,target,failure,tickRevision);
      if(!isolated||!c.localFallback){
       Object.assign(targetState,{phase:'renderer-error',error:failure,wallpaperId:settings.selectedId});
       if(!isolated)queueRecovery('WebGL 场景错误：'+failure,()=>sessions.get(target.id)===c&&c.webPlayer===player,target.id,tickRevision);
       continue;
      }
     }
    }
    if(c.installed){
     try{c.installed=await maintainAccessories(c);}
     catch(error){targetState.accessoryError=error.message;}
    }
    if(!c.installed){
     const mountStart=performance.now();
     if(target.url===appUrl)markMain('main-mount-started',target.id);
     if(await mount(c,target,{reconnect:!c.webPlayer})===false){Object.assign(targetState,{phase:'waiting-for-visible-page',hidden:true});continue;}
     if(target.url===appUrl)markMain('main-mount-complete',target.id);
     c.mountMs=performance.now()-mountStart;c.activeKey=activeWallpaperKey();
    }
    if(c.localFallback||(c.fallbackNotice&&c.fallbackNotice!=='null'))await syncFallback(c).catch(error=>{targetState.accessoryError=error.message;});
    const observed=await c.evaluate('(()=>{const value=window.__codexWallpaperBridge?.sample();return value?{...value,hidden:document.hidden,controls:window.__cwbPanelHost?.__cwbEntryState?.()||{visible:false,placement:"missing"},terminalTheme:window.__cwbWidgets?.status,viewportWidth:innerWidth,viewportHeight:innerHeight,windowGeometry:{x:screenX,y:screenY,width:outerWidth,height:outerHeight,dpr:devicePixelRatio}}:null})()');
    if(!observed){c.installed=false;continue}
    targetState.phase=observed.disabled?'background-disabled':observed.mode==='realtime'?(realtime?.error?'realtime-source-error':observed.paused?'realtime-capture-paused':realtime?.kind!=='chromium-web'&&Date.now()-(observed.lastFrameAt||0)>10000?'realtime-no-new-frames':'realtime-capture-active'):'background-rendered';Object.assign(targetState,{installed:true,wallpaperId:settings.selectedId,...observed,mountMs:c.mountMs,webglStartup:c.webPlayer?.startup,...(c.isRealtime?{delivery:c.captureTiming,deliveryError:c.captureError,hardwareFallback:realtime?.hardwareFailure}:{} )});
    if(c.localFallback){
     targetState.localFallback=fallbackStatus(c);
     targetState.wallpaperId=c.localFallback.displayedId;
     targetState.selectedId=c.localFallback.selectedId;
    }
    if(targetReady(targetState)){
     if(!c.readyObserved){c.readyObserved=true;startupEvent('page-wallpaper-ready',target.id);}
     const first=status.startup.firstReadyMs===null,main=target.url===appUrl&&status.startup.mainReadyMs===null;
     if(first){status.startup.firstReadyMs=performance.now()-startupClock;startupEvent('first-wallpaper-ready',target.id);}
     if(main){
      status.startup.mainReadyMs=performance.now()-startupClock;startupEvent('main-wallpaper-ready',target.id);
      const experience=status.startup.experience;
      if(experience&&experience.targetId===target.id&&targetState.wallpaperId===status.startup.selection&&!observed.hidden){
       if(c.webPlayer?.startup?.reusedScene)experience.reusedScene=true;
       else if(observed.mode==='webwallgl'||observed.mode==='realtime'||observed.transport==='native-media-file')
        recordExperience(experience,'dynamic',status.startup.mainReadyMs);
      }
      status.startup.mainFrame={targetId:target.id,at:new Date().toISOString(),selection:settings.selectedId,disabled:!!observed.disabled};
     }
     // Only startup needs the first frame ahead of metrics and optional windows.
     if(first||main){
      const publishing=publishTargets(observations);
      if(main)void publishing.then(()=>{if(!statusWriter.error)startupEvent('main-status-written',target.id);});
     }
     // A slow secondary page can outlast the launcher's 12s freshness limit.
     // Only report progress after seeing a ready page in this poll.
     heartbeat??=setInterval(()=>{if(!stopped&&!browserRecovering)void publishTargets(observations);},4000);
    }
    if(targetReady(targetState)&&c.mainBindingPending&&!taskbarRunning&&page.shell&&target.url===appUrl&&observed.hidden===false){c.needsTaskbar=false;scheduleTaskbar({targetId:target.id,loaderId:c.loaderId,geometry:observed.windowGeometry});}
    else if(targetReady(targetState)&&c.needsTaskbar){c.needsTaskbar=false;scheduleTaskbar();}
    if(c.lastRepair)targetState.lastRepair=c.lastRepair;
    await reportMedia(c).catch(error=>{targetState.subscriptionError=error.message;});
    if(observed.width&&observed.height){
     const entry=settings.library.find(e=>e.id===targetState.wallpaperId);
     if(settings.adaptivePlayback===true||c.adaptive){
      try{
       observed.adaptive=await adjustPlayback(c,entry,observed,{enabled:settings.adaptivePlayback===true,media:mediaPower?.backend?.state});
       if(observed.adaptive)observed.configuredFps=observed.adaptive.limit;
      }catch{targetState.adaptiveError='无法调整帧率，将在下次采样重试。';}
     }
     const metrics=playbackMetrics(entry,observed,c.playbackReading);c.playbackReading=metrics.reading;targetState.playback=metrics.data;const note=metrics.text;
     await c.evaluate('document.getElementById("codex-wallpaper-controls")?.__cwbCaptureStats?.('+JSON.stringify(note)+');true');
    }

    c.failures=0;c.retryAt=0;c.reportedMissingError=false;delete status.error;
   }catch(error){c.installed=false;if(error.code==='CWB_SELECTION_SUPERSEDED'){c.retryAt=0;Object.assign(targetState,{phase:'selection-superseded'});continue;}if(error.code==='CWB_MEDIA_MISSING'){try{const hasControls=await c.evaluate('!!document.getElementById("codex-wallpaper-controls")');if(!hasControls){await panels.install(c);}if(!c.reportedMissingError){c.reportedMissingError=true;await c.evaluate('document.getElementById("codex-wallpaper-controls")?.__cwbRuntimeError?.('+JSON.stringify(error.message)+',"壁纸原文件不可用",false);true');}}catch{}}c.failures=(c.failures||0)+1;c.retryAt=Date.now()+Math.min(30000,1000*2**Math.min(c.failures-1,5));c.lastError=error.message;Object.assign(targetState,{phase:'background-retrying',error:error.message,retryAt:new Date(c.retryAt).toISOString()});}
  }
  delete status.syncError;
  await publishTargets(observations);
  observedAt=Date.now();
 }catch(error){const ready=status.targets.find(targetReady);status.phase=ready?.phase||'waiting-for-cdp';if(ready)status.syncError=error.message;else status.error=error.message;void save()}
 finally{clearInterval(heartbeat);busy=false}
}
async function publishTargets(observations){
 if(stopped)return;
 status.targets=observations;const usable=observations.filter(targetReady);status.phase=usable.some(t=>t.phase==='realtime-capture-active')?'realtime-capture-active':usable.find(t=>t.phase==='background-rendered')?.phase||usable[0]?.phase||(observations.length?'background-retrying':'waiting-for-target');status.targetErrors=observations.filter(t=>t.error).map(t=>({targetId:t.targetId,error:t.error}));status.selectedId=store.snapshot.selectedId;status.configRevision=store.version;status.source=realtime?(realtime.transport||'native-window-capture-jpeg'):usable.some(t=>t.mode==='webwallgl')?'sandboxed-webwallgl':usable.some(t=>t.transport==='native-media-file')?'native-media-file':'native-media-blob';status.realtime=realtime?{engine:realtime.kind||'wallpaper-engine',browserPid:realtime.browserPid,starting:realtime.starting,sourceWindow:realtime.name,sequence:realtime.sequence,lastFrameAt:realtime.lastFrameAt,hwnd:realtime.hwnd,error:realtime.error,profile:realtime.profile,desktop:realtime.desktop}:null;return save();
}
let rotationAt=0,rotationKey='',rotating=false;
rotationTimer=setInterval(()=>{
 const key=JSON.stringify([settings.rotation,settings.selectedId]);
 if(rotationKey!==key){rotationKey=key;rotationAt=Date.now()+(settings.rotation.intervalSeconds||60)*1000;}
 if(!settings.rotation.enabled||rotating||Date.now()<rotationAt||busy||acting||streaming)return;
 const expectedRevision=selectionRevision,expectedId=settings.selectedId;rotating=true;actionQueue=actionQueue.then(async()=>{
  let acquired=false;
  try{
   while((busy||streaming)&&!stopped)await sleep(25);if(stopped||!settings.rotation.enabled||expectedRevision!==selectionRevision||expectedId!==settings.selectedId)return;
   acting=true;acquired=true;
   const active=await Promise.all([...sessions.values()].map(c=>c.evaluate('!document.hidden&&document.hasFocus()').catch(()=>false)));
   if(!active.some(Boolean)||expectedRevision!==selectionRevision||expectedId!==settings.selectedId)return;
   activeSelection=++selectionRevision;const result=await actions(null,{action:'rotation-next'});status.rotation=result.rotation;
   if(result.rotation?.allFailed)status.rotationError=result.message;
   for(const c of sessions.values())await c.evaluate('document.getElementById("codex-wallpaper-controls")?.__cwbRenderConfig?.('+JSON.stringify(wallpaperSettings(settings))+');true');
   rotationAt=Date.now()+(settings.rotation.intervalSeconds||60)*1000;if(!result.rotation?.allFailed)delete status.rotationError;
  }catch(error){if(error.code!=='CWB_SELECTION_SUPERSEDED')status.rotationError=error.message;rotationAt=Date.now()+(settings.rotation.intervalSeconds||60)*1000;}
  finally{if(acquired){acting=false;activeSelection=null;}rotating=false;}
 });
},1000);rotationTimer.unref();
let targetWakePending=false,pollStarted=false;
function schedulePoll(delay){clearTimeout(timer);if(!stopped){timer=setTimeout(poll,delay);timer.unref();}}
function requestTargetTick(){if(stopped)return;targetWakePending=true;if(pollStarted&&!busy)schedulePoll(0);}
const browserEvent=event=>{let message;try{message=JSON.parse(event.data)}catch{return;}const info=message.params?.targetInfo;
 if(info?.type==='page'&&info.url===appUrl)markMain('main-target-announced',info.targetId);
 if(['Target.targetCreated','Target.targetInfoChanged'].includes(message.method)&&info?.type==='page'&&(info.url===appUrl||(appUrl==='app://-/index.html'&&info.url.startsWith('app://-/detached-window.html'))))requestTargetTick();
 if(message.method==='Target.targetDestroyed'&&sessions.has(message.params.targetId))requestTargetTick();
};
async function watchBrowser(client){
 client.ws.addEventListener('message',browserEvent);
 const disconnected=()=>{if(!stopped&&client===browserLifetime)void recoverBrowser();};
 client.ws.addEventListener('close',disconnected,{once:true});
 if(client.ws.readyState!==1){disconnected();return;}
 try{await client.call('Target.setDiscoverTargets',{discover:true},undefined,1500);delete status.targetDiscoveryError;}
 catch(error){status.targetDiscoveryError=error.message;}
}
async function recoverBrowser(){
 if(browserRecovering)return;
 browserRecovering=true;
 const recovery=status.browserRecovery={state:'reconnecting',attempts:0,startedAt:new Date().toISOString()};
 void save();
 try{
  // During Windows standby the loopback endpoint can be frozen while the
  // original app is still alive. Only extend retries for that launcher PID.
  // Signal 0 probes existence. A PID alone never authorizes a connection.
  const waits=[100,300,650,1000];
  if(clientPid)waits.push(...Array(24).fill(3000));
  for(const wait of waits){
   await sleep(wait);if(stopped)return;
   if(clientPid){
    try{process.kill(clientPid,0);}
    catch(error){if(error.code==='ESRCH'){recovery.state='client-exited';await stop('browser-disconnected');return;}}
   }
   recovery.attempts++;
   try{
    const timeout=recovery.attempts>4?2000:600;
    const reply=await fetch(versionUrl,{signal:AbortSignal.timeout(timeout),redirect:'error'});
    if(!reply.ok)throw Error('HTTP '+reply.status);
    if((await reply.json()).webSocketDebuggerUrl!==version.webSocketDebuggerUrl){await stop('browser-replaced');return;}
    const client=await connectCdp(version.webSocketDebuggerUrl,{timeoutMs:Math.max(650,timeout)});
    if(stopped){client.close();return;}
    browserLifetime=client;await watchBrowser(client);
    if(client.ws.readyState!==1)continue;
    recovery.state='reconnected';recovery.finishedAt=new Date().toISOString();delete recovery.error;
    requestTargetTick();void save();return;
   }catch(error){recovery.error=error.message;void save();}
  }
  recovery.state='failed';await stop('browser-disconnected');
 }finally{browserRecovering=false;}
}
await watchBrowser(browserLifetime);
void save();await tick();
// Keep the first shell/wallpaper frame ahead of optional document integration.
async function ensureSurfaces(){
 if(stopped||browserLifetime.ws.readyState!==1||automaticSurfaces||surfaceConnecting)return;
 surfaceConnecting=true;
 let next;
 try{
  const surfaceBrowser=await connectCdp(version.webSocketDebuggerUrl,{timeoutMs:1000});
  if(stopped){surfaceBrowser.close();return;}
  next=createAutomaticSurfaces(surfaceBrowser,{appUrl,getConfig:()=>{const c=displaySettings(settings);return {enabled:!!settings.selectedId&&c.enabled!==false,palette:c.palette,visual:c.visual,surfaceSync:c.surfaceSync};},onStatus:value=>{status.automaticSurfaces=value;}});
  surfaceBrowser.ws.addEventListener('close',()=>{if(automaticSurfaces===next){automaticSurfaces=null;void next.dispose().catch(()=>{});requestTargetTick();}},{once:true});
  await next.start();
  if(stopped||surfaceBrowser.ws.readyState!==1){await next.dispose();return;}
  automaticSurfaces=next;
 }catch(error){status.automaticSurfaces={error:error.message};await next?.dispose().catch(()=>{});}
 finally{surfaceConnecting=false;}
}
await ensureSurfaces();
await configureMedia(settings.systemMedia).catch(()=>{});
const primaryPending=()=>{const main=status.targets.filter(t=>t.url===appUrl);return main.length?main.some(t=>!targetReady(t)):!status.targets.some(targetReady);};
async function poll(){if(stopped)return;if(busy||acting||streaming||browserRecovering){schedulePoll(targetWakePending?250:5000);return;}targetWakePending=false;await tick();void ensureSurfaces();if(!stopped)schedulePoll(targetWakePending?0:primaryPending()?250:5000);}
pollStarted=true;if(!stopped)schedulePoll(targetWakePending?0:primaryPending()?250:5000);
