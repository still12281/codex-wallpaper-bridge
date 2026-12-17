import path from 'node:path';

// Shared by inventory, maintenance and installation. Callers are responsible
// for checking physical paths and links before performing any file operation.
export const mediaReferenceFields=Object.freeze(['file','sourceFile','sourcePath','staticFile']);
export const libraryReferenceFields=Object.freeze([...mediaReferenceFields,'projectRoot']);
export function within(parent,child){
 const relative=path.relative(parent,child);
 return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
