// Exercise the real host and serialized panel in a private Chrome profile.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {connectCdp} from '../src/cdp-client.mjs';
import {defaultSettings} from '../src/runtime-paths.mjs';

const root=await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP||os.tmpdir(),'cwb-preferences-ui-'));
const data=path.join(root,'data'),profile=path.join(root,'profile'),html=path.join(root,'shell.html');
await mkdir(path.join(data,'media'),{recursive:true});
await writeFile(html,'<!doctype html><header class="_ApplicationMenuTopBar_"><div role="menubar">Fixture</div></header><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface><div data-app-action-timeline-scroll><div data-response-update-host><div id="reply" data-markdown-text-style="assistant-message" style="height:200px">Sample</div></div></div></main>');
const settingsFile=path.join(data,'settings.json');
const saved=async()=>JSON.parse(await readFile(settingsFile,'utf8'));
const url=pathToFileURL(html).href;
const chrome=process.env.CODEX_WALLPAPER_TEST_CHROME||[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA]
 .filter(Boolean).map(dir=>path.join(dir,'Google/Chrome/Application/chrome.exe')).find(existsSync);
assert(chrome&&existsSync(chrome),'Set CODEX_WALLPAPER_TEST_CHROME to a Chrome executable');
let host,c,errors='';
const browser=spawn(chrome,['--headless=new','--no-first-run','--disable-background-networking','--disable-extensions',
 '--remote-debugging-port=0','--user-data-dir='+profile,url],{windowsHide:true,stdio:'ignore'});
async function until(fn){
 const end=Date.now()+20000;
 while(Date.now()<end){
  if(host?.exitCode!=null)throw Error('Host exited: '+errors);
  const value=await fn();
  if(value)return value;
  await sleep(40);
 }
 throw Error('Preferences panel timed out: '+fn+' '+errors);
}
const ui=source=>c.evaluate('(()=>{const h=window.__cwbPanelHost,s=h?.shadowRoot,$=id=>s?.getElementById(id),body=s?.querySelector(".cwb-window-body");'+source+'})()');
async function click(id){
 const pos=await ui('const el=$('+JSON.stringify(id)+');el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}');
 for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
}
try{
 const portFile=path.join(profile,'DevToolsActivePort');
 const port=await until(async()=>existsSync(portFile)&&Number((await readFile(portFile,'utf8')).split('\n')[0]));
 const target=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));
 c=await connectCdp(target.webSocketDebuggerUrl);
 await c.call('Emulation.setDeviceMetricsOverride',{width:1030,height:800,deviceScaleFactor:1,mobile:false});
 const settings=defaultSettings();
 settings.pauseOnBlur=false;
 settings.selectedId='a';
 for(const [id,color]of [['a','#254060'],['b','#fff2cf']]){
  const image=await c.evaluate('(()=>{const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");ctx.fillStyle="'+color+'";ctx.fillRect(0,0,300,150);return canvas.toDataURL()})()');
  await writeFile(path.join(data,'media',id+'.png'),Buffer.from(image.split(',')[1],'base64'));
  settings.library.push({id,name:'Sample '+id,file:'media/'+id+'.png',mime:'image/png',limits:{maxBytes:33554432}});
 }
 await writeFile(settingsFile,JSON.stringify(settings));
 host=spawn(process.execPath,[path.resolve(import.meta.dirname,'../src/video-cdp-host.mjs'),'--cdp-port',String(port),'--test-url',url],
  {env:{...process.env,CODEX_WALLPAPER_DATA_DIR:data},windowsHide:true,stdio:['ignore','ignore','pipe']});
 host.stderr.on('data',chunk=>errors=(errors+chunk).slice(-3000));
 const idle=async()=>until(()=>ui('return !s.querySelector("dialog").matches("[aria-busy=true]")'));
 await until(()=>ui('return !!$("cwb-reading-auto")&&!!window.__cwbReading'));
 await ui('window.fixtureScene=window.__codexWallpaperBridge;$("toggle").click();return true');
 await until(()=>ui('return s.querySelector("dialog").open'));
 await click('cwb-tab-appearance');
 assert(await ui('return $("cwb-reading-off").getAttribute("aria-pressed")==="true"&&$("cwb-reading-details").hidden'));
 await click('cwb-reading-auto');
 await until(()=>ui('return document.getElementById("reply").hasAttribute("data-cwb-reading-reply")'));
 await idle();
 assert.equal((await saved()).reading.mode,'auto');
 await click('cwb-reading-more');
 await ui('const el=$("cwb-read-strength");el.value="82";el.dispatchEvent(new Event("input"));el.dispatchEvent(new Event("change"));return true');
 await idle();
 assert.equal((await saved()).reading.strength,82);
 const persisted=await readFile(settingsFile,'utf8');
 await click('cwb-reading-temporary');
 assert(await ui('return window.__cwbReading.temporary&&$("cwb-reading-temporary").getAttribute("aria-pressed")==="true"'));
 for(const type of ['keyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,code:'KeyR',key:'R',windowsVirtualKeyCode:82,modifiers:11});
 assert(await ui('return !window.__cwbReading.temporary&&$("cwb-reading-auto").getAttribute("aria-pressed")==="true"'));
 assert.equal(await readFile(settingsFile,'utf8'),persisted);
 await click('cwb-reading-off');await idle();
 await until(()=>ui('return !document.getElementById("reply").hasAttribute("data-cwb-reading-reply")'));
 assert(await ui('return window.fixtureScene===window.__codexWallpaperBridge'));
 await click('cwb-reading-more');
 await click('cwb-tab-advanced');
 await ui('$("cwb-preset-name").value="Fixture preset";return true');
 await click('cwb-preset-save');await idle();
 assert.equal((await saved()).presets.length,1);
 await click('cwb-tab-appearance');
 const local=()=>ui('return $("cwb-scope-local").getAttribute("aria-pressed")==="true"');
 await click('cwb-scope-local');await until(local);await idle();
 assert(await ui('return $("visual-fxEnabled").disabled&&$("visual-volume").disabled&&$("visual-speed").disabled'));
 await click('cwb-reading-auto');await idle();
 await click('cwb-tab-wallpapers');
 await ui('const el=$("shade");el.value="65";el.dispatchEvent(new Event("input"));el.dispatchEvent(new Event("change"));return true');
 await idle();
 // Read only after the host acknowledges its atomic rename on Windows.
 assert.equal((await saved()).wallpaperPreferences?.a?.darkOverlay,.65);
 assert.equal((await saved()).darkOverlay,settings.darkOverlay);
 assert.equal((await saved()).reading.mode,'off');
 const select=async(id,expected)=>{
  await ui('s.querySelector("[data-saved-id='+id+']").click();return true');
  assert.equal((await saved()).selectedId,expected);
  await click('library-apply');
  await idle();
  assert.equal((await saved()).selectedId,id);
 };
 await select('b','a');
 assert(!await local());
 assert.equal(await ui('return $("shade").value'),'40');
 assert(await ui('return $("cwb-reading-off").getAttribute("aria-pressed")==="true"'));
 await select('a','b');
 assert(await local());
 assert.equal(await ui('return $("shade").value'),'65');
 assert(await ui('return $("cwb-reading-auto").getAttribute("aria-pressed")==="true"'));
 await click('cwb-tab-appearance');
 assert(await ui('return $("cwb-scope-preset").options.length===1'));
 await click('cwb-scope-apply');await idle();
 assert.equal(await ui('return $("shade").value'),'40');
 assert(await local());
 assert(await ui('return $("cwb-reading-off").getAttribute("aria-pressed")==="true"'));
 await click('cwb-scope-global');await click('cwb-choice-cancel');
 assert(await local());
 await click('cwb-scope-global');await click('cwb-choice-confirm');
 await until(async()=>!await local());await idle();
 assert.equal(await ui('return $("shade").value'),'40');
 assert(!(await saved()).wallpaperPreferences?.a);
 assert.equal(errors,'');
 console.log(JSON.stringify({kind:'isolated-preferences-panel',reading:true,scopes:true}));
}finally{
 if(c){await c.call('Browser.close').catch(()=>{});c.close();}
 if(host?.exitCode===null)host.kill();
 if(browser.exitCode===null)browser.kill();
}
