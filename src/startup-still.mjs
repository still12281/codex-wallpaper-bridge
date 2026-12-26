import {open} from 'node:fs/promises';
import {parsePkg} from '../vendor/webwallgl/we-scene/pkg/container.js';
import {parseTex} from '../vendor/webwallgl/we-scene/pkg/texture.js';
import {createProjectReader,firstScenePackage,resourceVersion} from './webwallgl-source.mjs';

const KiB=1024;
const validName=name=>typeof name==='string'&&name.length<=512&&!name.includes('\\')&&!name.includes('\0')&&
 name.split('/').every(part=>part&&part!=='.'&&part!=='..');

// Parse only the bounded directory. An entry is a byte range, never a path
// to open on disk. Refuse duplicate or overlapping ranges and partial reads.
export async function extractStill(size,read){
 if(!Number.isSafeInteger(size)||size<16||size>64*1024*KiB)return null;
 const header=await read(0,Math.min(size,256*KiB));
 if(header.readUInt32LE(0)!==8||header.readUInt32LE(12)>2048)return null;
 const pkg=parsePkg(header),files=new Map();
 let end=pkg.dataStart;
 for(const item of pkg.entries.sort((a,b)=>a.offset-b.offset)){
  const offset=pkg.dataStart+item.offset;
  if(!validName(item.name)||files.has(item.name)||offset<end||offset+item.size>size)return null;
  files.set(item.name,{offset,length:item.size});
  end=offset+item.size;
 }
 const member=async(name,max)=>{
  const part=files.get(name);
  if(!part?.length||part.length>max)throw Error('Unsupported startup layer');
  return read(part.offset,part.length);
 };
 const json=async name=>JSON.parse(await member(name,512*KiB));
 const scene=await json('scene.json'),layer=scene.objects?.[0];
 const {width,height}=scene.general?.orthogonalprojection||{};
 const vector=(text,expected)=>{
  if(typeof text!=='string')return false;
  const parts=text.trim().split(/\s+/).map(Number);
  return parts.length===expected.length&&parts.every((v,i)=>v===expected[i]);
 };
 // Never guess from a thumbnail or search through conditional/overlay layers.
 if(!Number.isInteger(width)||!Number.isInteger(height)||typeof layer?.image!=='string'||
    !vector(layer.size,[width,height])||!vector(layer.origin,[width/2,height/2,0])||
    layer.visible!==undefined&&layer.visible!==true||layer.alpha!==undefined&&layer.alpha!==1||
    ['parent','angles','scale','animation','script','color','config'].some(k=>k in layer))return null;
 const model=await json(layer.image),material=await json(model.material);
 const pass=material.passes?.[0];
 if(material.passes?.length!==1||!Array.isArray(pass?.textures)||pass.textures.length!==1||!/^genericimage\d*$/.test(pass.shader))return null;
 const source=await member('materials/'+pass.textures[0]+'.tex',8*1024*KiB);
 // TEXV0004 and conditional mip layouts require different decoders. Restrict
 // this path to one plain image; never touch a lazy LZ4 data getter.
 if(source.toString('latin1',0,9)!=='TEXV0005\0'||source.toString('latin1',46,55)!=='TEXB0003\0'||
    source.readUInt32LE(55)!==1||source.readUInt32LE(63)>16)return null;
 const tex=parseTex(source);
 if(tex.containerVersion!==3||tex.images.length!==1||tex.isVideo||tex.frames||tex.freeImageFormat!==13||tex.width!==width||tex.height!==height)return null;
 const mip=tex.images[0].find(m=>m.compression===0&&m.width>=480&&m.width<=1280&&m.height>=270&&m.height<=900&&
  m.width*height===m.height*width&&m.data.length<=512*KiB);
 if(!mip||!plainPng(mip.data,mip.width,mip.height))return null;
 return {width:mip.width,height:mip.height,base64:mip.data.toString('base64')};
}

function plainPng(bytes,width,height){
 if(bytes.length<45||bytes.toString('hex',0,8)!=='89504e470d0a1a0a'||bytes.readUInt32BE(8)!==13||
    bytes.toString('latin1',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height||
    bytes[24]!==8||bytes[25]!==2||bytes[28]!==0)return false;
 let data=false;
 for(let i=33,n=0;i+12<=bytes.length&&n++<512;){
  const length=bytes.readUInt32BE(i),type=bytes.toString('latin1',i+4,i+8);
  i+=length+12;
  if(type==='IEND')return data&&!length&&i===bytes.length;
  if(type==='IDAT')data=true;
  else if(type!=='pHYs'||length!==9)return false;
 }
 return false;
}

export async function prepareStartupStill(entry){
 if(entry?.mode!=='webwallgl'||entry.displayTier==='static')return null;
 const reader=await createProjectReader(entry.projectRoot),pack=await firstScenePackage(reader);
 return readStartupStill(reader,pack);
}

export async function readStartupStill(reader,pack){
 if(!pack||reader.project.type!=='scene')return null;
 const {name,metadata}=pack,file=await reader.localFile(name);
 if(file?.size!==metadata.size)return null;
 const handle=await open(file.path,'r');
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.size!==metadata.size||stat.mtimeMs!==file.modified||resourceVersion(stat)!==metadata.etag)return null;
  const image=await extractStill(stat.size,async(offset,size)=>{
   const buffer=Buffer.alloc(size);
   if((await handle.read(buffer,0,size,offset)).bytesRead!==size)throw Error('Incomplete scene resource');
   return buffer;
  });
  if(!image||(await reader.metadata(name))?.etag!==metadata.etag)return null;
  return {root:reader.root,name,etag:metadata.etag,image};
 }finally{await handle.close();}
}

// The palette stays in place until decoding succeeds. The transient layer
// owns no player state, media subscriptions, focus or application controls.
function showStartupStill(image,stamp,entryId,appearance){
 const owner=window.__cwbStartupAppearance;
 const current=()=>owner&&owner===window.__cwbStartupAppearance&&!document.hidden&&
  window.__cwbSelectionStamp===stamp&&window.__cwbDesiredWallpaperId===entryId&&
  !window.__codexWallpaperBridge?.ready&&!document.getElementById('codex-wallpaper-bridge-layer');
 if(!current()||owner.clearStill)return;
 const shade=appearance.palette,overlay=shade.dark?appearance.darkOverlay:appearance.lightOverlay;
 if(overlay>=1||!Uint8Array.fromBase64)return;
 const node=document.createElement('div'),pic=new Image(),sheet=new CSSStyleSheet();
 node.id='cwb-startup-still';node.setAttribute('aria-hidden','true');
 node.style.cssText='position:fixed;inset:0;z-index:-2;pointer-events:none;overflow:hidden;background:rgb('+[shade.r,shade.g,shade.b].join(',')+')';
 pic.alt='';pic.style.cssText='display:block;width:100%;height:100%;object-fit:cover;opacity:'+Math.max(0,1-(overlay??.4));
 const visual=appearance.visual;
 pic.style.filter='brightness('+visual.brightness+') blur('+visual.wallpaperBlur+'px)';
 if(visual.flip)pic.style.transform='scaleX(-1)';
 node.attachShadow({mode:'open'}).append(pic);
 const url=URL.createObjectURL(new Blob([Uint8Array.fromBase64(image.base64)],{type:'image/png'}));
 const clear=()=>{
  clearTimeout(deadline);node.remove();URL.revokeObjectURL(url);
  document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet);
  document.removeEventListener('visibilitychange',clear);
  if(owner.clearStill===clear)delete owner.clearStill;
 };
 const deadline=setTimeout(clear,30000);
 owner.clearStill=clear;
 document.addEventListener('visibilitychange',clear);
 pic.src=url;
 pic.decode().then(()=>{
  if(owner.clearStill!==clear||!current()||pic.naturalWidth!==image.width||pic.naturalHeight!==image.height)return clear();
  sheet.replaceSync('body{isolation:isolate}body,#root,#app,[data-app-shell-page-surface],aside.app-shell-left-panel,main[data-app-shell-main-surface],main[class*="_MainContentSurface_"],main.main-surface{background:transparent!important}');
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
  document.body.prepend(node);
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(current()&&node.isConnected&&pic.clientWidth===innerWidth&&pic.clientHeight===innerHeight&&
      pic.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))window.__cwbStartupMetrics?.still();
  }));
 }).catch(clear);
}

export async function deliverStartupStill(c,{prepared,reader,pack,isCurrent,config,selectionStamp,entryId}){
 const value=await (prepared??readStartupStill(reader,pack));
 if(!value||!isCurrent()||value.root!==reader.root||value.name!==pack.name||value.etag!==pack.metadata.etag)return;
 if((await reader.metadata(pack.name))?.etag!==value.etag||!isCurrent())return;
 const {palette,lightOverlay,darkOverlay,visual}=config;
 const args=[value.image,selectionStamp,entryId,{palette,lightOverlay,darkOverlay,visual}];
 await c.evaluate('('+showStartupStill.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+');true');
}
