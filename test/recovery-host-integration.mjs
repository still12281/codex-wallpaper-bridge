// Actual host/queue and isolated browser. Never connects to the user's Codex.
import {mkdtemp,mkdir,writeFile,readFile,rename} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:net';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {connectCdp} from '../src/cdp-client.mjs';import {defaultSettings,findFFmpeg,getDataRoot} from '../src/runtime-paths.mjs';

const temp=await mkdtemp(path.join(os.tmpdir(),'cwb-recovery-host-')),data=path.join(temp,'data'),project=path.join(temp,'scene');await mkdir(data);await mkdir(path.join(data,'media'));await mkdir(project);
const pause=ms=>new Promise(r=>setTimeout(r,ms));async function until(check,ms=30000){const end=Date.now()+ms;while(Date.now()<end){try{const value=await check();if(value)return value;}catch{}await pause(100);}throw Error('Recovery host condition timed out');}
let browser,host,c,errors='';const report={kind:'isolated-host-recovery'};
try{
 const ffmpeg=await findFFmpeg();
 const generate=(file,...args)=>promisify(execFile)(ffmpeg,['-v','error','-nostdin','-n','-f','lavfi','-i','color=blue:s=64x36:r=24',...args,path.join(data,'media',file)],{windowsHide:true});
 await generate('a.png','-frames:v','1','-threads','1');
 await generate('b.mp4','-t','1','-c:v','libx264','-pix_fmt','yuv420p');
 await writeFile(path.join(project,'project.json'),JSON.stringify({type:'scene',file:'scene.json'}));await writeFile(path.join(project,'scene.json'),JSON.stringify({general:{clearcolor:'0.2 0.4 0.6',orthogonalprojection:{width:640,height:360}},objects:[]}));
 const settings=defaultSettings();settings.pauseOnBlur=false;
 settings.library=[
  {id:'a',name:'Photo A',file:'media/a.png',mime:'image/png'},
  {id:'gpu',name:'Generated GPU',mode:'webwallgl',projectRoot:project,limits:{maxWidth:1280,maxHeight:900,fps:24}},
  {id:'b',name:'Video B',file:'media/b.mp4',mime:'video/mp4'}
 ];
 settings.selectedId='a';settings.realtimeFallbackId='a';
 await writeFile(path.join(data,'settings.json'),JSON.stringify(settings));
 const shell=path.join(temp,'shell.html');await writeFile(shell,'<!doctype html><body><header class="_ApplicationMenuTopBar_"><div role="menubar"></div></header><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface>Generated fixture</main>');const url=pathToFileURL(shell).href;
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
 browser=spawn(process.env.CODEX_WALLPAPER_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-first-run','--disable-background-networking','--remote-debugging-port='+port,'--user-data-dir='+path.join(temp,'profile'),url],{windowsHide:true,stdio:'ignore'});
 const target=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));c=await connectCdp(target.webSocketDebuggerUrl);
 const engine=process.env.CODEX_WALLPAPER_WEBWALLGL||path.join(getDataRoot(),'engines','webwallgl-3.0.0','webwallgl.global.min.js');
 host=spawn(process.execPath,[path.resolve('src/video-cdp-host.mjs'),'--cdp-port',String(port),'--test-url',url],{windowsHide:true,env:{...process.env,CODEX_WALLPAPER_DATA_DIR:data,CODEX_WALLPAPER_WEBWALLGL:engine},stdio:['ignore','ignore','pipe']});host.stderr.on('data',b=>errors=(errors+b).slice(-4000));
 await until(()=>c.evaluate('!!window.__cwbPanelHost&&!!window.__codexWallpaperBridge?.ready'));
 await c.evaluate('window.__r={pending:new Map(),seq:2000000,reply:window.__cwbReply};window.__cwbReply=(id,value)=>{const p=__r.pending.get(id);if(p){__r.pending.delete(id);p(value);}else __r.reply(id,value);};__r.rpc=req=>new Promise(resolve=>{const id=++__r.seq;__r.pending.set(id,resolve);window.__codexWallpaperSend(JSON.stringify({...req,id,token:window.__cwbPanelHost.__cwbToken}));});true');
 const rpc=async req=>{const v=await c.call('Runtime.evaluate',{expression:'__r.rpc('+JSON.stringify(req)+')',awaitPromise:true,returnByValue:true});const value=v.result?.value;assert(value?.ok,JSON.stringify(value||v.exceptionDetails));return value;};
 const secondPage=await c.call('Target.createTarget',{url,newWindow:true});
 const otherTarget=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.id===secondPage.targetId));
 const detached=await connectCdp(otherTarget.webSocketDebuggerUrl);
 const pages=[c,detached];
 const state=()=>Promise.all(pages.map(page=>page.evaluate('(()=>{const s=window.__codexWallpaperBridge;return {id:window.__cwbDesiredWallpaperId,mode:s?.mode||s?.mime,ready:s?.ready,active:window.__cwbPanelHost?.shadowRoot.getElementById("library-preview-name")?.textContent,layer:document.getElementById("codex-wallpaper-bridge-layer")?.shadowRoot?.firstElementChild?.tagName}})()')));
 const current=async()=>JSON.parse(await readFile(path.join(data,'settings.json'),'utf8'));
 const runtime=async()=>JSON.parse(await readFile(path.join(data,'runtime-status.json'),'utf8'));
 const fail=page=>page.evaluate('Object.defineProperty(window.__codexWallpaperBridge,"error",{configurable:true,get:()=>"synthetic scene error",set:()=>{}});true');
 const select=selectedId=>rpc({action:'select',selectedId});
 await until(async()=>(await state()).every(s=>s.ready));
 for(const page of pages)await page.evaluate('window.__hidden=false;Object.defineProperty(document,"hidden",{configurable:true,get:()=>window.__hidden});true');
 await select('b');await select('gpu');
 const blocked=path.join(data,'settings.next.json');
 await mkdir(blocked);
 const beforeFailure=await current();
 await fail(detached);
 // The first failure notification must follow the rollback on both pages.
 await until(()=>c.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("error-message").textContent.includes("settings.next.json")'));
 report.afterRejectedRecovery=await state();
 assert.ok(report.afterRejectedRecovery.every(s=>s.ready&&s.mode==='webwallgl'&&s.id==='gpu'&&s.active==='Generated GPU'));
 assert.deepEqual(await current(),beforeFailure);
 await until(async()=>{const s=await runtime();return s.lastSwitch?.rollback&&s.lastSwitch.targets.length===2&&s.lastSwitch.targets.every(t=>t.readyAfterMs!==undefined);});
 await rename(blocked,path.join(data,'unblocked'));
 for(const page of pages)await page.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("error-dismiss").click();true');
 // A fresh selection starts a separate recovery scenario after the cooldown.
 await pause(5100);
 assert.ok((await state()).every(s=>s.mode==='webwallgl'));
 for(const page of pages)await page.evaluate('window.__hidden=true;true');
 await fail(detached);
 await until(async()=>(await runtime()).lastRecovery?.waitingForVisible);
 assert.equal((await current()).selectedId,'gpu');
 for(const page of pages)await page.evaluate('window.__hidden=false;true');
 await until(async()=>(await current()).selectedId==='b');
 report.afterDetachedError=await state();
 assert.ok(report.afterDetachedError.every(s=>s.id==='b'&&s.mode==='video/mp4'&&s.layer==='VIDEO'&&s.active==='Video B'&&s.ready));
 await until(async()=>{const s=await runtime();return s.selectedId==='b'&&s.targets.length===2&&s.targets.every(t=>t.ready&&t.wallpaperId==='b')});
 await select('gpu');
 await detached.evaluate('window.__hidden=true;true');
 await fail(c);
 await until(async()=>(await current()).selectedId==='b');
 await until(async()=>(await runtime()).targets.some(t=>t.phase==='waiting-for-visible-page'&&!t.ready));
 await c.evaluate('window.__stable=window.__codexWallpaperBridge;true');
 await detached.evaluate('window.__hidden=false;true');
 await until(async()=>(await state()).every(s=>s.id==='b'&&s.mode==='video/mp4'&&s.active==='Video B'));
 assert.equal(await c.evaluate('window.__stable===window.__codexWallpaperBridge'),true);
 report.hiddenRejoined=true;
 await select('gpu');
 await c.evaluate('const observer=new MutationObserver(()=>{if(document.getElementById("codex-wallpaper-bridge-pending")){observer.disconnect();__r.rpc({action:"select",selectedId:"a"}).then(r=>window.__manual=r.ok)}});observer.observe(document.body,{childList:true,subtree:true});true');
 await fail(detached);
 await until(()=>c.evaluate('!!window.__manual'));
 assert.ok((await state()).every(s=>s.id==='a'&&s.mode==='image/png'));
 assert.equal((await current()).selectedId,'a');
 report.manualWins=true;
 await select('gpu');
 await c.call('Target.closeTarget',{targetId:secondPage.targetId});
 detached.close();pages.pop();
 await fail(c);
 await until(async()=>(await current()).selectedId==='a');
 await until(async()=>{const s=await runtime();return s.targets.length===1&&s.targets[0].ready&&s.targets[0].wallpaperId==='a'});
 report.closedWindowSkipped=true;
 assert.equal(errors,'');report.passed=true;
}catch(e){report.error=e.stack;report.hostError=errors;process.exitCode=1;}finally{if(c){await c.call('Browser.close').catch(()=>{});c.close();}if(host)await until(async()=>host.exitCode!==null,15000).catch(()=>host.kill());if(browser&&browser.exitCode===null)browser.kill();console.log(JSON.stringify(report,null,2));}
