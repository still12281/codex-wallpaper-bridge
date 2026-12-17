// Exercise the real host and serialized panel in a private Chrome profile.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {link,mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {connectCdp} from '../src/cdp-client.mjs';

const root=await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP||os.tmpdir(),'cwb-storage-ui-'));
const data=path.join(root,'data'),profile=path.join(root,'profile'),html=path.join(root,'shell.html');
await writeFile(html,'<!doctype html><header class="_ApplicationMenuTopBar_"><div role="menubar">Fixture</div></header><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface>Fixture</main>');
for(const dir of ['media','staging','versions/active','versions/previous'])await mkdir(path.join(data,dir),{recursive:true});
const media=path.join(data,'media','sample.png'),cache=key=>path.join(data,'staging','conversion-'+key.repeat(64)+'.png');
await writeFile(media,Buffer.alloc(2048));
await link(media,cache('a'));
await writeFile(cache('b'),Buffer.alloc(1024));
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
 throw Error('Storage UI timed out: '+fn+' '+errors);
}
const ui=source=>c.evaluate('(()=>{const h=window.__cwbPanelHost,s=h?.shadowRoot,$=id=>s?.getElementById(id),body=s?.querySelector(".cwb-window-body");'+source+'})()');
const key=async(name,code)=>{
 for(const type of ['keyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{
  type,key:name,code:name,windowsVirtualKeyCode:code,text:name==='Enter'&&type==='keyDown'?'\r':''
 });
};
async function click(id){
 const pos=await ui('const el=$('+JSON.stringify(id)+');el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}');
 for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
}
const loaded=()=>ui('const section=$("cwb-storage-details");return !section.hidden&&!section.hasAttribute("aria-busy")&&!section.querySelector("table").hidden');
try{
 const portFile=path.join(profile,'DevToolsActivePort');
 const port=await until(async()=>existsSync(portFile)&&Number((await readFile(portFile,'utf8')).split('\n')[0]));
 const target=await until(async()=>(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));
 c=await connectCdp(target.webSocketDebuggerUrl);
 await c.call('Emulation.setDeviceMetricsOverride',{width:1030,height:800,deviceScaleFactor:1,mobile:false});
 host=spawn(process.execPath,[path.resolve(import.meta.dirname,'../src/video-cdp-host.mjs'),'--cdp-port',String(port),'--test-url',url],
  {env:{...process.env,CODEX_WALLPAPER_DATA_DIR:data},windowsHide:true,stdio:['ignore','ignore','pipe']});
 host.stderr.on('data',chunk=>errors=(errors+chunk).slice(-3000));
 await until(()=>ui('return !!$("cwb-storage-toggle")'));
 await ui(`const send=window.__codexWallpaperSend;window.scans=0;
  window.__codexWallpaperSend=raw=>{
   const q=JSON.parse(raw);
   if(q.action==='storage-inspect'){
    window.scans++;
    if(window.hold){window.held=q.id;return;}
   }
   send(raw);
  };$("toggle").click();return true`);
 await until(()=>ui('return s.querySelector("dialog").open'));
 await click('cwb-tab-advanced');
 assert(await ui('return window.scans===0&&$("cwb-storage-details").hidden'));
 await click('cwb-storage-toggle');
 await until(loaded);
 const result=await ui(`return {scans:window.scans,focus:s.activeElement.id,summary:$('cwb-storage-status').textContent,
  rows:[...$('cwb-storage-details').querySelectorAll('tbody tr')].map(r=>[...r.cells].map(cell=>cell.textContent))}`);
 assert.equal(result.scans,1);
 assert.equal(result.focus,'cwb-storage-toggle');
 assert.match(result.summary,/1 KiB/);
 assert.deepEqual(result.rows[1],['转换缓存','3 KiB','1 KiB']);
 assert.deepEqual(result.rows.at(-1),['合计','5 KiB','3 KiB']);
 for(const [w,height]of [[700,580],[622,580],[621,580],[400,500],[360,500],[360,280]]){
  await ui('h.__cwbSetPanelSize('+w+','+height+');return true');
  await sleep(60);
  assert(await ui(`const panel=$('cwb-storage-details');
   return body.scrollWidth===body.clientWidth&&panel.scrollWidth===panel.clientWidth&&
    [...panel.querySelectorAll('th,td')].every(el=>el.clientWidth>=el.scrollWidth-1)&&
    ['clear-switch-cache','delete','delete-all','panel-reset-size','cwb-update-check','close','panel-maximize'].every(id=>$(id).offsetWidth>0)`),'Overflow or missing action at '+w+'x'+height);
 }
 // A short panel can expose the last setting while the title bar stays fixed.
 assert(await ui(`body.scrollTop=body.scrollHeight;
  const r=body.getBoundingClientRect(),last=$('cwb-update-check').getBoundingClientRect();
  return last.top>=r.top&&last.bottom<=r.bottom&&['close','panel-maximize'].every(id=>{
   const el=$(id),box=el.getBoundingClientRect();
   return el.contains(s.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
  })`));
 await c.call('Emulation.setDeviceMetricsOverride',{width:800,height:700,deviceScaleFactor:1.5,mobile:false});
 await c.call('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'},{name:'prefers-reduced-motion',value:'reduce'}]});
 await ui('h.__cwbSetPanelSize(360,500);$("cwb-storage-refresh").focus();window.hold=true;return true');
 assert.equal(await ui('return s.activeElement?.id'),'cwb-storage-refresh');
 const scroll=await ui('return body.scrollTop');
 await key('Enter',13);
 await until(()=>ui('return !!window.held'));
 assert.equal(await ui('return body.scrollTop'),scroll);
 assert(await ui('return body.scrollWidth===body.clientWidth&&!$("cwb-storage-details").querySelector("table").hidden'));
 assert(await ui('const el=$("cwb-storage-refresh");el.click();return window.scans===2&&el.getAttribute("aria-disabled")==="true"'));
 await ui('window.__cwbReply(window.held,{ok:false,error:"synthetic"});window.hold=false;return true');
 await until(()=>ui('return $("cwb-storage-status").textContent.includes("重试")'));
 await writeFile(cache('c'),Buffer.alloc(4096));
 await key('Enter',13);
 await until(loaded);
 assert(await ui('return window.scans===3&&s.activeElement.id==="cwb-storage-refresh"&&$("cwb-storage-status").textContent.includes("5 KiB")'));
 await ui('window.hold=true;window.held=null;return true');
 await key('Enter',13);
 await until(()=>ui('return !!window.held'));
 await ui('window.__cwbReply(window.held,{ok:true,storage:{incomplete:true,skipped:1,categories:[],bytes:0,uniqueBytes:0}});return true');
 await until(loaded);
 assert(await ui('return $("cwb-storage-status").textContent.includes("暂不估算")&&$("cwb-storage-note").textContent.includes("已跳过 1")'));
 await click('cwb-storage-toggle');
 assert(await ui('return $("cwb-storage-details").hidden&&$("cwb-storage-toggle").getAttribute("aria-expanded")==="false"'));
 await ui('window.hold=true;window.held=null;return true');
 await key('Enter',13);
 await until(()=>ui('return !!window.held'));
 await key('Escape',27);
 await until(()=>ui('return !s.querySelector("dialog").open&&$("cwb-storage-details").hidden'));
 await ui('window.__cwbReply(window.held,{ok:false,error:"late"});$("toggle").click();return true');
 assert(await ui('return window.scans===5&&$("cwb-storage-details").hidden'));
 for(const [file,bytes]of [[media,2048],[cache('a'),2048],[cache('b'),1024],[cache('c'),4096]])
  assert.equal((await readFile(file)).length,bytes);
 assert.equal(errors,'');
 console.log(JSON.stringify({kind:'isolated-storage-host',result,refresh:true,retry:true,unchangedFiles:true,lateReplyIgnored:true}));
}finally{
 if(c){await c.call('Browser.close').catch(()=>{});c.close();}
 if(host?.exitCode===null)host.kill();
 if(browser.exitCode===null)browser.kill();
}
