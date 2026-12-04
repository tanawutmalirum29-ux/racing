import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {compareClockSamples,clockSamplesMatch} from './clock-comparison.mjs';

// Actual source/raw/decoded clock crops from CI90. The fixture records each
// source PNG's SHA256, crop and commit; no font rendering or browser is mocked.
const fixture=JSON.parse(readFileSync(new URL('./fixtures/clock-ci90.json',import.meta.url),'utf8'));
const pixels=sample=>new Uint8ClampedArray(gunzipSync(Buffer.from(sample.pixels,'base64')));
const compare=(sample,kind)=>compareClockSamples(pixels(sample.reference),pixels(sample[kind]),sample.width,sample.height,fixture.expectedText,{landscape:sample.name==='landscape'});

test('actual raw portrait colour conversion passes by glyph shape despite failing the former RGB cutoff',()=>{
 for(const sample of fixture.cases){
  const result=compare(sample,'raw');assert.equal(result.valid,true);assert.equal(result.glyphs.length,fixture.expectedText.length);
  assert.equal(clockSamplesMatch(result,.97),true,sample.name);assert.ok(result.minimumGlyphAgreement>.998,sample.name);
  if(sample.name==='portrait')assert.ok(result.legacyDice<.95,'retain the real regression, not a simplified clean text image');
 }
});

test('actual decoded landscape and portrait clocks pass the encoded gate independently',()=>{
 for(const sample of fixture.cases){const result=compare(sample,'encoded');assert.equal(clockSamplesMatch(result,.92),true,sample.name);assert.ok(result.minimumGlyphAgreement>.995,sample.name);}
});

test('changing one genuine millisecond digit fails even when whole-clock agreement exceeds95percent',()=>{
 for(const sample of fixture.cases){
  const original=pixels(sample.raw),altered=new Uint8ClampedArray(original),correct=compare(sample,'raw');
  const six=correct.glyphs.find(glyph=>glyph.character==='6'),zero=correct.glyphs.at(-1);assert.equal(zero.character,'0');
  // Copy this very image's anti-aliased 6 onto its last 0, using the existing
  // background and real capture colours. The other eight glyphs stay intact.
  for(let y=0;y<sample.height;y++){
   const background=(y*sample.width+sample.width-1)*4;
   for(let x=zero.left;x<zero.right;x++)altered.set(original.slice(background,background+4),(y*sample.width+x)*4);
   const sourceLeft=six.inkStart-1,targetLeft=zero.inkStart-1;
   for(let dx=0;dx<six.inkEnd-six.inkStart+2;dx++){
    const source=(y*sample.width+sourceLeft+dx)*4,target=(y*sample.width+targetLeft+dx)*4;
    altered.set(original.slice(source,source+4),target);
   }
  }
  const result=compareClockSamples(pixels(sample.reference),altered,sample.width,sample.height,fixture.expectedText,{landscape:sample.name==='landscape'});
  assert.ok(result.globalAgreement>.95,'global agreement alone hides the wrong digit');assert.ok(result.glyphs.at(-1).agreement<.9,sample.name);
  assert.equal(clockSamplesMatch(result,.97),false);assert.equal(clockSamplesMatch(result,.92),false);
 }
});

test('actual stale final clocks from CI81 and CI83 remain rejected',()=>{
 const sample=fixture.cases.find(sample=>sample.name==='landscape');
 for(const stale of sample.stale){
  const result=compareClockSamples(pixels(sample.reference),pixels(stale),sample.width,sample.height,fixture.expectedText);
  assert.equal(clockSamplesMatch(result,.92),false,stale.clock);assert.ok(result.minimumGlyphAgreement<.9,stale.clock);
 }
});

test('a missing clock cannot pass through background normalization',()=>{
 const sample=fixture.cases[0],empty=new Uint8ClampedArray(sample.width*sample.height*4);
 const result=compareClockSamples(pixels(sample.reference),empty,sample.width,sample.height,fixture.expectedText);
 assert.equal(result.valid,false);assert.equal(clockSamplesMatch(result,.92),false);assert.equal(result.actualContrast,0);
});
