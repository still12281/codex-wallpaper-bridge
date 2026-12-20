import {libraryGroups} from './library-model.mjs';

const validId=id=>typeof id==='string'&&id.trim()!==''&&id.length<=128;
const validName=name=>typeof name==='string'&&name.trim()!==''&&name.trim().length<=80&&!/[\u0000-\u001f\u007f]/.test(name);
const nameKey=name=>name.normalize('NFKC').toLowerCase();

// Re-key references before removing a renderer, just like local preferences.
// Keep unknown IDs so a stale group never silently becomes an all-library source.
export function normalizedCollections(settings,removed=new Set(),groups=libraryGroups(settings.library,settings.selectedId)){
 const source=settings.collections||{},aliases=new Map();
 for(const group of groups){
  const survivor=group.entries.find(entry=>!removed.has(entry.id));
  for(const entry of group.entries)aliases.set(entry.id,survivor?.id);
 }
 const ids=list=>[...new Set((Array.isArray(list)?list:[]).map(id=>aliases.has(id)?aliases.get(id):id).filter(validId))];
 const result={favorites:ids(source.favorites),recent:ids(source.recent),groups:[]};
 const seen=new Set();
 for(const group of Array.isArray(source.groups)?source.groups:[]){
  if(!validId(group?.id)||seen.has(group.id)||!validName(group.name))continue;
  seen.add(group.id);
  result.groups.push({id:group.id,name:group.name.trim(),ids:ids(group.ids)});
 }
 return result;
}

export function collectionEdit(settings,req,newId){
 const groups=libraryGroups(settings.library,settings.selectedId);
 const collections=normalizedCollections(settings,new Set(),groups);
 const {op,groupId}=req,group=collections.groups.find(item=>item.id===groupId);
 if(!['favorite','create','rename','delete','add','remove'].includes(op))throw Error('分组操作无效');
 if(!group&&!['favorite','create'].includes(op))throw Error('分组不存在，请重新选择。');
 let name;
 if(op==='create'||op==='rename'){
  if(!validName(req.name))throw Error('请输入 1 至 80 个字符的分组名，不能包含控制字符。');
  name=req.name.trim();
  if(collections.groups.some(item=>(op==='create'||item!==group)&&nameKey(item.name)===nameKey(name)))throw Error('分组名已存在，请换一个名称。');
 }
 let ids=[];
 if(['favorite','add','remove'].includes(op)||op==='create'&&req.ids!==undefined){
  const allowed=new Set(groups.map(item=>item.logicalId));
  if(!Array.isArray(req.ids)||(!req.ids.length&&op!=='create')||req.ids.length>3000||req.ids.some(id=>!validId(id)||!allowed.has(id)))throw Error('所选壁纸无效，请重新选择。');
  ids=[...new Set(req.ids)];
 }
 const change=(list,add)=>{
  if(add)return [...new Set([...list,...ids])];
  const removed=new Set(ids);
  return list.filter(id=>!removed.has(id));
 };
 const patch={collections};
 if(op==='favorite'){
  if(typeof req.favorite!=='boolean')throw Error('请选择收藏或取消收藏。');
  collections.favorites=change(collections.favorites,req.favorite);
  return {patch,message:req.favorite?'已加入收藏。':'已取消收藏。'};
 }
 if(op==='create'){
  const id=newId();
  collections.groups.push({id,name,ids});
  return {patch,groupId:id,message:'已创建分组。'};
 }
 if(op==='delete'){
  collections.groups=collections.groups.filter(item=>item!==group);
  if(settings.rotation?.groupId===groupId){
   patch.rotation={...settings.rotation,enabled:false};
   return {patch,message:'已删除当前轮播分组，轮播已关闭。请重新选择轮播来源。'};
  }
  return {patch,message:'已删除分组，壁纸仍保留在图库中。'};
 }
 if(op==='rename')group.name=name;
 else group.ids=change(group.ids,op==='add');
 return {patch,message:op==='rename'?'已修改分组名。':op==='add'?'已加入分组。':'已移出分组。'};
}
