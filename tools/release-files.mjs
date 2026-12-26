import {readdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {isUtf8} from 'node:buffer';
import {reviewedImages} from './release-images.mjs';
export const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function canonical(buffer){
 if(!isUtf8(buffer))throw Error('Invalid UTF-8 in release text');
 const text=buffer.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
 if(/^\uFEFF|\r\n|\0/.test(text))throw Error('Ambiguous encoding in release text');
 return text;
}
// PowerShell 5 and the .NET Framework compiler need a BOM for non-ASCII source.
// Binary entries never pass through a decoder. The manifest itself is UTF-8 LF.
export function releaseBytes(file,bytes){
 if(reviewedImages.has(file))return bytes;
 const text=canonical(bytes);
 if(/\.(ps1|cs|iss)$/i.test(file))return Buffer.from('\uFEFF'+text.replace(/\n/g,'\r\n'));
 return Buffer.from(/\.cmd$/i.test(file)?text.replace(/\n/g,'\r\n'):text);
}
export const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
const workingNotes=new Set(['task_plan.md','findings.md','progress.md']);
export async function releaseFiles(directory=repoRoot,prefix=''){
 const files=[];for(const item of await readdir(directory,{withFileTypes:true})){if(['.git','node_modules'].includes(item.name)||(!prefix&&workingNotes.has(item.name)))continue;const relative=(prefix?prefix+'/':'')+item.name;if(item.isSymbolicLink())throw Error('Links are not allowed in a release: '+relative);if(item.isDirectory())files.push(...await releaseFiles(path.join(directory,item.name),relative));else if(item.isFile())files.push(relative)}return files.sort();
}
export async function manifestEntries(){
 const entries=[];
 for(const file of await releaseFiles()){
  if(file==='release-manifest.json')continue;
  const bytes=releaseBytes(file,await readFile(path.join(repoRoot,file)));
  entries.push({path:file,...(reviewedImages.has(file)?{hashMode:'raw-bytes',bytes:bytes.length}:{utf8Bytes:bytes.length}),sha256:digest(bytes)});
 }
 return entries;
}
