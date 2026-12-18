import {libraryGroups} from './library-model.mjs';
import {sanitizeVisual,sanitizeReading} from './appearance-model.mjs';
import {AUDIO_FPS_OPTIONS} from './system-media.mjs';

// Store only differences, keyed by a library ID. An empty record means that
// edits are local even though this wallpaper still looks like the global one.
const fields=['darkOverlay','lightOverlay','pauseOnBlur'];
const capabilities=['fxEnabled','fxClick','fxTrail','volume','parallax'];
const currentGroup=settings=>libraryGroups(settings.library,settings.selectedId).find(g=>g.id===settings.selectedId);
const recordFor=(records,group)=>{
 const entry=group?.entries.find(e=>Object.hasOwn(records,e.id));
 return entry&&records[entry.id];
};

// A damaged optional record should not prevent other wallpapers from loading.
function validRecord(record){
 if(!record||typeof record!=='object'||Array.isArray(record))return false;
 for(const k of ['darkOverlay','lightOverlay']){
  if(Object.hasOwn(record,k)&&(!Number.isFinite(record[k])||record[k]<.25||record[k]>.85))return false;
 }
 if(Object.hasOwn(record,'pauseOnBlur')&&typeof record.pauseOnBlur!=='boolean')return false;
 try{sanitizeVisual(record.visual);sanitizeReading(record.reading);}
 catch{return false;}
 return true;
}

// A renderer may disappear while its siblings remain. Also handles groups
// joined by a newly imported variant of an older project.
export function retainedPreferences(settings,removed=new Set()){
 const records=settings.wallpaperPreferences,kept=[];
 for(const group of libraryGroups(settings.library,settings.selectedId)){
  const record=recordFor(records,group),survivor=group.entries.find(e=>!removed.has(e.id));
  if(record&&survivor)kept.push([survivor.id,record]);
 }
 return Object.fromEntries(kept);
}

export function wallpaperSettings(settings){
 const {wallpaperPreferences:records,...view}=settings;
 const group=records&&currentGroup(settings),local=group&&recordFor(records,group);
 view.reading=sanitizeReading(settings.reading);
 view.localPreferences=validRecord(local);
 if(!view.localPreferences)return view;
 // Only appearance fields and the requested spectrum rate may be overridden.
 // Never spread a stored record over selection, authorizations, or media flags.
 const visual={...settings.visual,...local.visual};
 view.globalVisual=Object.fromEntries(capabilities.map(k=>[k,settings.visual[k]]));
 for(const k of capabilities)if(!settings.visual[k])visual[k]=settings.visual[k];
 const gpu=group.entry.mode==='webwallgl';
 if(!gpu)visual.volume=settings.visual.volume;
 if(!group.entry.mime?.startsWith('video/'))visual.speed=settings.visual.speed;
 view.visual=visual;
 view.reading={...view.reading,...local.reading};
 for(const k of fields)if(Object.hasOwn(local,k))view[k]=local[k];
 if(gpu&&AUDIO_FPS_OPTIONS.includes(local.audioFps))view.systemMedia={...settings.systemMedia,audioFps:local.audioFps};
 return view;
}

function updateDifferences(record,base,patch){
 const next={...record};
 for(const [k,value]of Object.entries(patch)){
  if(base[k]===value)delete next[k];
  else next[k]=value;
 }
 return next;
}

// Return a new map so the existing settings transaction can roll it back
// without mutating the library or changing any player's render key.
export function preferencePatch(settings,patch){
 const group=currentGroup(settings);
 if(!group)throw Error('请先选择一张壁纸');
 const records={...settings.wallpaperPreferences},record=recordFor(records,group);
 let local=validRecord(record)?{...record}:{};
 for(const entry of group.entries)delete records[entry.id];
 if(patch!==null){
  const base={...settings,audioFps:settings.systemMedia.audioFps};
  const scalars=[...fields,'audioFps'].filter(k=>Object.hasOwn(patch,k));
  local=updateDifferences(local,base,Object.fromEntries(scalars.map(k=>[k,patch[k]])));
  for(const k of ['visual','reading']){
   if(!patch[k])continue;
   const diff=updateDifferences(local[k],k==='reading'?sanitizeReading(settings.reading):settings.visual,patch[k]);
   if(Object.keys(diff).length)local[k]=diff;
   else delete local[k];
  }
  return {wallpaperPreferences:{...records,[group.logicalId]:local}};
 }
 return {wallpaperPreferences:Object.keys(records).length?records:undefined};
}
