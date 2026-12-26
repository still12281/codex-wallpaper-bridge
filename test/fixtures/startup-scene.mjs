import {crc32,deflateSync} from 'node:zlib';
import {writePkg} from '../../vendor/webwallgl/we-scene/pkg/container.js';

function integer(n,be=false){
 const b=Buffer.alloc(4);
 if(be)b.writeUInt32BE(n);else b.writeUInt32LE(n);
 return b;
}

function png(){
 const chunk=(tag,bytes)=>{
  const data=Buffer.concat([Buffer.from(tag),bytes]);
  return Buffer.concat([integer(bytes.length,true),data,integer(crc32(data),true)]);
 };
 return Buffer.concat([
  Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.concat([integer(640,true),integer(360,true),Buffer.from([8,2,0,0,0])])),
  chunk('IDAT',deflateSync(Buffer.alloc((640*3+1)*360))),chunk('IEND',Buffer.alloc(0))
 ]);
}

export function sceneFixture({layer={},image=png(),compression=0,padding=0}={}){
 const json=value=>Buffer.from(JSON.stringify(value));
 const width=640,height=360;
 const texture=Buffer.concat([
  Buffer.from('TEXV0005\0TEXI0001\0'),
  ...[0,2,width,height,width,height,0].map(n=>integer(n)),
  Buffer.from('TEXB0003\0'),
  ...[1,13,1,width,height,compression,compression?1024*1024*32:image.length,image.length].map(n=>integer(n)),image
 ]);
 const scene={general:{orthogonalprojection:{width,height}},objects:[
  {image:'models/base.json',size:'640 360',origin:'320 180 0',...layer},
  {text:'Do not use a dated composite'}
 ]};
 return Buffer.from(writePkg([
  {name:'scene.json',data:json(scene)},
  {name:'models/base.json',data:json({material:'materials/base.json'})},
  {name:'materials/base.json',data:json({passes:[{shader:'genericimage4',textures:['base']}]})},
  {name:'materials/base.tex',data:texture},
  {name:'other',data:Buffer.alloc(padding)}
 ]));
}
