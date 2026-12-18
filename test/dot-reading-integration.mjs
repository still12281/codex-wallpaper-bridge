// Browser-level Dot layout and editing regression. Only a private Chrome profile
// and generated messages are used. No connection to a running application.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {connectCdp} from '../src/cdp-client.mjs';
import {paintShell, clearShell} from '../src/wallpaper-style.mjs';

const chrome = process.env.CODEX_WALLPAPER_TEST_CHROME ||
  [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map(dir => path.join(dir, 'Google/Chrome/Application/chrome.exe')).find(existsSync);
assert(chrome && existsSync(chrome), 'Set CODEX_WALLPAPER_TEST_CHROME to a Chrome executable');
const dir = await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP || os.tmpdir(), 'cwb-dot-'));
const file = path.join(dir, 'dot.html'), profile = path.join(dir, 'profile');
const url = pathToFileURL(file).href;
const lines = ['When should we leave?', 'Eight works. There is a quiet trail along the coast.',
  'Is there a cafe nearby?', 'Yes, just past the lighthouse. It has a view of the sea.'];
await writeFile(file, `<!doctype html><meta charset="utf-8"><style>
 *{box-sizing:border-box}
 body{margin:0;font:15px/22px sans-serif;color:var(--color-text-primary,#15212c)}
 #sample{height:100vh;background:linear-gradient(120deg,#8acedf,#e6d5ef,#e9bdb5)}
 #sample.dark{background:linear-gradient(120deg,#23475d,#393562,#4f2c40)}
 .messaging-root,.thread-pane.inner{background:white}
 .workspace,.thread-pane,.messaging-root,.conversation-viewport{height:100%;min-height:0;position:relative}
 main{display:flex;flex-direction:column;--messaging-header-inset:112px}
 header{position:absolute;inset:15px 0 auto;text-align:center;z-index:1;font-weight:600}
 header:before{display:block;margin:0 auto 3px;content:"";border-radius:100%;background:radial-gradient(circle at 65% 32%,#ffe9ab 0% 13%,transparent 14%),linear-gradient(155deg,#96ded8 40%,#41809d 41% 65%,#355674 65%);width:54px;height:54px}
 [data-role]{position:absolute;inset:0;overflow:auto;padding-top:112px}
 .message-list{display:flex;min-height:100%;flex-direction:column;gap:12px;padding:0 20px}
 .message-row{align-self:flex-start;max-width:83%}.message-row.self{align-self:flex-end}
 .message-bubble{border-radius:20px;padding:9px 16px}
 .conversation-footer{padding:4px 16px 12px;position:absolute;bottom:0;left:0;right:0}
 [data-composer-layout]{border:1px solid #64748366;border-radius:24px;padding:10px 16px}
 #editor{min-height:22px;outline:0}button{float:right;border-radius:12px;border:0;height:22px}
 #attachment{height:42px}
 </style><section id="sample"><div class="messaging-root messaging-embedded"><div class="workspace"><main class="thread-pane">
 <header>Dot</header><div class="messaging-root messaging-embedded"><div class="thread-pane inner"><div class="conversation-viewport"><div data-role="messages-scroll">
 <div class="message-list">
 ${Array.from({length:32}, (_,i) => `<div class="message-row${i%2?'':' self'}"${i%2?' data-dot-message="true"':''}><div class="message-bubble-surface"><div class="message-bubble">${i+1}. ${lines[i%4]}</div></div></div>`).join('')}
 </div><div class="shrink-0" aria-hidden="true" style="height:60px"></div></div></div></div></div>
 <div class="conversation-footer"><div data-composer-layout="multiline" data-composer-surface-variant="default"><button onclick="attachment.hidden=!attachment.hidden">Attach</button>
 <div id="attachment" hidden>Sample image</div><div id="editor" role="textbox" contenteditable="true"></div></div></div>
 </main></div></div></section><script>
 const port=document.querySelector('[data-role]'),footer=document.querySelector('.conversation-footer');
 const nativeState=()=>[getComputedStyle(footer).position,...Array.from(document.querySelectorAll('.messaging-root,.inner'),el=>getComputedStyle(el).backgroundColor)];
 window.__codexWallpaperBridge={ready:true};
 </script>`);


function weakestContrast([foreground, background]) {
  const rgb = value => value.match(/[\d.]+/g).map(Number);
  const luminance = channels => channels.slice(0,3).reduce((sum,value,index) => {
    const x=value/255;
    return sum + [0.2126,0.7152,0.0722][index]*(x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
  }, 0);
  const fg=luminance(rgb(foreground)), bg=rgb(background), alpha=bg[3]??1;
  return Math.min(...[0,255].map(pixel => {
    const under=luminance(bg.map(v => alpha*v+(1-alpha)*pixel));
    return (Math.max(fg,under)+0.05)/(Math.min(fg,under)+0.05);
  }));
}

async function until(read) {
  const end = Date.now() + 10000;
  do {
    const value = await read();
    if (value) return value;
    await delay(30);
  } while (Date.now() < end);
  throw Error('Dot fixture timed out: ' + read);
}

const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-extensions',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, url], {windowsHide:true, stdio:'ignore'});
let c;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  const port = await until(async () => existsSync(portFile) && Number((await readFile(portFile, 'utf8')).split('\n')[0]));
  const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t => t.url === url));
  c = await connectCdp(target.webSocketDebuggerUrl);
  await until(() => c.evaluate('document.readyState==="complete"&&!!document.querySelector("#editor")'));
  const size = (width, height) =>
    c.call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:false});
  const paint = dark => c.evaluate(`sample.classList.toggle("dark",${dark});(${paintShell})(${JSON.stringify({
    palette:dark?{r:20,g:22,b:28,dark}:{r:239,g:240,b:245,dark}, lightOverlay:0, darkOverlay:0
  })});true`);
  async function capture(name) {
    if (!process.env.CODEX_WALLPAPER_TEST_TMP) return;
    const {data} = await c.call('Page.captureScreenshot', {format:'png'});
    await writeFile(path.join(dir, name + '.png'), Buffer.from(data, 'base64'));
  }

  await size(420,414);
  const native = await c.evaluate('port.dataset.role="future-scroll";nativeState()');
  await paint(false);
  const unknown = await c.evaluate('nativeState()');
  await capture('unknown');
  console.log({native,unknown,dir});
  await c.evaluate('port.dataset.role="messages-scroll";true');
  await capture('known');
  const clear='rgba(0, 0, 0, 0)';
  assert.deepEqual(await c.evaluate('nativeState()'),['relative',clear,clear,clear]);
  // Losing the transcript after mounting must also release the layout override.
  assert.deepEqual(await c.evaluate('port.dataset.role="future-scroll";nativeState()'),native);
  await c.evaluate('port.dataset.role="messages-scroll";true');

  const frames = () => c.call('Runtime.evaluate', {
    expression:'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))', awaitPromise:true
  });
  const sample = async () => {
    await frames();
    return c.evaluate(`(()=>{
      const rect = e=>e.getBoundingClientRect(), p=rect(port), f=rect(footer);
      const head=rect(document.querySelector('header')), e=rect(editor);
      const rows=document.querySelectorAll('.message-row');
      const covered=y=>document.elementsFromPoint(p.width/2,y).some(n=>n.closest('.message-row'));
      return {top:p.top,header:head.bottom,first:rect(rows[0]).top,last:rect(rows[rows.length-1]).bottom,
        bottom:p.bottom,footer:f.top,gap:f.top-p.bottom,height:f.height,scroll:port.scrollTop,
        max:port.scrollHeight-port.clientHeight,editor:e.height,
        visible:p.height>0 && e.top>=f.top && e.bottom<=innerHeight+.5 && port.scrollWidth<=port.clientWidth,
        overlap:covered(head.bottom-5)||covered(f.top+10)};
    })()`);
  };
  async function wheel(deltaY) {
    const before = await sample();
    await c.call('Input.dispatchMouseEvent', {type:'mouseWheel',x:120,
      y:Math.round((before.top+before.bottom)/2),deltaX:0,deltaY});
    await until(async () => {
      const current=await sample();
      return deltaY<0 ? current.scroll===0 : deltaY>=10000 ? Math.abs(current.scroll-current.max)<1 : current.scroll>before.scroll;
    });
  }
  async function click(selector) {
    const xy = await c.evaluate(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();
      return {x:r.left+10,y:r.top+10}})()`);
    for(const type of ['mousePressed','mouseReleased']) {
      await c.call('Input.dispatchMouseEvent',{type,...xy,button:'left',clickCount:1});
    }
  }
  async function check(name) {
    const s=await sample();
    assert(s.visible && !s.overlap && s.header<=s.top && Math.abs(s.gap-8*zoom)<1, name+JSON.stringify(s));
    if(name==='first') assert(Math.abs(s.first-s.top)<1);
    if(name==='history') assert(s.scroll>0 && s.scroll<s.max);
    if(name==='last' || name==='return') assert(Math.abs(s.last-s.bottom)<1);
    await capture(prefix+'-'+name);
    return s;
  }

  // CSS zoom stresses actual line wrapping and layout, not just raster density.
  let prefix, zoom;
  for (const [width,height,dark,scale] of [[968,735,false,1],[700,530,true,1],[420,414,false,1],[420,414,true,1.25]]) {
    prefix=width+'-'+scale;
    zoom=scale;
    await size(width,height);
    await paint(dark);
    await c.evaluate(`sample.style.zoom=${zoom};sample.style.height='${height/zoom}px';true`);
    if ((await sample()).scroll) await wheel(-10000);
    const first=await check('first');
    await wheel(352);
    const middle=await check('history');
    await c.evaluate('sample.hidden=true;true');
    assert.equal(await c.evaluate('port.clientHeight'),0);
    await frames();
    await c.evaluate('sample.hidden=false;true');
    assert.equal((await check('restored')).scroll,middle.scroll);
    await click('button');
    assert.equal((await check('history-expanded')).scroll,middle.scroll,'Expanding a draft moved the reader');
    await click('button');
    await frames();
    await wheel(10000);
    const last=await check('last');

    // In a live Dot thread a later resize observer restores the old scroll
    // offset after the composer has already taken space from the transcript.
    await c.evaluate(`window.restoreDotOffset=new ResizeObserver(()=>{
      if(window.savedOffset!=null){
        port.scrollTop=window.savedOffset;
        window.savedOffset=null;
      }
    });restoreDotOffset.observe(port);true`);
    await frames();
    await click('#editor');
    assert(await c.evaluate('document.activeElement===editor'));
    for (const text of ['Day one','Day two','Day three']) {
      if(text!=='Day one'){
        await c.evaluate('window.savedOffset=port.scrollTop');
        await c.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
        await c.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      }
      await c.call('Input.insertText',{text});
    }
    assert.equal(await c.evaluate('editor.innerText'),'Day one\nDay two\nDay three');
    const draft=await check('draft');
    assert.equal(await c.evaluate('window.savedOffset'),null);
    await c.evaluate('restoreDotOffset.disconnect();delete window.restoreDotOffset;delete window.savedOffset;true');
    assert(draft.editor>last.editor*2.5 && draft.height>last.height);
    assert(Math.abs(draft.last-draft.bottom)<1,'Multiline input displaced the newest message');
    await click('button');
    const attached=await check('attached');
    assert(attached.height>draft.height && attached.bottom<draft.bottom);
    assert(Math.abs(attached.last-attached.bottom)<1,'An attachment displaced the newest message');
    await wheel(-10000);
    await wheel(10000);
    const returned=await check('return');
    const bubbles=await c.evaluate(`['.message-row.self','[data-dot-message]'].map(selector=>{
      const style=getComputedStyle(document.querySelector(selector+' .message-bubble'));
      return [style.color,style.backgroundColor];
    })`);
    const contrast=bubbles.map(weakestContrast);
    assert(contrast.every(value=>value>=4.5),JSON.stringify({dark,bubbles,contrast}));
    await click('button');
    await c.evaluate('editor.replaceChildren();true');
    assert.equal((await sample()).height,first.height);
    console.log({width,height,dark,zoom,top:first.top,header:first.header,scroll:middle.scroll,
      footer:[last.height,draft.height,attached.height],gap:returned.gap,contrast});
  }
  await c.evaluate(`(${clearShell})();true`);
  assert.deepEqual(await c.evaluate('nativeState()'), native);
  assert.deepEqual(unknown, native, 'Unrecognized transcript must retain native footer and backgrounds');
} finally {
  if (c) await c.call('Browser.close').catch(() => {});
  c?.close();
  browser.kill();
}
