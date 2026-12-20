// One state per live renderer, driven by the host's existing observations.
// Never put the temporary limits into the library, presets or render key.
export async function adjustPlayback(page,entry,sample,{enabled,media,now=Date.now()}={}){
 const player=page.webPlayer,goal=entry?.limits?.fps;
 const eligible=player?.entryId===entry?.id&&player&&entry.mode==='webwallgl'&&entry.displayTier!=='static';
 let state=page.adaptive;
 if(state&&(state.player!==player||!eligible))page.adaptive=state=null;
 if(!enabled&&!state)return;
 if(!eligible)return;
 const activity=page.mediaActivity,stats=sample?.stats;
 // A manual change wins immediately, including during a recovery interval.
 if(state&&state.goal!==goal)page.adaptive=state=null;
 const audible=media?.now?.playback?.state==='playing'&&media?.now?.hasMedia!==false;
 const needsMusic=activity?.audio!==false&&media?.audioFps>0;
 const valid=enabled&&Number.isFinite(goal)&&goal>12&&sample?.ready&&sample.focused&&!sample.hidden&&!sample.paused&&
  !activity?.reduced&&stats?.running&&!stats.idle&&!stats.occluded&&!stats.throttled&&
  Number.isFinite(stats.fps)&&stats.fps>0&&(!needsMusic||audible);
 if(!valid){
  if(state?.limit)await player.setFps(state.goal);
  page.adaptive=null;
  return;
 }
 if(!state)page.adaptive=state={player,goal,limit:0,slow:0,healthy:0,until:0,last:0};
 const limit=state.limit||goal;
 // Do not interpret a stale frame after a hot edit as another slow sample.
 if(sample.configuredFps!==limit||now-state.last>12000||now<state.last){
  state.slow=state.healthy=0;state.last=0;
 }
 if(sample.configuredFps===limit&&(!state.last||now-state.last>=3500)){
  state.last=now;
  state.slow=stats.fps<goal*.76&&now>=state.until?state.slow+1:0;
  state.healthy=stats.fps>=limit*.94?state.healthy+1:0;
  if(!state.limit&&state.slow>=3){
   const next=Math.max(12,Math.floor(goal*.75));
   await player.setFps(next);
   state.limit=next;state.healthy=state.slow=0;
  }else if(state.limit&&state.healthy>=3){
   await player.setFps(goal);
   state.limit=state.slow=state.healthy=0;state.until=now+30000;
  }
 }
 // Reduce delivery only. The shared system capture process and other windows
 // keep their own rates, and music controls remain responsive.
 state.audioLimit=state.limit&&needsMusic&&audible&&media.audioFps>20?Math.min(30,Math.floor(media.audioFps*.65)):0;
 return {goal,limit:state.limit||goal,audioLimit:state.audioLimit,scrolling:!!activity?.scrolling};
}
