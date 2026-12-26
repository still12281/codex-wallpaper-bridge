import {stat} from 'node:fs/promises';
import {installPanelEntry} from './panel-entry.mjs';
import {installPanelWindow} from './panel-window.mjs';
import {installFeaturePanel} from './feature-panel.mjs';
import {libraryGroups} from './library-model.mjs';
import {rotationSource} from './appearance-model.mjs';

export function createPanelDelivery({config,picker}){
 const source=async token=>{
  const file=new URL('./wallpaper-panel.mjs',import.meta.url);
  file.searchParams.set('v',(await stat(file)).mtimeMs);
  const {panelSource}=await import(file);
  return 'window.__cwbLibraryGroups='+libraryGroups.toString()+
   ';window.__cwbRotationSource=((libraryGroups)=>('+rotationSource.toString()+'))(window.__cwbLibraryGroups)'+
   ';window.__cwbInstallPanelWindow='+installPanelWindow.toString()+
   ';window.__cwbPickerModel='+picker+
   ';window.__cwbInstallFeatures='+installFeaturePanel.toString()+
   ';('+panelSource()+')('+JSON.stringify(config())+','+JSON.stringify(token)+');true';
 };
 // A load is a read, never an item behind the action queue or GPU startup.
 // Check the requesting document both before dispatch and inside its world.
 const load=async(c,contextId)=>{
  const token=c.token,request=c.pendingPanel;
  if(!request||request.token!==token||request.loading)return;
  request.loading=true;
  const guard='window.__cwbPanelHost?.__cwbToken==='+JSON.stringify(token);
  try{
   const script=await source(token);
   if(c.pendingPanel!==request||c.token!==token)return;
   if(await c.evaluate('(()=>{if(!('+guard+')||window.__cwbPanelHost.__cwbPanelVersion)return false;'+script+';return true})()',contextId)){
    if(c.pendingPanel===request)delete c.pendingPanel;
   }
  }catch{
   await c.evaluate(guard+'&&window.__cwbPanelHost.__cwbEntry?.failed();true',contextId).catch(()=>{});
  }finally{request.loading=false;}
 };
 return {
  load,
  entry(c){
   c.pendingPanel={token:c.token,loading:false};
   return '('+installPanelEntry.toString()+')('+JSON.stringify(c.token)+',true);';
  },
  async install(c){
   const token=c.token;
   delete c.pendingPanel;
   const script=await source(token);
   if(c.token===token)await c.evaluate(script);
  }
 };
}
