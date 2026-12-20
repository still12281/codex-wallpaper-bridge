import {libraryGroups} from './library-model.mjs';
export const visualDefaults={theme:'auto',glassBlur:0,glassOpacity:.5,wallpaperBlur:0,brightness:1,flip:false,speed:1,transitionMs:250,fontFamily:'inherit',codeFontFamily:'inherit',fontSize:14,parallax:0,volume:0,fxEnabled:false,fxClick:true,fxTrail:true,fxClickStyle:'ripple',fxTrailStyle:'comet',fxColorMode:'accent',fxColor:'#6cd9e8',fxClickSize:140,fxClickGlow:60,fxTrailLength:420,fxTrailWidth:3,fxTrailGlow:60,fxOpacity:85,fxBlend:'auto'};
const ranges={glassBlur:[0,24],glassOpacity:[.2,1],wallpaperBlur:[0,20],brightness:[.25,1.5],speed:[.25,2],transitionMs:[0,1000],fontSize:[12,22],parallax:[0,30],volume:[0,1],fxClickSize:[40,400],fxClickGlow:[0,100],fxTrailLength:[80,2000],fxTrailWidth:[1,12],fxTrailGlow:[0,100],fxOpacity:[10,100]};
const choices={theme:['auto','light','dark'],fontFamily:['inherit','system-ui','Microsoft YaHei','KaiTi','SimSun'],codeFontFamily:['inherit','Consolas','Cascadia Code','monospace'],fxClickStyle:['ripple','spark','both'],fxTrailStyle:['comet','dust'],fxColorMode:['accent','rainbow','custom'],fxBlend:['auto','screen','normal','lighten']};
export function sanitizeVisual(values={}){
 if(!values||typeof values!=='object'||Array.isArray(values))throw Error('外观配置无效');const result={...visualDefaults};
 for(const [key,value]of Object.entries(values)){if(!(key in visualDefaults))throw Error('不支持的外观字段：'+key);if(key in ranges){const [min,max]=ranges[key];if(!Number.isFinite(value)||value<min||value>max)throw Error('外观参数超出范围：'+key);}else if(key in choices){if(!choices[key].includes(value))throw Error('外观选项无效：'+key);}else if(key==='fxColor'){if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))throw Error('特效颜色无效');}else if(typeof value!=='boolean')throw Error('外观开关无效：'+key);result[key]=value;}
 return result;
}
export function sanitizeReading(values={}){
 if(!values||typeof values!=='object'||Array.isArray(values))throw Error('阅读配置无效');
 const result={mode:'off',strength:75,dotIncoming:75,dotOutgoing:75,composer:60,menus:85};
 for(const [key,value]of Object.entries(values)){
  if(!Object.hasOwn(result,key))throw Error('不支持的阅读字段：'+key);
  if(key==='mode'){
   if(!['off','auto'].includes(value))throw Error('阅读模式无效');
  }else if(!Number.isFinite(value)||value<0||value>100)throw Error('阅读参数超出范围：'+key);
  result[key]=value;
 }
 return result;
}
export function appearancePalette(settings){
 const palette=settings.palette||{r:20,g:22,b:28,dark:true},theme=settings.visual?.theme;
 return theme==='light'?{r:240,g:242,b:246,dark:false}:theme==='dark'?{r:20,g:22,b:28,dark:true}:palette;
}
// Reopening the same wallpaper reuses its saved colour rather than sampling a
// different animation frame for each window. A newly selected wallpaper gets
// its own sample, saved through the host's existing settings transaction.
export function createPaletteTracker(settings){
 const valid=p=>p&&['r','g','b'].every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=255)&&typeof p.dark==='boolean';
 const palettes=new Map();for(const e of settings.library||[])if(valid(e.palette))palettes.set(e.id,{...e.palette});
 if(settings.selectedId&&!palettes.has(settings.selectedId)&&valid(settings.palette))palettes.set(settings.selectedId,{...settings.palette});
 return (id,sampled)=>{
  const group=libraryGroups(settings.library||[],id).find(g=>g.entries.some(e=>e.id===id));
  const previous=palettes.get(id)||group?.entries.map(e=>palettes.get(e.id)).find(Boolean);
  const palette={...(previous||(valid(sampled)?sampled:{r:20,g:22,b:28,dark:true}))};
  for(const e of group?.entries||[]){e.palette={...palette};palettes.set(e.id,{...palette});}
  palettes.set(id,{...palette});return palette;
 };
}
export function appearanceSnapshot(settings){return {visual:sanitizeVisual(settings.visual),reading:sanitizeReading(settings.reading),darkOverlay:settings.darkOverlay??.4,lightOverlay:settings.lightOverlay??.4,pauseOnBlur:settings.pauseOnBlur!==false,surfaceSync:{code:settings.surfaceSync?.code!==false,embedded:settings.surfaceSync?.embedded!==false}};}
export function parsePreset(input){
 if(typeof input!=='string'||input.length>65536)throw Error('预设文件过大或无效');let value;try{value=JSON.parse(input);}catch{throw Error('预设不是有效 JSON');}
 if(value?.format!=='codex-wallpaper-appearance'||value.version!==1||typeof value.name!=='string'||!value.name.trim()||value.name.length>80)throw Error('不支持此预设格式或版本');
 const p=value.appearance;if(!p||!Number.isFinite(p.darkOverlay)||p.darkOverlay<.25||p.darkOverlay>.85||!Number.isFinite(p.lightOverlay)||p.lightOverlay<.25||p.lightOverlay>.85||typeof p.pauseOnBlur!=='boolean')throw Error('预设中的遮罩或播放设置无效');
 return {name:value.name.trim(),appearance:appearanceSnapshot(p)};
}
// Also injected into the panel. Only the manual source treats [] as all.
// A group filters membership while saved renderer choices still take priority.
export function rotationSource(settings,groupId=settings.rotation?.groupId,groups=libraryGroups(settings.library,settings.selectedId)){
 const summary={candidates:[],playable:0,hidden:0,missing:0,pending:0,deleted:false};
 const hidden=new Set(settings.hiddenWallpaperIds||[]),ids=new Set(settings.rotation?.ids||[]);
 const group=groupId!=null&&settings.collections?.groups?.find(item=>item.id===groupId);
 if(groupId!=null&&!group)return {...summary,deleted:true};
 const remaining=group?new Set(group.ids):ids.size?new Set(ids):null;
 for(const logical of groups){
  if(remaining){
   let included=false;
   for(const entry of logical.entries)if(remaining.delete(entry.id))included=true;
   if(!included)continue;
  }
  if(logical.entries.some(e=>[e.workshopId,e.sourceKey,e.id].some(key=>hidden.has(key)))){summary.hidden++;continue;}
  const complete=logical.entries.filter(e=>['webwallgl','realtime'].includes(e.mode)?e.projectRoot:e.file);
  if(!complete.length){summary.missing++;continue;}
  const valid=complete.filter(e=>e.needsRunConfirmation!==true);
  if(!valid.length){summary.pending++;continue;}
  const entry=valid.find(e=>ids.has(e.id))||valid.find(e=>e.id===logical.id)||valid[0];
  summary.candidates.push({...logical,entry,id:entry.id});
 }
 summary.playable=summary.candidates.length;
 summary.missing+=remaining?.size||0;
 return summary;
}
export function rotationCandidates(settings){
 return rotationSource(settings).candidates;
}
export function nextRotation(settings,random=Math.random,tried=new Set()){
 const candidates=rotationCandidates(settings);if(candidates.length<2)return null;
 const index=candidates.findIndex(g=>g.entries.some(e=>e.id===settings.selectedId));
 const available=candidates.filter((g,i)=>i!==index&&!g.entries.some(e=>tried.has(e.id)));if(!available.length)return null;
 if(settings.rotation?.order==='shuffle')return available[Math.min(available.length-1,Math.floor(random()*available.length))].entry;
 for(let step=1;step<=candidates.length;step++){const group=candidates[(index+step)%candidates.length];if(available.includes(group))return group.entry;}return null;
}
