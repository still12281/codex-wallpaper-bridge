import {execFile} from 'node:child_process';
import {realpath} from 'node:fs/promises';
import {promisify} from 'node:util';
import path from 'node:path';
import {findFFmpeg} from './runtime-paths.mjs';
import {probeMedia} from './media-preflight.mjs';
import {resolveAuthorizedMedia,missingExternalSource} from './media-file-source.mjs';
import {hashMedia} from './library-preview.mjs';
import {projectKey} from './engine-library.mjs';

import {randomUUID} from 'node:crypto';
import {convertMedia} from './media-converter.mjs';
const run=promisify(execFile);

// A valid file at the previous location can still be the wrong original.
// Check its identity only during import or relocation, never on each preview.
export async function displacedSource(root,settings,entry,options){
 const source=entry.sourcePath||entry.file;
 if(!source||!path.isAbsolute(source)||['webwallgl','realtime'].includes(entry.mode))return null;
 if(await missingExternalSource(root,settings,entry))return source;
 if(entry.contentHash&&await hashMedia(source,options)!==entry.contentHash)return source;
 return null;
}


// Only catalog tokens can supply the replacement path. Validate it against a
// private candidate before changing the registered external paths.
export async function prepareRelocation(root,settings,entry,media,options){
 if(!entry?.contentHash)throw Error('旧记录没有内容指纹，无法核实原文件。请将文件作为新壁纸导入。');
 const old=await displacedSource(root,settings,entry,options);
 if(!old)throw Error('原文件可用或并非外部引用，无需重新定位。');
 if(media.kind!=='media'||media.mime!==(entry.sourceMime||entry.mime))throw Error('所选文件格式与原文件不一致。');
 const same=value=>typeof value==='string'&&path.isAbsolute(value)&&path.relative(old,value)==='';
 const next={...entry,sourcePath:media.file};
 if(!entry.sourceKey||entry.sourceKey===projectKey(old))next.sourceKey=media.sourceKey;
 for(const other of settings.library){
  if(other===entry||other.contentHash===entry.contentHash)continue;
  if(other.sourceKey===media.sourceKey)throw Error('这个位置已被另一张壁纸使用，请将原文件放在单独的位置后重新定位。');
  for(const candidate of [other.sourcePath,other.file]){
   if(typeof candidate!=='string'||!path.isAbsolute(candidate))continue;
   try{if(projectKey(await realpath(candidate))===media.sourceKey)throw Error('这个位置已被另一张壁纸使用，请将原文件放在单独的位置后重新定位。');}
   catch(error){if(error.message.includes('另一张壁纸'))throw error;}
  }
 }
 for(const field of ['file','sourceFile','staticFile'])if(same(entry[field]))next[field]=media.file;
 if(same(entry.customDisplay?.file))next.customDisplay={...entry.customDisplay,file:media.file};
 const authorize=()=>resolveAuthorizedMedia(root,{library:[next]},media.file);
 const before=await authorize();
 const realRoot=await realpath(root);
 const relative=path.relative(realRoot,before.path);
 if(/^(media|staging)[\\/]/i.test(relative))throw Error('请选择应用管理目录以外的原文件。');
 if(await hashMedia(before.path,options)!==entry.contentHash)throw Error('所选文件内容与原文件不一致，请选择同一份文件。');
 await probeMedia(before.path,options);
 try{
  await run(await findFFmpeg(),['-nostdin','-v','error','-xerror','-abort_on','empty_output','-protocol_whitelist','file,pipe','-i',before.path,'-map','0:V:0','-frames:v','1','-an','-f','null','-'],{signal:options.signal,windowsHide:true,timeout:15000});
 }catch{
  options.signal?.throwIfAborted();
  throw Error('无法解码原文件的第一帧，请检查文件和 FFmpeg。');
 }
 const after=await authorize();
 if(before.path!==after.path||['dev','ino','size','mtimeMs','ctimeMs'].some(key=>before.info[key]!==after.info[key])||!await displacedSource(root,settings,entry,options))throw Error('验证期间素材发生变化，请重新选择。');
 let converted;
 if(next.file!==media.file){
  try{await resolveAuthorizedMedia(root,{library:[next]},next.file);}
  catch(error){
   if(error.code!=='CWB_MEDIA_MISSING'||path.isAbsolute(next.file))throw error;
   const profile={maxWidth:entry.limits?.maxWidth||settings.playback.maxWidth,fps:entry.limits?.fps||settings.playback.fps};
   converted=await convertMedia(root,media.file,media.mime,randomUUID(),profile,options);
  }
 }
 return {next,converted};
}
