import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createActions} from '../src/wallpaper-actions.mjs';
import {checkHealth} from '../src/health-check.mjs';
import {wallpaperRenderKey} from '../src/library-model.mjs';

const secret='private-marker';
const uid='00000000-0000-4000-a000-000000000001';
async function fixture(){
 const root=await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP||os.tmpdir(),'cwb-health-'));
 const version='0.5.0',codeRoot=path.join(root,'versions',secret,'src');
 const install=async (name,number)=>{
  const folder=path.join(root,'versions',name);
  const script=path.join(folder,'windows','Start-CodexWallpaper.ps1');
  await mkdir(path.dirname(script),{recursive:true});
  await writeFile(script,'throw "must not run"');
  await writeFile(path.join(folder,'package.json'),JSON.stringify({version:number}));
  await writeFile(path.join(root,'launch-script.txt'),script);
 };
 await install(secret,version);
 const entry={id:secret,mode:'webwallgl',projectRoot:root,limits:{fps:30},name:secret};
 await writeFile(path.join(root,'project.json'),JSON.stringify({title:secret}));
 const settings={library:[entry],selectedId:entry.id,systemMedia:{audio:true}};
 const target={targetId:secret,wallpaperId:secret,mode:'webwallgl',installed:true,ready:true,playback:{fps:29.6,configuredFps:30},lastSpectrumAt:Date.now()-50,url:secret};
 const status={updatedAt:new Date().toISOString(),phase:'background-rendered',targets:[target],automaticSurfaces:{targets:1},browserId:secret,pid:123456789};
 const session={installed:true,activeKey:wallpaperRenderKey(entry,true),webPlayer:{entryId:secret},mediaActivity:{audio:true},evaluate:()=>assert.fail('must not activate the client')};
 const options={codeRoot,version,media:{now:{track:{title:secret},playback:{state:'playing'}},status:{sources:[{name:'audio',state:'running'}]}},power:{audioRunning:true,spectrumAgeMs:20,receivedHz:30},sessions:new Map([[secret,session]])};
 const check=async()=>{
  const report=await checkHealth(root,settings,status,options);
  assert.doesNotMatch(JSON.stringify(report),/private-marker|123456789|00000000-0000|[a-z]:[\\/]|\\\\|https?:/);
  return Object.fromEntries(report.items.map(item=>[item.id,item]));
 };
 return {root,settings,entry,target,status,options,session,check,install};
}

test('a temporary window shows a fixed local recovery warning without renderer details',async()=>{
 const {target,check}=await fixture();
 target.localFallback={name:secret,reason:secret};target.wallpaperId='video';delete target.mode;
 const {windows}=await check();
 assert.equal(windows.state,'warning');
 assert.match(windows.detail,/临时/);assert.equal(windows.action,'reload');
});

// Late readiness belongs to the exact host, client, material and main page.
test('a late first frame is merged on read without rewriting launch history',async()=>{
 const {root,status,target,check}=await fixture();
 const now=Date.now(),file=path.join(root,'launch-status.json');
 const at=offset=>new Date(now+offset).toISOString();
 status.pid=process.pid;status.cdpPort=9335;status.updatedAt=at(0);
 target.url='app://-/index.html';
 status.startup={launchId:uid,clientPid:123,clientPackage:'test',clientStartedAt:at(-65000),selection:secret,mainFrame:{targetId:secret,at:at(-200),selection:secret}};
 const launch={phase:'first-frame-timeout',frameState:'loading',hostLaunchId:uid,hostPid:process.pid,cdpPort:9335,browserId:secret,debugRootPid:123,packageFullName:'test',rootStartedAtUtc:at(-65000),selection:secret,startedAt:at(-66000),timedOutAt:at(-309)};
 await writeFile(file,JSON.stringify(launch));
 const first=(await check()).version.detail;
 assert.match(first,/首帧曾超时/);assert.equal((await check()).version.detail,first);
 assert.deepEqual(JSON.parse(await readFile(file,'utf8')),launch);
 for(const change of [{hostLaunchId:'other'},{hostPid:0},{mainTargetId:'detached'},{phase:'failed'},{timedOutAt:at(-1)},{selection:'different'},{rootStartedAtUtc:at(-1)},{frameState:'hidden'}]){
  await writeFile(file,JSON.stringify({...launch,...change}));
  assert.doesNotMatch((await check()).version.detail,/首帧曾超时/);
 }
 await writeFile(file,'{');
 assert.doesNotMatch((await check()).version.detail,/首帧曾超时/);
});

test('targeted recovery rejects stale selections and preserves the saved settings',async()=>{
 const {root,settings,session}=await fixture(),events=[];
 const action=createActions(root,settings,()=>assert.fail('must not select a wallpaper'),undefined,{
  repairWallpaper:async(c,only)=>{assert.equal(c,session);events.push(only?'reload':'full');},
  reconnectAudio:async c=>{assert.equal(c,session);events.push('audio');},
  scanSurfaces:async()=>{events.push('scan');return {scanned:1,added:0,failed:0};}
 });
 const original=structuredClone(settings);
 for(const name of ['audio-reconnect','wallpaper-repair','surface-rescan']){
  await assert.rejects(action(session,{action:name,selectedId:'stale'}),/已切换/);
  await action(session,{action:name,selectedId:secret,reloadOnly:true});
 }
 await action(session,{action:'wallpaper-repair',selectedId:secret});
 assert.deepEqual(settings,original);
 settings.systemMedia.audio=false;
 await assert.rejects(action(session,{action:'audio-reconnect'}),/未启用/);
 assert.deepEqual(events,['audio','reload','scan','full']);
});

test('healthy snapshot is read-only and excludes target, user, media and session information',async()=>{
 const {root,check,status,settings,options}=await fixture();
 const before=JSON.stringify([settings,status,options]);
 const files=await readdir(root,{recursive:true});
 const result=await check();
 assert.equal(Object.keys(result).length,8);
 for(const item of Object.values(result))assert.equal(item.state,'ok',item.detail);
 assert.match(result.playback.detail,/30 FPS.*29\.6 FPS/);
 assert.match(result.audio.detail,/30 Hz/);
 assert.deepEqual(await readdir(root,{recursive:true}),files);
 assert.equal(JSON.stringify([settings,status,options]),before);
 status.error=secret;status.automaticSurfaces.error=secret;options.version=secret;
 await check();
});
test('a stopped or stale host never confirms old frames, reconnect waits for new observations',async()=>{
 const {check,status}=await fixture();
 status.phase='stopped';status.statusWriteError=secret;
 const offline=await check();
 assert.match(offline.host.detail,/Repair\.cmd/);
 assert.equal(offline.playback.state,'info');
 delete status.statusWriteError;status.phase='browser-reconnecting';
 status.updatedAt=new Date(0).toISOString();
 assert.equal((await check()).host.state,'info');
 status.phase='background-rendered';
 assert.equal((await check()).host.action,'repair');
 status.updatedAt=new Date().toISOString();
 assert.equal((await check()).host.state,'ok');
});
test('per-window keys and renderer identity must agree, deferred hidden windows are not failures',async()=>{
 const {check,status,target,session,options}=await fixture();
 const detached={...target,targetId:'detached',url:'app://-/detached-window.html?'+secret};
 status.targets.push(detached);
 const second={...session,activeKey:'previous'};
 options.sessions.set(detached.targetId,second);
 const mismatch=await check();
 assert.match(mismatch.windows.detail,/分离窗口/);
 assert.equal(mismatch.windows.action,'reload');
 second.activeKey=session.activeKey;second.webPlayer={entryId:'previous'};
 assert.equal((await check()).windows.state,'error');
 second.waitingForVisible=true;
 assert.equal((await check()).windows.state,'info');
 second.waitingForVisible=false;second.webPlayer=session.webPlayer;
 assert.equal((await check()).windows.state,'ok');
 detached.error=secret;
 assert.equal((await check()).windows.state,'error');
});
test('only foreground motion samples count, no-music and interrupted audio are distinct',async()=>{
 const {check,target,options,settings}=await fixture();
 target.playback.fps=0;
 assert.equal((await check()).playback.action,'reload');
 target.paused=true;
 const paused=await check();
 assert.equal(paused.playback.state,'info');
 assert.equal(paused.audio.state,'info');
 target.paused=false;target.playback.fps=null;
 assert.equal((await check()).playback.state,'info');
 options.power={audioRunning:false,spectrumAgeMs:5000};
 options.media.now={hasMedia:false};
 assert.match((await check()).audio.detail,/没有音乐/);
 options.media.now={playback:{state:'playing'}};
 assert.equal((await check()).audio.action,'audio');
 options.power={audioRunning:true,spectrumAgeMs:10};
 target.lastSpectrumAt=Date.now()-9000;
 assert.equal((await check()).audio.action,'audio');
 target.lastSpectrumAt=0;
 assert.equal((await check()).audio.state,'info');
 options.media.error=secret;
 assert.equal((await check()).audio.state,'error');
 settings.systemMedia.audio=false;options.sessions=undefined;
 assert.match((await check()).audio.detail,/关闭/);
});
test('existing playback copy survives a missing external original and missing secondary records are counted separately',async()=>{
 const {root,entry,settings,check}=await fixture();
 await mkdir(path.join(root,'media'));
 delete entry.mode;
 Object.assign(entry,{file:'media/play.mp4',sourcePath:path.join(root,secret+'.mp4'),contentHash:'a'.repeat(64)});
 settings.library.push({id:'other',file:'media/missing.png'});
 assert.equal((await check()).media.state,'error');
 await writeFile(path.join(root,entry.file),'playback');
 const result=await check();
 assert.equal(result.library.state,'warning');
 assert.equal(result.media.state,'warning');
 assert.equal(result.media.action,'locate');
 delete entry.contentHash;
 assert.equal((await check()).media.action,undefined);
 await writeFile(entry.sourcePath,'original');
 assert.equal((await check()).media.state,'ok');
 entry.file='media/missing.mp4';
 assert.match((await check()).media.detail,/副本缺失/);
});
test('a host started from the new pointer still reports unfinished integration',async()=>{
 const {root,check,install,options}=await fixture();
 const manifest='a'.repeat(64);
 await install('release-'+manifest.slice(0,16),options.version);
 const candidate=await readFile(path.join(root,'launch-script.txt'),'utf8');
 await mkdir(path.join(root,'updates'));
 const active=path.join(root,'updates','active.json');
 const saved=JSON.stringify({id:uid,version:options.version,createdAt:Date.now()});
 await writeFile(active,saved);
 await writeFile(path.join(root,'install-transaction.json'),JSON.stringify({schemaVersion:1,root,manifest,candidate,phase:'shortcuts',panelUpdateId:uid}));
 assert.match((await check()).update.detail,/安装步骤尚未完成/);
 assert.equal(await readFile(active,'utf8'),saved);
});

test('installed version, broken or aged update and completion receipt are distinguished without changing any record',async()=>{
 const {root,check,install,status}=await fixture();
 status.automaticSurfaces.lastScan={scanned:1,failed:1};
 assert.equal((await check()).surfaces.action,'scan');
 status.automaticSurfaces.lastScan={scanned:1,failed:0};
 assert.equal((await check()).surfaces.state,'ok');
 const updates=path.join(root,'updates'),active=path.join(updates,'active.json');
 await mkdir(path.join(updates,uid),{recursive:true});
 await writeFile(active,'{');
 assert.equal((await check()).update.state,'warning');
 assert.equal(await readFile(active,'utf8'),'{');
 const old=JSON.stringify({id:uid,version:'0.6.0',createdAt:Date.now()-21*60000});
 await writeFile(active,old);
 assert.match((await check()).update.detail,/20 分钟/);
 await writeFile(path.join(updates,uid,'setup-complete'),uid);
 await install('upgrade','0.6.0');
 const pending=await check();
 assert.match(pending.version.detail,/0\.6\.0 待生效/);
 assert.match(pending.update.detail,/已安装/);
 assert.equal(await readFile(active,'utf8'),old);
 await writeFile(path.join(root,'launch-script.txt'),secret);
 assert.equal((await check()).version.state,'warning');
});

test('post-repair checks wait for a new host sample and a new renderer acknowledgment',async()=>{
 const {check,options,status,target}=await fixture();
 options.after=Date.now()-100;
 status.updatedAt=new Date(options.after-200).toISOString();
 target.lastSpectrumAt=options.after-300;
 const old=await check();
 assert.equal(old.windows.state,'info');
 assert.equal(old.playback.state,'info');
 status.updatedAt=new Date().toISOString();
 const fresh=await check();
 assert.equal(fresh.windows.state,'ok');
 assert.equal(fresh.audio.state,'info');
 target.lastSpectrumAt=options.after+10;
 assert.equal((await check()).audio.state,'ok');
});

test('static and disabled backgrounds do not trigger audio restarts or frame-rate alarms',async()=>{
 const {root,settings,entry,target,session,check}=await fixture();
 await mkdir(path.join(root,'media'));
 entry.displayTier='static';entry.staticFile='media/frame.png';
 await writeFile(path.join(root,entry.staticFile),'frame');
 session.activeKey=wallpaperRenderKey(entry,true);
 session.webPlayer=null;delete target.mode;
 target.playback={fps:0,configuredFps:null};
 const still=await check();
 assert.equal(still.windows.state,'ok');
 assert.equal(still.media.state,'ok');
 assert.match(still.playback.detail,/静态/);
 assert.equal(still.audio.state,'info');
 settings.selectedId=null;
 assert.equal((await check()).windows.state,'warning');
 Object.assign(target,{disabled:true,ready:false,paused:true});
 const off=await check();
 assert.equal(off.windows.state,'info');
 assert.equal(off.surfaces.state,'info');
 assert.equal(off.audio.action,undefined);
});
