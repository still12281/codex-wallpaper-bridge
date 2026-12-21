import fs from 'node:fs/promises';
import path from 'node:path';

// Shared by inventory, maintenance and installation. Callers are responsible
// for checking physical paths and links before performing any file operation.
export const mediaReferenceFields=Object.freeze(['file','sourceFile','sourcePath','staticFile']);
export const libraryReferenceFields=Object.freeze([...mediaReferenceFields,'projectRoot']);
export function within(parent,child){
 const relative=path.relative(parent,child);
 return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
export async function assertPhysicalPath(target,options){
 let current=path.resolve(target);
 const {root}=path.parse(current);
 let leaf;
 while(true){
  const info=await fs.lstat(current,options);
  if(info.isSymbolicLink())throw Error('Unsafe symbolic link');
  if(!leaf)leaf=info;
  if(current===root)break;
  const parent=path.dirname(current);
  if(parent===current)break;
  current=parent;
 }
 const resolved=await fs.realpath(target);
 if(path.relative(path.resolve(target),resolved)){
  const realInfo=await fs.lstat(resolved,options);
  if(realInfo.isSymbolicLink()||!leaf.ino||realInfo.dev!==leaf.dev||realInfo.ino!==leaf.ino)throw Error('Unsafe path mismatch');
 }
 return {info:leaf,realPath:resolved};
}
