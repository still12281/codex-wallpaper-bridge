// The native menu and scan shortcut exist before the large dialog bundle.
// Hydrate the same shadow root so a pending pointer or keyboard action survives.
export function installPanelEntry(token,defer=false){
 const previous=window.__cwbPanelHost||document.getElementById('codex-wallpaper-controls');
 previous?.__cwbDispose?.();previous?.remove();
 const host=document.createElement('div');host.id='codex-wallpaper-controls';host.style.cssText='position:static;display:inline-flex;align-items:center;flex:0 0 auto;margin-inline-end:8px;app-region:no-drag;-webkit-app-region:no-drag';
 host.__cwbToken=token;let scanShortcut=null,scanToastTimer=null,idle=null,wait=null;
 window.__cwbPanelHost=host;
 const s=host.attachShadow({mode:'open'});
 const menuButtonStyle=selector=>`
 ${selector}{box-sizing:border-box;display:block;min-height:0;padding:4px 10px;border:1px solid transparent;border-radius:var(--radius-md,8px);background:transparent;box-shadow:none;color:var(--color-text-tertiary,var(--cwb-muted,CanvasText));font:400 var(--text-base,14px)/1 var(--font-sans,system-ui);white-space:nowrap}
 ${selector}:is(:hover,:focus-visible){outline:none;background:color-mix(in srgb,var(--color-text,CanvasText) 5%,transparent);color:var(--color-codex-description,var(--cwb-muted,CanvasText))}`;
 // Share the native menu row's layout instead of covering workspace tabs.
 const anchorSelector='[class*="ApplicationMenuTopBar"] > [role="menubar"]';
 const findMenu=()=>{const native=document.getElementById('application-menu-trigger-file-menu')?.closest('[role="menubar"]');if(native)return native;const matches=document.querySelectorAll(anchorSelector);return matches.length===1?matches[0]:null;};
 let menuAnchor=null,placementQueued=false,disposed=false;
 const place=()=>{if(disposed)return;const candidate=findMenu(),rect=candidate?.getBoundingClientRect();const menu=rect?.width>0&&rect.height>0?candidate:null;menuAnchor=menu;if(menu){host.style.cssText='position:static;display:inline-flex;align-items:center;flex:0 0 auto;margin-inline-end:8px;app-region:no-drag;-webkit-app-region:no-drag';if(host.parentElement!==menu.parentElement||host.previousElementSibling!==menu)menu.after(host);}else{host.style.cssText='position:fixed;display:inline-flex;align-items:center;top:4px;right:clamp(8px,11vw,144px);z-index:2147483000;app-region:no-drag;-webkit-app-region:no-drag';if(host.parentElement!==document.body)document.body.append(host);}host.dataset.cwbPlacement=menu?'menu':'fallback';};
 const queuePlace=()=>{if(placementQueued||disposed)return;placementQueued=true;requestAnimationFrame(()=>{placementQueued=false;place();placeScan();});};
 // Hint popovers and manual wrappers for anchored previews leave the scan
 // control in the menu. Explicit dialogs and native menus still take priority.
 const overlaySelector=':is(dialog,[role="dialog"],[role="alertdialog"],[role="menu"],[popover]):not([popover="hint"],[popover="manual"]:has(> [data-anchor-positioning]):not([aria-modal="true"],[data-state="open"]))';
 const relevant='[class*="ApplicationMenuTopBar"],[role="menubar"],#application-menu-trigger-file-menu,'+overlaySelector;
 const observer=new MutationObserver(changes=>{if(!host.isConnected||(menuAnchor&&!menuAnchor.isConnected)||changes.some(c=>c.type==='attributes'?c.target!==scanEntry&&c.target.matches(overlaySelector):[...c.addedNodes,...c.removedNodes].some(n=>n.nodeType===1&&n!==scanEntry&&(n.matches(relevant)||n.querySelector(relevant)))))queuePlace();});
 const watchToggle=event=>{if(event.target!==scanEntry&&event.target!==scanToast&&event.target.matches?.(overlaySelector))queuePlace();};
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','data-state']});
 document.addEventListener('toggle',watchToggle,true);s.addEventListener('toggle',watchToggle,true);window.addEventListener('resize',queuePlace);
 host.__cwbPlace=()=>{place();placeScan();};host.__cwbDispose=()=>{disposed=true;observer.disconnect();document.removeEventListener('toggle',watchToggle,true);s.removeEventListener('toggle',watchToggle,true);window.removeEventListener('resize',queuePlace);if(scanShortcut)window.removeEventListener('keydown',scanShortcut,true);clearTimeout(scanToastTimer);clearTimeout(wait);if(idle!==null)cancelIdleCallback(idle);host.__cwbDisposePanel?.();scanEntry.remove();};
 host.__cwbEntryState=()=>{const button=s.getElementById('toggle'),r=button?.getBoundingClientRect(),style=getComputedStyle(host);return {visible:!!(host.isConnected&&r?.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight&&style.display!=='none'&&style.visibility!=='hidden'),placement:host.dataset.cwbPlacement};};place();
 const scanEntry=document.createElement('span');scanEntry.id='cwb-quick-scan';
 const scanRoot=scanEntry.attachShadow({mode:'open'});
 scanRoot.innerHTML=`<style>
 :host{display:inline-flex;pointer-events:auto;flex:none;app-region:no-drag;-webkit-app-region:no-drag}
 :host([popover]){position:fixed;inset:44px 12px auto auto;margin:0;padding:4px;border:0;border-radius:var(--radius-lg,12px);background:var(--cwb-raised-background,Canvas);backdrop-filter:var(--cwb-raised-filter);box-shadow:0 3px 14px #0002}
 :host([popover]:not(:popover-open)){display:none}
 :host([data-placement="settings"]){position:absolute;inset:16px 48px auto auto;z-index:1}
 button{min-height:24px;padding:4px 8px;border:0;border-radius:var(--radius-md,8px);background:transparent;color:var(--cwb-ink,var(--color-text,CanvasText));font:400 var(--text-base,14px)/1 var(--font-sans,system-ui);white-space:nowrap;cursor:pointer}
 button:hover{background:var(--color-background-secondary-ghost-hover,color-mix(in srgb,currentColor 6%,transparent))}button:focus-visible{outline:2px solid var(--color-ring,Highlight);outline-offset:-2px}button[aria-disabled=true]{cursor:progress}
 button svg,button span{pointer-events:none}
 .cwb-scan-ico{display:none;flex:none}
 :host([data-placement="panel"]) button{display:inline-flex;align-items:center;gap:5px;min-height:28px;height:28px;padding:0 9px;border-radius:7px;font-size:12px;font-weight:500;color:var(--cwb-muted,CanvasText)}
 :host([data-placement="panel"]) button:hover{background:var(--cwb-seg-bg,rgba(0,0,0,.06));color:var(--cwb-ink,CanvasText)}
 :host([data-placement="panel"]) .cwb-scan-ico{display:inline-block}
 :host([data-placement="panel"][data-compact="true"]) button{padding:0 7px}
 :host([data-placement="panel"][data-compact="true"]) .cwb-scan-label{display:none}
 ${menuButtonStyle(':host([data-placement="menu"]) button')}
 output{position:fixed;inset:auto 16px 20px auto;max-width:min(420px,80vw);margin:0;padding:10px 14px;border:1px solid var(--cwb-border,#8195a480);border-radius:10px;background:var(--cwb-ink,#1d1d1f);color:var(--cwb-surface,#ffffff);font:12px system-ui;box-shadow:0 8px 24px #0004;pointer-events:none}
 </style><button type="button" aria-keyshortcuts="Control+Alt+Shift+W" title="扫描并适配页面背景（Ctrl+Alt+Shift+W）"><svg class="cwb-scan-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg><span class="cwb-scan-label">扫描适配</span></button><output popover="manual" role="status"></output>`;
 const scanButton=scanRoot.querySelector('button'),scanLabel=scanRoot.querySelector('.cwb-scan-label'),scanToast=scanRoot.querySelector('output');
 const notifyStatus=text=>{if(disposed)return;placeScan();if(!scanEntry.isConnected)return;scanToast.textContent=text;scanToast.showPopover();clearTimeout(scanToastTimer);scanToastTimer=setTimeout(()=>scanToast.hidePopover(),6000);};
 function placeScan(){
  if(disposed)return;
  const own=[...s.querySelectorAll('dialog:modal')].at(-1);
  const active='dialog:modal,[role="dialog"]:is([aria-modal="true"],[data-state="open"]):not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"]),[role="menu"][data-state="open"],:popover-open';
  const native=[...document.querySelectorAll(active)].filter(e=>e!==scanEntry&&e.matches(overlaySelector)&&e.getClientRects().length>0).at(-1);
  const overlay=own||native,dialog=s.querySelector('dialog'),repair=s.getElementById('cwb-repair');
  const parent=dialog&&overlay===dialog?dialog.querySelector('.cwb-titlebar')||dialog:overlay||s;
  const mode=native?.classList.contains('settings-dialog')&&!own?'settings':overlay&&overlay!==dialog?'popover':own?'panel':'menu';
  if(scanEntry.parentNode===parent&&scanEntry.dataset.placement===mode)return;
  const showStatus=scanToast.matches(':popover-open');
  if(showStatus)scanToast.hidePopover();
  if(scanEntry.matches(':popover-open'))scanEntry.hidePopover();
  scanEntry.dataset.placement=mode;
  if(mode==='popover')scanEntry.setAttribute('popover','manual');else scanEntry.removeAttribute('popover');
  if(mode==='menu')s.insertBefore(scanEntry,dialog||null);
  else if(mode==='panel'&&parent.contains(repair))repair.before(scanEntry);
  else parent.append(scanEntry);
  if(mode==='popover')scanEntry.showPopover();
  if(showStatus)scanToast.showPopover();
 }
 scanShortcut=event=>{if(event.code==='KeyW'&&event.ctrlKey&&event.altKey&&event.shiftKey&&!event.metaKey&&!event.repeat&&!event.isComposing){event.preventDefault();event.stopImmediatePropagation();void host.__cwbScanSurfaces();}};
 window.addEventListener('keydown',scanShortcut,true);
 s.innerHTML=`<style>:host{font:13px system-ui;color:var(--cwb-ink,#1d1d1f)}button{font:inherit}${menuButtonStyle(':host #toggle')}</style><button id="toggle" aria-label="打开壁纸设置">壁纸</button>`;
 const toggle=s.getElementById('toggle');
 const intents=new Set(),created=performance.now();
 const entry=host.__cwbEntry={
  host,s,scanButton,scanLabel,notifyStatus,placeScan,menuButtonStyle,
  get pending(){return defer&&!disposed&&!host.__cwbPanelVersion&&performance.now()-created<10000;},
  get disposed(){return disposed;},
  hideToast(){clearTimeout(scanToastTimer);scanToast.hidePopover?.();},
  failed(){
   clearTimeout(wait);wait=null;
   toggle.removeAttribute('aria-busy');
   if(intents.size)notifyStatus('壁纸设置未能加载，请重试。');
   intents.clear();
  },
  ready(){
   clearTimeout(wait);
   if(idle!==null)cancelIdleCallback(idle);
   toggle.removeAttribute('aria-busy');
   host.__cwbPanelVersion=55;
   if(intents.has('open'))toggle.onclick();
   if(intents.has('scan'))void host.__cwbScanSurfaces();
   intents.clear();
   window.__cwbStartupMetrics?.schedule();
  }
 };
 if(defer){
  const request=action=>{
   if(disposed||host.__cwbPanelVersion===55)return;
   if(action)intents.add(action);
   if(wait!==null)return;
   toggle.setAttribute('aria-busy','true');
   wait=setTimeout(entry.failed,10000);
   try{window.__codexWallpaperSend(JSON.stringify({action:'panel-load',token}));}
   catch{entry.failed();}
  };
  toggle.onclick=()=>request('open');
  host.__cwbScanSurfaces=scanButton.onclick=()=>request('scan');
  idle=requestIdleCallback(()=>request(),{timeout:1500});
  placeScan();
 }
 return entry;
}
