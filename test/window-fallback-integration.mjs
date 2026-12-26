import assert from 'node:assert/strict';
import {runWindows} from './window-host-fixture.mjs';

await runWindows('isolated-secondary-window-fallback',async({c,detached,state,current,runtime,select,fail,report,until,pause})=>{
 await select('b');await select('gpu');
 const saved=await current();
 assert.equal(saved.realtimeFallbackId,'b');
 await c.evaluate('window.primary=window.__codexWallpaperBridge;true');
 await fail(detached);
 const local=async()=>{const r=await runtime();return r.targets.find(t=>t.localFallback&&t.ready);};
 await until(local,15000);
 report.first=await state();
 const target=await local();
 assert.equal(target.wallpaperId,'b');assert.equal(target.localFallback.selectedId,'gpu');
 assert.equal(target.localFallback.reason,'synthetic scene error');
 assert.deepEqual(report.first.map(t=>t.mode),['webwallgl','video/mp4']);
 assert.ok(report.first.every(t=>t.active==='Generated GPU'&&t.ready));
 assert.equal(await c.evaluate('primary===window.__codexWallpaperBridge'),true);
 const notice=()=>detached.evaluate('window.__cwbPanelHost.shadowRoot.getElementById("cwb-window-fallback")?.textContent');
 assert.match(await notice(),/Video B/);
 assert.deepEqual(await current(),saved);
 await until(async()=>!await notice()&&(await state()).every(s=>s.mode==='webwallgl'&&s.ready),30000);
 assert.deepEqual(await current(),saved);
 assert.ok(await c.evaluate('primary===window.__codexWallpaperBridge'));
 report.recoveredLocally=true;
 await fail(detached);await until(local,16000);
 await select('a');
 assert.ok((await state()).every(s=>s.id==='a'&&s.mode==='image/png'&&s.ready));
 assert.ok(!await notice());assert.equal((await current()).selectedId,'a');
 report.manualWins=true;
 // A failed primary continues to use the shared recovery transaction.
 await select('gpu');await fail(c);
 await until(async()=>(await current()).selectedId==='a');
 assert.ok((await state()).every(s=>s.id==='a'&&s.mode==='image/png'&&s.ready));
 report.primaryUsesCommonRecovery=true;
},{env:{CODEX_WALLPAPER_LOCAL_FALLBACK:'1'}});
