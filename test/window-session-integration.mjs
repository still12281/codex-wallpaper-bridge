import assert from 'node:assert/strict';
import {runWindows} from './window-host-fixture.mjs';

await runWindows('isolated-window-accessories',async({c,detached,pages,state,current,runtime,select,rpc,report,until,pause})=>{
 const preview=()=>rpc({action:'library-preview',selectedId:'a'});
 await detached.evaluate(`(()=>{
  const api=window.__cwbSceneResources,old=api.cached;
  window.gate={waiting:false,released:false};
  api.cached=async function(...args){
   if(!gate.waiting){
    gate.waiting=true;
    await new Promise(resolve=>{gate.release=()=>{gate.released=true;resolve()};setTimeout(gate.release,9000)});
   }
   return old.apply(this,args);
  };
  return true;
 })()`);
 const switching=select('gpu');
 await until(()=>detached.evaluate('gate.waiting'),12000);
 try{
  const begin=performance.now();
  const result=await preview();
  report.previewMs=performance.now()-begin;
  assert.ok(result.preview?.startsWith('data:image/png;base64,'));
  assert.equal(await detached.evaluate('gate.released'),false);
  assert.equal((await current()).selectedId,'a');
  report.beforeRelease=true;
 }finally{await detached.evaluate('gate.release();true');await switching;}
 await until(async()=>{const s=await runtime();return s.targets.length===2&&s.targets.every(t=>t.webglStartup?.resources?.preparedPackage);});
 for(const page of pages)await page.evaluate('window.originalScene=window.__codexWallpaperBridge;true');
 await c.evaluate(`(()=>{
  const panel=window.__cwbPanelHost,ui=panel.shadowRoot;
  ui.getElementById('toggle').click();
  const scroll=document.createElement('div');scroll.setAttribute('data-app-action-timeline-scroll','');
  scroll.style.cssText='height:90px;overflow:auto';scroll.innerHTML='<div style="height:1400px"></div>';document.querySelector('main').append(scroll);
  scroll.scrollTop=341;
  const api=window.__cwbSceneResources;
  window.reads=0;
  for(const key of ['cached','readFile','begin']){
   const orig=api[key];api[key]=function(...args){reads++;return orig.apply(this,args)};
  }
  window.view={panel,scroll,theme:panel.dataset.cwbTheme,reading:window.__cwbReading,style:document.getElementById('codex-wallpaper-bridge-style')};
  return true;
 })()`);
 await pause(500);
 await c.evaluate('view.focus=view.panel.shadowRoot.activeElement;view.style.remove();true');
 await until(()=>c.evaluate('!!document.getElementById("codex-wallpaper-bridge-style")'),15000);
 const after=await c.evaluate(`({
  panel:view.panel===window.__cwbPanelHost&&view.panel.shadowRoot.querySelector('dialog').open,
  focus:!!view.focus&&view.focus===view.panel.shadowRoot.activeElement,
  reading:view.reading===window.__cwbReading&&view.scroll.scrollTop===341,
  theme:!!view.theme&&view.theme===view.panel.dataset.cwbTheme,
  sameSheet:view.style===document.getElementById('codex-wallpaper-bridge-style'),
  player:originalScene===window.__codexWallpaperBridge,reads
 })`);
 report.style=after;
 assert.deepEqual(after,{panel:true,focus:true,reading:true,theme:true,sameSheet:true,player:true,reads:0});
 await c.evaluate('view.panel.shadowRoot.querySelector("dialog").close();view.panel.shadowRoot.getElementById("toggle").remove();true');
 await until(()=>c.evaluate('view.panel!==window.__cwbPanelHost&&!!window.__cwbPanelHost?.shadowRoot?.getElementById("toggle")'));
 assert.equal(await c.evaluate('reads'),0);
 for(const page of pages)assert.equal(await page.evaluate('originalScene===window.__codexWallpaperBridge'),true);
 report.independentPanel=true;
 await until(()=>c.evaluate('window.__cwbMediaActivity?.token===window.__cwbPanelHost.__cwbToken'));
 await c.evaluate('window.__cwbMediaActivity.dispose();delete window.__cwbMediaActivity;true');
 await until(()=>c.evaluate('window.__cwbMediaActivity?.token===window.__cwbPanelHost.__cwbToken'));
 assert.ok(await c.evaluate('originalScene===window.__codexWallpaperBridge&&reads===0'));
 report.subscriptionRestored=true;
 // Loss of the actual layer still needs a player, with the other window left alone.
 await c.evaluate('document.getElementById("codex-wallpaper-bridge-layer").remove();true');
 await until(()=>c.evaluate('window.__codexWallpaperBridge!==originalScene&&!!window.__codexWallpaperBridge?.ready'));
 assert.ok(await c.evaluate('reads>0'));
 assert.ok(await detached.evaluate('originalScene===window.__codexWallpaperBridge'));
 assert.ok((await state()).every(s=>s.mode==='webwallgl'&&s.ready));
 report.rendererReplacedOnlyOnLoss=true;
},{packed:true,env:{CODEX_WALLPAPER_PARALLEL_PREVIEWS:'1'}});
