import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {defaultSettings,findFFmpeg} from '../src/runtime-paths.mjs';
import {createActions,normalizeLibrary} from '../src/wallpaper-actions.mjs';
import {libraryGroups,wallpaperRenderKey} from '../src/library-model.mjs';
import {wallpaperSettings} from '../src/wallpaper-preferences.mjs';
import {displaySettings} from '../src/display-tiers.mjs';
import {describeProject} from '../src/realtime-source.mjs';

async function fixture(){
 const root=await mkdtemp(path.join(process.env.CODEX_WALLPAPER_TEST_TMP||os.tmpdir(),'cwb-preferences-'));
 await mkdir(path.join(root,'media'));
 const settings=defaultSettings();
 settings.library=['a','b'].map(id=>({id,mime:'image/png',file:'media/'+id+'.png'}));
 settings.selectedId='a';
 return {root,settings,view:()=>wallpaperSettings(settings),disk:async()=>JSON.parse(await readFile(path.join(root,'settings.json'),'utf8'))};
}
const scope=(selectedId,local=true,presetId)=>({action:'preference-scope',selectedId,local,presetId});
const visual=values=>({action:'visual',values});
const reading=values=>({action:'reading',values});
const select=selectedId=>({action:'select',selectedId});

test('old settings stay unchanged on load, and only explicit reading preferences persist',async()=>{
 const {root,settings,view,disk}=await fixture(),initial=structuredClone(settings);
 normalizeLibrary(settings);
 assert.deepEqual(settings,initial);
 const defaults={mode:'off',strength:75,dotIncoming:75,dotOutgoing:75,composer:60,menus:85};
 assert.deepEqual(view().reading,defaults);
 const paint=[],action=createActions(root,settings,async()=>assert.fail('reading remounted the wallpaper'),async()=>paint.push(view().reading));
 await action(null,reading({mode:'auto',menus:50}));
 await action(null,reading({strength:0}));
 assert.deepEqual((await disk()).reading,{...defaults,mode:'auto',menus:50,strength:0});
 for(const values of [{mode:'temporary'},{strength:101},{composer:-1},{temporary:true},[]]){
  await assert.rejects(action(null,reading(values)));
 }
 assert.equal(paint.length,2);
 settings.wallpaperPreferences={a:{reading:{mode:'temporary'}}};
 assert.equal(view().localPreferences,false);
 assert.deepEqual(view().reading,paint[1]);
});

test('light and dark wallpapers rotate independently, skip failed candidates and recover without copying overrides',async()=>{
 const {root,settings,view,disk}=await fixture();
 settings.library.splice(1,0,{id:'broken',file:'media/broken.png'});
 await writeFile(path.join(root,'media','a.png'),'fixture');
 settings.lightOverlay=.31;
 const owner={},applied=[];
 let cancel=false;
 const action=createActions(root,settings,async()=>{
  applied.push([settings.selectedId,view().visual.theme]);
  if(cancel){
   settings.palette={r:255,g:255,b:255,dark:false};
   throw Object.assign(Error('changed'),{code:'CWB_SELECTION_SUPERSEDED'});
  }
  if(settings.selectedId==='broken')throw Error('broken frame');
 },async()=>{});
 await action(owner,scope('a'));
 await action(owner,visual({theme:'light',glassBlur:9}));
 await action(owner,reading({mode:'auto',dotIncoming:100}));
 await action(owner,{action:'appearance',darkOverlay:.6,pauseOnBlur:false});
 await action(owner,select('b'));
 assert.equal(view().visual.theme,'auto');
 assert.equal(view().reading.mode,'off');
 assert.equal(view().lightOverlay,.31);
 await action(owner,visual({fontSize:18}));
 await action(owner,scope('b'));
 await action(owner,visual({theme:'dark'}));
 const before=structuredClone(settings);
 const preview=await action(owner,{action:'library-preview',selectedId:'a'});
 assert.match(preview.preview,/^data:image\/png/);
 assert.deepEqual(settings,before);
 cancel=true;
 await assert.rejects(action(owner,select('a')),{code:'CWB_SELECTION_SUPERSEDED'});
 assert.deepEqual(settings,before);
 cancel=false;
 await action(null,{action:'rotation-next'});
 assert.equal(view().visual.theme,'light');
 assert.equal(view().visual.fontSize,18);
 assert.equal(view().reading.dotIncoming,100);
 assert.equal(view().lightOverlay,.6);
 assert.equal(view().pauseOnBlur,false);
 const result=await action(null,{action:'rotation-next'});
 assert.equal(result.rotation.skipped[0].id,'broken');
 assert.deepEqual(applied.slice(-3),[['broken','auto'],['a','light'],['b','dark']]);
 await action.recover();
 assert.equal(view().visual.theme,'light');
 const saved=await disk();
 assert.equal(saved.visual.theme,'auto');
 assert.equal(saved.reading,undefined);
 assert.equal(saved.localPreferences,undefined);
 assert.equal(saved.globalVisual,undefined);
 assert.deepEqual(saved.wallpaperPreferences.a.visual,{theme:'light',glassBlur:9});
 assert.deepEqual(wallpaperSettings(saved),view());
 await assert.rejects(action(owner,{...visual({theme:'dark'}),selectedId:'b'}),/已切换/);
 await action(owner,scope('a',false));
 await assert.rejects(action(owner,{...reading({mode:'auto'}),localPreferences:true}),/范围/);
 assert.equal(view().visual.theme,'auto');
 assert.equal(view().lightOverlay,.31);
 assert.equal(view().pauseOnBlur,true);
 assert.equal(view().reading.mode,'off');
 assert.deepEqual(Object.keys((await disk()).wallpaperPreferences),['b']);
});

test('portable old presets start local edits without granting capabilities or exporting private data',async()=>{
 const {root,settings,view}=await fixture();
 settings.library[0].projectRoot='private-source';
 settings.library[0].needsRunConfirmation=true;
 settings.surfaceSync.code=false;
 const action=createActions(root,settings,async()=>{});
 const appearance={visual:{theme:'light',fxEnabled:true,parallax:25,volume:.7},darkOverlay:.55,lightOverlay:.65,pauseOnBlur:false,
  surfaceSync:{code:true},systemMedia:{audio:true},library:[{id:'private'}],needsRunConfirmation:false};
 await action(null,{action:'preset-import',json:JSON.stringify({format:'codex-wallpaper-appearance',version:1,name:'Legacy',appearance})});
 await action(null,scope('a',true,settings.presets[0].id));
 const config=view();
 assert.equal(config.visual.theme,'light');
 assert.equal(config.visual.fxEnabled,false);
 assert.equal(config.visual.parallax,0);
 assert.equal(config.visual.volume,0);
 assert.equal(config.systemMedia.audio,false);
 assert.equal(config.surfaceSync.code,false);
 assert.equal(config.library[0].needsRunConfirmation,true);
 assert.equal(config.reading.mode,'off');
 await action(null,reading({mode:'auto'}));
 const {preset}=await action(null,{action:'preset-export'});
 assert.doesNotMatch(preset,/private|library|Confirmation|systemMedia|wallpaperPreferences|projectRoot/);
 assert.equal(JSON.parse(preset).appearance.reading.mode,'auto');
 await action(null,{action:'preset-apply',presetId:settings.presets[0].id});
 assert.equal(view().reading.mode,'off');
 assert.equal(settings.visual.theme,'auto');
});

test('a renderer change shares appearance, retains GPU limits, and respects global and tier caps',async()=>{
 const {root,settings,view}=await fixture();
 await writeFile(path.join(root,'project.json'),JSON.stringify({title:'Scene',type:'scene',file:'scene.json'}));
 const {sourceKey,root:projectRoot}=await describeProject(root);
 const gpu={id:'gpu',mode:'webwallgl',projectRoot,sourceKey,limits:{maxWidth:1280,fps:30}};
 settings.library=[gpu];settings.selectedId=gpu.id;
 settings.visual.fxEnabled=true;settings.visual.fxTrail=false;
 settings.systemMedia.audio=true;
 const owner={},rates=[],action=createActions(root,settings,async()=>{},async()=>{},{configureMedia:async media=>rates.push(media)});
 const renderKey=wallpaperRenderKey(gpu,true);
 await action(owner,scope(gpu.id));
 await action(owner,visual({theme:'dark',fxTrail:true}));
 assert.equal(view().visual.fxTrail,false);
 assert.equal(wallpaperRenderKey(gpu,true),renderKey);
 await action(owner,{action:'system-media-config',enabled:false,audio:true,audioFps:90});
 assert.equal(settings.systemMedia.audioFps,30);
 assert.equal(rates.at(-1).audioFps,90);
 await action(owner,{action:'display-tier',selectedId:gpu.id,tier:'balanced'});
 assert.equal(rates.at(-1).audioFps,20);
 await action(owner,{action:'display-tier',selectedId:gpu.id,tier:'economy'});
 assert.equal(rates.at(-1).audio,false);
 assert.equal(displaySettings(view()).visual.fxEnabled,false);
 await action(owner,{action:'playback',selectedId:gpu.id,maxWidth:1920,fps:60});
 assert.deepEqual(settings.playback,{maxWidth:1280,fps:24});
 assert.equal(rates.at(-1).audioFps,90);
 const switchTo=async renderMode=>{
  const {confirmation}=await action(owner,{action:'display-renderer',selectedId:settings.selectedId,renderMode});
  await action(owner,{action:'wallpaper-engine-confirm',confirmationToken:confirmation.token,confirmed:true});
 };
 await switchTo('native');
 const nativeId=settings.selectedId;
 assert.equal(view().visual.theme,'dark');
 assert.equal(view().systemMedia.audioFps,30);
 await action(owner,{action:'playback',selectedId:nativeId,maxWidth:960,fps:12});
 await switchTo('webwallgl');
 assert.equal(gpu.limits.fps,60);
 assert.equal(view().systemMedia.audioFps,90);
 await action(owner,{action:'system-media-config',enabled:false,audio:false,audioFps:90});
 assert.equal(displaySettings(view()).systemMedia.audio,false);
 await switchTo('native');
 assert.equal(settings.library.find(e=>e.id===nativeId).limits.fps,12);
 assert.equal(libraryGroups(settings.library,nativeId)[0].logicalId,gpu.id);
 await action(owner,{action:'delete',selectedId:gpu.id});
 assert.equal(view().visual.theme,'dark');
 assert.deepEqual(Object.keys(settings.wallpaperPreferences),[nativeId]);
});

test('failed local changes roll back display, spectrum settings and saved scope',async()=>{
 const {root,settings,view,disk}=await fixture();
 settings.library[0].mode='webwallgl';
 const rates=[],action=createActions(root,settings,async()=>{},async()=>{},{
  configureMedia:async media=>{rates.push(media.audioFps);if(media.audioFps===90)throw Error('capture unavailable');}
 });
 await action(null,scope('a'));
 await action(null,reading({mode:'auto'}));
 await assert.rejects(action(null,{action:'system-media-config',enabled:true,audio:true,audioFps:90}),/capture unavailable/);
 assert.deepEqual(rates,[90,30]);
 assert.equal(settings.systemMedia.audio,false);
 assert.equal(view().systemMedia.audioFps,30);
 await mkdir(path.join(root,'settings.next.json'));
 await assert.rejects(action(null,reading({mode:'off'})));
 await assert.rejects(action(null,scope('a',false)));
 assert.equal(view().reading.mode,'auto');
 assert.equal(view().localPreferences,true);
 assert.deepEqual((await disk()).wallpaperPreferences,settings.wallpaperPreferences);
});

test('verified relocation changes the source key but keeps the wallpaper preferences',async()=>{
 const {root,settings,view,disk}=await fixture();
 let file=path.join(root,'original.png');
 await promisify(execFile)(await findFFmpeg(),['-nostdin','-v','error','-f','lavfi','-i','color=c=0x336699:s=320x180:d=1','-frames:v','1',file],{windowsHide:true});
 const owner={},action=createActions(root,settings,async()=>{},async()=>{},{pickMediaFile:async()=>({file})});
 const pick=async()=> (await action(owner,{action:'media-pick'})).projectToken;
 await action(owner,{action:'wallpaper-engine',projectToken:await pick(),apply:true});
 const id=settings.selectedId,source=settings.library.at(-1).sourceKey;
 await action(owner,scope(id));
 await action(owner,visual({theme:'dark'}));
 const moved=path.join(root,'moved.png');
 await rename(file,moved);file=moved;
 await action(owner,{action:'media-relocate',selectedId:id,projectToken:await pick(),apply:true});
 assert.notEqual(settings.library.at(-1).sourceKey,source);
 assert.equal(view().visual.theme,'dark');
 assert.equal(wallpaperSettings(await disk()).visual.theme,'dark');
});
