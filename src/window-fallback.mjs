import {fallbackCandidates,selectionStopped} from './selection-coordinator.mjs';
import {wallpaperRenderKey} from './library-model.mjs';

// A working primary renderer is evidence that this error is window-local.
// A shared capture failure and an unhealthy primary keep the common policy.
export async function canIsolate({secondary,primary,selectedId,key}){
 if(!secondary||!primary?.installed||primary.ws.readyState!==1||primary.activeKey!==key||
    primary.localFallback||primary.webPlayer?.entryId!==selectedId)return false;
 return primary.evaluate('(()=>{const s=window.__codexWallpaperBridge;return !!s?.ready&&!s.error&&s.rendererId==='+
  JSON.stringify(primary.webPlayer.id)+'&&!!document.getElementById("codex-wallpaper-bridge-layer")?.shadowRoot?.querySelector("iframe")?.isConnected})()').catch(()=>false);
}

export async function showWindowFallback(c,settings,reason,present,isCurrent){
 // Limit decode attempts for this window. Damaged libraries can have
 // thousands of unavailable entries. The last option is the native shell.
 const candidates=fallbackCandidates(settings).slice(0,3);
 // No global save, palette sampling or change to the remembered media.
 for(const entry of [...candidates,null]){
  if(!isCurrent())return false;
  try{
   await present(entry);
  }catch(error){
   if(!entry||selectionStopped(error)||!isCurrent())throw error;
   continue;
  }
  c.localFallback={
   selectedId:settings.selectedId,displayedId:entry?.id??null,
   name:entry?.name||'原生背景',reason:String(reason).slice(0,240),
   key:wallpaperRenderKey(entry,null),retryAt:Date.now()+15000
  };
  return true;
 }
}

export function fallbackExpired(local,settings){
 if(!local)return false;
 if(local.selectedId!==settings.selectedId)return true;
 if(!local.displayedId)return false;
 const entry=fallbackCandidates(settings).find(e=>e.id===local.displayedId);
 return !entry||wallpaperRenderKey(entry,null)!==local.key;
}

export function fallbackStatus(c){
 const local=c.localFallback;
 if(!local)return null;
 const {selectedId,displayedId,name,reason,retryAt}=local;
 return {selectedId,displayedId,name,reason,retryAt};
}

export async function syncFallback(c){
 const value=JSON.stringify(fallbackStatus(c));
 if(c.fallbackNotice===value&&c.noticeToken===c.token)return;
 const ok=await c.evaluate('(()=>{const host=window.__cwbPanelHost;if(!host?.__cwbWindowFallback)return false;host.__cwbWindowFallback('+value+');return true})()');
 if(ok){c.fallbackNotice=value;c.noticeToken=c.token;}
}
