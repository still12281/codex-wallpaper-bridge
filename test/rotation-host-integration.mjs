// Actual host/queue and isolated browser. Never connects to the user's Codex.
import {mkdtemp,mkdir,writeFile,readFile,rename} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:net';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {connectCdp} from '../src/cdp-client.mjs';import {defaultSettings,findFFmpeg,getDataRoot} from '../src/runtime-paths.mjs';
import {describeProject} from '../src/realtime-source.mjs';
const temp=await mkdtemp(path.join(os.tmpdir(),'cwb-rotation-host-')),data=path.join(temp,'data'),project=path.join(temp,'scene');await mkdir(data);await mkdir(path.join(data,'media'));await mkdir(project);
const pause=ms=>new Promise(r=>setTimeout(r,ms));async function until(check,ms=30000){const end=Date.now()+ms;while(Date.now()<end){try{const value=await check();if(value)return value;}catch{}await pause(100);}throw Error('Rotation host condition timed out');}
let browser,host,c,errors='';const report={kind:'isolated-host-rotation-and-manual-priority-not-native-Codex'};
try{
 const ffmpeg=await findFFmpeg();for(const [id,color]of [['a','blue'],['b','red']])await promisify(execFile)(ffmpeg,['-v','error','-nostdin','-n','-f','lavfi','-i','color='+color+':s=32x32','-frames:v','1','-threads','1',path.join(data,'media',id+'.png')],{windowsHide:true});
 await writeFile(path.join(project,'project.json'),JSON.stringify({type:'scene',file:'scene.json'}));await writeFile(path.join(project,'scene.json'),JSON.stringify({general:{clearcolor:'0.2 0.4 0.6',orthogonalprojection:{width:640,height:360}},objects:[]}));
 const secondProject=path.join(temp,'second-scene');await mkdir(secondProject);
 for(const file of ['project.json','scene.json'])await writeFile(path.join(secondProject,file),await readFile(path.join(project,file)));
 const second=await describeProject(secondProject);
 const settings=defaultSettings();settings.pauseOnBlur=false;settings.library=[{id:'a',file:'media/a.png',mime:'image/png',limits:{maxBytes:33554432},workshopId:'100'},{id:'gpu',name:'Generated GPU',mode:'webwallgl',projectRoot:project,limits:{maxWidth:1280,maxHeight:900,fps:24},workshopId:'101'},{id:'b',file:'media/b.png',mime:'image/png',limits:{maxBytes:33554432}},{id:'gpu-media',file:'media/b.png',mime:'image/png',limits:{maxBytes:33554432},workshopId:'101'},{id:'gpu-alt',name:'Second GPU',mode:'webwallgl',projectRoot:second.root,sourceKey:second.sourceKey,limits:{maxWidth:1280,maxHeight:900,fps:24}}];settings.selectedId='a';await writeFile(path.join(data,'settings.json'),JSON.stringify(settings));
 const shell=path.join(temp,'shell.html');await writeFile(shell,'<!doctype html><body><header class="_ApplicationMenuTopBar_"><div role="menubar"></div></header><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface>Generated fixture</main>');const url=pathToFileURL(shell).href;
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
 browser=spawn(process.env.CODEX_WALLPAPER_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-first-run','--disable-background-networking','--remote-debugging-port='+port,'--user-data-dir='+path.join(temp,'profile'),url],{windowsHide:true,stdio:'ignore'});
 const target=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));c=await connectCdp(target.webSocketDebuggerUrl);
 const engine=process.env.CODEX_WALLPAPER_WEBWALLGL||path.join(getDataRoot(),'engines','webwallgl-3.0.0','webwallgl.global.min.js');
 host=spawn(process.execPath,[path.resolve('src/video-cdp-host.mjs'),'--cdp-port',String(port),'--test-url',url],{windowsHide:true,env:{...process.env,CODEX_WALLPAPER_DATA_DIR:data,CODEX_WALLPAPER_WEBWALLGL:engine},stdio:['ignore','ignore','pipe']});host.stderr.on('data',b=>errors=(errors+b).slice(-4000));
 await until(()=>c.evaluate('!!window.__cwbPanelHost&&!!window.__codexWallpaperBridge?.ready'));
 await c.evaluate('window.__r={pending:new Map(),seq:2000000,reply:window.__cwbReply};window.__cwbReply=(id,value)=>{const p=__r.pending.get(id);if(p){__r.pending.delete(id);p(value);}else __r.reply(id,value);};__r.rpc=req=>new Promise(resolve=>{const id=++__r.seq;__r.pending.set(id,resolve);window.__codexWallpaperSend(JSON.stringify({...req,id,token:window.__cwbPanelHost.__cwbToken}));});true');
 const rpc=async req=>{const v=await c.call('Runtime.evaluate',{expression:'__r.rpc('+JSON.stringify(req)+')',awaitPromise:true,returnByValue:true});const value=v.result?.value;assert(value?.ok,JSON.stringify(value||v.exceptionDetails));return value;};
 // Exercise the real panel, host reply and paint after a rejected settings write.
 const appearance=()=>c.evaluate(`(()=>{
  const field=id=>window.__cwbPanelHost.shadowRoot.getElementById(id);
  return [field('shade').value,field('opacity').value,field('pause').checked,
   document.getElementById('codex-wallpaper-bridge-layer').shadowRoot.querySelector('[data-cwb-shade]').style.backgroundColor];
 })()`);
 const before=await appearance();
 const blocked=path.join(data,'settings.next.json');
 await mkdir(blocked);
 await c.evaluate(`(()=>{
  const field=id=>window.__cwbPanelHost.shadowRoot.getElementById(id);
  field('toggle').click();field('cwb-tab-appearance').click();
  field('shade').value='75';field('pause').click();
 })()`);
 await until(()=>c.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("error-message").textContent.includes("settings.next.json")'));
 assert.deepEqual(await appearance(),before);
 await c.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("error-dismiss").click();window.__cwbPanelHost.shadowRoot.querySelector("dialog").close();true');
 await rename(blocked,path.join(data,'unblocked'));
 await rpc({action:'rotation-config',enabled:false,intervalSeconds:90,order:'sequential',ids:[]});
 const saved=JSON.parse(await readFile(path.join(data,'settings.json'),'utf8'));
 assert.deepEqual([saved.darkOverlay,saved.lightOverlay,saved.pauseOnBlur],[settings.darkOverlay,settings.lightOverlay,settings.pauseOnBlur]);
 report.failedAppearanceRestoresPanelAndPage=true;
 const next=await rpc({action:'rotation-next'});assert.equal(next.config.selectedId,'gpu');assert.equal(await c.evaluate('window.__codexWallpaperBridge.mode'),'webwallgl');report.manualNextStartsSavedGpu=true;
 await rpc({action:'select',selectedId:'a'});assert.equal(await c.evaluate('document.querySelectorAll("[data-cwb-renderer-id]").length'),0);report.gpuCleanedOnMediaReturn=true;
 // Force foreground/background only inside this generated test document.
 await c.evaluate('document.hasFocus=()=>false;Object.defineProperty(document,"hidden",{configurable:true,get:()=>false});true');
 await rpc({action:'rotation-config',enabled:true,intervalSeconds:10,order:'sequential',ids:['a','gpu']});await pause(12000);assert.equal(JSON.parse(await readFile(path.join(data,'settings.json'))).selectedId,'a');report.backgroundWaits=true;
 await c.evaluate('window.__rotationObserver=new MutationObserver(()=>{if(!window.__manualRace&&document.querySelector("[id^=cwb-webgl-]")){window.__manualRace=true;__r.rpc({action:"select",selectedId:"b"}).then(value=>window.__manualResult=value);}});__rotationObserver.observe(document.body,{childList:true});document.hasFocus=()=>true;true');
 await until(()=>c.evaluate('window.__manualResult?.ok&&window.__cwbDesiredWallpaperId==="b"'),45000);assert.equal(JSON.parse(await readFile(path.join(data,'settings.json'))).selectedId,'b');assert.equal(await c.evaluate('window.__codexWallpaperBridge.mode||"media"'),'media');await rpc({action:'rotation-config',enabled:false,intervalSeconds:10,order:'sequential',ids:['a','gpu']});report.manualSelectionCancelsAutoGpuCandidate=true;
 await rpc({action:'select',selectedId:'a'});
 await c.evaluate(`(()=>{
  const shadow=window.__cwbPanelHost.shadowRoot;
  const observer=new MutationObserver(()=>{
   if(!document.querySelector('[id^="cwb-webgl-"]'))return;
   observer.disconnect();
   shadow.getElementById('cwb-renderer').value='media';
   shadow.getElementById('cwb-renderer-apply').click();
   window.__rendererClicked=true;
  });
  observer.observe(document.body,{childList:true});
  return true;
 })()`);
 const interrupted=await rpc({action:'rotation-next'});
 assert.equal(interrupted.superseded,true);
 await until(()=>c.evaluate('window.__rendererClicked&&window.__cwbPanelHost.shadowRoot.querySelector("dialog").getAttribute("aria-busy")==="false"'));
 const afterRendererChange=JSON.parse(await readFile(path.join(data,'settings.json'),'utf8'));
 assert.equal(afterRendererChange.selectedId,'a');
 assert.equal(afterRendererChange.library.find(e=>e.id==='gpu-media').preferredRenderer,undefined);
 const rendererMessage=await c.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("status").textContent');
 assert.match(rendererMessage,/当前已使用此壁纸|已热更新并保存/);
 report.rendererButtonCancelsRotationWithoutChangingOtherWallpaper=true;
 assert.equal(await c.evaluate('document.querySelectorAll("[data-cwb-renderer-id]").length'),0);
 await rpc({action:'select',selectedId:'gpu-alt'});
 await rpc({action:'rotation-config',enabled:false,intervalSeconds:10,order:'sequential',ids:['gpu-alt','gpu']});
 const {confirmation}=await rpc({action:'display-renderer',selectedId:'gpu-alt',renderMode:'webwallgl'});
 const confirm={action:'wallpaper-engine-confirm',confirmationToken:confirmation.token,confirmed:true};
 // Emit requests before the new candidate's CDP evaluation returns to the host.
 await c.evaluate(`(()=>{
  window.__onGpuCandidate=callback=>{
   const body=document.body,prepend=body.prepend;
   body.prepend=function(...children){
    prepend.apply(this,children);
    if(children.some(child=>child.id?.startsWith('cwb-webgl-'))){
     body.prepend=prepend;
     callback();
    }
   };
  };
  __onGpuCandidate(()=>{
   const confirms=Array.from({length:32},(_,i)=>__r.rpc({...${JSON.stringify(confirm)},operationId:'superseded-'+i}));
   window.__queuedResults=Promise.all([...confirms,__r.rpc({action:'select',selectedId:'gpu-alt'})]);
  });
  return true;
 })()`);
 assert.equal((await rpc({action:'rotation-next'})).superseded,true);
 const queued=await c.call('Runtime.evaluate',{expression:'window.__queuedResults',awaitPromise:true,returnByValue:true});
 assert.equal(queued.result.value.length,33);
 assert(queued.result.value.slice(0,32).every(result=>result.ok&&result.superseded));
 assert.equal(queued.result.value.at(-1).config.selectedId,'gpu-alt');
 assert.equal((await rpc(confirm)).config.selectedId,'gpu-alt');
 report.supersededConfirmationsReleaseAllSlots=true;

 const readSettings=async()=>JSON.parse(await readFile(path.join(data,'settings.json'),'utf8'));
 for(const [button,field,value] of [
  ['cwb-display-apply','cwb-display-tier','economy'],
  ['cwb-quality-save','cwb-quality-post','low'],
  ['apply','resolution','960']
 ]){
  await rpc({action:'select',selectedId:'gpu-alt'});
  const before=await readSettings();
  await c.evaluate(`(__onGpuCandidate(()=>{
   const panel=window.__cwbPanelHost.shadowRoot;
   panel.getElementById(${JSON.stringify(field)}).value=${JSON.stringify(value)};
   panel.getElementById(${JSON.stringify(button)}).click();
  }),true)`);
  assert.equal((await rpc({action:'rotation-next'})).config.selectedId,'gpu');
  await until(()=>c.evaluate('(()=>{const panel=window.__cwbPanelHost.shadowRoot;return panel.getElementById("status").textContent.includes("当前壁纸已切换")&&panel.querySelector("dialog").getAttribute("aria-busy")==="false"})()'));
  await c.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("error-dismiss").click();true');
  const after=await readSettings();
  assert.equal(after.selectedId,'gpu');
  assert.deepEqual(after.playback,before.playback);
  assert.deepEqual(after.library,before.library);
 }
 report.queuedDisplayActionsDoNotModifyEitherWallpaper=true;
 assert.equal(errors,'');report.passed=true;
}catch(e){report.error=e.stack;report.hostError=errors;process.exitCode=1;}finally{if(c){await c.call('Browser.close').catch(()=>{});c.close();}if(host)await until(async()=>host.exitCode!==null,15000).catch(()=>host.kill());if(browser&&browser.exitCode===null)browser.kill();console.log(JSON.stringify(report,null,2));}
