// Sent only to the verified main document. Report readiness, never field
// values, chat contents or raw event data. All elapsed times use the host clock.
export function watchStartup(token){
 window.__cwbStartupMetrics?.dispose();
 const sent=new Set();
 let observer,deadline,frame,disposed=false;
 const report=phase=>{
  if(disposed||sent.has(phase))return;
  sent.add(phase);
  window.__codexWallpaperSend(JSON.stringify({token,action:'startup-observation',phase}));
 };
 const visible=node=>{
  if(!node?.isConnected||!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
  const r=node.getBoundingClientRect();
  return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;
 };
 const inspect=()=>{
  frame=0;
  if(disposed||document.hidden)return;
  if(!sent.has('interactive')){
   // Inactive tabs may leave a hidden composer ahead of the active one.
   for(const editor of document.querySelectorAll('[data-composer-surface-variant] [contenteditable="true"][role="textbox"]')){
    if(!editor.isContentEditable||editor.closest('[inert],[aria-disabled="true"]')||!visible(editor))continue;
    const r=editor.getBoundingClientRect();
    if(editor.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))){
     report('interactive');observer.disconnect();break;
    }
   }
  }
  if(!sent.has('panel')){
   const host=window.__cwbPanelHost,s=host?.shadowRoot;
   const button=s?.getElementById('toggle'),dialog=s?.querySelector('dialog');
   if(host?.__cwbToken===token&&host.__cwbRenderConfig&&window.__cwbReply&&dialog&&button?.onclick&&!button.disabled&&
      (dialog.open&&visible(dialog)||visible(button)))report('panel');
  }
 };
 const schedule=()=>{if(!disposed&&!frame&&!document.hidden)frame=requestAnimationFrame(inspect);};
 const dispose=()=>{
  disposed=true;observer.disconnect();clearTimeout(deadline);cancelAnimationFrame(frame);
  document.removeEventListener('visibilitychange',schedule);window.removeEventListener('focus',schedule);
  if(window.__cwbStartupMetrics===api)delete window.__cwbStartupMetrics;
 };
 const api=window.__cwbStartupMetrics={schedule,dispose,still:()=>report('still')};
 observer=new MutationObserver(schedule);
 observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['contenteditable','inert','aria-disabled','hidden']});
 document.addEventListener('visibilitychange',schedule);window.addEventListener('focus',schedule);
 deadline=setTimeout(dispose,60000);
 schedule();
}

export function createExperience(targetId){
 return {targetId,interactiveMs:null,stillVisibleMs:null,dynamicFrameMs:null,panelUsableMs:null};
}

export function recordExperience(experience,phase,elapsed){
 const field={interactive:'interactiveMs',still:'stillVisibleMs',panel:'panelUsableMs',dynamic:'dynamicFrameMs'}[phase];
 if(typeof field!=='string'||experience[field]!==null)return false;
 experience[field]=elapsed;
 return true;
}
