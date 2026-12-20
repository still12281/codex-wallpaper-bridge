// Serialized into the existing Shadow DOM panel. All file access stays in host actions.
export function installFeaturePanel(host,s,initial,send,busy,tools){
 let config=initial,engineItems=[],page=0,hiddenPage=0,generation=0;const previews=new Map(),checked=new Set(),failedIds=new Set(),$=id=>s.getElementById(id);
 let previewBytes=0;const previewRequests=new Map();
 const normalizedPath=value=>typeof value==='string'?value.replace(/\\/g,'/').replace(/\/$/,'').toLowerCase():'';
 const isImported=item=>config.library.some(entry=>(entry.workshopId&&String(entry.workshopId)===item.id)||(entry.sourceKey&&entry.sourceKey===item.id)||(item.location&&[entry.projectRoot,entry.sourcePath].some(value=>value&&normalizedPath(value)===normalizedPath(item.location))));
 const loadPreview=item=>{if(previews.has(item.id))return Promise.resolve({preview:previews.get(item.id)});if(previewRequests.has(item.id))return previewRequests.get(item.id);const pending=send({action:'engine-preview',projectToken:item.token}).then(result=>{const value=result.preview||null;previewBytes-=previews.get(item.id)?.length||0;previews.set(item.id,value);previewBytes+=value?.length||0;while(previews.size>96||previewBytes>8*1024*1024){const key=previews.keys().next().value;previewBytes-=previews.get(key)?.length||0;previews.delete(key);}return {preview:value};}).finally(()=>previewRequests.delete(item.id));previewRequests.set(item.id,pending);return pending;};
 const control=(tag,id)=>{const element=document.createElement(tag);element.id=id;element.dataset.cwbControl='';return element;};

 let savedId=null,previewPinned=false,selectedToken=null,savedRequest=null,savedBytes=0,savedGallerySig='',savedPage=0,savedQuery='',savedManage=false;
 const savedCache=new Map(),savedRequests=new Map(),galleryQueue=[],savedChecked=new Set(),SAVED_PAGE_SIZE=12;
 const needsConfirm=entry=>entry?.needsRunConfirmation===true;
 const modeLabel=entry=>entry.mode==='webwallgl'?'GPU 直绘（WebGL）':entry.mode==='realtime'?(entry.engine==='chromium-web'?'网页浏览器（试验）':entry.engine==='wallpaper-engine-h264'?'原版硬件传帧':'原生实时渲染'):entry.mime?.startsWith('video/')?'视频直接播放':'图片直接显示';
 const shortModeLabel=entry=>entry.mode==='webwallgl'?'WebGL':entry.mode==='realtime'?(entry.engine==='chromium-web'?'网页':'原版'):entry.mime?.startsWith('video/')?'视频':'图片';
 const saved=document.createElement('div');saved.id='cwb-saved-preview';saved.className='cwb-preview cwb-hero';
 saved.innerHTML='<div class="cwb-hero-visual"><img id="library-preview-image" hidden alt="所选壁纸缩略预览"><div class="cwb-hero-scrim"></div><span id="library-preview-badge" class="cwb-hero-badge"></span><div class="cwb-hero-footer"><div class="cwb-hero-info"><p id="library-preview-name"></p><p id="library-preview-mode" role="status"></p></div><div class="cwb-hero-actions"><button id="library-relocate" type="button" data-cwb-control hidden>重新定位</button><button id="library-apply" type="button" data-cwb-control>确定切换</button><button id="library-delete" type="button" data-cwb-control title="从 Codex 移除此壁纸" aria-label="删除所选壁纸"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg><span class="cwb-sr-only">删除所选壁纸</span></button></div></div></div>';
 $('library').parentElement.after(saved);
 const savedGalleryWrap=document.createElement('div');savedGalleryWrap.id='cwb-saved-gallery-wrap';
 savedGalleryWrap.innerHTML='<div class="cwb-saved-head"><p id="cwb-saved-heading" class="cwb-group-label">已保存的壁纸（点击预览，双击或点按钮切换）</p><button id="cwb-saved-manage-toggle" type="button" class="cwb-soft-btn" data-cwb-control>批量管理</button></div><div id="cwb-saved-search-bar" class="cwb-saved-toolbar" hidden><input id="cwb-saved-search" type="search" data-cwb-control placeholder="搜索已保存壁纸名称" aria-label="搜索已保存壁纸"></div><div id="cwb-saved-manage-bar" class="cwb-saved-manage-bar" hidden><span id="cwb-saved-manage-status" role="status">已选 0 项</span><div class="cwb-saved-manage-actions"><button id="cwb-saved-select-page" type="button" class="cwb-soft-btn" data-cwb-control>全选本页</button><button id="cwb-saved-select-all" type="button" class="cwb-soft-btn" data-cwb-control>全选全部</button><button id="cwb-saved-select-clear" type="button" class="cwb-soft-btn" data-cwb-control>清空</button><button id="cwb-saved-delete-selected" type="button" data-cwb-variant="danger" data-cwb-control>删除所选</button></div></div><div id="cwb-saved-gallery" class="cwb-saved-gallery" role="list" aria-label="已保存的壁纸"></div><div id="cwb-saved-pager" class="cwb-row cwb-pagination" hidden><button id="cwb-saved-prev" type="button" data-cwb-control aria-label="上一页已保存壁纸">上一页</button><span id="cwb-saved-page" role="status"></span><button id="cwb-saved-next" type="button" data-cwb-control aria-label="下一页已保存壁纸">下一页</button></div>';
 saved.after(savedGalleryWrap);
 const savedGallery=savedGalleryWrap.querySelector('#cwb-saved-gallery');
 const savedScope=control('select','cwb-saved-scope');
 savedScope.setAttribute('aria-label','已保存壁纸范围');
 $('cwb-saved-search-bar').prepend(savedScope);
 const groupBar=document.createElement('div');
 groupBar.className='cwb-group-tools';
 groupBar.innerHTML=`
  <div class="cwb-saved-manage-actions" id="cwb-group-actions">
   <select id="cwb-group-target" data-cwb-control aria-label="要管理的分组"></select>
   <button id="cwb-group-add" type="button" data-cwb-control class="cwb-soft-btn">加入</button>
   <button id="cwb-group-remove" type="button" data-cwb-control class="cwb-soft-btn">移出</button>
   <span class="cwb-saved-manage-actions">
    <button id="cwb-group-create" type="button" data-cwb-control class="cwb-soft-btn">新建分组</button>
    <button id="cwb-group-rename" type="button" data-cwb-control class="cwb-soft-btn">改名</button>
    <button id="cwb-group-delete" type="button" data-cwb-control data-cwb-variant="danger">删除组</button>
   </span>
  </div>
  <div class="cwb-saved-manage-actions" id="cwb-group-editor" hidden>
   <input id="cwb-group-name" data-cwb-control type="text" maxlength="80" placeholder="分组名称" aria-label="分组名称">
   <button id="cwb-group-save" type="button" data-cwb-control data-cwb-variant="primary">创建</button>
   <button id="cwb-group-cancel" type="button" data-cwb-control class="cwb-soft-btn">取消</button>
  </div>`;
 $('cwb-saved-manage-bar').append(groupBar);
 const groupTarget=$('cwb-group-target'),groupName=$('cwb-group-name');
 const collectionGroups=()=>config.collections?.groups||[];
 const findGroup=id=>collectionGroups().find(group=>group.id===id);
 const setChoices=(select,items,groups,value)=>{
  const key=JSON.stringify([items,groups.map(g=>[g.id,g.name])]);
  if(select.dataset.choices!==key){
   select.dataset.choices=key;
   select.replaceChildren(...items.map(([id,name])=>new Option(name,id)));
   if(groups.length){
    const section=document.createElement('optgroup');
    section.label='自定义分组';
    section.append(...groups.map(g=>new Option(g.name,g.id)));
    select.append(section);
   }
  }
  select.value=value;
  select.title=select.selectedOptions[0]?.text||'';
 };
 let groupEdit=null;
 const syncGroupControls=()=>{
  const locked=!!tools.isBusy?.(),target=findGroup(groupTarget.value),members=new Set(target?.ids);
  const ids=[...savedChecked];
  groupTarget.disabled=locked||!target;
  $('cwb-group-add').disabled=locked||!target||!ids.some(id=>!members.has(id));
  $('cwb-group-remove').disabled=locked||!ids.some(id=>members.has(id));
  $('cwb-group-rename').disabled=$('cwb-group-delete').disabled=locked||!target;
  $('cwb-group-editor').hidden=!groupEdit;
  $('cwb-group-actions').hidden=!!groupEdit;
  $('cwb-group-save').textContent=groupEdit?.id?'保存组名':ids.length?'创建并加入 '+ids.length+' 项':'创建';
  $('cwb-group-save').disabled=locked||!groupName.value.trim();
 };
 const editGroup=group=>{
  groupEdit={id:group?.id};
  groupName.value=group?.name||'';
  syncGroupControls();
  groupName.focus({preventScroll:true});
  groupName.select();
 };
 groupTarget.onchange=()=>{
  groupTarget.title=groupTarget.selectedOptions[0]?.text||'';
  syncGroupControls();
 };
 $('cwb-group-create').onclick=()=>editGroup();
 $('cwb-group-rename').onclick=()=>editGroup(findGroup(groupTarget.value));
 $('cwb-group-cancel').onclick=()=>{
  const focus=groupEdit.id?'cwb-group-rename':'cwb-group-create';
  groupEdit=null;
  syncGroupControls();
  $(focus).focus({preventScroll:true});
 };
 groupName.oninput=syncGroupControls;
 groupName.onkeydown=e=>{
  if(e.isComposing||!['Enter','Escape'].includes(e.key))return;
  e.preventDefault();
  e.stopPropagation();
  $(e.key==='Enter'?'cwb-group-save':'cwb-group-cancel').click();
 };
 $('cwb-group-save').onclick=async()=>{
  const result=await busy(async()=>{
   const name=groupName.value.trim(),groupId=groupEdit.id;
   const request=groupId?{op:'rename',groupId,name}:{op:'create',name,ids:[...savedChecked]};
   const response=await send({action:'collection-edit',...request});
   groupEdit=null;
   if(!groupId){
    setChoices(groupTarget,[],response.config.collections.groups,response.groupId);
    savedChecked.clear();
   }
   return response;
  },'保存分组失败');
  if(result?.config)groupTarget.focus({preventScroll:true});
 };
 for(const op of ['add','remove'])$('cwb-group-'+op).onclick=()=>busy(async()=>{
  const result=await send({action:'collection-edit',op,groupId:groupTarget.value,ids:[...savedChecked]});
  savedChecked.clear();
  return result;
 },'更新分组失败');
 $('cwb-group-delete').onclick=()=>busy(async()=>{
  const group=findGroup(groupTarget.value);
  const warning=config.rotation?.groupId===group.id?'自动轮播将停止，请重新选择轮播来源。':'';
  if(!await tools.askChoice('删除分组','删除“'+group.name+'”分组？组内壁纸仍会保留。'+warning,'删除分组'))return {config,cancelled:true,message:'已取消删除分组。'};
  return send({action:'collection-edit',op:'delete',groupId:group.id});
 },'删除分组失败');
 const locate=$('library-relocate');
 let restoreLocateFocus=false;
 const paintPreviewImage=(img,result)=>{
  img.hidden=!result.preview;
  if(result.preview)img.src=result.preview;
  else img.removeAttribute('src');
 };
 const paintSaved=result=>{
  const label=$('library-preview-mode');
  paintPreviewImage($('library-preview-image'),result);
  if(result.sourceMissing){
   locate.hidden=false;
   if(restoreLocateFocus&&!tools.isBusy()){restoreLocateFocus=false;locate.focus({preventScroll:true});}
   $('library-apply').hidden=!!result.missing;
   locate.dataset.cwbVariant=result.missing?'primary':'secondary';
   label.textContent=result.missing?'原文件不可用 · 已移动或删除':'原文件不可用 · 播放副本可用';
  }else if(!result.preview)label.textContent+=result.missing?' · 播放文件不可用':' · 无可用缩略图';
 };
 const locateEntry=async(id,fromLibrary=false)=>{
  const entry=config.library.find(e=>e.id===id),expectedSelection=config.selectedId;
  if(!entry)return;
  const result=await busy(async()=>{
   if(!entry.contentHash){
    await tools.notice('无法核对原文件','旧记录没有内容指纹。请用“导入本地”另存为新壁纸，原记录会保留。');
    return {config,cancelled:true,message:'未修改原记录。'};
   }
   const picked=await send({action:'media-pick'});
   if(picked.cancelled||tools.isCancelled()){await send({action:'import-cancel'}).catch(()=>{});return {config,cancelled:true,message:'已取消重新定位。'};}
   if(!picked.projectToken)throw Error('请只选择一个原文件。');
   return send({action:'media-relocate',selectedId:entry.id,projectToken:picked.projectToken,apply:false,expectedSelection});
  },'重新定位失败',true);
  if(fromLibrary&&!s.querySelector('dialog:modal:not([aria-labelledby="title"])')){
   const focus=result?.cancelled?locate:$('library-apply');
   if(!focus.hidden)focus.focus({preventScroll:true});
   else restoreLocateFocus=!!result?.cancelled;
  }
  return result;
 };
 locate.onclick=()=>locateEntry(savedId,true);
 const cacheKeyFor=entry=>JSON.stringify([entry.id,entry.file,entry.sourcePath,entry.contentHash,entry.projectRoot,entry.sourceKey,entry.mode,entry.engine,entry.limits]);
 const externalPreview=entry=>entry.sourcePath||entry.projectRoot||/^(?:[a-z]:[\\/]|[\\/])/i.test(entry.file);
 const forgetSaved=key=>{savedBytes-=savedCache.get(key)?.preview?.length||0;savedCache.delete(key);};
 const storeSavedPreview=(key,result)=>{
  forgetSaved(key);
  if(!result?.preview||result.missing||result.sourceMissing||result.previewUnavailable||result.preview.length>8*1024*1024)return;
  savedCache.set(key,result);
  savedBytes+=result.preview.length;
  while(savedCache.size>16||savedBytes>8*1024*1024)forgetSaved(savedCache.keys().next().value);
 };
 const reconcilePreviews=refresh=>{
  const valid=new Set(config.library.map(cacheKeyFor));
  for(const key of savedCache.keys())if(!valid.has(key))forgetSaved(key);
  for(const key of savedRequests.keys())if(!valid.has(key)||refresh)savedRequests.delete(key);
  if(refresh){
   // Recheck external files on reopen, even when their recorded paths are unchanged.
   for(const entry of config.library)if(externalPreview(entry))forgetSaved(cacheKeyFor(entry));
   savedGallerySig='';
  }
 };
 const queueThumb=(entry,img)=>{
  const key=cacheKeyFor(entry);
  if(savedCache.has(key))paintPreviewImage(img,savedCache.get(key));
  else if(!savedRequests.has(key)&&savedRequest?.key!==key&&!galleryQueue.some(t=>t.key===key))galleryQueue.push({id:entry.id,key});
 };
 const loadSaved=async task=>{
  const {id,key}=task;
  savedRequests.set(key,task);
  let result;
  try{result=await send({action:'library-preview',selectedId:id});}
  catch{result={preview:null};}
  // A deleted or relocated entry can return after another request reused the same key.
  if(savedRequests.get(key)!==task)return;
  savedRequests.delete(key);
  if(!s.querySelector('dialog')?.open)return;
  storeSavedPreview(key,result);
  if(savedId===id)paintSaved(result);
  const img=savedGallery.querySelector('[data-entry-id="'+CSS.escape(id)+'"] img');
  if(img)paintPreviewImage(img,result);
  pumpGalleryQueue();
 };
 const pumpGalleryQueue=()=>{
  if(!s.querySelector('dialog')?.open)return;
  // Reserve one of the two original request slots for the latest selection.
  if(savedRequest&&savedRequests.size<2){
   const task=savedRequest;
   savedRequest=null;
   const index=galleryQueue.findIndex(t=>t.key===task.key);
   if(index>=0)galleryQueue.splice(index,1);
   loadSaved(task);
  }
  if(galleryQueue.length&&(!savedRequests.size||(savedRequests.size===1&&savedRequests.values().next().value.id===savedId)))loadSaved(galleryQueue.shift());
 };
 let savedFilteredGroups=[],savedPageGroups=[];
 const syncSavedManageControls=()=>{
  const locked=!!tools.isBusy?.(),count=savedChecked.size;
  const pageAllChecked=savedPageGroups.length>0&&savedPageGroups.every(g=>savedChecked.has(g.logicalId));
  $('cwb-saved-manage-toggle').textContent=savedManage?'完成管理':'批量管理';
  $('cwb-saved-manage-toggle').disabled=locked;
  $('cwb-saved-manage-bar').hidden=!savedManage;
  const outside=count?savedFilteredGroups.reduce((n,g)=>n-Number(savedChecked.has(g.logicalId)),count):0;
  $('cwb-saved-manage-status').textContent='已选 '+count+' 项'+(outside?'（筛选外 '+outside+' 项）':'');
  $('cwb-saved-select-page').textContent=pageAllChecked?'取消本页':'全选本页';
  $('cwb-saved-select-page').disabled=locked||!savedPageGroups.length;
  $('cwb-saved-select-all').textContent=savedQuery.trim()||savedScope.value!=='all'?'全选筛选':'全选全部';
  $('cwb-saved-select-all').disabled=locked||!savedFilteredGroups.length;
  $('cwb-saved-select-clear').disabled=locked||!count;
  $('cwb-saved-delete-selected').disabled=locked||!count;
  $('cwb-saved-delete-selected').textContent=count?'删除所选（'+count+'）':'删除所选';
  if(savedManage)syncGroupControls();
 };
 const syncFavorite=(button,group)=>{
  const active=!!config.collections?.favorites?.includes(group.logicalId);
  button.setAttribute('aria-pressed',String(active));
  button.title=active?'取消收藏':'收藏';
  button.setAttribute('aria-label',button.title+' '+group.name);
  button.disabled=!!tools.isBusy?.();
 };
 const syncSavedGallerySelection=()=>{
  const locked=!!tools.isBusy?.();
  for(const btn of savedGallery.querySelectorAll('.cwb-saved-card')){
   const ids=(btn.dataset.groupIds||'').split('|'),groupId=btn.dataset.logicalId;
   const isSelected=!savedManage&&!!savedId&&ids.includes(savedId);
   const isChecked=savedManage&&savedChecked.has(groupId);
   btn.classList.toggle('is-selected',isSelected);
   btn.classList.toggle('is-checked',isChecked);
   btn.setAttribute('aria-pressed',String(savedManage?isChecked:isSelected));
   const mark=btn.querySelector('.cwb-saved-check');
   if(mark){mark.hidden=!savedManage;mark.textContent=isChecked?'✓':'';}
   btn.disabled=locked;
  }
  for(const [index,button]of savedGallery.querySelectorAll('.cwb-favorite').entries())syncFavorite(button,savedPageGroups[index]);
  syncSavedManageControls();
 };
 const renderSavedGallery=()=>{
  const list=tools.libraryGroups(config),locked=!!tools.isBusy?.(),isOpen=!!s.querySelector('dialog')?.open;
  const groups=collectionGroups(),byId=new Map(list.map(g=>[g.logicalId,g]));
  if(!list.length&&!groups.length){savedManage=false;groupEdit=null;savedQuery='';savedPage=0;}
  for(const id of savedChecked)if(!byId.has(id))savedChecked.delete(id);
  savedGalleryWrap.hidden=!list.length&&!groups.length;
  const scopes=[['all','全部壁纸'],['favorites','我的收藏'],['recent','最近使用']];
  const scope=savedScope.value,group=findGroup(scope);
  setChoices(savedScope,scopes,groups,group||scopes.some(([key])=>key===scope)?scope:'all');
  if(groupEdit?.id&&!findGroup(groupEdit.id))groupEdit=null;
  setChoices(groupTarget,groups.length?[]:[['','暂无分组']],groups,findGroup(groupTarget.value)?.id||group?.id||groups[0]?.id||'');
  const scoped=savedScope.value==='all'?list:(group?.ids||config.collections?.[savedScope.value]||[]).map(id=>byId.get(id)).filter(Boolean);
  const q=savedQuery.trim().toLowerCase();
  const filtered=q?scoped.filter(g=>g.name.toLowerCase().includes(q)):scoped;
  const pages=Math.max(1,Math.ceil(filtered.length/SAVED_PAGE_SIZE));
  savedPage=Math.min(Math.max(0,savedPage),pages-1);
  const pageItems=filtered.slice(savedPage*SAVED_PAGE_SIZE,(savedPage+1)*SAVED_PAGE_SIZE);
  savedFilteredGroups=filtered;savedPageGroups=pageItems;
  $('cwb-saved-heading').textContent=savedManage?'批量管理已保存壁纸（点击卡片勾选）':'已保存的壁纸（共 '+filtered.length+' 张 · 点击预览，双击切换）';
  $('cwb-saved-search-bar').hidden=false;
  if($('cwb-saved-search').value!==savedQuery)$('cwb-saved-search').value=savedQuery;
  $('cwb-saved-search').disabled=locked;
  $('cwb-saved-pager').hidden=pages<=1;
  $('cwb-saved-page').textContent=(savedPage+1)+' / '+pages;
  $('cwb-saved-prev').disabled=locked||savedPage===0;
  $('cwb-saved-next').disabled=locked||savedPage>=pages-1;
  const sig=JSON.stringify([savedManage,savedPage,savedScope.value,q,pageItems.map(g=>[g.logicalId,g.id,g.name,cacheKeyFor(g.entry),shortModeLabel(g.entry),needsConfirm(g.entry),g.entries.some(e=>e.id===config.selectedId)])]);
  if(sig===savedGallerySig&&savedGallery.children.length===(pageItems.length||1)){
   syncSavedGallerySelection();
   if(isOpen){
    for(const group of pageItems){
     const btn=savedGallery.querySelector(`[data-saved-id="${CSS.escape(group.id)}"]`),img=btn?.querySelector('img');
     if(img?.hidden)queueThumb(group.entry,img);
    }
    if(galleryQueue.length)pumpGalleryQueue();
   }
   return;
  }
  const focusedCard=s.activeElement?.closest('.cwb-saved-card')?.dataset.savedId;
  savedGallerySig=sig;galleryQueue.length=0;savedGallery.replaceChildren();
  if(!pageItems.length){
   const empty=document.createElement('p');empty.className='cwb-saved-empty';
   empty.textContent=q?'没有匹配的已保存壁纸。':group?'分组里暂无壁纸。在“全部壁纸”中批量勾选后即可加入。':savedScope.value==='favorites'?'点击壁纸上的星标即可收藏。':savedScope.value==='recent'?'手动切换成功的壁纸会出现在这里。':'尚未保存壁纸。';
   savedGallery.append(empty);syncSavedManageControls();return;
  }
  for(const group of pageItems){
   const entry=group.entry,isActive=group.entries.some(e=>e.id===config.selectedId),isSelected=!savedManage&&group.entries.some(e=>e.id===savedId),isChecked=savedManage&&savedChecked.has(group.logicalId),pending=needsConfirm(entry);
   const tile=document.createElement('div');tile.className='cwb-saved-tile';tile.setAttribute('role','listitem');
   const btn=document.createElement('button');btn.type='button';btn.className='cwb-saved-card'+(isSelected?' is-selected':'')+(isActive?' is-active':'')+(isChecked?' is-checked':'');btn.dataset.savedId=group.id;btn.dataset.entryId=entry.id;btn.dataset.groupIds=group.entries.map(e=>e.id).join('|');btn.setAttribute('aria-pressed',String(savedManage?isChecked:isSelected));btn.disabled=locked;btn.title=pending?group.name+'（待首次确认：首次手动应用需确认，确认前不参与轮播）':group.name;
   btn.innerHTML='<div class="cwb-saved-thumb"><img hidden alt="">'+(isActive?'<span class="cwb-saved-active">使用中</span>':'')+'<span class="cwb-saved-check"'+(savedManage?'':' hidden')+'>'+(isChecked?'✓':'')+'</span><span class="cwb-saved-tag">'+shortModeLabel(entry)+(pending?' · 待确认':'')+'</span></div><div class="cwb-saved-info"><span class="cwb-saved-name"></span><span class="cwb-saved-sub"></span></div>';
   btn.querySelector('.cwb-saved-name').textContent=group.name;
   btn.querySelector('.cwb-saved-sub').textContent=pending?modeLabel(entry)+' · 待首次确认':modeLabel(entry);
   if(isOpen)queueThumb(entry,btn.querySelector('img'));
   btn.dataset.logicalId=group.logicalId;
   btn.onclick=()=>{if($('import').disabled)return;if(savedManage){savedChecked.has(group.logicalId)?savedChecked.delete(group.logicalId):savedChecked.add(group.logicalId);syncSavedGallerySelection();return;}selectSaved(group.id,true);};
   btn.ondblclick=()=>{if($('import').disabled||savedManage)return;previewPinned=false;tools.applyLive(group.id);};
   tile.append(btn);
   if(!savedManage){
    const star=control('button','cwb-favorite-'+group.logicalId);
    star.type='button';star.className='cwb-favorite';
    star.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 3.1 6.5 7.1 1-5.1 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5.1-5 7.1-1Z"/></svg>';
    syncFavorite(star,group);
    star.onclick=async()=>{
     const favorite=star.getAttribute('aria-pressed')!=='true';
     const result=await busy(()=>send({action:'collection-edit',op:'favorite',ids:[group.logicalId],favorite}),'更新收藏失败');
     if(result?.config&&!star.isConnected)(savedGallery.querySelector('.cwb-favorite')||savedScope).focus({preventScroll:true});
    };
    tile.append(star);
   }
   savedGallery.append(tile);
   if(group.id===focusedCard)btn.focus({preventScroll:true});
  }
  syncSavedManageControls();
  if(galleryQueue.length)pumpGalleryQueue();
 };
 savedScope.onchange=()=>{
  savedPage=0;
  if(findGroup(savedScope.value)&&!groupEdit)groupTarget.value=savedScope.value;
  renderSavedGallery();
 };
 $('cwb-saved-manage-toggle').onclick=()=>{if(tools.isBusy?.())return;savedManage=!savedManage;if(!savedManage){groupEdit=null;savedChecked.clear();}renderSavedGallery();};
 $('cwb-saved-search').oninput=()=>{savedQuery=$('cwb-saved-search').value;savedPage=0;renderSavedGallery();};
 $('cwb-saved-prev').onclick=()=>{if(savedPage>0){savedPage--;renderSavedGallery();}};
 $('cwb-saved-next').onclick=()=>{savedPage++;renderSavedGallery();};
 $('cwb-saved-select-page').onclick=()=>{if(tools.isBusy?.())return;const all=savedPageGroups.length>0&&savedPageGroups.every(g=>savedChecked.has(g.logicalId));for(const g of savedPageGroups)all?savedChecked.delete(g.logicalId):savedChecked.add(g.logicalId);syncSavedGallerySelection();};
 $('cwb-saved-select-all').onclick=()=>{if(tools.isBusy?.())return;for(const g of savedFilteredGroups)savedChecked.add(g.logicalId);syncSavedGallerySelection();};
 $('cwb-saved-select-clear').onclick=()=>{if(tools.isBusy?.())return;savedChecked.clear();syncSavedGallerySelection();};
 $('cwb-saved-delete-selected').onclick=()=>busy(async()=>{const ids=[...savedChecked];if(!ids.length)throw Error('请先勾选要删除的壁纸');if(!await tools.askChoice('批量删除壁纸','将从 Codex 删除已勾选的 '+ids.length+' 张壁纸及其全部播放版本。\n如当前壁纸被移除，将切换到可用的图片或视频。没有可用项时恢复原生背景。\n原素材保持不变，此操作不可撤销。','删除所选'))return {config,cancelled:true,message:'已取消批量删除。'};const result=await send({action:'delete-batch',ids,allVersions:true});savedChecked.clear();if(!result.config?.library?.length)savedManage=false;return result;},'批量删除失败');
 const selectSaved=(id,pin=false,refresh=false)=>{if(id!==savedId)restoreLocateFocus=false;locate.hidden=true;$('library-apply').hidden=false;if(pin)previewPinned=true;savedId=id;const entry=config.library.find(e=>e.id===id),pending=needsConfirm(entry);$('library').value=entry?.id||'';$('library-preview-name').textContent=tools.libraryGroups(config).find(g=>g.entries.some(e=>e.id===id))?.name||(config.library.length?'请选择壁纸':'尚未导入壁纸');$('library-preview-name').title=$('library-preview-name').textContent;const active=!!entry&&entry.id===config.selectedId;$('library-preview-badge').textContent=entry?(active?'正在使用 · '+modeLabel(entry):pending?'待首次确认 · '+modeLabel(entry):'预览中 · '+modeLabel(entry)):'尚未导入';$('library-preview-badge').dataset.active=String(active);const spec=entry?.limits?`${entry.limits.maxWidth} / ${entry.limits.fps||24} FPS`:'';$('library-preview-mode').textContent=entry?[entry.mode==='webwallgl'?'WebGL 沙箱场景':entry.mode==='realtime'?(entry.engine==='chromium-web'?'本地网页脚本':'原版引擎渲染'):modeLabel(entry),spec,pending?'首次手动应用需确认，确认前不参与轮播':''].filter(Boolean).join(' · '):'导入后可在这里预览与应用';$('library-apply').textContent=active?'当前已应用':pending?'确认并切换':'确定切换';$('library-apply').dataset.applied=String(active);$('library-preview-image').hidden=true;for(const key of ['library-delete'])$(key).disabled=!entry||$('import').disabled;$('library-apply').disabled=!entry||$('import').disabled;
  if(!pin)reconcilePreviews(refresh);
  savedRequest=null;
  if(entry&&s.querySelector('dialog')?.open){
   const key=cacheKeyFor(entry);
   if(pin&&externalPreview(entry))forgetSaved(key);
   if(savedCache.has(key))paintSaved(savedCache.get(key));
   else if(!savedRequests.has(key))savedRequest={id,key};
  }
  if($('library-preview-image').hidden)$('library-preview-image').removeAttribute('src');
  renderSavedGallery();
  pumpGalleryQueue();
 };
 $('library-apply').onclick=()=>{const id=savedId;previewPinned=false;if(id)tools.applyLive(id);};$('library-delete').onclick=()=>busy(()=>tools.deleteWallpaper($('library').value));

 const selectedPreview=document.createElement('div');selectedPreview.id='cwb-import-preview';selectedPreview.className='cwb-preview';selectedPreview.innerHTML='<div class="cwb-preview-head"><img id="cwb-selected-image" hidden alt="选中项目缩略预览"><strong id="cwb-selected-name">请选择壁纸</strong></div>';$('engine-search').parentElement.after(selectedPreview);selectedPreview.append($('engine-selection'),$('engine-render-mode').parentElement,$('engine-import-actions'));
 const importedStatus=document.createElement('p');importedStatus.id='cwb-selected-import-state';importedStatus.setAttribute('role','status');selectedPreview.querySelector('.cwb-preview-head').after(importedStatus);
 $('engine-library').addEventListener('change',()=>{const current=engineItems.find(item=>item.token===$('engine-library').value);importedStatus.textContent=current?(isImported(current)?'已导入到“我的壁纸”':'尚未导入'):'';});
 let currentPageItems=[],currentFilteredItems=[],currentViewHidden=false;
 const selectableOf=list=>currentViewHidden?list:list.filter(item=>!isImported(item));
 const batchBar=document.createElement('div');batchBar.className='cwb-row';batchBar.innerHTML='<span id="cwb-batch-status" role="status">已勾选 0 项</span><button id="cwb-batch-select-page" type="button" class="cwb-soft-btn" data-cwb-control>全选本页</button><button id="cwb-batch-select-filtered" type="button" class="cwb-soft-btn" data-cwb-control>全选筛选未导入</button><button id="cwb-batch-import" type="button" data-cwb-control>批量保存勾选项</button><button id="cwb-batch-clear" type="button" data-cwb-control>清空勾选</button>';selectedPreview.append(batchBar);
 const syncImportButtons=()=>{const locked=$('import').disabled||!!tools.isBusy?.(),count=checked.size,current=engineItems.find(e=>e.token===$('engine-library').value);const pageTargets=selectableOf(currentPageItems),filteredTargets=selectableOf(currentFilteredItems),pageAllChecked=pageTargets.length>0&&pageTargets.every(item=>checked.has(item.id));$('engine-render-mode').parentElement.hidden=!(['scene','web'].includes(current?.type)||engineItems.some(e=>checked.has(e.id)&&['scene','web'].includes(e.type)));$('cwb-batch-status').textContent='已勾选 '+count+' 项'+(count>=100?'（已达单次 100 项上限）':'');$('cwb-batch-select-page').textContent=pageAllChecked?'取消本页':'全选本页';$('cwb-batch-select-page').disabled=locked||!pageTargets.length;$('cwb-batch-select-filtered').textContent=currentViewHidden?'全选筛选（最多100）':'全选筛选未导入'+(filteredTargets.length?'（'+Math.min(filteredTargets.length,100)+'）':'');$('cwb-batch-select-filtered').disabled=locked||!filteredTargets.length;$('cwb-batch-import').disabled=!count||locked;$('cwb-batch-clear').disabled=!count||locked;$('cwb-batch-import').textContent=count?([...checked].every(id=>failedIds.has(id))?'仅重试失败的 '+count+' 项':'批量保存 '+count+' 项'):'批量保存勾选项';$('engine-import').textContent='导入当前项并应用';$('engine-save').textContent='仅保存当前项';};
 const importChecked=()=>busy(async()=>{const items=engineItems.filter(item=>checked.has(item.id));if(!items.length)throw Error('请勾选需要导入的壁纸');if(items.length>100)throw Error('每次最多批量导入100项，请分批选择');const realtimeCount=items.filter(item=>['scene','web'].includes(item.type)).length,mediaCount=items.length-realtimeCount,parts=[];if(mediaCount)parts.push('图片/视频 '+mediaCount+' 项（需预检并生成播放副本）');if(realtimeCount)parts.push('实时壁纸 '+realtimeCount+' 项（快速保存元数据）');const body='本次共 '+items.length+' 项：'+parts.join('，')+'。\n将逐项保存到“我的壁纸”，保持当前背景；重复项自动跳过并汇总。'+(realtimeCount?'\n未勾选下方授权时，实时壁纸将保存为待首次确认，确认前不参与轮播。':'');const choice=tools.askChoiceOption?await tools.askChoiceOption('批量导入 '+items.length+' 项',body,{accept:'开始保存',checkboxLabel:realtimeCount?'同时授权这 '+realtimeCount+' 个实时壁纸运行（将执行作者脚本/渲染，确认后可直接参与轮播，无需逐个确认）':''}):{confirmed:await tools.askChoice('批量导入 '+items.length+' 项',body,'开始保存'),checked:false};if(!choice.confirmed)return {config,message:'已取消批量导入。'};const authorizeRealtime=!!choice.checked,mode=$('engine-render-mode').value,profile=tools.chosenProfile(),summary={imported:[],duplicates:[],relocations:[],failed:[]};let lastConfig=config,stopped=false;for(const [index,item]of items.entries()){if(tools.isCancelled?.())break;tools.message('正在保存 '+(index+1)+' / '+items.length+'：'+item.title);try{const isRealtime=['scene','web'].includes(item.type);let result=await send({action:'wallpaper-engine',projectToken:item.token,apply:false,renderMode:isRealtime?mode:'auto',profile,duplicatePolicy:'skip',...(isRealtime&&authorizeRealtime?{authorizeRealtime:true}:{})});result=await tools.settle(result);if(result.cancelled){stopped=true;break;}if(result.config)lastConfig=result.config;if(result.relocationPending)summary.relocations.push(result.relocationPending);else if(result.duplicateSkipped)summary.duplicates.push(item.title);else summary.imported.push(item.title);checked.delete(item.id);failedIds.delete(item.id);}catch(error){if(error.code==='IMPORT_CANCELLED'||tools.isCancelled?.())break;failedIds.add(item.id);summary.failed.push(item.title+'：'+error.message);}}config=lastConfig;const lines=['已导入 '+summary.imported.length+' 项；重复跳过 '+summary.duplicates.length+' 项；失败 '+summary.failed.length+' 项。'];if(authorizeRealtime&&realtimeCount)lines.push('本批次实时壁纸已授予运行确认，可直接参与轮播。');if(summary.relocations.length){lines[0]+=' 待重新定位 '+summary.relocations.length+' 项。';lines.push('待重新定位：'+summary.relocations.slice(0,12).join('、')+'。请单独选中壁纸并重新定位。');}if(summary.duplicates.length)lines.push('重复项：'+summary.duplicates.slice(0,12).join('、'));if(summary.failed.length)lines.push('失败项：\n'+summary.failed.slice(0,12).join('\n'));if(stopped||tools.isCancelled?.())lines.push('批次已取消，成功项保留；未完成项仍勾选。');await tools.notice('批量导入结果',lines.join('\n'));return {config:lastConfig,message:lines[0]};},'批量保存失败',true);
 $('cwb-batch-select-page').onclick=()=>{if(tools.isBusy?.())return;const targets=selectableOf(currentPageItems);if(!targets.length)return;const allChecked=targets.every(item=>checked.has(item.id));let capped=false;if(allChecked){for(const item of targets)checked.delete(item.id);}else{for(const item of targets){if(!checked.has(item.id)){if(checked.size>=100){capped=true;break;}checked.add(item.id);}}}renderLibrary();if(capped)tools.message('已达到单次最多勾选 100 项的上限；导完当前批次后筛选“未导入”可继续下一批。');};
 $('cwb-batch-select-filtered').onclick=()=>{if(tools.isBusy?.())return;const targets=selectableOf(currentFilteredItems);if(!targets.length)return;let capped=false;for(const item of targets){if(!checked.has(item.id)){if(checked.size>=100){capped=true;break;}checked.add(item.id);}}renderLibrary();if(capped||targets.length>100)tools.message('已勾选 '+checked.size+' 项（达到单次 100 项上限；导完后筛选“未导入”可继续下一批）。');};
 $('cwb-batch-import').onclick=importChecked;$('cwb-batch-clear').onclick=()=>{checked.clear();failedIds.clear();renderLibrary();syncImportButtons();};
 const inspect=(item,inspection,loading)=>{selectedToken=item?.token;$('cwb-selected-name').textContent=item?.title||'请选择壁纸';$('cwb-selected-image').hidden=true;if(!item)return;const token=item.token;loadPreview(item).then(result=>{if(selectedToken===token&&result.preview){$('cwb-selected-image').src=result.preview;$('cwb-selected-image').hidden=false;}}).catch(()=>{});const badge=$('cwb-badge-'+item.token);if(badge)badge.textContent=loading?'检测中…':inspection?.label||'待检测';};

 const segmentedSyncs=[];
 const attachSegmented=(selectEl,shortMap)=>{
  if(!selectEl||selectEl.dataset.cwbSegmented)return;
  selectEl.dataset.cwbSegmented='1';selectEl.hidden=true;
  const seg=document.createElement('div');seg.className='cwb-seg';seg.setAttribute('role','group');
  const sync=()=>{
   for(const btn of seg.children){
    const active=btn.dataset.value===selectEl.value;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-pressed',String(active));
    btn.disabled=!!selectEl.disabled||!!tools.isBusy?.();
   }
  };
  for(const opt of selectEl.options){
   const btn=document.createElement('button');btn.type='button';btn.className='cwb-seg-btn';btn.dataset.value=opt.value;btn.dataset.cwbControl='';btn.id=selectEl.id+'-seg-'+opt.value;
   btn.textContent=shortMap?.[opt.value]||opt.textContent;
   btn.onclick=()=>{if(selectEl.disabled||tools.isBusy?.())return;if(selectEl.value!==opt.value){selectEl.value=opt.value;selectEl.dispatchEvent(new Event('change'));}sync();};
   seg.append(btn);
  }
  selectEl.after(seg);selectEl.addEventListener('change',sync);segmentedSyncs.push(sync);sync();
 };

 const author=document.createElement('details');author.className='cwb-feature';author.id='cwb-author-properties';
 author.innerHTML='<summary>当前壁纸的作者属性</summary>';
 const authorStatus=document.createElement('p');authorStatus.id='cwb-author-status';authorStatus.setAttribute('role','status');const authorFields=document.createElement('div');authorFields.id='cwb-author-fields';const authorReset=control('button','cwb-author-reset');authorReset.type='button';authorReset.className='cwb-soft-btn';authorReset.textContent='恢复作者默认值';author.append(authorStatus,authorFields,authorReset);
 $('surface-options').before(author);
 let authorKey=null,authorGeneration=0,authorTargetId=null;
 const currentAuthorKey=()=>config.selectedId+'|'+JSON.stringify(config.library.find(e=>e.id===config.selectedId)?.userProperties||{});
 const drawAuthor=model=>{
  const targetId=config.selectedId;authorTargetId=targetId;const focus=s.activeElement?.id;authorFields.replaceChildren();authorStatus.textContent=model.mode==='webwallgl'?'修改后应用到GPU场景；不改变本项目外观预设。':model.engine==='chromium-web'?'修改仅保存，下次网页重新加载时生效。':'当前为视频/图片或原版兼容；修改仅保存，切到GPU场景后生效。';if(model.total>200)authorStatus.textContent+=' 仅显示前200个属性。';
  for(const def of model.definitions||[]){if(!def.visible)continue;if(!def.editable){const note=document.createElement('p');note.textContent=def.text+(def.ptype==='text'||def.ptype==='group'?'':'（此类型暂不支持调整）');authorFields.append(note);continue;}
   const label=document.createElement('label');label.textContent=def.text;label.title=def.name;const input=control(def.ptype==='combo'?'select':'input','cwb-author-'+encodeURIComponent(def.name));
   if(def.ptype==='bool'){input.type='checkbox';input.checked=!!def.value;}
   if(def.ptype==='slider'){input.type='number';if(def.min!==undefined)input.min=def.min;if(def.max!==undefined)input.max=def.max;input.step=def.step||'any';input.value=def.value;}
   if(def.ptype==='color'){input.type='color';const parts=String(def.value||'0 0 0').trim().split(/\s+/).map(Number);input.value='#'+parts.slice(0,3).map(n=>Math.max(0,Math.min(255,Math.round(n*255))).toString(16).padStart(2,'0')).join('');}
   if(def.ptype==='combo')for(const [index,option]of (def.options||[]).entries()){const item=document.createElement('option');item.value=String(index);item.textContent=option.label;item.selected=JSON.stringify(option.value)===JSON.stringify(def.value);input.append(item);}
   input.disabled=!!tools.isBusy?.();label.append(input);authorFields.append(label);
   input.onchange=()=>{if(config.selectedId!==targetId){authorStatus.textContent='壁纸已切换，请等待当前属性读取完成。';return;}return busy(async()=>{const value=def.ptype==='bool'?input.checked:def.ptype==='slider'?Number(input.value):def.ptype==='combo'?def.options[Number(input.value)]?.value:[1,3,5].map(index=>Math.round(parseInt(input.value.slice(index,index+2),16)/255*1000)/1000).join(' ');const result=await send({action:'wallpaper-properties-save',selectedId:targetId,values:{[def.name]:value}});if(result.config)config=result.config;authorKey=currentAuthorKey();drawAuthor(result.properties);return result;});};
  }
  authorReset.disabled=!!tools.isBusy?.()||!(model.definitions||[]).some(d=>d.overridden);if(!(model.definitions||[]).length)authorStatus.textContent='这张壁纸没有作者定义的属性。';if(focus&&$(focus)&&!$(focus).disabled)$(focus).focus({preventScroll:true});
 };
 const loadAuthor=async(force=false)=>{if(!author.open)return;const group=tools.libraryGroups(config).find(g=>g.entries.some(e=>e.id===config.selectedId));if(!group?.entries.some(e=>e.projectRoot)){authorGeneration++;authorKey=null;authorTargetId=null;authorFields.replaceChildren();authorStatus.textContent='当前壁纸没有完整项目引用，无法读取作者属性。';authorReset.disabled=true;return;}const key=currentAuthorKey();if(!force&&authorKey===key)return;authorKey=key;authorTargetId=null;authorFields.replaceChildren();authorReset.disabled=true;const generation=++authorGeneration;authorStatus.textContent='正在读取当前壁纸的作者属性…';try{const result=await send({action:'wallpaper-properties-read',selectedId:config.selectedId});if(generation===authorGeneration&&key===currentAuthorKey())drawAuthor(result.properties);}catch(error){if(generation===authorGeneration){authorFields.replaceChildren();authorStatus.textContent=error.message;authorReset.disabled=true;authorKey=null;}}};
 author.addEventListener('toggle',()=>{if(author.open)loadAuthor(true);});authorReset.onclick=()=>{const targetId=authorTargetId;if(!targetId||targetId!==config.selectedId)return;return busy(async()=>{const result=await send({action:'wallpaper-properties-reset',selectedId:targetId});if(result.config)config=result.config;authorKey=currentAuthorKey();drawAuthor(result.properties);return result;});};

 // Appearance & FX containers (Appearance -> Tab 2, FX -> Tab 4, matching prototype)
 const visual=document.createElement('div');visual.id='cwb-visual-options';visual.className='cwb-section-stack';
 const fields=document.createElement('div');fields.id='cwb-visual';visual.append(fields);
 $('surface-options').before(visual);
 const fxSection=document.createElement('div');fxSection.id='cwb-fx-section';fxSection.className='cwb-section-stack';
 $('surface-options').before(fxSection);

 const definitions=[['theme','透明界面配色',['auto','light','dark'],'自动根据当前壁纸明暗切换前景色'],['glassBlur','玻璃模糊强度',0,24,1],['glassOpacity','玻璃不透明度',.2,1,.05],['brightness','壁纸亮度',.25,1.5,.05],['wallpaperBlur','壁纸模糊',0,20,1],['fontFamily','界面字体',['inherit','system-ui','Microsoft YaHei','KaiTi','SimSun']],['codeFontFamily','代码字体',['inherit','Consolas','Cascadia Code','monospace']],['fontSize','界面字号',12,22,1],['parallax','背景视差位移',0,30,1],['speed','视频播放速度',.25,2,.25],['transitionMs','切换淡入时长',0,1000,50],['flip','水平翻转壁纸','boolean'],['volume','WebGL 场景音量',0,1,.05],['fxEnabled','启用光标交互特效','boolean','关闭后自动收起细项参数，保持界面清爽'],['fxClick','显示点击效果','boolean'],['fxTrail','显示光标拖尾','boolean'],['fxClickStyle','点击样式',['ripple','spark','both']],['fxTrailStyle','拖尾样式',['comet','dust']],['fxColorMode','特效配色',['accent','rainbow','custom']],['fxColor','自定义特效颜色','color'],['fxClickSize','点击半径',40,400,10],['fxClickGlow','点击光晕',0,100,5],['fxTrailLength','拖尾时长',80,2000,20],['fxTrailWidth','拖尾粗细',1,12,1],['fxTrailGlow','拖尾光晕',0,100,5],['fxOpacity','特效不透明度',10,100,5],['fxBlend','特效混合',['auto','screen','normal','lighten']]];
 const labels={auto:'跟随壁纸',light:'浅色',dark:'深色',inherit:'跟随原生','system-ui':'系统界面字体','Microsoft YaHei':'微软雅黑',KaiTi:'楷体',SimSun:'宋体',ripple:'涟漪',spark:'星火',both:'两者',comet:'彗星',dust:'星尘',accent:'跟随壁纸',rainbow:'彩虹',custom:'自定义',screen:'滤色',normal:'普通',lighten:'变亮'};
 const formatVisualValue=(key,value)=>{
  const n=Number(value);if(!Number.isFinite(n))return '';
  if(['glassBlur','wallpaperBlur','fontSize','parallax','fxClickSize','fxTrailWidth'].includes(key))return Math.round(n)+'px';
  if(['glassOpacity','brightness','volume'].includes(key))return Math.round(n*100)+'%';
  if(['fxClickGlow','fxTrailGlow','fxOpacity','reading'].includes(key))return Math.round(n)+'%';
  if(key==='speed')return n.toFixed(2).replace(/\.00$/,'')+'×';
  if(['transitionMs','fxTrailLength'].includes(key))return Math.round(n)+'ms';
  return String(n);
 };
 const syncSliderVisual=(input,key)=>{const min=Number(input.min||0),max=Number(input.max||100),val=Number(input.value||0);input.style.setProperty('--cwb-range-pct',(max>min?Math.max(0,Math.min(100,((val-min)/(max-min))*100)):0)+'%');const out=input.parentElement?.querySelector('output');if(out)out.textContent=formatVisualValue(key,input.value);};
 const visualSegMaps={theme:{auto:'跟随壁纸',light:'浅色',dark:'深色'},fxClickStyle:{ripple:'涟漪',spark:'星火',both:'两者'},fxTrailStyle:{comet:'彗星',dust:'星尘'},fxColorMode:{accent:'跟随壁纸',rainbow:'彩虹',custom:'自定义'},fxBlend:{auto:'自动',screen:'滤色',normal:'普通',lighten:'变亮'}};
 const makeGroup=(parent,title)=>{const cap=document.createElement('p');cap.className='cwb-group-label';cap.textContent=title;const box=document.createElement('div');box.className='cwb-inset-group';parent.append(cap,box);return box;};
 const preferences=makeGroup(fields,'阅读与偏好');
 const scopeRow=document.createElement('div');scopeRow.id='cwb-preference-row';scopeRow.className='cwb-setting-row';
 scopeRow.innerHTML='<span class="cwb-row-meta"><span class="cwb-row-title">设置范围</span><span class="cwb-row-desc" id="cwb-scope-note"></span></span>'+
  '<span class="cwb-row-ctrl"><span role="group" aria-label="设置范围" class="cwb-seg">'+
  '<button type="button" class="cwb-seg-btn" id="cwb-scope-global" data-cwb-control>跟随全局</button>'+
  '<button type="button" class="cwb-seg-btn" id="cwb-scope-local" data-cwb-control>此壁纸单独设置</button></span></span>';
 const scopePreset=document.createElement('div');scopePreset.className='cwb-setting-row';scopePreset.hidden=true;
 scopePreset.innerHTML='<label class="cwb-row-title" for="cwb-scope-preset">从预设开始</label>'+
  '<span class="cwb-row-ctrl"><select id="cwb-scope-preset" data-cwb-control></select>'+
  '<button type="button" id="cwb-scope-apply" class="cwb-soft-btn" data-cwb-control>应用</button></span>';
 preferences.append(scopeRow,scopePreset);
 const setScope=async(local,presetId)=>{
  if(tools.isBusy?.())return;
  const selectedId=config.selectedId,localPreferences=!!config.localPreferences;
  if(!selectedId||local===localPreferences&&!presetId)return;
  if(!local&&!await tools.askChoice('恢复跟随全局','清除此壁纸的单独外观、阅读和频谱设置。保留各渲染版本的画质与帧率。','恢复跟随全局'))return;
  await busy(async()=>{
   const result=await send({action:'preference-scope',selectedId,localPreferences,local,presetId});
   return {...result,message:presetId?'已应用到此壁纸。':local?'后续外观调整仅用于此壁纸。':'已恢复跟随全局。'};
  });
 };
 $('cwb-scope-local').onclick=()=>setScope(true);
 $('cwb-scope-global').onclick=()=>setScope(false);
 $('cwb-scope-apply').onclick=()=>setScope(true,$('cwb-scope-preset').value);
 const refreshScope=()=>{
  const local=!!config.localPreferences,entry=config.library.find(item=>item.id===config.selectedId);
  for(const [key,active]of [['global',!local],['local',local]]){
   const button=$('cwb-scope-'+key);button.classList.toggle('active',active);
   button.setAttribute('aria-pressed',String(active));button.disabled=!entry;
  }
  $('cwb-scope-global').title=local?'恢复跟随全局':'修改全局设置';
  const note=$('cwb-scope-note');
  note.textContent=entry?'当前壁纸 · '+(entry.name||'未命名壁纸'):'应用壁纸后可单独设置';
  note.title=note.textContent;
  const shadeLabel=$('cwb-shade-row')?.querySelector('.cwb-row-title');
  if(shadeLabel)shadeLabel.textContent=local?'遮罩浓度 · 仅此壁纸':'遮罩浓度 · 全局';
  scopePreset.hidden=!local||!config.presets?.length;
  if(!scopePreset.hidden){
   const select=$('cwb-scope-preset'),previous=select.value;
   select.replaceChildren(...config.presets.map(p=>new Option(p.name,p.id)));
   if(config.presets.some(p=>p.id===previous))select.value=previous;
  }
  for(const key of ['fxEnabled','fxClick','fxTrail','volume','parallax','speed']){
   const input=$('visual-'+key);if(!input)continue;
   const locked=local&&config.globalVisual&&Object.hasOwn(config.globalVisual,key)&&!config.globalVisual[key];
   const unsupported=key==='volume'&&entry?.mode!=='webwallgl'||key==='speed'&&local&&!entry?.mime?.startsWith('video/');
   input.disabled=!!(locked||unsupported);
   if(key!=='volume'||locked)input.title=locked?'全局已关闭此项':unsupported?'此壁纸不支持此项':'';
  }
  const fps=$('cwb-media-audio-fps');
  fps.title=local&&entry?.mode==='webwallgl'?'频谱上限仅用于此壁纸，音频开关始终全局生效':'音频开关与频谱上限全局生效';
 };
 const reading=document.createElement('div');
 reading.className='cwb-setting-row';reading.id='cwb-reading-row';
 reading.innerHTML='<span class="cwb-row-meta"><span class="cwb-row-title">阅读模式</span><span class="cwb-row-desc" id="cwb-reading-note"></span></span>'+
  '<span class="cwb-row-ctrl"><span role="group" aria-label="阅读模式" class="cwb-seg"></span>'+
  '<button type="button" id="cwb-reading-more" class="cwb-soft-btn" aria-expanded="false" aria-controls="cwb-reading-details">调节</button></span>';
 const details=document.createElement('div');details.id='cwb-reading-details';details.hidden=true;
 details.innerHTML='<div id="cwb-reading-preview" aria-label="阅读底色示例">'+
  '<div data-preview="strength">湖面映着远山，日落后会渐渐起雾。</div>'+
  '<div data-preview="dotIncoming">明天几点出发？</div><div data-preview="dotOutgoing">早上八点。</div>'+
  '<div data-preview="composer">输入消息…</div><span data-preview="menus">复制</span></div>'+
  '<p class="cwb-inline-note">底色越实，背景越淡。临时阅读可用 Ctrl + Alt + Shift + R 切换。</p>';
 preferences.append(reading,details);
 const modes={off:'关闭',auto:'自动',temporary:'临时'};
 const defaults={strength:75,dotIncoming:75,dotOutgoing:75,composer:60,menus:85};
 const labelsReading={strength:'长回复、代码与公式',dotIncoming:'Dot 收到的气泡',dotOutgoing:'Dot 发出的气泡',composer:'输入框',menus:'菜单与弹窗'};
 const previewReading=()=>{
  const dark=host.dataset.cwbTheme==='dark';
  const palette=config.palette?.dark===dark?config.palette:dark?{r:30,g:38,b:49}:{r:239,g:240,b:245};
  for(const el of details.querySelectorAll('[data-preview]')){
   const key=el.dataset.preview,outgoing=key==='dotOutgoing';
   const alpha=Math.max(window.__cwbReading?.temporary ? .9 : 0,Number($('cwb-read-'+key).value)/100);
   el.style.backgroundColor='rgba('+(outgoing?'32,70,109':[palette.r,palette.g,palette.b].join(','))+','+alpha+')';
   el.style.color=outgoing&&(dark||alpha>=.55)?'white':dark?'#e9eff5':'#15212c';
  }
 };
 const refreshReading=()=>{
  const active=window.__cwbReading?.temporary?'temporary':config.reading?.mode||'off';
  for(const key of Object.keys(modes)){
   const button=$('cwb-reading-'+key);
   button.classList.toggle('active',active===key);
   button.setAttribute('aria-pressed',String(active===key));
  }
  $('cwb-reading-note').textContent=active==='temporary'?'仅此窗口，再点临时退出':active==='auto'?'加强长回复、代码和公式的底色':'保留原有聊天底色';
  for(const [key,value]of Object.entries(defaults)){
   const input=$('cwb-read-'+key);
   input.value=config.reading?.[key]??value;
   syncSliderVisual(input,'reading');
  }
  if(!details.hidden)previewReading();
 };
 for(const [key,title]of Object.entries(modes)){
  const btn=control('button','cwb-reading-'+key);btn.type='button';btn.className='cwb-seg-btn';btn.textContent=title;
  if(key==='temporary'){btn.title='切换临时阅读 · Ctrl + Alt + Shift + R';btn.setAttribute('aria-keyshortcuts','Control+Alt+Shift+R');}
  btn.onclick=async()=>{
   const api=window.__cwbReading;
   if(key==='temporary'){
    if(!api){tools.message('请先应用壁纸，再开启临时阅读。');return;}
    api.setTemporary(!api.temporary);return;
   }
   if((config.reading?.mode||'off')!==key&&!await busy(()=>send({action:'reading',values:{mode:key}})))return;
   window.__cwbReading?.setTemporary(false);
   refreshReading();
  };
  reading.querySelector('.cwb-seg').append(btn);
 }
 for(const [key,title]of Object.entries(labelsReading)){
  const row=document.createElement('label');row.className='cwb-setting-row cwb-range-field';
  const caption=document.createElement('span');caption.className='cwb-row-title';caption.textContent=title;
  const wrap=document.createElement('span');wrap.className='cwb-row-ctrl cwb-slider-wrap';
  const input=control('input','cwb-read-'+key);input.type='range';input.min=0;input.max=100;input.step=1;
  input.setAttribute('aria-label',title+'底色不透明度');
  input.oninput=()=>{syncSliderVisual(input,'reading');previewReading();};
  input.onchange=()=>busy(()=>send({action:'reading',values:{[key]:input.valueAsNumber}}));
  wrap.append(input,document.createElement('output'));row.append(caption,wrap);details.append(row);
 }
 $('cwb-reading-more').onclick=()=>{
  const btn=$('cwb-reading-more');
  details.hidden=!details.hidden;btn.setAttribute('aria-expanded',String(!details.hidden));btn.textContent=details.hidden?'调节':'收起';
  if(!details.hidden)previewReading();
 };
 window.addEventListener('cwb-reading-change',refreshReading);
 const disposePanel=host.__cwbDispose;
 host.__cwbDispose=()=>{window.removeEventListener('cwb-reading-change',refreshReading);disposePanel?.();};
 const gGlass=makeGroup(fields,'界面主题与玻璃质感'),gMedia=makeGroup(fields,'字体与动态细节'),gFx=makeGroup(fxSection,'光标点击与拖尾特效');
 const fxChildren=document.createElement('div');fxChildren.id='cwb-fx-children';fxChildren.className='cwb-fx-children';
 const fxChildKeys=new Set(['fxClick','fxTrail','fxClickStyle','fxTrailStyle','fxColorMode','fxColor','fxClickSize','fxClickGlow','fxTrailLength','fxTrailWidth','fxTrailGlow','fxOpacity','fxBlend']);
 const glassKeys=new Set(['theme','glassBlur','glassOpacity','brightness','wallpaperBlur']);
 for(const [key,title,type,maxOrDesc,step]of definitions){
  const isRange=!Array.isArray(type)&&type!=='boolean'&&type!=='color';
  const desc=!isRange&&typeof maxOrDesc==='string'?maxOrDesc:'';
  const label=document.createElement('label');label.className='cwb-setting-row';
  const meta=document.createElement('span');meta.className='cwb-row-meta';
  const nameSpan=document.createElement('span');nameSpan.className='cwb-row-title';nameSpan.textContent=title;meta.append(nameSpan);
  if(desc){const d=document.createElement('span');d.className='cwb-row-desc';d.textContent=desc;meta.append(d);}
  label.append(meta);
  const ctrlWrap=document.createElement('span');ctrlWrap.className='cwb-row-ctrl';
  const input=control(Array.isArray(type)?'select':'input','visual-'+key);
  if(Array.isArray(type)){for(const value of type){const option=document.createElement('option');option.value=value;option.textContent=key==='fxBlend'&&value==='auto'?'自动（随壁纸明暗）':labels[value]||value;input.append(option);}ctrlWrap.append(input);}
  else if(type==='boolean'){label.classList.add('cwb-switch-field');input.type='checkbox';ctrlWrap.append(input);}
  else if(type==='color'){input.type='color';ctrlWrap.append(input);}
  else{label.classList.add('cwb-range-field');ctrlWrap.classList.add('cwb-slider-wrap');input.type='range';input.min=type;input.max=maxOrDesc;input.step=step;input.oninput=()=>syncSliderVisual(input,key);const out=document.createElement('output');out.id='visual-'+key+'-val';ctrlWrap.append(input,out);}
  label.append(ctrlWrap);
  if(glassKeys.has(key))gGlass.append(label);
  else if(key==='fxEnabled')gFx.append(label);
  else if(fxChildKeys.has(key))fxChildren.append(label);
  else gMedia.append(label);
  if(visualSegMaps[key])attachSegmented(input,visualSegMaps[key]);
  input.onchange=()=>busy(()=>send({action:'visual',values:{[key]:type==='boolean'?input.checked:Array.isArray(type)||type==='color'?input.value:Number(input.value)}}));
 }
 const fxHint=document.createElement('p');fxHint.id='cwb-fx-hint';fxHint.className='cwb-inline-note';fxHint.textContent='这组特效叠加在壁纸上。回到 Codex 主窗口，移动光标或点击空白处即可预览。';
 gFx.append(fxHint,fxChildren);
 const syncFxVisibility=()=>{const on=!!$('visual-fxEnabled').checked;fxChildren.hidden=!on;fxHint.hidden=!on;};
 $('visual-fxEnabled').addEventListener('change',syncFxVisibility);
 for(const key of ['fxEnabled','fxClick','fxTrail'])$('visual-'+key).setAttribute('aria-describedby',fxHint.id);
 const audioHint=document.createElement('p');audioHint.id='cwb-volume-hint';audioHint.className='cwb-inline-note';audioHint.textContent='WebGL 壁纸自带音轨音量（0 静音，100% 全音量）；系统音频请在 Windows 音量混合器调节。';
 $('visual-volume').setAttribute('aria-describedby',audioHint.id);
 gMedia.append(audioHint);

 const presets=document.createElement('div');presets.id='cwb-preset-options';presets.className='cwb-inset-group';
 presets.innerHTML='<div class="cwb-setting-row cwb-row-stack"><span class="cwb-row-meta"><span class="cwb-row-title">保存或分享当前外观</span><span class="cwb-row-desc">仅包含外观参数，不含素材路径或账号信息</span></span><span class="cwb-row-ctrl cwb-ctrl-wrap"><input id="cwb-preset-name" data-cwb-control maxlength="80" value="我的外观" aria-label="预设名称"><button id="cwb-preset-save" type="button" class="cwb-soft-btn" data-cwb-control>保存</button><button id="cwb-preset-export" type="button" class="cwb-soft-btn" data-cwb-control>导出</button><button id="cwb-preset-import" type="button" class="cwb-soft-btn" data-cwb-control>导入</button></span></div><div class="cwb-setting-row cwb-row-stack"><span class="cwb-row-meta"><span class="cwb-row-title">已保存预设</span></span><span class="cwb-row-ctrl cwb-ctrl-wrap"><select id="cwb-presets" data-cwb-control aria-label="已保存预设"></select><button id="cwb-preset-apply" type="button" class="cwb-soft-btn" data-cwb-control>应用</button><button id="cwb-preset-delete" type="button" data-cwb-control>删除</button></span></div><input id="cwb-preset-file" type="file" accept="application/json,.json" hidden>';
 $('surface-options').before(presets);
 $('cwb-preset-save').onclick=()=>busy(()=>send({action:'preset-save',name:$('cwb-preset-name').value}));
 $('cwb-preset-export').onclick=()=>busy(async()=>{const result=await send({action:'preset-export',name:$('cwb-preset-name').value}),url=URL.createObjectURL(new Blob([result.preset],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='codex-wallpaper-preset.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return {message:'外观预设已导出。'};});
 $('cwb-preset-import').onclick=()=>$('cwb-preset-file').click();$('cwb-preset-file').onchange=()=>busy(async()=>{const file=$('cwb-preset-file').files[0];if(!file)return {};if(file.size>65536)throw Error('预设文件超过64KB');const result=await send({action:'preset-import',json:await file.text()});$('cwb-preset-file').value='';return result;});
 $('cwb-preset-apply').onclick=()=>busy(()=>send({action:'preset-apply',presetId:$('cwb-presets').value}));$('cwb-preset-delete').onclick=()=>busy(()=>send({action:'preset-delete',presetId:$('cwb-presets').value}));

 const rotation=document.createElement('div');rotation.id='cwb-rotation-options';rotation.className='cwb-inset-group';
 rotation.innerHTML='<div class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">自动轮播壁纸</span><span class="cwb-row-desc">切到后台时等待；手动切换优先，失败项自动跳过</span></span><span class="cwb-row-ctrl"><button id="cwb-rotation-next" type="button" class="cwb-soft-btn" data-cwb-control>下一张</button><input id="cwb-rotation-enabled" data-cwb-control type="checkbox" aria-label="自动轮播"></span></div><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">轮播间隔（秒）</span></span><span class="cwb-row-ctrl"><input id="cwb-rotation-interval" data-cwb-control type="number" min="10" max="86400" value="60"></span></label><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">播放顺序</span></span><span class="cwb-row-ctrl"><select id="cwb-rotation-order" data-cwb-control><option value="sequential">依次播放</option><option value="shuffle">随机且不重复当前项</option></select></span></label><div class="cwb-setting-row cwb-row-stack" id="cwb-rotation-items-row"><div class="cwb-rot-head"><span class="cwb-row-meta"><span class="cwb-row-title">轮播素材</span><span id="cwb-rotation-count" class="cwb-row-desc">未勾选，默认轮播全部已保存项目</span></span><span class="cwb-rot-actions"><button id="cwb-rotation-approve-all" type="button" class="cwb-soft-btn" data-cwb-control hidden>批量确认</button><button id="cwb-rotation-clear" type="button" class="cwb-soft-btn" data-cwb-control>清空勾选</button></span></div><div id="cwb-rotation-list" class="cwb-rot-list" role="group" aria-label="轮播素材列表"></div><select id="cwb-rotation-items" data-cwb-control multiple size="4" hidden></select></div><div class="cwb-group-footer"><span class="cwb-row-meta"><span class="cwb-row-desc">修改间隔或素材后点击保存生效</span></span><button id="cwb-rotation-save" type="button" class="cwb-soft-btn" data-cwb-control>保存轮播设置</button></div>';
 $('surface-options').before(rotation);
 attachSegmented($('cwb-rotation-order'),{sequential:'依次',shuffle:'随机'});
 const sourceRow=document.createElement('label');
 sourceRow.className='cwb-setting-row';
 sourceRow.innerHTML='<span class="cwb-row-meta"><span class="cwb-row-title">轮播来源</span><span id="cwb-rotation-report" role="status" class="cwb-row-desc"></span></span><span class="cwb-row-ctrl"><select id="cwb-rotation-source" data-cwb-control aria-label="轮播来源"></select></span>';
 $('cwb-rotation-items-row').before(sourceRow);
 const source=$('cwb-rotation-source');
 let savedSource,manualChanged=false,rotationGroups=[];
 // A group changes membership only. Preserve the exact manual renderer IDs,
 // including unavailable entries, until the user edits the manual list.
 const manualIds=()=>{
  if(source.value||!manualChanged)return config.rotation?.ids||[];
  return [...$('cwb-rotation-items').selectedOptions].filter(o=>!o.disabled).map(o=>o.value);
 };
 const pendingRealtimeEntries=()=>{
  const members=source.value?new Set(findGroup(source.value)?.ids):null;
  const entries=members?rotationGroups.filter(g=>members.has(g.logicalId)).flatMap(g=>g.entries):config.library;
  return entries.filter(e=>needsConfirm(e)&&['realtime','webwallgl'].includes(e.mode)&&e.projectRoot);
 };
 const syncRotationSelection=()=>{
  const opts=[...$('cwb-rotation-items').options],selected=opts.filter(o=>o.selected&&!o.disabled).length,pending=opts.filter(o=>o.disabled).length;
  const pendingList=pendingRealtimeEntries(),locked=!!tools.isBusy?.(),group=findGroup(source.value),deleted=!!source.value&&!group;
  const ids=manualIds(),summary=window.__cwbRotationSource?.({...config,rotation:{...config.rotation,ids}},source.value||null,rotationGroups);
  const report=[];
  if(summary&&!deleted){
   if(group&&!group.ids.length)report.push('空分组');
   report.push('可播放 '+summary.playable+' 项');
   if(summary.hidden)report.push('已隐藏 '+summary.hidden+' 项');
   if(summary.missing)report.push('引用失效 '+summary.missing+' 项');
   if(summary.pending)report.push('待首次确认 '+summary.pending+' 项');
   if(summary.playable<2)report.push('不足 2 项，保留当前背景');
  }
  if(!collectionGroups().length&&!deleted)report.push('可在“我的壁纸”批量管理中新建分组');
  source.title=source.selectedOptions[0]?.text||'';
  $('cwb-rotation-report').textContent=deleted?'分组已删除，请重新选择轮播来源。':report.join(' · ');
  $('cwb-rotation-list').hidden=$('cwb-rotation-clear').hidden=!!source.value;
  $('cwb-rotation-items-row').hidden=!!source.value&&!pendingList.length;
  $('cwb-rotation-count').textContent=group?'仅处理本组的实时壁纸':(selected?`已选 ${selected} 项（点击“保存轮播设置”生效）`:ids.length?'手选项暂不可用，可清空或重新勾选':'未勾选，默认轮播全部已确认项目')+(pending?` · 另有 ${pending} 项待首次确认，确认前不参与轮播`:'');
  $('cwb-rotation-clear').disabled=locked||!ids.length;
  $('cwb-rotation-approve-all').hidden=!pendingList.length;
  $('cwb-rotation-approve-all').disabled=locked||!pendingList.length;
  $('cwb-rotation-approve-all').textContent='批量确认（'+pendingList.length+' 项）';
  $('cwb-rotation-save').disabled=locked||deleted;
  $('cwb-rotation-next').disabled=locked||deleted||source.value!==savedSource;
 };
 source.onchange=syncRotationSelection;
 $('cwb-rotation-approve-all').onclick=()=>busy(async()=>{const pendingList=pendingRealtimeEntries();if(!pendingList.length)return {config,message:'没有待确认的实时壁纸。'};const webgl=pendingList.filter(e=>e.mode==='webwallgl').length,web=pendingList.filter(e=>e.engine==='chromium-web').length,native=pendingList.length-webgl-web,parts=[];if(webgl)parts.push('GPU 直绘（WebGL）'+webgl+' 项');if(native)parts.push('原版兼容 '+native+' 项');if(web)parts.push('网页浏览器 '+web+' 项');const names=pendingList.slice(0,12).map(e=>e.name).join('、')+(pendingList.length>12?' 等共 '+pendingList.length+' 项':'');const text='将为以下 '+pendingList.length+' 项实时壁纸授予运行确认（'+parts.join('，')+'）：\n'+names+'\n\n说明：这些项目会在切换或轮播到它们时执行作者脚本或启动对应渲染；本次授权不立即切换当前背景，确认后即可参与轮播，个别失败项轮播时会自动跳过。';if(!await tools.askChoice('批量确认实时壁纸（'+pendingList.length+' 项）',text,'确认授权'))return {config,cancelled:true,message:'已取消批量确认。'};const allIds=pendingList.map(e=>e.id);let lastConfig=config,authorized=0,skipped=0;for(let i=0;i<allIds.length;i+=500){const r=await send({action:'realtime-authorize-batch',ids:allIds.slice(i,i+500),confirmed:true});if(r.config)lastConfig=r.config;authorized+=r.authorized?.length||0;skipped+=r.skipped?.length||0;}return {config:lastConfig,message:'已确认 '+authorized+' 项实时壁纸的运行授权，可直接参与轮播；'+(skipped?'跳过 '+skipped+' 项不可用项目；':'')+'当前背景保持不变。'};},'批量确认失败');
 $('cwb-rotation-clear').onclick=()=>{if(tools.isBusy?.())return;manualChanged=true;for(const o of $('cwb-rotation-items').options)o.selected=false;for(const input of $('cwb-rotation-list').querySelectorAll('input[type=checkbox]'))input.checked=false;syncRotationSelection();};
 $('cwb-rotation-save').onclick=()=>busy(()=>send({action:'rotation-config',enabled:$('cwb-rotation-enabled').checked,intervalSeconds:Number($('cwb-rotation-interval').value),order:$('cwb-rotation-order').value,groupId:source.value||null,ids:manualIds()}));
 $('cwb-rotation-next').onclick=()=>busy(()=>send({action:'rotation-next'}));

 // Playback & Quality (matching prototype!)
 const tiers=document.createElement('div');tiers.id='cwb-display-options';tiers.className='cwb-section-stack';
 tiers.innerHTML='<p class="cwb-group-label">显示档位（影响分辨率、帧率与 WebGL 效果预算）</p><div class="cwb-inset-group"><div id="cwb-tier-cards" class="cwb-tier-grid" role="group" aria-label="快捷档位选择"><button type="button" id="cwb-tier-card-static" class="cwb-tier-card" data-tier="static" data-cwb-control><span class="cwb-tier-name">静态</span><span class="cwb-tier-spec">极低占用</span></button><button type="button" id="cwb-tier-card-economy" class="cwb-tier-card" data-tier="economy" data-cwb-control><span class="cwb-tier-name">省电</span><span class="cwb-tier-spec">960 · 12fps</span></button><button type="button" id="cwb-tier-card-balanced" class="cwb-tier-card" data-tier="balanced" data-cwb-control><span class="cwb-tier-name">均衡</span><span class="cwb-tier-spec">1280 · 24fps</span></button><button type="button" id="cwb-tier-card-smooth" class="cwb-tier-card" data-tier="smooth" data-cwb-control><span class="cwb-tier-name">高画质</span><span class="cwb-tier-spec">1080p · 30fps</span></button><button type="button" id="cwb-tier-card-qhd" class="cwb-tier-card" data-tier="qhd" data-cwb-control><span class="cwb-tier-name">2K</span><span class="cwb-tier-spec">2560 · 30fps</span></button><button type="button" id="cwb-tier-card-full" class="cwb-tier-card" data-tier="full" data-cwb-control><span class="cwb-tier-name">4K</span><span class="cwb-tier-spec">原生细节</span></button></div><select id="cwb-display-tier" data-cwb-control hidden><option value="static">静态 · 保存当前画面</option><option value="economy">省电 · 960 / 12 FPS</option><option value="balanced">均衡 · 1280 / 24 FPS</option><option value="smooth">高画质 · 1920 / 30 FPS</option><option value="qhd">2K · 2560 / 30 FPS</option><option value="full">4K · 3840 × 2160</option><option value="custom">自定义 · 分别调整参数</option></select><div class="cwb-group-footer"><span class="cwb-row-meta"><span id="cwb-display-budget" class="cwb-row-desc"></span><span id="cwb-display-note" class="cwb-row-desc" role="status"></span></span><button id="cwb-display-apply" type="button" data-cwb-control>应用档位</button></div></div><p class="cwb-group-label">渲染引擎与 WebGL 细节</p><div id="cwb-scene-quality" class="cwb-inset-group"><div class="cwb-setting-row cwb-row-stack"><span class="cwb-row-meta"><span class="cwb-row-title">渲染方式</span><span class="cwb-row-desc">场景推荐 GPU 直绘，兼容性不足时可切原版</span></span><span class="cwb-row-ctrl cwb-ctrl-wrap"><select id="cwb-renderer" data-cwb-control aria-label="渲染方式"><option value="webwallgl">GPU 直绘（WebGL）</option><option value="native">原版兼容模式</option><option value="native-h264">原版硬件传帧（AMD）</option><option value="chromium-web">网页浏览器（试验）</option><option value="media">视频 / 图片</option></select><button id="cwb-renderer-apply" type="button" data-cwb-control>应用</button></span></div><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">后处理质量</span></span><span class="cwb-row-ctrl"><select id="cwb-quality-post" data-cwb-control><option value="low">低 · 缩小效果缓冲</option><option value="medium">中</option><option value="high">高</option></select></span></label><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">粒子预算</span></span><span class="cwb-row-ctrl"><select id="cwb-quality-particles" data-cwb-control><option value="low">低 · 40%</option><option value="medium">中 · 70%</option><option value="high">高 · 100%</option></select></span></label><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">视频纹理精度</span></span><span class="cwb-row-ctrl"><select id="cwb-quality-texture" data-cwb-control><option value="0.5">50%</option><option value="0.75">75%</option><option value="1">100%</option></select></span></label><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">抗锯齿</span></span><span class="cwb-row-ctrl"><select id="cwb-quality-aa" data-cwb-control><option value="off">关闭</option><option value="fxaa">FXAA</option><option value="msaa2">MSAA 2×</option><option value="msaa4">MSAA 4×</option></select></span></label><div class="cwb-group-footer"><span class="cwb-row-meta"><span id="cwb-quality-note" class="cwb-row-desc"></span></span><button id="cwb-quality-save" type="button" data-cwb-control>应用场景画质</button></div></div>';
 host.shadowRoot.querySelector('dialog h2').after(tiers);
 const quality=tiers.querySelector('#cwb-scene-quality');
 attachSegmented($('cwb-quality-post'),{low:'低',medium:'中',high:'高'});
 attachSegmented($('cwb-quality-particles'),{low:'40%',medium:'70%',high:'100%'});
 attachSegmented($('cwb-quality-texture'),{'0.5':'50%','0.75':'75%','1':'100%'});
 attachSegmented($('cwb-quality-aa'),{off:'关',fxaa:'FXAA',msaa2:'2×',msaa4:'4×'});
 $('cwb-quality-save').onclick=()=>busy(()=>send({action:'scene-quality',selectedId:config.selectedId,postProcessing:$('cwb-quality-post').value,particles:$('cwb-quality-particles').value,videoTexScale:Number($('cwb-quality-texture').value),antiAliasing:$('cwb-quality-aa').value}));
 const syncTierCards=()=>{const cur=$('cwb-display-tier').value;for(const card of tiers.querySelectorAll('.cwb-tier-card')){const active=card.dataset.tier===cur;card.classList.toggle('active',active);card.setAttribute('aria-pressed',String(active));}};
 for(const card of tiers.querySelectorAll('.cwb-tier-card'))card.onclick=()=>{if($('cwb-display-tier').disabled)return;$('cwb-display-tier').value=card.dataset.tier;$('cwb-display-tier').onchange();};
 $('cwb-display-tier').onchange=()=>{const tier=$('cwb-display-tier').value;const budgets={static:'保存当前画面；停止视频、WebGL、原生采集和频谱。',economy:'960 / 12 FPS · 低后处理 / 低粒子 / 50% 视频纹理；暂停频谱、视差与模糊。',balanced:'1280 / 24 FPS · 中后处理 / 中粒子 / 50% 视频纹理；频谱最多 20 次/秒。',smooth:'1920 / 30 FPS · 高后处理 / 高粒子 / 75% 视频纹理；频谱最多 30 次/秒。',qhd:'2560 / 30 FPS · 高后处理 / 高粒子 / 100% 视频纹理；频谱最多 30 次/秒。',full:'3840 × 2160 · 按窗口缩放显示，GPU 负载较高。',custom:'自定义参数独立设置；不自动改变音频、焦点和外观偏好。'};$('cwb-display-budget').textContent=budgets[tier];syncTierCards();};
 $('cwb-display-apply').onclick=()=>busy(()=>send({action:'display-tier',selectedId:config.selectedId,tier:$('cwb-display-tier').value}));$('cwb-renderer-apply').onclick=()=>busy(()=>send({action:'display-renderer',selectedId:config.selectedId,renderMode:$('cwb-renderer').value}));

 // System Media & Audio Response (matching prototype!)
 const media=document.createElement('div');media.id='cwb-media-options';media.className='cwb-inset-group';
 media.innerHTML='<label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">启用壁纸音频响应（WebGL）</span><span class="cwb-row-desc">实时采集系统音频频谱驱动场景律动</span></span><span class="cwb-row-ctrl"><input id="cwb-media-audio" data-cwb-control type="checkbox"></span></label><label class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">频谱更新档位</span></span><span class="cwb-row-ctrl"><select id="cwb-media-audio-fps" data-cwb-control><option value="10">省电 · 10 次/秒</option><option value="20">均衡 · 20 次/秒</option><option value="30">流畅 · 30 次/秒</option><option value="60">高响应 · 60 次/秒</option><option value="90">高频 · 90 次/秒</option><option value="120">高频 · 120 次/秒</option></select></span></label><div class="cwb-setting-row"><span class="cwb-row-meta"><span class="cwb-row-title">显示歌曲信息与播放控制</span><span id="cwb-media-status" class="cwb-row-desc" role="status">未开启</span></span><span class="cwb-row-ctrl"><button id="cwb-media-previous" type="button" class="cwb-soft-btn cwb-icon-btn" data-cwb-control title="上一曲" aria-label="上一曲">⏮</button><button id="cwb-media-playPause" type="button" class="cwb-soft-btn" data-cwb-control>播放</button><button id="cwb-media-next" type="button" class="cwb-soft-btn cwb-icon-btn" data-cwb-control title="下一曲" aria-label="下一曲">⏭</button><input id="cwb-media-enabled" data-cwb-control type="checkbox" aria-label="显示歌曲信息与播放控制"></span></div><div class="cwb-group-footer"><span class="cwb-row-meta"><span class="cwb-row-desc">修改音频响应或档位后点击保存生效</span></span><button id="cwb-media-save" type="button" class="cwb-soft-btn" data-cwb-control>保存媒体联动设置</button></div>';
 $('surface-options').before(media);
 let latestMedia={capabilities:{}};const renderMedia=payload=>{latestMedia=payload;if(!host.__cwbMediaPanelVisible?.())return;const enabled=config.systemMedia?.enabled;const audio=config.systemMedia?.audio;const states=(payload.sources||[]).map(source=>source.name+': '+source.state).join('；');$('cwb-media-status').textContent=!enabled&&!audio?'歌曲信息和音频响应均已关闭':payload.error?payload.error:payload.hasMedia?(payload.state===1?'播放中 · ':payload.state===2?'已暂停 · ':'')+payload.title+(payload.artist?' · '+payload.artist:'')+' · '+(payload.sourceName||'未知'):(audio?'音频响应已开启。':'未发现正在播放的系统媒体。')+states;const stageText={disabled:'音频响应已关闭','no-scene':'当前壁纸不是 WebGL 场景',unsupported:'当前场景不使用音频频谱','scene-paused':'场景已暂停',starting:'正在启动系统音频采集','capture-error':'系统音频采集启动失败','capture-stale':'系统音频采集缺帧或输出设备不可用','awaiting-capture':'正在等待系统音频频谱','awaiting-renderer':'采集已有数据，当前页面尚未收到频谱',receiving:'正在接收频谱'};if(audio&&stageText[payload.audioStage])$('cwb-media-status').textContent+=' · '+stageText[payload.audioStage];if(audio&&payload.audioReason)$('cwb-media-status').textContent+='；'+payload.audioReason;const requested=config.systemMedia?.audioFps;if(audio&&payload.targetRate){$('cwb-media-status').textContent+=' · 目标 '+payload.targetRate+'Hz';if(payload.receivedHz!=null)$('cwb-media-status').textContent+=' · 实收 '+payload.receivedHz+'Hz';}$('cwb-media-playPause').textContent=payload.state===1?'暂停':'播放';for(const [command,capability]of [['previous','previous'],['playPause','toggle'],['next','next']]){const capable=command==='playPause'?((payload.state===1?payload.capabilities?.pause:payload.capabilities?.play)||payload.capabilities?.toggle):payload.capabilities?.[capability];$('cwb-media-'+command).disabled=!!tools.isBusy?.()||!enabled||!!payload.error||!capable;}};host.__cwbSystemMedia=renderMedia;
 $('cwb-media-audio').onchange=()=>{$('cwb-media-audio-fps').disabled=!$('cwb-media-audio').checked;};
 $('cwb-media-save').onclick=()=>busy(()=>send({action:'system-media-config',enabled:$('cwb-media-enabled').checked,audio:$('cwb-media-audio').checked,audioFps:Number($('cwb-media-audio-fps').value)}));for(const command of ['previous','playPause','next'])$('cwb-media-'+command).onclick=()=>busy(()=>send({action:'system-media-control',command,sourceId:latestMedia.sourceId}));

 const filters=document.createElement('div');filters.className='cwb-row cwb-library-filters';filters.innerHTML='<label>类型<select id="cwb-type" data-cwb-control><option value="all">全部类型</option><option value="image">图片</option><option value="video">视频</option><option value="scene">场景</option><option value="web">网页</option></select></label><label>内容分级<select id="cwb-rating" data-cwb-control><option value="all">全部分级</option><option value="everyone">Everyone</option><option value="pg13">PG13</option><option value="mature">Mature</option><option value="unrated">未分级</option></select></label><label>显示<select id="cwb-hidden" data-cwb-control><option value="visible">未隐藏</option><option value="hidden">已隐藏</option></select></label>';$('engine-search').parentElement.after(filters);
 const importedFilter=document.createElement('label');importedFilter.innerHTML='导入状态<select id="cwb-imported" data-cwb-control><option value="all">全部导入状态</option><option value="new">未导入</option><option value="imported">已导入</option></select>';filters.append(importedFilter);
 const grid=document.createElement('div');grid.className='cwb-library-grid';grid.setAttribute('role','list');grid.setAttribute('aria-label','壁纸缩略图');$('engine-library').after(grid);
 const pager=document.createElement('div');pager.className='cwb-row cwb-pagination';pager.innerHTML='<button id="cwb-prev" type="button" data-cwb-control aria-label="上一页壁纸">上一页</button><span id="cwb-page" role="status"></span><button id="cwb-next" type="button" data-cwb-control aria-label="下一页壁纸">下一页</button>';
 const visibility=document.createElement('button');visibility.id='cwb-hide';visibility.type='button';visibility.dataset.cwbControl='';grid.after(pager);pager.after(visibility);
 const renderLibrary=()=>{
  if(!window.__cwbPickerModel)return;const focused=s.activeElement?.id,locked=!!tools.isBusy?.();const revision=++generation,selected=$('engine-library').value,hidden=$('cwb-hidden').value==='hidden';
  const importedIds=new Set(engineItems.filter(isImported).map(item=>item.id)),importState=$('cwb-imported').value;
  for(const [value,label,count]of [['all','全部导入状态',engineItems.length],['new','未导入',engineItems.length-importedIds.size],['imported','已导入',importedIds.size]])$('cwb-imported').querySelector('[value="'+value+'"]').textContent=label+'（'+count+'）';
  const walls=engineItems.filter(item=>importState==='all'||(importState==='imported'?importedIds.has(item.id):!importedIds.has(item.id))).map(e=>({...e,title:e.title+' '+e.id,playable:['image','video','web'].includes(e.type),frameUrl:e.type==='scene'?'capability-pending':undefined}));
  const model=window.__cwbPickerModel({wallpapers:walls,hiddenIds:config.hiddenWallpaperIds||[],ratingFilter:$('cwb-rating').value,typeFilter:$('cwb-type').value,search:$('engine-search').value,page,hiddenPage});
  const view=hidden?model.hiddenPageView:model.normalPage,items=view.items,options=hidden?model.hiddenList:model.playableList;if(hidden)hiddenPage=view.page;else page=view.page;
  currentPageItems=items;currentFilteredItems=options;currentViewHidden=hidden;
  $('engine-library').replaceChildren(...options.map(e=>{const option=document.createElement('option');option.value=e.token;option.textContent=e.title;return option;}));$('engine-library').value=options.some(e=>e.token===selected)?selected:items[0]?.token||'';grid.replaceChildren();
  for(const item of items){const card=document.createElement('div');card.className='cwb-card';card.setAttribute('role','listitem');const button=control('button','cwb-card-'+item.token);button.type='button';button.disabled=locked;button.setAttribute('aria-pressed',String(item.token===$('engine-library').value));const image=document.createElement('img');image.alt='';image.loading='lazy';const title=document.createElement('span');title.textContent=engineItems.find(e=>e.token===item.token)?.title||item.title;button.title=title.textContent;button.append(image,title);const badge=document.createElement('span');badge.id='cwb-badge-'+item.token;badge.className='cwb-badge';badge.textContent=item.type==='scene'?'场景 · 待检测':item.type==='web'?'网页 · 原生实时':item.type==='video'?'视频直接播放':'图片直接显示';button.append(badge);card.append(button);const checkLabel=document.createElement('label'),check=control('input','cwb-check-'+item.token);check.type='checkbox';check.disabled=locked;check.checked=checked.has(item.id);check.setAttribute('aria-label','批量选择 '+title.textContent);check.onchange=()=>{if(tools.isBusy?.()){check.checked=checked.has(item.id);return;}if(check.checked){if(checked.size>=100){check.checked=false;tools.message('每次最多批量勾选 100 项；请先保存当前批次或取消部分勾选项。');return;}checked.add(item.id);}else checked.delete(item.id);syncImportButtons();};checkLabel.append(check,document.createTextNode(' 批量选择'));card.append(checkLabel);grid.append(card);button.onclick=()=>{if($('import').disabled)return;$('engine-library').value=item.token;$('engine-library').dispatchEvent(new Event('change'));for(const child of grid.querySelectorAll('button'))child.setAttribute('aria-pressed',String(child===button));};if(previews.has(item.id)){if(previews.get(item.id))image.src=previews.get(item.id);}else loadPreview(item).then(result=>{if(revision===generation&&result.preview)image.src=result.preview;}).catch(()=>{});}
  for(const item of items){const badge=document.createElement('span');badge.className='cwb-import-state';badge.textContent=importedIds.has(item.id)?'已导入':'未导入';$('cwb-card-'+item.token).append(badge);}
  $('cwb-page').textContent=(view.page+1)+' / '+view.pages;$('cwb-prev').disabled=locked||view.page===0;$('cwb-next').disabled=locked||view.page>=view.pages-1;visibility.textContent=hidden?'恢复勾选 / 当前项':'隐藏勾选 / 当前项';$('engine-library').dispatchEvent(new Event('change'));syncImportButtons();if(focused&&$(focused)&&!$(focused).disabled)$(focused).focus({preventScroll:true});
 };
 for(const id of ['cwb-type','cwb-rating','cwb-hidden','cwb-imported'])$(id).onchange=()=>{page=hiddenPage=0;renderLibrary();};$('cwb-prev').onclick=()=>{if($('cwb-hidden').value==='hidden')hiddenPage--;else page--;renderLibrary();};$('cwb-next').onclick=()=>{if($('cwb-hidden').value==='hidden')hiddenPage++;else page++;renderLibrary();};
 visibility.onclick=()=>busy(async()=>{const current=engineItems.find(e=>e.token===$('engine-library').value),ids=checked.size?[...checked]:current?[current.id]:[];if(!ids.length)throw Error('请选择要隐藏或恢复的壁纸');const result=await send({action:'library-visibility',ids,hidden:$('cwb-hidden').value!=='hidden'});checked.clear();return result;});
 // These renderers share only the installed panel's closure. Keep them
 // inside the function sent to the page so injection needs no module globals.
 const refreshAuthor=()=>{
  if(!tools.isBusy?.())loadAuthor();
  for(const input of authorFields.querySelectorAll('[data-cwb-control]'))input.disabled=!!tools.isBusy?.();
  authorReset.disabled=!!tools.isBusy?.()||authorTargetId!==config.selectedId||!tools.libraryGroups(config).find(g=>g.entries.some(e=>e.id===config.selectedId))?.entries.some(e=>e.userProperties&&Object.keys(e.userProperties).length);
 };
 const refreshSaved=refresh=>{
  const preview=previewPinned?tools.libraryGroups(config).find(g=>g.entries.some(e=>e.id===savedId)):null;
  if(previewPinned&&!preview)previewPinned=false;
  selectSaved(preview?.id||config.selectedId||null,false,refresh);
 };
 const refreshVisual=()=>{
  for(const [key,,type]of definitions){
   const input=$('visual-'+key);
   if(type==='boolean')input.checked=!!config.visual?.[key];
   else{
    input.value=config.visual?.[key]??'';
    if(input.type==='range')syncSliderVisual(input,key);
   }
  }
 };
 const refreshDisplay=()=>{
  const selectedEntry=config.library.find(e=>e.id===config.selectedId);
  $('cwb-display-tier').value=selectedEntry?.displayTier||'custom';
  $('cwb-display-tier').onchange();
  $('cwb-display-apply').disabled=!selectedEntry;
  $('cwb-renderer-apply').disabled=!(selectedEntry?.projectRoot||selectedEntry?.workshopId);
  $('cwb-renderer').value=selectedEntry?.mode==='webwallgl'?'webwallgl':selectedEntry?.mode==='realtime'?(selectedEntry.engine==='chromium-web'?'chromium-web':selectedEntry.engine==='wallpaper-engine-h264'?'native-h264':'native'):'media';
  $('cwb-renderer').querySelector('option[value=media]').disabled=!tools.libraryGroups(config).find(g=>g.entries.some(e=>e.id===selectedEntry?.id))?.entries.some(e=>!['webwallgl','realtime'].includes(e.mode));
  const live=window.__codexWallpaperBridge?.sample?.();
  $('cwb-display-note').textContent=live?.width?('当前运行 '+live.width+' × '+live.height+' · '+(live.mode==='webwallgl'?'GPU':live.mode==='realtime'?(live.engine==='chromium-web'?'网页浏览器':live.transport==='window-capture-h264'?'原版硬件传帧':'原版 JPEG'):'媒体')+(live.paused?' · 已暂停':'')):'';
  const sceneEnabled=selectedEntry?.mode==='webwallgl'&&selectedEntry?.displayTier!=='static';
  for(const e of quality.querySelectorAll('#cwb-quality-post,#cwb-quality-particles,#cwb-quality-texture,#cwb-quality-aa,#cwb-quality-save'))e.disabled=!sceneEnabled;
  $('cwb-quality-post').value=selectedEntry?.quality?.postProcessing||'high';
  $('cwb-quality-particles').value=selectedEntry?.quality?.particles||'high';
  $('cwb-quality-texture').value=String(selectedEntry?.videoTexScale??.5);
  $('cwb-quality-aa').value=selectedEntry?.quality?.antiAliasing||'off';
  $('cwb-quality-note').textContent=sceneEnabled?'修改后进入自定义档位；高画质会增加 GPU 占用。':'场景细节参数仅用于动态 WebGL 壁纸。';
  $('visual-volume').disabled=selectedEntry?.mode!=='webwallgl';
  $('visual-volume').title='只控制 WebGL 场景音轨；视频背景默认静音播放，原生模式请在 Wallpaper Engine 中控制';
 };
 const refreshPresets=()=>{
  const preset=$('cwb-presets').value;
  $('cwb-presets').replaceChildren(...(config.presets||[]).map(p=>{
   const o=document.createElement('option');o.value=p.id;o.textContent=p.name;return o;
  }));
  if(config.presets?.some(p=>p.id===preset))$('cwb-presets').value=preset;
  for(const id of ['cwb-preset-apply','cwb-preset-delete'])$(id).disabled=!config.presets?.length;
 };
 let rotationKey;
 const refreshRotation=()=>{
  const rotation=config.rotation||{};
  const committed=rotation.groupId||'',value=committed===savedSource?source.value:committed;
  savedSource=committed;
  const choices=[['','手选列表']];
  if(value&&!findGroup(value))choices.push([value,'已删除的分组']);
  setChoices(source,choices,collectionGroups(),value);
  $('cwb-rotation-enabled').checked=!!rotation.enabled;
  $('cwb-rotation-interval').value=rotation.intervalSeconds||60;
  $('cwb-rotation-order').value=rotation.order||'sequential';
  rotationGroups=tools.libraryGroups(config);
  const savedIds=new Set(rotation.ids);
  const rotEntries=rotationGroups.map(g=>{
   const valid=g.entries.filter(e=>['realtime','webwallgl'].includes(e.mode)?e.projectRoot:e.file);
   const approved=valid.filter(e=>!needsConfirm(e));
   const e=approved.find(e=>savedIds.has(e.id))||approved.find(e=>e.id===g.id)||approved[0]||valid.find(e=>e.id===g.id)||valid[0];
   if(!e)return null;
   const pending=needsConfirm(e);
   return {id:e.id,name:g.name,mode:modeLabel(e),shortMode:shortModeLabel(e),pending,selected:!pending&&g.entries.some(entry=>!needsConfirm(entry)&&savedIds.has(entry.id))};
  }).filter(Boolean);
  const rotList=$('cwb-rotation-list'),rotLocked=!!tools.isBusy?.();
  // An unrelated refresh must not replace a focused checkbox or discard
  // pending choices. Busy transitions can change disabled state independently.
  const key=JSON.stringify(rotEntries);
  if(rotationKey===key){
   for(const [i,cb]of rotList.querySelectorAll('input').entries())cb.disabled=rotLocked||rotEntries[i].pending;
   syncRotationSelection();
   return;
  }
  manualChanged=false;
  $('cwb-rotation-items').replaceChildren(...rotEntries.map(item=>{
   const o=document.createElement('option');
   o.value=item.id;
   o.textContent=item.name+' · '+item.mode+(item.pending?'（待首次确认）':'');
   o.selected=item.selected;
   o.disabled=item.pending;
   return o;
  }));
  rotList.replaceChildren();
  if(!rotEntries.length){
   const empty=document.createElement('p');
   empty.className='cwb-rot-empty';
   empty.textContent='尚未保存可轮播的壁纸';
   rotList.append(empty);
  }else for(const [index,item]of rotEntries.entries()){
   const row=document.createElement('label');
   row.className='cwb-rot-item';
   row.title=item.pending?item.name+' · 待首次确认，首次手动应用确认后可参与轮播':item.name+' · '+item.mode;
   const cb=control('input','cwb-rot-check-'+index);
   cb.type='checkbox';
   cb.value=item.id;
   cb.checked=item.selected;
   cb.disabled=rotLocked||item.pending;
   cb.onchange=()=>{
    const opt=$('cwb-rotation-items').options[index];
    if(opt&&!opt.disabled){opt.selected=cb.checked;manualChanged=true;}
    syncRotationSelection();
   };
   const nameEl=document.createElement('span');
   nameEl.className='cwb-rot-name';
   nameEl.textContent=item.name;
   const modeEl=document.createElement('span');
   modeEl.className='cwb-rot-mode';
   modeEl.textContent=item.pending?item.shortMode+' · 待确认':item.shortMode;
   row.append(cb,nameEl,modeEl);
   rotList.append(row);
  }
  rotationKey=key;
  syncRotationSelection();
 };
 const refreshMedia=()=>{
  $('cwb-media-enabled').checked=!!config.systemMedia?.enabled;
  $('cwb-media-audio').checked=!!config.systemMedia?.audio;
  $('cwb-media-audio-fps').value=String(config.systemMedia?.audioFps||30);
  $('cwb-media-audio-fps').disabled=!config.systemMedia?.audio;
  renderMedia(latestMedia);
 };
 return {
  locateEntry,selectSaved,inspect,syncImportButtons,importChecked,checkedCount:()=>checked.size,
  engine(items){
   if(items!==engineItems){checked.clear();failedIds.clear();}
   engineItems=items;page=hiddenPage=0;renderLibrary();
  },
  render(next,refresh=false){
   config=next;
   refreshAuthor();
   refreshSaved(refresh);
   refreshVisual();
   refreshReading();
   refreshDisplay();
   refreshScope();
   refreshPresets();
   refreshRotation();
   refreshMedia();
   syncFxVisibility();
   for(const syncSeg of segmentedSyncs)syncSeg();
   if(engineItems.length)renderLibrary();
   if(tools.isBusy?.())for(const input of s.querySelectorAll('[data-cwb-control]'))input.disabled=true;
  }
 };
}
