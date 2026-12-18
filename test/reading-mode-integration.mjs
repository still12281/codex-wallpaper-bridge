// Generated transcript and animated wallpaper in an isolated browser profile.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {connectCdp} from '../src/cdp-client.mjs';
import {paintShell,clearShell} from '../src/wallpaper-style.mjs';

const dir=await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP||os.tmpdir(),'cwb-reading-mode-'));
const file=path.join(dir,'sample.html'),profile=path.join(dir,'profile'),url=pathToFileURL(file).href;
await writeFile(file,`<!doctype html><meta charset="utf-8"><style>
 *{box-sizing:border-box}
 body{margin:0;font:16px/24px system-ui;color:var(--color-text-primary)}
 main{width:65%;padding:22px 0 0 30px}
 #timeline{height:455px;overflow:auto;padding:8px 15px}
 #timeline>div{display:grid;gap:16px}
 p{margin:0}
 #formula{font:italic 22px/35px Georgia;text-align:center}
 #code{padding:8px 14px;border-radius:10px;font:15px/22px monospace;background:#767676}
 #composer,#menu,.message-bubble{padding:12px 16px;border-radius:16px}
 #composer{margin:12px;outline:1px solid #78879888}
 aside{position:absolute;top:90px;right:30px;width:29%}
 .message-bubble{width:fit-content;margin-bottom:14px}
 .self .message-bubble{margin-left:auto}
 #menu{margin-top:26px}
 </style>
 <div id="codex-wallpaper-bridge-layer"></div>
 <main><section id="timeline" data-app-action-timeline-scroll><div data-turn-transcript>
 <div data-response-update-host><div id="reply" data-selected-text-overlay-target data-markdown-text-style="assistant-message">
 <p data-markdown-han-text>第一步，先看横轴和纵轴的刻度。<br>横轴表示时间，纵轴表示距离。<br>取两个时刻，看这段时间里走了多远。<br>把距离差除以时间差，就得到了平均速度。<br>例如，三分钟走了两百四十米。<br>每分钟走八十米，换算时注意单位。<br>最后再用图中的斜率核对一次。</p>
 </div></div>
 <div id="brief" data-markdown-text-style="assistant-message">下面用公式核对。</div>
 <div id="formula" class="katex-display">v = Δs / Δt</div>
 <div id="code" data-code-block data-markdown-copy="code-block"><div data-code-block-source>const speed = 240 / 3</div></div>
 <div data-user-message-bubble><div id="user" data-markdown-text-style="assistant-message">可以再举个例子吗？</div></div>
 <div style="height:330px"></div></div></section>
 <div id="composer" data-composer-surface-variant data-composer-layout><div contenteditable id="draft">保留这条草稿</div></div></main>
 <aside><div class="message-list">
 <div class="message-row self"><div class="message-bubble-surface"><div id="sent" class="message-bubble">明天几点出发？</div></div></div>
 <div class="message-row" data-dot-message="true"><div class="message-bubble-surface"><div id="received" class="message-bubble">八点，沿海边走走。</div></div></div></div>
 <div id="menu" role="menu">复制<br>选择全部</div>
 <div id="dialog" role="dialog" hidden></div></aside>
 <script>
 window.__codexWallpaperBridge={ready:true};
 const shadow=document.querySelector('#codex-wallpaper-bridge-layer').attachShadow({mode:'open'});
 shadow.innerHTML='<style>section{height:100%;background:linear-gradient(145deg,#8ecada,#d3c0e4,#e0b39f)}.dark{background:linear-gradient(140deg,#245277,#373267,#723353)}b{position:absolute;right:30px;top:12px;color:white;font:600 50px system-ui}div.bars{position:absolute;display:flex;align-items:end;inset:auto 0 0;height:80%}i{height:100%;flex:1;margin:1px;background:#70ffff69;animation:beat 2s ease-in-out infinite alternate;transform-origin:bottom}@keyframes beat{from{transform:scaleY(.12)}to{transform:scaleY(1)}}</style><section><b>08:00</b><div class="bars"></div></section>';
 const scene=shadow.querySelector('section');
 for(let n=0;n<50;n++)scene.querySelector('div').appendChild(document.createElement('i')).style.animationDelay=-(n*1.27%4)+'s';
 const motion=scene.getAnimations({subtree:true})[0],audio=new Audio();
 audio.volume=.4;scene.append(audio);
 const names=['reply','brief','formula','code','user','composer','sent','received','menu','dialog'];
 const backgrounds=()=>Object.fromEntries(names.map(id=>[id,getComputedStyle(document.getElementById(id)).backgroundColor]));
 const geometry=()=>[timeline.scrollTop,timeline.scrollHeight,draft.innerText,document.activeElement===draft,getSelection().anchorOffset];
 const shortcut=(options={})=>!draft.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR',bubbles:true,cancelable:true,ctrlKey:true,altKey:true,shiftKey:true,...options}));
 let changes=0,extra;window.addEventListener('cwb-reading-change',()=>changes++);
 </script>`);

const chrome=process.env.CODEX_WALLPAPER_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
assert(existsSync(chrome),'Set CODEX_WALLPAPER_TEST_CHROME to a Chrome executable');
const browser=spawn(chrome,['--headless=new','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,url],{windowsHide:true,stdio:'ignore'});
async function until(check){
 const deadline=Date.now()+10000;
 do{
  const result=await check();
  if(result)return result;
  await delay(25);
 }while(Date.now()<deadline);
 throw Error('Fixture timeout: '+check);
}
let c;
try{
 const portFile=path.join(profile,'DevToolsActivePort');
 const port=await until(async()=>existsSync(portFile)&&Number((await readFile(portFile,'utf8')).split('\n')[0]));
 const target=await until(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url));
 c=await connectCdp(target.webSocketDebuggerUrl);
 const evaluate=c.evaluate;
 await until(()=>evaluate('document.readyState==="complete"&&!!window.__codexWallpaperBridge'));
 await c.call('Emulation.setDeviceMetricsOverride',{width:880,height:590,deviceScaleFactor:1,mobile:false});
 async function capture(name){
  if(!process.env.CODEX_WALLPAPER_TEST_TMP)return;
  const {data}=await c.call('Page.captureScreenshot',{format:'png'});
  await writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
 }
 const alpha=color=>Number(color.match(/[\d.]+/g)[3]??1);
 for(const dark of [false,true]){
  const palette=dark?{r:20,g:22,b:28,dark}:{r:240,g:242,b:246,dark};
  const paint=(reading,surfaceSync)=>evaluate(`scene.classList.toggle('dark',${dark});(${paintShell})(${JSON.stringify({palette,reading,surfaceSync})});true`);
  const theme=dark?'dark':'light';
  await paint();
  const baseline=await evaluate('draft.focus();getSelection().collapse(draft.firstChild,2);timeline.scrollTop=7;changes=0;backgrounds()');
  const original=await evaluate('geometry()');
  await capture(theme+'-off');
  const auto={mode:'auto',strength:72,dotIncoming:76,dotOutgoing:82,composer:65,menus:88};
  await paint(auto);
  await until(()=>evaluate('reply.hasAttribute("data-cwb-reading-reply")'));
  const active=await evaluate('backgrounds()');
  for(const [key,value]of Object.entries({reply:.72,formula:.72,received:.76,sent:.82,composer:.65,menu:.88,dialog:.88})){
   assert(Math.abs(alpha(active[key])-value)<.005,key+' '+active[key]);
  }
  assert(alpha(active.code)>alpha(baseline.code));
  assert.equal(active.brief,baseline.brief);
  assert.equal(active.user,baseline.user);
  assert.deepEqual(await evaluate('geometry()'),original);
  await capture(theme+'-auto');
  for(const modifiers of [{shiftKey:false},{altKey:false},{metaKey:true},{code:'KeyW'},{isComposing:true},{repeat:true}]){
   assert.equal(await evaluate(`shortcut(${JSON.stringify(modifiers)})`),false);
  }
  assert(await evaluate('!changes&&shortcut()&&changes===1&&__cwbReading.temporary'));
  await paint(auto);
  assert(await evaluate('__cwbReading.temporary&&changes===1&&!user.hasAttribute("data-cwb-reading-reply")'));
  const temp=await evaluate('backgrounds()');
  assert(alpha(temp.brief)>=.89&&alpha(temp.reply)>=.89);
  await capture(theme+'-temporary');
  assert(await evaluate('shortcut()&&changes===2&&!__cwbReading.temporary'));
  assert.deepEqual(await evaluate('backgrounds()'),active);
  assert.deepEqual(await evaluate('geometry()'),original);
  await evaluate('brief.style.minHeight="170px";true');
  await until(()=>evaluate('brief.hasAttribute("data-cwb-reading-reply")'));
  await evaluate('brief.style.minHeight="";true');
  await until(()=>evaluate('!brief.hasAttribute("data-cwb-reading-reply")'));
  await evaluate('extra=reply.cloneNode(true);extra.id="late";timeline.firstElementChild.append(extra);timeline.scrollTop=timeline.scrollHeight;true');
  await until(()=>evaluate('late.hasAttribute("data-cwb-reading-reply")&&!reply.hasAttribute("data-cwb-reading-reply")'));
  await evaluate('late.remove();timeline.scrollTop=7;true');
  await until(()=>evaluate('reply.hasAttribute("data-cwb-reading-reply")&&!extra.hasAttribute("data-cwb-reading-reply")'));
  await paint({...auto,dotOutgoing:20},{code:false});
  assert.equal(await evaluate('getComputedStyle(sent).color'),dark?'rgb(255, 255, 255)':'rgb(21, 33, 44)');
  assert.equal(await evaluate('backgrounds().code'),'rgb(118, 118, 118)');
  await paint({mode:'off'});
  assert.deepEqual(await evaluate('backgrounds()'),baseline);
  await evaluate('__cwbReading.setTemporary(true);true');
  await until(()=>evaluate('brief.hasAttribute("data-cwb-reading-reply")'));
  await evaluate('__cwbReading.setTemporary(false);true');
  assert.deepEqual(await evaluate('backgrounds()'),baseline);
  assert.deepEqual(await evaluate('geometry()'),original);
  assert(await evaluate('shadow.firstElementChild.nextElementSibling===scene&&motion.playState==="running"&&audio.volume===.4&&!audio.muted'));
  await evaluate(`__cwbReading.setTemporary(true);(${clearShell})();true`);
  assert(await evaluate('!window.__cwbReading&&!shortcut()&&!document.querySelector("[data-cwb-reading-reply]")'));
 }
 console.log(JSON.stringify({kind:'isolated-reading-mode',passed:true,themes:['light','dark'],dir}));
}finally{c?.close();browser.kill();}
