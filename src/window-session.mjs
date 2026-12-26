// Runs in the application document. A missing accessory never invalidates
// the renderer. Keep the original stylesheet and its reading-mode observers.
function inspectDocument(token,rendererId){
 const state=window.__codexWallpaperBridge;
 const layer=document.getElementById('codex-wallpaper-bridge-layer');
 const content=layer?.shadowRoot?.firstElementChild;
 const renderer=!!state&&!state.error&&(state.disabled||content?.isConnected&&
  (rendererId?content.tagName==='IFRAME'&&state.rendererId===rendererId&&layer.dataset.cwbRendererId===rendererId:
   ['IMG','VIDEO','CANVAS'].includes(content.tagName)));
 const host=window.__cwbPanelHost;
 let panel=false,placed=false,style=true,restored=false;
 const loading=host?.__cwbEntry?.pending;
 if(host?.__cwbToken===token&&host.__cwbPlace&&(loading||host.__cwbRenderConfig&&window.__cwbReply)){
  const wasConnected=host.isConnected;
  try{host.__cwbPlace();}catch{return {renderer,panel:false,style:true};}
  placed=!wasConnected&&host.isConnected;
  panel=host.isConnected&&host===document.getElementById('codex-wallpaper-controls')&&
   !!host.shadowRoot?.getElementById('toggle')&&(loading||!!host.shadowRoot.querySelector('dialog'));
 }
 if(renderer&&!state.disabled){
  let node=document.getElementById('codex-wallpaper-bridge-style');
  const saved=window.__cwbTranscriptPaint?.style;
  if(!node&&saved?.ownerDocument===document&&saved.id==='codex-wallpaper-bridge-style'&&saved.textContent){
   document.head.append(saved);node=saved;restored=true;
  }
  style=!!node?.textContent;
 }
 return {renderer,panel,placed,style,restored};
}

export async function maintainWindow(c,{panel,style}){
 const result=await c.evaluate('('+inspectDocument.toString()+')('+JSON.stringify(c.token)+','+JSON.stringify(c.webPlayer?.id||null)+')');
 if(!result.renderer)return false;
 const repaired=[];
 if(!result.style){await style();repaired.push('style');}
 else if(result.restored)repaired.push('style');
 if(!result.panel){await panel();repaired.push('panel');}
 else if(result.placed)repaired.push('placement');
 if(repaired.length)c.lastRepair={parts:repaired,at:new Date().toISOString()};
 return true;
}
