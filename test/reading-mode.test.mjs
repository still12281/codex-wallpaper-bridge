import test from 'node:test';
import assert from 'node:assert/strict';
import {appearanceSnapshot,parsePreset,sanitizeReading} from '../src/appearance-model.mjs';

const defaults={mode:'off',strength:75,dotIncoming:75,dotOutgoing:75,composer:60,menus:85};
const parse=appearance=>parsePreset(JSON.stringify({format:'codex-wallpaper-appearance',version:1,name:'Test',appearance})).appearance;

test('legacy settings and v1 presets default to disabled reading',()=>{
 assert.deepEqual(appearanceSnapshot({}).reading,defaults);
 assert.deepEqual(parse({darkOverlay:.4,lightOverlay:.35,pauseOnBlur:false}).reading,defaults);
});

test('reading controls round-trip without temporary state or shared objects',()=>{
 const settings={reading:{mode:'auto',strength:0,dotIncoming:10,dotOutgoing:25,composer:100,menus:60},temporary:true};
 const snapshot=appearanceSnapshot(settings);
 assert.deepEqual(snapshot.reading,settings.reading);
 assert.deepEqual(parse(snapshot),snapshot);
 assert(!('temporary' in snapshot));
 settings.reading.composer=0;
 assert.equal(snapshot.reading.composer,100);
 assert.deepEqual(sanitizeReading({strength:0}),{...defaults,strength:0});
});

test('reject invalid mode, unknown fields and invalid percentages',()=>{
 for(const reading of [null,[],true,{mode:'temporary'},{temporary:true},{dotIncoming:101},{dotOutgoing:-1},{composer:'50'},{menus:null},JSON.parse('{"__proto__":10}')]){
  assert.throws(()=>parse({...appearanceSnapshot({}),reading}),/阅读/);
 }
 for(const strength of [Infinity,NaN])assert.throws(()=>sanitizeReading({strength}),/阅读/);
});
