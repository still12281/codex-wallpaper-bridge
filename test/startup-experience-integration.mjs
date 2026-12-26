import {installPanelEntry} from '../src/panel-entry.mjs';
import {panelSource} from '../src/wallpaper-panel.mjs';
// A generated package and a blocked renderer. No user data or client.
import {strict as assert} from 'node:assert';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {connectCdp} from '../src/cdp-client.mjs';
import {sceneFixture} from './fixtures/startup-scene.mjs';

const root=await mkdtemp(join(tmpdir(),'cwb-experience-')),profile=join(root,'profile'),project=join(root,'project');
const engine=join(root,'engine.js'),html=join(root,'page.html'),url=pathToFileURL(html).href;
await mkdir(project);
await writeFile(join(project,'project.json'),JSON.stringify({type:'scene',file:'scene.pkg'}));
await writeFile(join(project,'scene.pkg'),sceneFixture({padding:16*1024*1024}));
await writeFile(join(root,'settings.json'),JSON.stringify({
 selectedId:'scene',library:[{id:'scene',name:'Generated',mode:'webwallgl',projectRoot:project}],
 systemMedia:{enabled:false,audio:false}
}));
await writeFile(html,'<!doctype html><body><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface><div hidden data-composer-surface-variant><div role="textbox" contenteditable="true"></div></div><div data-composer-surface-variant><div role="textbox" contenteditable="true" style="height:80px;width:200px"></div></div></main></body>');
await writeFile(engine,'globalThis.WebWallGL={createScene(host,options){host.append(document.createElement("canvas"));return {on(){},destroy(){},setVolume(){},async load(source){try{const bytes=await source.scenePkg();if(bytes.length<16777216)throw Error("short package");addEventListener("message",event=>{if(event.data==="release")options.onReady()});parent.postMessage("loaded","*");}catch(error){options.onError(error)}}}}}');
const chrome=process.env.CODEX_WALLPAPER_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=spawn(chrome,['--headless=new','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,url],{windowsHide:true,stdio:'ignore'});
let host,c,control,errors='';
async function until(check){
 const end=Date.now()+15000;
 while(Date.now()<end){
  try{const result=await check();if(result)return result;}catch{}
  await delay(40);
 }
 throw Error(String(check).slice(0,120)+' timed out. '+errors);
}
const status=async()=>JSON.parse(await readFile(join(root,'runtime-status.json')));
try{
 const [port,socket]=await until(async()=>(await readFile(join(profile,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/));
 control=await connectCdp('ws://127.0.0.1:'+port+socket);
 const page=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));
 c=await connectCdp(page.webSocketDebuggerUrl);
 await until(()=>c.evaluate('document.readyState==="complete"&&!!document.querySelector("main")'));
 await c.evaluate('window.requestIdleCallback=fn=>{window.idle=fn;return 1};window.opens=0;const show=HTMLDialogElement.prototype.showModal;HTMLDialogElement.prototype.showModal=function(){window.opens++;return show.call(this)};addEventListener("message",e=>{if(e.data==="loaded")window.source=e.source});document.querySelector("[data-composer-surface-variant]:not([hidden]) [role=textbox]").focus();true');
 host=spawn(process.execPath,[resolve('src/video-cdp-host.mjs'),'--cdp-port',port,'--test-url',url],{windowsHide:true,
  env:{...process.env,CODEX_WALLPAPER_DATA_DIR:root,CODEX_WALLPAPER_WEBWALLGL:engine,CODEX_WALLPAPER_STARTUP_PREFETCH:'1',CODEX_WALLPAPER_DEFER_PANEL:'1',CODEX_WALLPAPER_STARTUP_STILL:'1'},
  stdio:['ignore','ignore','pipe']});
 host.stderr.on('data',d=>errors+=d);
 await until(()=>c.evaluate('!!window.source&&!!document.getElementById("cwb-startup-still")'));
 await until(async()=>(await status()).startup.experience?.stillVisibleMs>0);
 assert(await c.evaluate('!window.__codexWallpaperBridge?.ready&&!window.__cwbInstallFeatures&&!window.__cwbPanelHost.shadowRoot.querySelector("dialog")&&document.activeElement.matches("[role=textbox]")'));
 const position=await c.evaluate('(()=>{window.button=window.__cwbPanelHost.shadowRoot.getElementById("toggle");const r=button.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
 for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{...position,type,button:'left',clickCount:1});
 await until(()=>c.evaluate('window.__cwbPanelHost.shadowRoot.querySelector("dialog")?.open'));
 await c.evaluate('idle();true');
 assert(await c.evaluate('opens===1&&button===window.__cwbPanelHost.shadowRoot.getElementById("toggle")&&!window.__codexWallpaperBridge?.ready'));
 assert.equal((await status()).startup.mainReadyMs,null);
 await until(async()=>(await status()).startup.experience?.panelUsableMs>0);
 await c.evaluate('source.postMessage("release","*");true');
 const snapshot=await until(async()=>{const s=await status();return s.startup.mainReadyMs&&s;});
 const {experience:x}=snapshot.startup;
 for(const value of [x.stillVisibleMs,x.interactiveMs,x.panelUsableMs])assert(value>0&&value<x.dynamicFrameMs,JSON.stringify(x));
 assert.equal(snapshot.targets[0].webglStartup.resources.packageCache,'direct');
 assert(await c.evaluate('!document.getElementById("cwb-startup-still")&&!window.__cwbStartupAppearance&&opens===1&&window.__cwbPanelHost.shadowRoot.querySelector("dialog").open'));
 // Start with a fresh menu and record only action names. A shortcut before
 // hydration and the idle callback must share one load and one scan.
 await c.evaluate('window.commands=[];window.__codexWallpaperSend=raw=>{const q=JSON.parse(raw);commands.push(q.action);if(q.id)queueMicrotask(()=>window.__cwbReply(q.id,{ok:true}));};('+installPanelEntry.toString()+')("scan",true);window.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyW",ctrlKey:true,altKey:true,shiftKey:true}));idle();true');
 assert.deepEqual(await c.evaluate('commands'),['panel-load']);
 await c.evaluate('('+panelSource()+')({library:[],selectedId:null,visual:{}},"scan");idle();true');
 assert.equal(await c.evaluate('commands.filter(k=>k==="surface-rescan").length'),1);
 assert.equal(await c.evaluate('commands.filter(k=>k==="panel-load").length'),1);
 assert.equal(await c.evaluate('opens'),1);
 assert.equal(errors,'');
 console.log(JSON.stringify({passed:true,firstClick:true,firstShortcut:true,experience:x}));
}finally{
 c?.close();
 if(control){await control.call('Browser.close').catch(()=>{});control.close();}
 for(const p of [browser,host])if(p&&p.exitCode===null){
  await Promise.race([new Promise(resolve=>p.once('exit',resolve)),delay(2500,null,{ref:false})]);
  if(p.exitCode===null)p.kill();
 }
}
