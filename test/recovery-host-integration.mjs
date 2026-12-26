import {mkdir,rename} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {runWindows} from './window-host-fixture.mjs';

// Retain the complete all-window policy, including failed save and rollback.
await runWindows('isolated-host-recovery',async({data,c,detached,pages,secondPage,state,current,runtime,select,fail,report,until,pause})=>{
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
},{env:{CODEX_WALLPAPER_LOCAL_FALLBACK:'0'}});
