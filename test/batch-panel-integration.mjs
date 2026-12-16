// Isolated headless DOM test for batch import selection, local multi-pick, saved management/pagination, and rotation batch approval.
import {libraryGroups} from '../src/library-model.mjs';
import {installPanelWindow} from '../src/panel-window.mjs';
import {installPanel} from '../src/wallpaper-panel.mjs';
import {installFeaturePanel} from '../src/feature-panel.mjs';
import {defaultSettings} from '../src/runtime-paths.mjs';
import {upstreamRuntime} from '../src/upstream-adapters.mjs';
import {connectCdp} from '../src/cdp-client.mjs';
import {mkdtemp,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const temp=await mkdtemp(path.join(os.tmpdir(),'cwb-batch-panel-'));
const html=path.join(temp,'shell.html');
await writeFile(html,'<!doctype html><header class="_ApplicationMenuTopBar_"><nav role="menubar">Fixture</nav></header>');
const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
const url=pathToFileURL(html).href;
const browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-first-run','--disable-background-networking','--remote-debugging-port='+port,'--user-data-dir='+path.join(temp,'profile'),url],{windowsHide:true,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let c;
const result={kind:'isolated-batch-panel-integration'};

try{
 for(let i=0;i<80;i++){try{const t=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.url===url);if(t){c=await connectCdp(t.webSocketDebuggerUrl);break;}}catch{}await sleep(100);}
 assert(c,'Chromium did not open fixture');
 let ready=false;
 for(let i=0;i<80&&!ready;i++){ready=await c.evaluate('location.href==='+JSON.stringify(url)+'&&document.readyState==="complete"&&!!document.querySelector("header [role=menubar]")');if(!ready)await sleep(50);}
 assert(ready,'Fixture did not load');

 const adapters=await upstreamRuntime();
 const config=defaultSettings();
 config.library=Array.from({length:15},(_,i)=>({
  id:'saved-'+i,
  name:i<2?'Pending Scene '+i:'Wallpaper '+String(i).padStart(2,'0'),
  ...(i<2?{mode:'webwallgl',projectRoot:'fixture-scene-'+i,needsRunConfirmation:true}:{file:'media/w'+i+'.png',mime:'image/png'}),
  ...(i===2?{sourcePath:'external.png',contentHash:'a'.repeat(64)}:{}),
  ...(i===14?{workshopId:'ws-0'}:{})
 }));
 config.selectedId='saved-2';
 config.palette={r:240,g:241,b:243,dark:false};

 const engineFixture=Array.from({length:110},(_,i)=>({
  id:i===0?'ws-0':'ws-'+i,
  token:'tok-'+i,
  type:i%3===0?'scene':'image',
  title:(i%3===0?'Scene ':'Image ')+String(i).padStart(3,'0')
 }));

 // Inspect the serialized closure in this fixture only. Don't expose cache internals in the app.
 const testFeatures=installFeaturePanel.toString().replace('{',`{
  window.__savedStats=()=>({
   count:savedCache.size,bytes:savedBytes,
   actual:[...savedCache.values()].reduce((sum,r)=>sum+(r.preview?.length||0),0)
  });
  window.__storePreview=(key,length)=>storeSavedPreview(key,{preview:'x'.repeat(length)});
 `);
 await c.evaluate(`
  window.__cwbLibraryGroups=${libraryGroups.toString()};
  window.__cwbInstallPanelWindow=${installPanelWindow.toString()};
  window.__cwbInstallFeatures=${testFeatures};
  window.__cwbPickerModel=${adapters.picker};
  window.__testConfig=${JSON.stringify(config)};
  window.__engineFixture=${JSON.stringify(engineFixture)};
  window.__pickReply={items:[{projectToken:'local-1',name:'photo1.png'},{projectToken:'local-2',name:'clip2.mp4'}]};
  window.__requests=[];
  window.__codexWallpaperSend=raw=>{
   const q=JSON.parse(raw);
   window.__requests.push(q);
   let reply={ok:true,config:window.__testConfig,preview:null};
   if(q.action==='engine-list')reply={ok:true,wallpapers:window.__engineFixture,roots:[],warnings:[]};
   else if(q.action==='engine-inspect')reply={ok:true,inspection:{supported:true,label:'可导入'}};
   else if(q.action==='media-pick')reply={ok:true,...window.__pickReply};
   else if(q.action==='library-preview'&&q.selectedId==='saved-2'&&window.__lost)reply={ok:true,sourceMissing:true,missing:true};
   else if(q.action==='media-relocate'){
    window.__lost=false;
    window.__testConfig.library.find(e=>e.id===q.selectedId).sourcePath='new.png';
   }else if(q.action==='wallpaper-engine'&&q.projectToken==='replacement')reply={ok:true,relocation:{existingId:'saved-2',name:'Wallpaper 02',projectToken:q.projectToken,apply:q.apply}};
   else if(q.action==='wallpaper-engine'&&q.projectToken==='local-2')reply={ok:true,relocationPending:'clip2.mp4'};
   else if(q.action==='wallpaper-engine'){
    const isScene=q.projectToken==='tok-3'||q.projectToken==='tok-6';
    const entry={id:'imp-'+window.__requests.length,name:'Imported '+q.projectToken,...(isScene?{mode:'webwallgl',projectRoot:'p-'+q.projectToken,...(q.authorizeRealtime?{}:{needsRunConfirmation:true})}:{file:'media/i.png',mime:'image/png'})};
    window.__testConfig.library.push(entry);
    reply={ok:true,config:window.__testConfig};
   }else if(q.action==='realtime-authorize-batch'){
    for(const e of window.__testConfig.library)if(q.ids.includes(e.id))delete e.needsRunConfirmation;
    reply={ok:true,config:window.__testConfig,authorized:q.ids,skipped:[]};
   }else if(q.action==='delete-batch'){
    window.__testConfig.library=window.__testConfig.library.filter(e=>!q.ids.includes(e.id));
    if(!window.__testConfig.library.some(e=>e.id===window.__testConfig.selectedId))window.__testConfig.selectedId=window.__testConfig.library[0]?.id||null;
    reply={ok:true,config:window.__testConfig,removedCount:q.ids.length};
   }else if(q.action==='delete-all'){
    const count=window.__testConfig.library.length;
    window.__testConfig.library=[];
    window.__testConfig.selectedId=null;
    reply={ok:true,config:window.__testConfig,removedCount:count};
   }
   queueMicrotask(()=>window.__cwbReply(q.id,reply));
  };
  (${installPanel.toString()})(window.__testConfig,'test-token');
  true;
 `);

 const ui=code=>c.evaluate('(()=>{const s=document.getElementById("codex-wallpaper-controls").shadowRoot;'+code+'})()');
 const waitFor=async fn=>{for(let i=0;i<100;i++){if(await fn())return;await sleep(30);}throw Error('Condition timed out');};

 await c.call('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
 await ui('s.getElementById("toggle").click();return true');

 // 1. Saved gallery pagination & search (15 items -> page 1 has 12, page 2 has 3)
 assert.deepEqual(await ui('return {cards:s.querySelectorAll(".cwb-saved-card").length,searchHidden:s.getElementById("cwb-saved-search-bar").hidden,pagerHidden:s.getElementById("cwb-saved-pager").hidden,page:s.getElementById("cwb-saved-page").textContent}'),{cards:12,searchHidden:false,pagerHidden:false,page:'1 / 2'});
 await ui('s.getElementById("cwb-saved-next").click();return true');
 assert.equal(await ui('return s.querySelectorAll(".cwb-saved-card").length'),3);
 await ui('const input=s.getElementById("cwb-saved-search");input.value="Pending";input.dispatchEvent(new Event("input"));return true');
 assert.equal(await ui('return s.querySelectorAll(".cwb-saved-card").length'),2);
 await ui('const input=s.getElementById("cwb-saved-search");input.value="";input.dispatchEvent(new Event("input"));return true');
 result.savedSearchAndPagination=true;

 // 2. Browse library range select (page & filtered capped at 100, excluding already-imported ws-0)
 await ui('s.getElementById("browse").click();return true');
 await waitFor(()=>ui('return s.querySelectorAll(".cwb-card").length===24'));
 await ui('s.getElementById("cwb-batch-select-page").click();return true');
 // Page 1 has 24 items, ws-0 is already imported -> 23 checked
 assert.equal(await ui('return s.getElementById("cwb-batch-status").textContent'),'已勾选 23 项');
 assert.equal(await ui('return s.getElementById("cwb-batch-select-page").textContent'),'取消本页');
 await ui('s.getElementById("cwb-batch-select-page").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-batch-status").textContent'),'已勾选 0 项');
 await ui('s.getElementById("cwb-batch-select-filtered").click();return true');
 assert.match(await ui('return s.getElementById("cwb-batch-status").textContent'),/^已勾选 100 项/);
 // Individual checkbox must block checking the 101st item.
 await ui('for(let i=0;i<4;i++)s.getElementById("cwb-next").click();return true');
 const blocked101=await ui('const unchecked=[...s.querySelectorAll(".cwb-card input")].find(e=>!e.checked);if(!unchecked)return null;unchecked.checked=true;unchecked.dispatchEvent(new Event("change"));return {checked:unchecked.checked,status:s.getElementById("cwb-batch-status").textContent}');
 assert(blocked101&&blocked101.checked===false&&blocked101.status.startsWith('已勾选 100 项'),JSON.stringify(blocked101));
 await ui('for(let i=0;i<4;i++)s.getElementById("cwb-prev").click();return true');
 await ui('s.getElementById("cwb-batch-clear").click();return true');
 result.browseRangeSelectAndCap=true;

 // 3. Batch import dialog shows type breakdown + optional per-batch realtime authorization checkbox
 await ui('for(const tok of ["tok-1","tok-3","tok-6"]){const cb=s.getElementById("cwb-check-"+tok);cb.checked=true;cb.dispatchEvent(new Event("change"));}return true');
 await ui('s.getElementById("cwb-batch-import").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-choice-dialog").open'),true);
 const modalState=await ui('return {msg:s.getElementById("cwb-choice-message").textContent,checkHidden:s.getElementById("cwb-choice-check-wrap").hidden,checked:s.getElementById("cwb-choice-check").checked,label:s.getElementById("cwb-choice-check-label").textContent}');
 assert.match(modalState.msg,/图片\/视频 1 项/);
 assert.match(modalState.msg,/实时壁纸 2 项/);
 assert.equal(modalState.checkHidden,false);
 assert.equal(modalState.checked,false);
 assert.match(modalState.label,/同时授权这 2 个实时壁纸/);
 await ui('s.getElementById("cwb-choice-check").checked=true;s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return s.getElementById("cwb-choice-title").textContent==="批量导入结果"'));
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const batchReqs=await c.evaluate('window.__requests.filter(q=>q.action==="wallpaper-engine")');
 assert.equal(batchReqs.length,3);
 assert.equal(batchReqs.find(q=>q.projectToken==='tok-1').authorizeRealtime,undefined);
 assert.equal(batchReqs.find(q=>q.projectToken==='tok-3').authorizeRealtime,true);
 assert.equal(batchReqs.find(q=>q.projectToken==='tok-6').authorizeRealtime,true);
 result.batchImportOptionalRealtimeAuth=true;

 // 4. Local multi-pick cancel releases server job, and confirm imports via batch flow
 await ui('s.getElementById("import").click();return true');
 await waitFor(()=>ui('return s.getElementById("cwb-choice-dialog").open&&s.getElementById("cwb-choice-title").textContent==="批量导入 2 个本机文件"'));
 await ui('s.getElementById("cwb-choice-cancel").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 assert.equal(await c.evaluate('window.__requests.filter(q=>q.action==="import-cancel").length'),1);
 await ui('s.getElementById("import").click();return true');
 await waitFor(()=>ui('return s.getElementById("cwb-choice-dialog").open&&s.getElementById("cwb-choice-title").textContent==="批量导入 2 个本机文件"'));
 assert.equal(await ui('return s.getElementById("cwb-choice-check-wrap").hidden'),true);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return s.getElementById("cwb-choice-title").textContent==="批量导入结果"'));
 assert.match(await ui('return s.getElementById("cwb-choice-message").textContent'),/已导入 1 项.*待重新定位 1 项[\s\S]*clip2.mp4/);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const localReqs=await c.evaluate('window.__requests.filter(q=>q.action==="wallpaper-engine"&&q.projectToken?.startsWith("local-"))');
 assert.equal(localReqs.length,2);
 assert(localReqs.every(q=>q.apply===false&&q.duplicatePolicy==='skip'));
 result.localMultiPickFlow=true;
 // A missing source only changes the preview actions. The picker and the
 // re-import confirmation must both be cancellable without closing the panel.
 await ui('s.getElementById("cwb-tab-wallpapers").click();s.getElementById("cwb-picker-close").click();window.__cwbPanelHost.__cwbSetPanelSize(360,500);window.__lost=true;s.querySelector("[data-saved-id=saved-2]").click();return true');
 const canLocate=()=>ui('const b=s.getElementById("library-relocate"),r=b.getBoundingClientRect();return !b.hidden&&!b.disabled&&s.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b');
 await waitFor(canLocate);
 assert.equal(await ui('return s.getElementById("library-apply").hidden'),true);
 await ui('window.__pickReply={cancelled:true};s.getElementById("library-relocate").click();return true');
 await waitFor(canLocate);
 await waitFor(()=>ui('return s.activeElement?.id==="library-relocate"'));
 await ui('window.__pickReply={projectToken:"replacement",name:"new.png"};s.getElementById("import").click();return true');
 await waitFor(()=>ui('return s.getElementById("cwb-choice-dialog").open&&s.getElementById("cwb-choice-confirm").textContent==="重新定位并应用"'));
 for(const type of ['keyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await waitFor(canLocate);
 assert.equal(await ui('return s.querySelector("dialog").open'),true);
 assert.equal(await c.evaluate('window.__requests.some(q=>q.action==="media-relocate")'),false);
 await ui('s.getElementById("library-relocate").click();return true');
 await waitFor(()=>ui('return !s.getElementById("library-apply").disabled&&s.getElementById("library-relocate").hidden'));
 const relocation=await c.evaluate('window.__requests.findLast(q=>q.action==="media-relocate")');
 assert.equal(relocation.projectToken,'replacement');assert.equal(relocation.selectedId,'saved-2');assert.equal(relocation.apply,false);
 assert.equal(await ui('return s.querySelector(".cwb-window-body").scrollTop'),0);
 result.relocationCancelFocusAndConfirm=true;

 // 5. Rotation section batch approval clears pending realtime entries
 await ui('s.getElementById("cwb-tab-effects").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-rotation-approve-all").hidden'),false);
 assert.equal(await ui('return s.getElementById("cwb-rotation-approve-all").textContent'),'批量确认（2 项）');
 await ui('s.getElementById("cwb-rotation-approve-all").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-choice-dialog").open'),true);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const approveReq=await c.evaluate('window.__requests.findLast(q=>q.action==="realtime-authorize-batch")');
 assert.equal(approveReq.confirmed,true);
 assert.deepEqual(approveReq.ids,['saved-0','saved-1']);
 assert.equal(await ui('return s.getElementById("cwb-rotation-approve-all").hidden'),true);
 // Chunking >500 pending realtime entries into multiple 500-sized requests
 await c.evaluate('window.__extraPending=Array.from({length:520},(_,i)=>({id:"p-extra-"+i,name:"Extra "+i,mode:"webwallgl",projectRoot:"root-"+i,needsRunConfirmation:true}));window.__testConfig.library.push(...window.__extraPending);document.getElementById("codex-wallpaper-controls").__cwbRenderConfig(window.__testConfig);true');
 assert.equal(await ui('return s.getElementById("cwb-rotation-approve-all").textContent'),'批量确认（520 项）');
 await ui('s.getElementById("cwb-rotation-approve-all").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-choice-dialog").open'),true);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const chunkSizes=await c.evaluate('window.__requests.filter(q=>q.action==="realtime-authorize-batch").slice(-2).map(q=>q.ids.length)');
 assert.deepEqual(chunkSizes,[500,20]);
 await c.evaluate('window.__testConfig.library=window.__testConfig.library.filter(e=>!e.id.startsWith("p-extra-"));document.getElementById("codex-wallpaper-controls").__cwbRenderConfig(window.__testConfig);true');
 result.rotationBatchApprove=true;

 // 6. Saved gallery batch management -> select-all label switches under search, select page & batch delete, plus layout check at 360px
 await ui('s.getElementById("cwb-tab-wallpapers").click();s.getElementById("cwb-picker-close").click();s.getElementById("cwb-saved-manage-toggle").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-saved-manage-bar").hidden'),false);
 assert.equal(await ui('return s.getElementById("cwb-saved-select-all").textContent'),'全选全部');
 await ui('const input=s.getElementById("cwb-saved-search");input.value="Wallpaper";input.dispatchEvent(new Event("input"));return true');
 assert.equal(await ui('return s.getElementById("cwb-saved-select-all").textContent'),'全选筛选');
 await ui('const input=s.getElementById("cwb-saved-search");input.value="";input.dispatchEvent(new Event("input"));return true');
 assert.equal(await ui('return s.getElementById("cwb-saved-select-all").textContent'),'全选全部');
 await ui('document.getElementById("codex-wallpaper-controls").__cwbSetPanelSize(360,520);return true');
 await sleep(40);
 assert.equal(await ui('const b=s.querySelector(".cwb-window-body");return b.scrollWidth<=b.clientWidth+1'),true);
 await ui('s.getElementById("cwb-saved-select-page").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-saved-manage-status").textContent'),'已选 12 项');
 await ui('s.getElementById("cwb-saved-delete-selected").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-choice-dialog").open'),true);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const delBatchReq=await c.evaluate('window.__requests.findLast(q=>q.action==="delete-batch")');
 assert.equal(delBatchReq.ids.length,12);
 result.savedBatchManageAndDelete=true;

 // 7. Delete all in Advanced tab
 await ui('s.getElementById("cwb-tab-advanced").click();return true');
 assert.equal(await ui('return s.getElementById("delete-all").disabled'),false);
 await ui('s.getElementById("delete-all").click();return true');
 assert.equal(await ui('return s.getElementById("cwb-choice-dialog").open'),true);
 await ui('s.getElementById("cwb-choice-confirm").click();return true');
 await waitFor(()=>ui('return !s.getElementById("import").disabled'));
 const delAllReq=await c.evaluate('window.__requests.findLast(q=>q.action==="delete-all")');
 assert.equal(delAllReq.confirmed,true);
 assert.equal(await ui('return s.getElementById("delete-all").disabled'),true);
 result.deleteAllFlow=true;

 // 8. Hold preview replies so both views request a cold entry before it completes.
 await ui(`
  s.getElementById('cwb-tab-wallpapers').click();
  window.pendingPreviews=[];
  const originalSend=window.__codexWallpaperSend;
  window.__codexWallpaperSend=raw=>{
   const q=JSON.parse(raw);
   if(q.action==='library-preview')pendingPreviews.push(q);
   else originalSend(raw);
  };
  window.renderLibrary=(library,selectedId=library[0]?.id||null)=>{
   window.__testConfig={...window.__testConfig,library,selectedId};
   s.host.__cwbRenderConfig(window.__testConfig);
  };
  window.a={id:'a',name:'A',file:'media/a.png',mime:'image/png',sourcePath:'a.png'};
  window.b={id:'b',name:'B',file:'media/b.png',mime:'image/png'};
  window.reply=(q,reply)=>window.__cwbReply(q.id,{ok:true,...reply});
  window.card=id=>s.querySelector('[data-entry-id="'+id+'"]');
  window.shown=(id,color)=>{
   const img=id?card(id).querySelector('img'):s.getElementById('library-preview-image');
   return color?!img.hidden&&img.getAttribute('src')===image(color):img.hidden&&!img.hasAttribute('src');
  };
  window.image=color=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="'+color+'"/></svg>');
  renderLibrary([a]);
  return true;
 `);
 const pending=()=>c.evaluate('pendingPreviews.map(q=>q.selectedId)');
 const stats=()=>c.evaluate('__savedStats()');
 const cold=await pending();
 await c.evaluate("pendingPreviews.splice(0).forEach(q=>reply(q,{preview:image('red')}));true");
 result.savedColdPreview={requests:cold,cache:await stats()};
 assert.deepEqual(cold,['a']);
 assert.equal(await c.evaluate("shown(null,'red')&&shown('a','red')"),true);

 // Changing selection shares running requests. Reversed replies must only paint their own cards.
 await c.evaluate("card('a').click();renderLibrary([a,b]);card('b').click();card('a').click();card('b').click();true");
 assert.deepEqual(await pending(),['a','b']);
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('blue')});true");
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('green')});true");
 assert.equal(await c.evaluate("shown(null,'blue')&&shown('b','blue')&&shown('a','green')"),true);
 assert.deepEqual(await pending(),[]);

 // Relocation, replacement and deletion invalidate cached and outstanding work, including reused IDs.
 await c.evaluate("card('a').click();renderLibrary([{...a,sourcePath:'new.png'}]);renderLibrary([{...a,sourcePath:'new.png',contentHash:'new'}]);renderLibrary([]);renderLibrary([a]);true");
 assert.deepEqual(await pending(),['a','a','a','a']);
 assert.deepEqual(await stats(),{count:0,bytes:0,actual:0});
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('pink')});true");
 await c.evaluate("pendingPreviews.splice(0).forEach(q=>reply(q,{preview:image('red')}));true");
 assert.equal(await c.evaluate("shown(null,'pink')&&shown('a','pink')"),true);
 assert.equal((await stats()).count,1);

 // Reopen without waiting for the previous request. Failure must clear the old thumbnail.
 await ui("card('a').click();s.getElementById('close').click();s.getElementById('toggle').click();return true");
 assert.deepEqual(await pending(),['a','a']);
 await c.evaluate("reply(pendingPreviews.pop(),{ok:false,error:'fixture failure'});true");
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('old')});true");
 for(const failure of [{previewUnavailable:true},{missing:true,sourceMissing:true},{preview:null}]){
  assert.equal(await c.evaluate("shown(null,null)&&shown('a',null)"),true);
  assert.deepEqual(await pending(),[]);
  await c.evaluate("card('a').click();true");
  assert.deepEqual(await pending(),['a']);
  await c.evaluate('reply(pendingPreviews.pop(),'+JSON.stringify(failure)+');true');
 }
 assert.deepEqual(await stats(),{count:0,bytes:0,actual:0});
 await c.evaluate("card('a').click();reply(pendingPreviews.pop(),{preview:image('gold')});true");
 assert.equal(await c.evaluate("shown(null,'gold')&&shown('a','gold')"),true);

 // Flip pages while a thumbnail is pending, then select a card on the new page.
 await ui(`
  renderLibrary([a,...Array.from({length:12},(_,i)=>({...b,id:'b'+i,file:'media/b'+i+'.png'}))]);
  for(const direction of ['next','prev','next'])s.getElementById('cwb-saved-'+direction).click();
  card('b11').click();
  return true;
 `);
 assert.deepEqual(await pending(),['b0','b11']);
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('purple')});reply(pendingPreviews.pop(),{preview:image('red')});true");
 assert.equal(await c.evaluate("shown(null,'purple')&&shown('b11','purple')"),true);
 assert.deepEqual(await pending(),[]);

 // Two playback variants share a card. A late response for the previous variant must not repaint it.
 await c.evaluate("window.variants=[{...a,sourceKey:'shared'},{...b,sourceKey:'shared'}];renderLibrary(variants,'a');renderLibrary(variants,'b');true");
 assert.deepEqual(await pending(),['a','b']);
 await c.evaluate("reply(pendingPreviews.pop(),{preview:image('blue')});reply(pendingPreviews.pop(),{preview:image('red')});true");
 assert.equal(await ui("return s.querySelectorAll('.cwb-saved-card').length===1&&shown(null,'blue')&&shown('b','blue')"),true);
 result.savedPreviewRaceAndRecovery=true;

 // Synthetic sizes avoid decoding oversized images in the DOM.
 assert.equal(await c.evaluate('renderLibrary([]);shown(null,null)'),true);
 assert.deepEqual(await stats(),{count:0,bytes:0,actual:0});
 const mib=1024*1024;
 const capacity=await c.evaluate(`(()=>{
  const readings=[];
  for(const [key,size] of [['x',8],['x',8],['x',4],['y',5],['oversized',9]]){
   __storePreview(key,size*1024*1024);
   readings.push(__savedStats());
  }
  for(let i=0;i<17;i++)__storePreview('tiny'+i,i+1);
  readings.push(__savedStats());
  return readings;
 })()`);
 result.savedCapacity=capacity;
 assert.deepEqual(capacity,[8*mib,8*mib,4*mib,5*mib,5*mib,152].map(bytes=>({count:bytes===152?16:1,bytes,actual:bytes})));
 result.passed=true;
}catch(e){
 result.error=e.stack;
 process.exitCode=1;
}finally{
 if(c){await c.call('Browser.close').catch(()=>{});c.close();}
 browser.kill();
 console.log(JSON.stringify(result,null,2));
}
