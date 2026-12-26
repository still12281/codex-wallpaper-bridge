import {createPanelDelivery} from '../src/panel-delivery.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneFixture} from './fixtures/startup-scene.mjs';
import {extractStill,deliverStartupStill} from '../src/startup-still.mjs';
import {createExperience,recordExperience} from '../src/startup-metrics.mjs';

const extract=bytes=>extractStill(bytes.length,(offset,size)=>bytes.subarray(offset,offset+size));
test('bounded first image only, without unpacking the rest or decompressing TEX data',async()=>{
 const pkg=sceneFixture({padding:4*1024*1024});
 let bytes=0;
 const image=await extractStill(pkg.length,(offset,size)=>{bytes+=size;return pkg.subarray(offset,offset+size);});
 assert.equal(image.width,640);assert.equal(image.height,360);
 assert(bytes<300*1024);
 for(const opts of [{layer:{origin:'0 0 0'}},{layer:{visible:{value:true}}},{layer:{alpha:0}},
  {layer:{script:'throw 1'}},{image:Buffer.alloc(100)},{compression:1}]){
  assert.equal(await extract(sceneFixture(opts)),null);
 }
});
test('invalid package counts, ranges, dimensions and payload sizes do not produce a still',async()=>{
 const file=sceneFixture();
 assert.equal(await extract(file.subarray(0,-1)),null);
 const huge=Buffer.from(file);
 huge.writeUInt32LE(0xffffffff,12);
 assert.equal(await extract(huge),null);
 const invalid=Buffer.from(file);
 invalid.writeUInt32BE(0x7fffffff,invalid.indexOf('IHDR')+4);
 assert.equal(await extract(invalid),null);
 assert.equal(await extractStill(65*1024*1024,()=>assert.fail('large file opened')),null);
});
test('first observations are independent and never infer a dynamic frame from the poster',()=>{
 const x=createExperience('one');
 assert(recordExperience(x,'panel',9));assert(recordExperience(x,'interactive',10));
 assert(recordExperience(x,'still',13));assert.equal(x.dynamicFrameMs,null);
 assert(!recordExperience(x,'panel',45));assert.equal(x.panelUsableMs,9);
 assert(!recordExperience(x,'toString',15));assert(recordExperience(x,'dynamic',120));
 assert.equal(x.dynamicFrameMs,120);
});

test('late preparation cannot deliver to a replaced package, project or selection',async()=>{
 const value={root:'root',name:'scene.pkg',etag:'v1',image:{}};
 let active=true;
 const opts={prepared:Promise.resolve(value),reader:{root:'root',metadata:async()=>({etag:'v2'})},
  pack:{name:value.name,metadata:{etag:'v1'}},config:{},isCurrent:()=>active};
 const page={evaluate:()=>assert.fail('stale image sent')};
 await deliverStartupStill(page,opts);
 opts.reader.root='replacement';
 opts.reader.metadata=async()=>({etag:'v1'});
 await deliverStartupStill(page,opts);
 opts.reader.root='root';
 opts.reader.metadata=async()=>{active=false;return {etag:'v1'};};
 await deliverStartupStill(page,opts);
});

test('a panel delivery for the previous document never reaches its replacement',async()=>{
 const delivery=createPanelDelivery({config:()=>({}),picker:'null'});
 let injections=0;
 const c={token:'before',evaluate:async()=>{injections++;return true;}};
 delivery.entry(c);
 const old=delivery.load(c,8);
 c.token='after';delivery.entry(c);
 await old;
 assert.equal(injections,0);
 await Promise.all([delivery.load(c,9),delivery.load(c,9)]);
 assert.equal(injections,1);
});
