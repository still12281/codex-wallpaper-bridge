// Exercise the serialized panel and real collection/rotation actions on a temporary library.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {rotationSource} from '../src/appearance-model.mjs';
import {connectCdp} from '../src/cdp-client.mjs';
import {installFeaturePanel} from '../src/feature-panel.mjs';
import {libraryGroups} from '../src/library-model.mjs';
import {installPanelWindow} from '../src/panel-window.mjs';
import {defaultSettings} from '../src/runtime-paths.mjs';
import {createActions} from '../src/wallpaper-actions.mjs';
import {panelSource} from '../src/wallpaper-panel.mjs';

const temp=await mkdtemp(path.join(os.tmpdir(),'cwb-collections-'));
const html=path.join(temp,'shell.html');
await writeFile(html,'<!doctype html><header class="_ApplicationMenuTopBar_"><nav role="menubar">Fixture</nav></header>');
const server=createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
const url=pathToFileURL(html).href;
const browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-first-run','--disable-background-networking','--remote-debugging-port='+port,'--user-data-dir='+path.join(temp,'profile'),url],{windowsHide:true,stdio:'ignore'});
const settings=defaultSettings();
settings.library=Array.from({length:14},(_,i)=>({id:'img'+i,name:'Lake '+i,file:'media/img'+i+'.png',mime:'image/png'}));
settings.library[0].sourceKey='shared';
settings.library.push(
 {id:'alt',sourceKey:'shared',name:'Lake 0 · WebGL',mode:'webwallgl',projectRoot:'fixture'},
 {id:'scene',name:'Pending',mode:'realtime',projectRoot:'other',needsRunConfirmation:true}
);
settings.selectedId='alt';
settings.rotation={enabled:false,order:'shuffle',ids:['img0','img1'],intervalSeconds:90};
settings.hiddenWallpaperIds=['img2'];
settings.collections={favorites:[],recent:[],groups:[]};
// Rendering and previews are isolated. All edits, filtering and disk writes use project code.
const actions=createActions(temp,settings,async()=>{});
const disk=async()=>JSON.parse(await readFile(path.join(temp,'settings.json'),'utf8'));
const wait=async(fn,message)=>{
 for(let i=0;i<150;i++){if(await fn())return;await sleep(30);}
 throw Error(message);
};
let c;
try{
 await wait(async()=>{
  try{
   const tab=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url);
   if(tab)c=await connectCdp(tab.webSocketDebuggerUrl);
   return !!c;
  }catch{return false;}
 },'Fixture did not open');
 await wait(()=>c.evaluate('document.readyState==="complete"&&!!document.querySelector("header [role=menubar]")'),'Fixture did not load');
 await c.call('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
 await c.call('Runtime.enable');
 await c.call('Runtime.addBinding',{name:'__codexWallpaperSend'});
 c.ws.addEventListener('message',async event=>{
  const {method,params}=JSON.parse(event.data);
  if(method!=='Runtime.bindingCalled'||params.name!=='__codexWallpaperSend')return;
  const req=JSON.parse(params.payload);
  let reply;
  try{
   const result=['collection-edit','select','rotation-config','rotation-next'].includes(req.action)?await actions({},req):{preview:null};
   reply={ok:true,...result};
  }catch(error){reply={ok:false,error:error.message};}
  await c.evaluate('window.__cwbReply('+req.id+','+JSON.stringify(reply)+')');
 });
 await c.evaluate(`
  window.__cwbLibraryGroups=${libraryGroups};
  window.__cwbRotationSource=((libraryGroups)=>(${rotationSource}))(window.__cwbLibraryGroups);
  window.__cwbInstallPanelWindow=${installPanelWindow};
  window.__cwbInstallFeatures=${installFeaturePanel};
  (${panelSource()})(${JSON.stringify(settings)},"test-token");
  window.host=document.getElementById('codex-wallpaper-controls');
  window.s=host.shadowRoot;
  window.$=id=>s.getElementById(id);
  $('toggle').click();host.__cwbSetPanelSize(360,500);true;
 `);
 const ui=expr=>c.evaluate(expr);
 const idle=()=>wait(()=>ui('!$("import").disabled'),'Panel stayed busy');
 const click=async(id,settle=true)=>{
  const point=await ui(`(()=>{
   const e=$('${id}');
   if(!e||e.disabled||!e.getClientRects().length)return null;
   e.scrollIntoView({block:'center',behavior:'instant'});
   const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   return e.contains(s.elementFromPoint(x,y))?{x,y}:null;
  })()`);
  assert(point,'Unreachable control '+id);
  for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  if(settle)await idle();
 };
 const set=async(id,value)=>{
  assert.equal(await ui(`(()=>{const e=$('${id}');if(e.disabled||!e.getClientRects().length)return false;e.value=${JSON.stringify(value)};e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input'));return e.value===${JSON.stringify(value)};})()`),true,id);
 };
 const layout=async()=>{
  const overflow=await ui(`[...s.querySelectorAll('.cwb-window-body,#cwb-saved-gallery-wrap,.cwb-group-tools,.cwb-saved-tile,#cwb-rotation-options,.cwb-rot-head,.cwb-saved-manage-actions')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.className)`);
  assert.deepEqual(overflow,[]);
 };
 const cards=()=>ui('[...s.querySelectorAll(".cwb-saved-card")].map(e=>e.dataset.savedId)');
 const scope=value=>set('cwb-saved-scope',value);
 const source=value=>set('cwb-rotation-source',value);
 const report=()=>ui('$("cwb-rotation-report").textContent');
 await layout();
 assert.equal((await cards()).length,12);
 await click('cwb-favorite-img0');
 assert.deepEqual((await disk()).collections.favorites,['img0']);
 assert.deepEqual(settings.collections.recent,[]);
 await scope('favorites');
 assert.deepEqual(await cards(),['alt']);
 assert.equal(await ui('$("cwb-favorite-img0").getAttribute("aria-pressed")'),'true');
 await click('cwb-favorite-img0');
 assert.deepEqual(await cards(),[]);
 assert.equal(await ui('s.activeElement.id'),'cwb-saved-scope');
 await scope('all');
 await ui('s.querySelector("[data-saved-id=img1]").click()');
 assert.deepEqual(settings.collections.recent,[]);
 await click('library-apply');
 await scope('recent');
 assert.deepEqual(await cards(),['img1']);
 await scope('all');
 await click('cwb-tab-effects');
 assert.match(await report(),/新建分组/);
 await click('cwb-tab-wallpapers');
 await click('cwb-saved-manage-toggle');
 assert.equal(await ui('$("cwb-group-target").disabled'),true);
 await click('cwb-group-create');
 await set('cwb-group-name','Lake');
 await click('cwb-group-save');
 const id=settings.collections.groups[0].id;
 await scope(id);
 assert.deepEqual(await cards(),[]);
 await click('cwb-tab-effects');
 await source(id);
 assert.match(await report(),/空分组.*可播放 0 项.*保留当前背景/);
 await click('cwb-tab-wallpapers');
 await click('cwb-group-create');
 await set('cwb-group-name','LAKE');
 await click('cwb-group-save');
 assert.match(await ui('$("error-message").textContent'),/已存在/);
 await click('error-dismiss');
 await click('cwb-group-cancel');
 await click('cwb-group-rename');
 const name='超长组名'.repeat(20);
 await set('cwb-group-name',name);
 await layout();
 await click('cwb-group-save');
 assert.equal(settings.collections.groups[0].name,name);
 await scope('all');
 await set('cwb-saved-search','Lake');
 await click('cwb-saved-select-all');
 assert.equal(await ui('$("cwb-saved-manage-status").textContent'),'已选 14 项');
 await scope(id);
 assert.match(await ui('$("cwb-saved-manage-status").textContent'),/筛选外 14 项/);
 await scope('all');
 await layout();
 await click('cwb-group-add');
 await scope(id);
 await click('cwb-saved-next');
 assert.deepEqual(await cards(),['img12','img13']);
 await click('cwb-saved-select-page');
 await click('cwb-group-remove');
 assert.equal(settings.collections.groups[0].ids.length,12);
 assert.equal(await ui('$("cwb-saved-pager").hidden'),true);
 await click('cwb-saved-select-page');
 await ui('s.querySelector("[data-logical-id=img0]").click()');
 await click('cwb-group-remove');
 await click('cwb-tab-effects');
 await source(id);
 assert.match(await report(),/可播放 1 项.*保留当前背景/);
 await click('cwb-tab-wallpapers');
 await scope('all');
 await set('cwb-saved-search','');
 await ui('for(const id of ["img1","img2"])s.querySelector("[data-logical-id="+id+"]").click()');
 await click('cwb-saved-next');
 await ui('s.querySelector("[data-logical-id=scene]").click()');
 await click('cwb-group-add');
 settings.collections.groups[0].ids.push('stale');
 await ui('host.__cwbRenderConfig('+JSON.stringify(settings)+');true');
 await click('cwb-tab-effects');
 await source(id);
 assert.match(await report(),/可播放 2 项.*已隐藏 1 项.*引用失效 1 项.*待首次确认 1 项/);
 await layout();
 await click('cwb-rotation-approve-all',false);
 assert.match(await ui('$("cwb-choice-message").textContent'),/Pending/);
 await click('cwb-choice-cancel');
 assert.equal(settings.library.at(-1).needsRunConfirmation,true);
 await click('cwb-rotation-enabled');
 await click('cwb-rotation-save');
 assert.deepEqual((await disk()).rotation,{groupId:id,enabled:true,intervalSeconds:90,order:'shuffle',ids:['img0','img1']});
 await click('cwb-rotation-next');
 assert.equal(settings.selectedId,'img0');
 assert.deepEqual(settings.collections.recent,['img1']);
 await source('');
 assert.deepEqual(await ui('[...$("cwb-rotation-items").selectedOptions].map(o=>o.value)'),['img0','img1']);
 await source(id);
 await click('cwb-tab-wallpapers');
 await click('cwb-group-delete',false);
 assert.match(await ui('$("cwb-choice-message").textContent'),/自动轮播将停止/);
 await click('cwb-choice-cancel');
 assert.equal(settings.collections.groups.length,1);
 await click('cwb-group-delete',false);
 await click('cwb-choice-confirm');
 const saved=await disk();
 assert.equal(saved.collections.groups.length,0);
 assert.equal(saved.library.length,16);
 assert.equal(saved.rotation.enabled,false);
 await click('cwb-tab-effects');
 assert.match(await report(),/分组已删除/);
 assert.equal(await ui('$("cwb-rotation-next").disabled&&$("cwb-rotation-save").disabled'),true);
 await source('');
 await click('cwb-rotation-save');
 assert.deepEqual((await disk()).rotation,{groupId:null,enabled:false,intervalSeconds:90,order:'shuffle',ids:['img0','img1']});
 await layout();
 console.log(JSON.stringify({kind:'isolated-collections-panel',width:360,favorites:true,recent:true,groupEditing:true,rotation:true}));
}finally{c?.close();browser.kill();}
