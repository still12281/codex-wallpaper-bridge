import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {adjustPlayback} from '../src/adaptive-playback.mjs';
import {playbackMetrics} from '../src/playback-metrics.mjs';
import {installMediaActivity} from '../src/media-power.mjs';

function fixture(){
 const calls=[],entry={id:'gpu',mode:'webwallgl',limits:{fps:60}};
 const media={audioFps:60,now:{hasMedia:true,playback:{state:'playing'}}};
 const sample={ready:true,mode:'webwallgl',configuredFps:60,focused:true,stats:{running:true,fps:30}};
 const page={webPlayer:{entryId:entry.id,setFps:async fps=>{calls.push(fps);sample.configuredFps=fps;}},mediaActivity:{audio:true}};
 let now=1000;
 const tick=(fps=30,enabled=true,dt=5000)=>{
  sample.stats.fps=fps;now+=dt;
  return adjustPlayback(page,entry,sample,{enabled,now,media});
 };
 return {tick,entry,media,sample,page,calls};
}
test('isolated slow frames and bursts do not lower the goal, sustained load and recovery have separate thresholds',async()=>{
 const {tick,entry,calls,sample,page}=fixture();
 await tick();await tick(59);await tick();await tick(20,true,250);await tick(20,true,250);
 assert.deepEqual(calls,[]);
 await tick();page.mediaActivity.scrolling=true;
 const adaptive=await tick();
 assert.deepEqual(adaptive,{goal:60,limit:45,audioLimit:30,scrolling:true});
 assert.equal(entry.limits.fps,60);
 const result=playbackMetrics(entry,{...sample,adaptive});
 assert.match(result.text,/原目标 60 FPS.*临时上限 45 FPS.*滚动中.*频谱推送上限 30 Hz/);
 assert.equal(result.data.configuredFps,45);
 await tick(44);await tick(39);await tick(45);await tick(45);
 assert.deepEqual(calls,[45]);
 await tick(45);await tick();await tick();await tick();
 assert.deepEqual(calls,[45,60]);
 assert.equal(page.adaptive.audioLimit,0);
});
test('paused, static, missing, reduced motion, occluded and silent samples restore the target without writing preferences',async()=>{
 for(const change of [x=>x.sample.paused=true,x=>x.sample.hidden=true,x=>x.sample.focused=false,
  x=>x.page.mediaActivity.reduced=true,x=>x.sample.stats.occluded=true,x=>x.sample.stats.idle=true,
  x=>x.media.now.hasMedia=false,x=>x.media.now.playback.state='paused',x=>x.sample.stats.running=false]){
  const x=fixture();await x.tick();await x.tick();await x.tick();change(x);
  for(let i=0;i<5;i++)await x.tick();
  assert.deepEqual(x.calls,[45,60]);assert.equal(x.page.adaptive,null);
 }
 const x=fixture();
 for(const fps of [0,null,NaN,undefined,0])await x.tick(fps??0);
 x.entry.displayTier='static';
 await x.tick();await x.tick();await x.tick();
 assert.deepEqual(x.calls,[]);
});
test('disable, user edits and renderer replacement never revive the last temporary target',async()=>{
 const x=fixture();await x.tick();await x.tick();await x.tick();await x.tick(30,false);
 assert.deepEqual(x.calls,[45,60]);
 await x.tick();await x.tick();await x.tick();
 x.sample.configuredFps=x.entry.limits.fps=24;
 assert.equal((await x.tick(24)).limit,24);
 assert.deepEqual(x.calls,[45,60,45]);
 x.entry.id='next';await x.tick();assert.equal(x.page.adaptive,null);
 await x.tick(24,false);assert.deepEqual(x.calls,[45,60,45]);
});
test('only a rapid transcript scroll reduces decoration, with no listener left after opt-out',()=>{
 const listeners=new Map(),changes=[],host={__cwbAdaptive:false};
 let at=0,finish;
 const port={scrollTop:0,matches:()=>true};
 const shared={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
 const window={__codexWallpaperBridge:{mode:'webwallgl',ready:true},__cwbFx:{setScrolling:on=>changes.push(on)},__cwbMediaActivitySend:()=>{}};
 const document={...shared,hidden:false,getElementById:()=>host,hasFocus:()=>true};
 runInNewContext('('+installMediaActivity.toString()+')("token")',{...shared,window,document,matchMedia:()=>({...shared,matches:false}),performance:{now:()=>at},setTimeout:f=>{finish=f;},clearTimeout:()=>{}});
 const api=window.__cwbMediaActivity;
 assert(!listeners.has('scroll'));host.__cwbAdaptive=true;api.report();
 const move=pixels=>{at+=16;port.scrollTop+=pixels;listeners.get('scroll')({target:port});};
 move(1);move(2);move(40);move(40);assert.deepEqual(changes,[true]);
 finish();assert.deepEqual(changes,[true,false]);
 move(30);move(30);host.__cwbAdaptive=false;api.report();
 assert(!listeners.has('scroll'));assert.deepEqual(changes,[true,false,true,false]);api.dispose();
});
