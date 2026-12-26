// Actual host/queue and isolated browser. Never connects to the user's Codex.
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:net';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {connectCdp} from '../src/cdp-client.mjs';import {defaultSettings,findFFmpeg,getDataRoot} from '../src/runtime-paths.mjs';

export async function runWindows(kind,scenario,{packed=false,env={}}={}){
const temp=await mkdtemp(path.join(os.tmpdir(),'cwb-recovery-host-')),data=path.join(temp,'data'),project=path.join(temp,'scene');await mkdir(data);await mkdir(path.join(data,'media'));await mkdir(project);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,ms=30000){
 const end=Date.now()+ms;
 let last;
 while(Date.now()<end){
  try{const value=await check();if(value)return value;}catch(error){last=error;}
  await pause(100);
 }
 throw Error('Recovery host condition timed out: '+String(check).slice(0,160),{cause:last});
}
let browser,host,c,errors='';const report={kind};
try{
 const ffmpeg=await findFFmpeg();
 const generate=(file,...args)=>promisify(execFile)(ffmpeg,['-v','error','-nostdin','-n','-f','lavfi','-i','color=blue:s=64x36:r=24',...args,path.join(data,'media',file)],{windowsHide:true});
 await generate('a.png','-frames:v','1','-threads','1');
 await generate('b.mp4','-t','1','-c:v','libx264','-pix_fmt','yuv420p');
 await writeFile(path.join(project,'project.json'),JSON.stringify({type:'scene',file:'scene.json'}));
 if(packed)await writeFile(path.join(project,'scene.pkg'),'test-scene');
 else await writeFile(path.join(project,'scene.json'),JSON.stringify({general:{clearcolor:'0.2 0.4 0.6',orthogonalprojection:{width:640,height:360}},objects:[]}));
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
 const consumer=path.join(temp,'consumer.js');
 if(packed)await writeFile(consumer,'globalThis.WebWallGL={createScene(host,o){host.append(document.createElement("canvas"));return {on(){},destroy(){},setVolume(){},async load(src){try{const bytes=await src.scenePkg();if(new TextDecoder().decode(bytes)!=="test-scene")throw Error("unexpected package");o.onReady()}catch(e){o.onError(e)}}}}}');
 const engine=packed?consumer:process.env.CODEX_WALLPAPER_WEBWALLGL||path.join(getDataRoot(),'engines','webwallgl-3.0.0','webwallgl.global.min.js');
 host=spawn(process.execPath,[path.resolve('src/video-cdp-host.mjs'),'--cdp-port',String(port),'--test-url',url],{windowsHide:true,env:{...process.env,...env,CODEX_WALLPAPER_DATA_DIR:data,CODEX_WALLPAPER_WEBWALLGL:engine},stdio:['ignore','ignore','pipe']});host.stderr.on('data',b=>errors=(errors+b).slice(-4000));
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
 await scenario({data,c,detached,pages,secondPage,state,current,runtime,select,rpc,fail,report,until,pause});
 assert.equal(errors,'');report.passed=true;
}catch(e){report.error=e.stack;report.hostError=errors;process.exitCode=1;}finally{if(c){await c.call('Browser.close').catch(()=>{});c.close();}if(host)await until(async()=>host.exitCode!==null,15000).catch(()=>host.kill());if(browser&&browser.exitCode===null)browser.kill();console.log(JSON.stringify(report,null,2));}
}
