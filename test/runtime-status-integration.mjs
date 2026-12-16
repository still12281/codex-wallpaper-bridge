// Observe successful runtime-status replacements in an isolated host and a generated scene.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {connectCdp} from '../src/cdp-client.mjs';
import {getDataRoot} from '../src/runtime-paths.mjs';

const engine=process.env.CODEX_WALLPAPER_WEBWALLGL||path.join(getDataRoot(),'engines','webwallgl-3.0.0','webwallgl.global.min.js');
const baseline=process.argv.includes('--baseline');
const root=await mkdtemp(path.join(os.tmpdir(),'cwb-status-scene-'));
const data=path.join(root,'data'),projectRoot=path.join(root,'project'),html=path.join(root,'shell.html');
await mkdir(data);await mkdir(projectRoot);
await writeFile(html,'<!doctype html><body><aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface>Snapshot fixture</main></body>');
await writeFile(path.join(projectRoot,'project.json'),JSON.stringify({type:'scene',title:'Generated scene',file:'scene.json'}));
await writeFile(path.join(projectRoot,'scene.json'),JSON.stringify({camera:{center:'0 0 -1',eye:'0 0 0',up:'0 1 0'},general:{clearcolor:'0.2 0.4 0.6',orthogonalprojection:{width:640,height:360}},objects:[]}));
await writeFile(path.join(data,'settings.json'),JSON.stringify({library:[{id:'scene',name:'Fixture',mode:'webwallgl',projectRoot,limits:{maxWidth:640,fps:24}}],selectedId:'scene',systemMedia:{enabled:false,audio:false}}));
const url=pathToFileURL(html).href,profile=path.join(root,'profile');
let browser,host,connection,errors='';
const writes=[];
async function until(check,timeout=25000){
 const end=Date.now()+timeout;
 while(Date.now()<end){
  const result=await check();
  if(result)return result;
  if(host&&host.exitCode!==null)break;
  await delay(50);
 }
 throw Error('Status fixture timed out: '+errors+JSON.stringify(writes.slice(-6)));
}
let chrome=process.env.CODEX_WALLPAPER_TEST_CHROME;
for(const base of [process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)){
 if(chrome)break;
 const file=path.join(base,'Google/Chrome/Application/chrome.exe');
 try{await access(file);chrome=file}catch{}
}
if(!chrome)throw Error('Isolated Chrome fixture unavailable');
try{
 browser=spawn(chrome,['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--enable-unsafe-swiftshader','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,url],{windowsHide:true,stdio:'ignore'});
 const port=await until(async()=>Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8').catch(()=>'')).split('\n')[0]));
 const endpoint='http://127.0.0.1:'+port;
 const version=await (await fetch(endpoint+'/json/version')).json();
 connection=await connectCdp(version.webSocketDebuggerUrl);
 const main=await until(async()=>(await (await fetch(endpoint+'/json/list')).json()).find(t=>t.url===url));
 const preloader=path.join(root,'observe.mjs');
 // Keep the original page first and stall one CDP reply in the additional window.
 // Capture each successful atomic replacement. Polling the destination can miss short-lived writes.
 await writeFile(preloader,`import fs from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';
 const main=${JSON.stringify(main.id)},original=fetch,rename=fs.rename;
 let cycle=0,slow=false;
 globalThis.fetch=async(...args)=>{
  const response=await original(...args);
  if(String(args[0])!==${JSON.stringify(endpoint+'/json/list')})return response;
  const pages=await response.json();
  cycle++;
  return new Response(JSON.stringify(pages.sort((a,b)=>Number(b.id===main)-Number(a.id===main))));
 };
 globalThis.WebSocket=class extends WebSocket {
  send(message){
   if(!slow&&this.url.includes('/devtools/page/')&&!this.url.endsWith(main)&&message.includes('visibleGeometry')){
    slow=true;process.send({slowAt:Date.now()});
    setTimeout(()=>super.send(message),8500);return;
   }
   return super.send(message);
  }
 };
 fs.rename=async(from,to)=>{
  await rename(from,to);
  if(String(to).endsWith('runtime-status.json')){
   const {phase,updatedAt,targets}=JSON.parse(await fs.readFile(to,'utf8'));
   process.send({cycle,phase,at:Date.parse(updatedAt),targets:targets.map(t=>({main:t.targetId===main,phase:t.phase,ready:t.ready,metric:t.playback?.metric,error:t.error}))});
  }
 };syncBuiltinESMExports();`);
 host=spawn(process.execPath,['--import',pathToFileURL(preloader).href,path.resolve('src/video-cdp-host.mjs'),'--cdp-port',String(port),'--browser-id',version.webSocketDebuggerUrl.split('/').pop(),'--test-url',url],{env:{...process.env,CODEX_WALLPAPER_DATA_DIR:data,CODEX_WALLPAPER_WEBWALLGL:engine},windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});
 let slowAt;
 host.on('message',record=>{if(record.slowAt)slowAt=record.slowAt;else writes.push(record);});
 host.stderr.on('data',chunk=>errors+=chunk);
 const rendered=()=>writes.filter(w=>w.phase==='background-rendered');
 const complete=w=>w.targets.length===1&&w.targets[0].main&&w.targets[0].ready&&w.targets[0].metric==='GPU渲染';
 const first=await until(()=>rendered()[0]);
 assert.ok(first.targets[0].ready&&!first.targets[0].metric,'First ready frame must precede optional work');
 const stable=await until(()=>{
  const rounds=rendered().filter(complete).filter((w,i,all)=>i&&w.at-all[i-1].at>=4500);
  return rounds.length>=3&&rounds.slice(0,3);
 });
 const cycles=stable.map(w=>writes.filter(item=>item.cycle===w.cycle));
 assert.deepEqual(cycles.map(items=>items.map(complete)),Array(3).fill(baseline?[false,true]:[true]));
 if(!baseline){
  await connection.call('Target.createTarget',{url,newWindow:true});
  await until(()=>slowAt);
  const heartbeat=await until(()=>rendered().find(w=>w.at>=slowAt&&w.at<slowAt+8500&&w.targets.some(t=>t.main&&t.ready&&t.metric)));
  const resumed=await until(()=>rendered().find(w=>w.at>=slowAt+8500&&w.targets.length===2&&w.targets.every(t=>t.ready&&t.metric)));
  assert.ok(resumed.at>heartbeat.at);
 }
 const healthy=rendered();
 const maxGapMs=Math.max(...healthy.slice(1).map((w,i)=>w.at-healthy[i].at));
 assert.ok(maxGapMs<12000,'Launcher would reject a stale snapshot');
 await connection.call('Browser.close').catch(()=>{});
 await until(()=>host.exitCode!==null||host.signalCode!==null,15000);
 assert.equal(host.exitCode,0);assert.equal(errors,'');
 const final=JSON.parse(await readFile(path.join(data,'runtime-status.json'),'utf8'));
 assert.equal(final.phase,'stopped');assert.deepEqual(final.targets,[]);
 console.log(JSON.stringify({kind:'isolated-generated-webgl',baseline,root,stableWrites:cycles.map(items=>items.length),maxGapMs,slowAt,writes,final:final.phase},null,2));
}finally{
 connection?.close();
 if(host?.exitCode===null)host.kill();
 if(browser?.exitCode===null)browser.kill();
}
