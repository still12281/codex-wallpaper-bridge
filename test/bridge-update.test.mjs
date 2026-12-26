import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,mkdir,rename} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createBridgeUpdater,newerVersion,releaseUpdate} from '../src/bridge-update.mjs';
const base='https://github.com/still12281/codex-wallpaper-bridge',name='CodexWallpaperBridge-0.3.0-Setup.exe',bytes=Buffer.from('fixture installer, never executed'),digest=createHash('sha256').update(bytes).digest('hex');
const release=()=>({tag_name:'v0.3.0',draft:false,prerelease:false,assets:[{name,size:bytes.length,digest:'sha256:'+digest,browser_download_url:base+'/releases/download/v0.3.0/'+name},{name:name+'.sha256',browser_download_url:base+'/releases/download/v0.3.0/'+name+'.sha256'}]});
const wait=async predicate=>{for(let i=0;i<100;i++){const value=await predicate();if(value)return value;await new Promise(r=>setTimeout(r,10));}assert.fail('Update did not settle');};
test('stable version comparison handles numeric components and rejects unsupported tags',()=>{
 for(const [a,b,expected] of [['0.3.0','0.2.2',true],['0.2.10','0.2.9',true],['0.2.2','0.2.2',false],['0.1.9','0.2.2',false],['0.3.0-rc.1','0.2.2',false],['01.3.0','0.2.2',false]])assert.equal(newerVersion(a,b),expected);
});
test('release metadata binds stable version, exact repository, name, size and checksum',()=>{
 assert.equal(releaseUpdate(release(),'0.2.2').available,true);
 for(const mutate of [r=>r.prerelease=true,r=>r.assets.pop(),r=>r.assets[0].size=200*1024*1024,r=>r.assets[0].browser_download_url='https://example.com/run.exe',r=>r.tag_name='v0.3.0/evil']){const r=release();mutate(r);assert.throws(()=>releaseUpdate(r,'0.2.2'));}
});
async function fixture({root,badHash=false,truncate=false,redirect=false,failLaunch=false}={}){
 root??=await mkdtemp(path.join(os.tmpdir(),'cwb-update-'));let requests=0,downloads=0,launches=0,requestFile;
 const updater=createBridgeUpdater({root,currentVersion:'0.2.2',request:async url=>{
  requests++;if(redirect)return new Response(null,{status:302,headers:{location:'https://example.com/installer'}});
  if(url.endsWith('/latest'))return Response.json(release());
  if(url.endsWith('.sha256'))return new Response((badHash?'0'.repeat(64):digest)+'  '+name+'\n');
  downloads++;
  return new Response(truncate?bytes.subarray(0,4):bytes);
 },launch:async file=>{launches++;requestFile=file;if(failLaunch)throw Error('launch failed');}});
 return {root,updater,get requests(){return requests;},get downloads(){return downloads;},get launches(){return launches;},get requestFile(){return requestFile;}};
}
test('checks cache, deduplicate and report network failures without claiming up to date',async()=>{
 const f=await fixture();await Promise.all([f.updater.check(),f.updater.check()]);assert.equal(f.requests,1);await f.updater.check();assert.equal(f.requests,1);await f.updater.check(true);assert.equal(f.requests,2);
 const u=createBridgeUpdater({root:f.root,currentVersion:'0.2.2',request:async()=>new Response('',{status:403})});assert.match((await u.check()).message,/403/);assert.equal((await u.status()).phase,'error');
 const redirected=await fixture({redirect:true});assert.equal((await redirected.updater.check()).phase,'error');assert.equal(redirected.requests,1);
});
test('verified download launches once, pins data directory and reads terminal installer status',async()=>{
 const f=await fixture();await Promise.all([f.updater.start(),f.updater.start()]);await wait(()=>f.launches);assert.equal(f.launches,1);
 const request=JSON.parse(await readFile(f.requestFile,'utf8'));assert.equal(request.dataDirectory,f.root);assert.equal(request.sha256,digest);assert.deepEqual(await readFile(request.installer),bytes);
 const restored=createBridgeUpdater({root:f.root,currentVersion:'0.2.2',request:async()=>{assert.fail('An active update must not download twice');}});
 assert.equal((await restored.status()).phase,'installing');assert.equal((await restored.start()).phase,'installing');
 await writeFile(request.statusFile,JSON.stringify({id:'foreign',phase:'installed'}));assert.equal((await f.updater.status()).phase,'installing');
 await writeFile(request.statusFile,JSON.stringify({id:request.id,phase:'installed',message:'Restart normally'}));assert.equal((await f.updater.status()).phase,'installed');await f.updater.start();assert.equal(f.launches,1);
 assert.equal((await restored.status()).phase,'installed');
 const upgraded=createBridgeUpdater({root:f.root,currentVersion:'0.3.0'});await upgraded.status();await assert.rejects(readFile(path.join(f.root,'updates','active.json')),e=>e.code==='ENOENT');
});
test('starting an update returns before metadata networking and holds duplicate clicks',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'cwb-update-'));let releaseNetwork;
 const gate=new Promise(r=>releaseNetwork=r);let calls=0;
 const u=createBridgeUpdater({root,currentVersion:'0.2.2',request:async()=>{calls++;await gate;return Response.json({...release(),tag_name:'v0.2.2',assets:release().assets.map(a=>({...a,name:a.name.replace('0.3.0','0.2.2'),browser_download_url:a.browser_download_url.replaceAll('0.3.0','0.2.2')}))});}});
 assert.equal((await u.start()).phase,'checking');assert.equal((await u.start()).phase,'checking');assert.equal(calls,1);releaseNetwork();await wait(async()=>(await u.status()).phase==='idle');
});
test('an install retry reuses verified bytes and redownloads when all copies are damaged',async()=>{
 const f=await fixture({failLaunch:true}),files=[];
 for(let attempt=1;attempt<=3;attempt++){
  await f.updater.start();
  await wait(async()=>f.launches===attempt&&(await f.updater.status()).phase==='error');
  const request=JSON.parse(await readFile(f.requestFile,'utf8'));
  assert(!files.includes(request.installer));
  assert.deepEqual(await readFile(request.installer),bytes);
  files.push(request.installer);
  assert.equal(f.downloads,attempt<3?1:2);
  if(attempt===2)for(const file of files)await writeFile(file,Buffer.alloc(bytes.length));
 }
});
test('long running installation keeps its real phase and later process loss permits retry',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const request=JSON.parse(await readFile(f.requestFile,'utf8'));
 let clock=Date.now()+21*60*1000;
 const restored=createBridgeUpdater({root:f.root,currentVersion:'0.2.2',now:()=>clock});
 await writeFile(path.join(path.dirname(request.statusFile),'runner.json'),JSON.stringify({id:request.id,pid:process.pid}));
 assert.equal((await restored.status()).phase,'installing');assert.match((await restored.status()).message,/20 分钟/);
 await writeFile(path.join(path.dirname(request.statusFile),'runner.json'),JSON.stringify({id:request.id,pid:2147483647}));
 assert.equal((await restored.status()).phase,'error');await assert.rejects(readFile(path.join(f.root,'updates','active.json')),e=>e.code==='ENOENT');
});
test('an abandoned installer reports its own failed component and backend log',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const request=JSON.parse(await readFile(f.requestFile,'utf8'));
 const active=path.join(f.root,'updates','active.json'),operation=JSON.parse(await readFile(active,'utf8'));
 const directory=path.dirname(request.statusFile);
 await writeFile(active,JSON.stringify({...operation,runner:'inno'}));
 await writeFile(path.join(directory,'setup-failure-component'),'capture');
 await writeFile(path.join(directory,'setup-backend.log'),'Fixture error');
 await writeFile(path.join(directory,'runner.json'),JSON.stringify({id:request.id,pid:2147483647}));
 const u=createBridgeUpdater({root:f.root,currentVersion:'0.2.2'});
 assert.match((await u.status()).message,/Wallpaper Engine 原版采集准备失败.+setup-backend\.log/);
});
test('corrupt or truncated downloads and failed process launch never become installed',async()=>{
 for(const options of [{badHash:true},{truncate:true},{failLaunch:true}]){
  const f=await fixture(options);await f.updater.start();const settled=await wait(async()=>{const s=await f.updater.status();return s.phase==='error'&&s;});assert.equal(f.launches,options.failLaunch?1:0,JSON.stringify(settled));
  const folders=await readdir(path.join(f.root,'updates'));assert.equal(folders.length,1);assert(!(await readdir(path.join(f.root,'updates',folders[0]))).some(n=>n.endsWith('.part')));
 }
});

test('an Inno receipt survives host restart and is bound to its operation',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const request=JSON.parse(await readFile(f.requestFile,'utf8'));
 const active=path.join(f.root,'updates','active.json');
 const saved=JSON.parse(await readFile(active,'utf8'));
 await writeFile(active,JSON.stringify({...saved,runner:'inno'}));
 const restarted=createBridgeUpdater({root:f.root,currentVersion:'0.2.2'});
 const receipt=path.join(path.dirname(request.statusFile),'setup-complete');
 await writeFile(receipt,'wrong-operation');
 assert.equal((await restarted.status()).phase,'installing');
 await writeFile(request.statusFile,JSON.stringify({id:request.id,phase:'error',message:'stale error'}));
 await writeFile(path.join(path.dirname(request.statusFile),'runner.json'),JSON.stringify({id:request.id,pid:process.pid}));
 assert.equal((await restarted.status()).phase,'installing');
 await writeFile(receipt,request.id);
 assert.equal((await restarted.status()).phase,'installed');
});

test('interrupted activation blocks duplicate installs and recovers only a matching integrated release',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const request=JSON.parse(await readFile(f.requestFile)),{id}=request;
 const active=path.join(f.root,'updates','active.json');
 await writeFile(active,JSON.stringify({...JSON.parse(await readFile(active)),runner:'inno'}));
 await writeFile(request.statusFile,JSON.stringify({id,phase:'error',message:'runner exited'}));
 const hash=data=>createHash('sha256').update(data).digest('hex');
 const metadata=JSON.stringify({version:'0.3.0'}),manifest=JSON.stringify({files:[{path:'package.json',sha256:hash(metadata)},{path:'windows/Start-CodexWallpaper.ps1',sha256:hash('fixture')}]});
 const source=path.join(f.root,'versions','release-'+hash(manifest).slice(0,16));
 await mkdir(source,{recursive:true});
 await writeFile(path.join(source,'release-manifest.json'),manifest);
 await writeFile(path.join(source,'package.json'),metadata);
 const candidate=path.join(source,'windows','Start-CodexWallpaper.ps1');
 await mkdir(path.dirname(candidate));await writeFile(candidate,'fixture');
 const plan={root:f.root,schemaVersion:1,panelUpdateId:id,candidate,manifest:hash(manifest)};
 const stage=phase=>writeFile(path.join(f.root,'install-transaction.json'),JSON.stringify({...plan,phase}));
 await writeFile(path.join(f.root,'launch-script.txt'),candidate);
 await writeFile(path.join(f.root,'install-status.json'),JSON.stringify({source,installed:true}));
 await stage('checking');
 let calls=0;
 const resumed=createBridgeUpdater({root:f.root,currentVersion:'0.2.2',request:async()=>{calls++;throw Error()}});
 assert.match((await resumed.start()).message,/安装步骤尚未完成/);
 const activated=createBridgeUpdater({root:f.root,currentVersion:'0.3.0',request:async()=>{calls++;throw Error()}});
 assert.match((await activated.start()).message,/安装步骤尚未完成/);
 assert.equal(JSON.parse(await readFile(active)).id,id);
 assert.equal(calls,0);
 await stage('integrated');
 await writeFile(path.join(source,'package.json'),'{}');
 assert.notEqual((await resumed.status()).phase,'installed');
 await writeFile(path.join(source,'package.json'),metadata);
 assert.equal((await resumed.start()).phase,'installed');assert.equal(calls,0);
 await activated.status();
 await assert.rejects(readFile(active),{code:'ENOENT'});
});
test('empty, truncated and invalid pointers are preserved once, then retry performs normal verification',async()=>{
 for(const damaged of ['', '{"id":', '{}','null']){
  const f=await fixture(),folder=path.join(f.root,'updates'),active=path.join(folder,'active.json');
  await mkdir(folder);await writeFile(active,damaged);
  const state=await f.updater.check(true);
  assert.equal(state.phase,'error');assert.match(state.message,/已保存到 updates\/active\.corrupt-/);assert.equal(f.requests,0);
  const [backup]=await readdir(folder);
  assert.equal(await readFile(path.join(folder,backup),'utf8'),damaged);
  const other=await fixture({root:f.root});
  await Promise.all([f.updater.start(),f.updater.start(),other.updater.start()]);
  await wait(async()=>(await f.updater.status()).phase==='installing'&&(await other.updater.status()).phase==='installing'&&f.launches+other.launches);
  assert.equal(f.launches+other.launches,1);assert.equal(f.downloads+other.downloads,1);
  assert.equal((await readdir(folder)).filter(n=>n.startsWith('active.corrupt-')).length,1);
  assert.equal(JSON.parse(await readFile(f.requestFile||other.requestFile,'utf8')).sha256,digest);
 }
});
test('a transient partial write settles without quarantine and a busy lock is never taken over',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const folder=path.join(f.root,'updates'),active=path.join(folder,'active.json'),saved=await readFile(active,'utf8');
 const other=await fixture({root:f.root});
 await writeFile(active,'{');
 const reading=other.updater.start();
 await new Promise(resolve=>setTimeout(resolve,20));
 await writeFile(active,saved);
 assert.equal((await reading).phase,'installing');assert.equal(other.requests,0);
 assert(!(await readdir(folder)).some(n=>n.startsWith('active.corrupt-')));
 const g=await fixture(),lock=path.join(g.root,'updates','active.lock');
 await mkdir(lock,{recursive:true});
 const owner=path.join(lock,process.pid+'-'+JSON.parse(saved).id);
 await writeFile(owner,'');
 await g.updater.start();
 await wait(async()=>/占用/.test((await g.updater.status()).message));
 assert.equal(g.downloads,0);assert.equal(await readFile(owner,'utf8'),'');
 await rename(owner,path.join(lock,'2147483647-'+JSON.parse(saved).id));
 await g.updater.start();await wait(()=>g.launches);assert.equal(g.launches,1);
});
test('damaged pointers block active and unknown installers and honor only a matching completion receipt',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const request=JSON.parse(await readFile(f.requestFile,'utf8')),folder=path.dirname(f.requestFile);
 const active=path.join(f.root,'updates','active.json'),runner=path.join(folder,'runner.json'),receipt=path.join(folder,'setup-complete');
 const other=await fixture({root:f.root});
 await writeFile(active,'{');
 for(const marker of [null,{id:request.id,pid:process.pid},{id:'foreign',pid:2147483647}]){
  if(marker)await writeFile(runner,JSON.stringify(marker));
  assert.match((await other.updater.start()).message,/阻止重复安装/);
  assert.equal(await readFile(active,'utf8'),'{');
 }
 await writeFile(runner,JSON.stringify({id:request.id,pid:2147483647}));
 await writeFile(receipt,'foreign');
 assert.match((await other.updater.check(true)).message,/阻止重复安装/);
 await writeFile(receipt,request.id);
 assert.equal((await other.updater.start()).phase,'installed');assert.equal(other.requests,0);
});
test('an obsolete download status cannot release a live installer after the owner exits',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const {id,statusFile}=JSON.parse(await readFile(f.requestFile,'utf8'));
 const active=path.join(f.root,'updates','active.json'),op=JSON.parse(await readFile(active,'utf8'));
 await writeFile(active,JSON.stringify({...op,runner:'inno',ownerPid:2147483647}));
 await writeFile(statusFile,JSON.stringify({id,phase:'downloading'}));
 await writeFile(path.join(path.dirname(statusFile),'runner.json'),JSON.stringify({id,pid:process.pid}));
 const other=await fixture({root:f.root});
 assert.equal((await other.updater.start()).phase,'installing');
 assert.equal(other.requests,0);
 assert.equal(JSON.parse(await readFile(active,'utf8')).id,id);
 await writeFile(path.join(path.dirname(statusFile),'setup-complete'),id);
 assert.equal((await other.updater.status()).phase,'installed');
});

test('elapsed time and a dead host do not prove a detached installer without a PID has exited',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const active=path.join(f.root,'updates','active.json'),op=JSON.parse(await readFile(active,'utf8'));
 await writeFile(active,JSON.stringify({...op,runner:'inno',ownerPid:2147483647,createdAt:0}));
 const other=await fixture({root:f.root});
 assert.match((await other.updater.start()).message,/无法确认安装器/);assert.equal(other.requests,0);
 assert.equal(JSON.parse(await readFile(active,'utf8')).id,op.id);
});
test('a dead matching runner allows recovery and a verified retry after pointer damage',async()=>{
 const f=await fixture();await f.updater.start();await wait(()=>f.launches);
 const {id}=JSON.parse(await readFile(f.requestFile,'utf8'));
 await writeFile(path.join(path.dirname(f.requestFile),'runner.json'),JSON.stringify({id,pid:2147483647}));
 await writeFile(path.join(f.root,'updates','active.json'),'{');
 const retry=await fixture({root:f.root});
 assert.match((await retry.updater.status()).message,/已保存到/);
 await retry.updater.start();await wait(()=>retry.launches);
 assert.equal(retry.downloads,0);
 const request=JSON.parse(await readFile(retry.requestFile,'utf8'));
 assert.notEqual(request.id,id);assert.equal(request.sha256,digest);
});
