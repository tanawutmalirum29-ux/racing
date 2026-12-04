import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {compareClockSamples,clockSamplesMatch,compareClockOracle,clockSampleRegion} from './clock-comparison.mjs';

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

const junction=JSON.parse(readFileSync(new URL('./fixtures/clock-ci103.json',import.meta.url),'utf8'));
test('actual CI102/103 frozen source and captured clocks agree independently of the later live scene',()=>{
 for(const sample of junction.cases){
  const {width,height}=sample.region,landscape=sample.orientation==='landscape';
  for(const kind of ['raw','encoded'])if(sample[kind]){
   const result=compareClockSamples(pixels(sample.reference),pixels(sample[kind]),width,height,junction.expectedText,{landscape,glyphBounds:sample.glyphBounds});
   assert.equal(result.glyphs.length,9);assert.equal(clockSamplesMatch(result,kind==='raw'?.97:.92),true,sample.name+' '+kind);
  }
  if(!landscape){
   const withoutMetrics=compareClockSamples(pixels(sample.reference),pixels(sample.raw),width,height,junction.expectedText,{landscape});
   assert.equal(withoutMetrics.glyphs.length,8,'retain the actual touching 44 regression');
  }else assert.ok(sample.liveComparison.minimumGlyphAgreement<.97,'retain evidence that comparing the later live scene failed');
 }
});

test('clock sampling uses text metrics and excludes a bright scene feature outside the timestamp',()=>{
 const sample=junction.cases.find(sample=>sample.name==='ci103-landscape'),{width,height}=sample.region,reference=pixels(sample.reference),raw=pixels(sample.raw),contaminated=new Uint8ClampedArray(reference);
 // The original CI103 report identified an extra component at crop x9–10,
 // before the real first digit at x66. Add that unrelated highlight explicitly.
 for(let y=12;y<20;y++)contaminated.set([255,255,255,255],(y*width+9)*4);
 assert.equal(compareClockSamples(contaminated,raw,width,height,junction.expectedText).glyphs.length,10);
 const context={save(){},restore(){},measureText(){return {width:146.37,actualBoundingBoxLeft:145.37,actualBoundingBoxRight:-.3,actualBoundingBoxAscent:14,actualBoundingBoxDescent:10};}};
 const region=clockSampleRegion(context,{landscape:true,text:junction.expectedText});assert.equal(context.font,'700 32px system-ui,sans-serif');assert.ok(region.x>1664);assert.ok(region.x<=1721&&region.x+region.width>=1865);
 const crop=input=>{
  const output=new Uint8ClampedArray(region.width*region.height*4),left=region.x-sample.region.x,top=region.y-sample.region.y;
  for(let y=0;y<region.height;y++)output.set(input.slice(((top+y)*width+left)*4,((top+y)*width+left+region.width)*4),y*region.width*4);
  return output;
 };
 const result=compareClockSamples(crop(contaminated),crop(raw),region.width,region.height,junction.expectedText);
 assert.equal(result.glyphs.length,9);assert.equal(clockSamplesMatch(result,.97),true);
});

// These are offscreen product-HUD renders from a separate font oracle. Their
// provenance is explicit; they are not presented as new browser recordings.
const oracleFixture=JSON.parse(readFileSync(new URL('./fixtures/clock-oracle-44-308.json',import.meta.url),'utf8'));
const unpackOracle=sample=>({...sample.oracle,pixels:pixels(sample.oracle)});
test('an independently rendered endpoint oracle accepts the actual HUD over both bright and dark scenery',()=>{
 for(const sample of oracleFixture.cases)for(const kind of ['bright','dark']){
  const result=compareClockOracle(unpackOracle(sample),pixels(sample.samples[kind]));
  assert.equal(result.expectedText,'00:44.308');assert.equal(result.glyphs.length,9);assert.equal(clockSamplesMatch(result,.97),true,sample.name+' '+kind);
 }
});

test('a stale frozen source at the previous 120Hz tick fails even when the captured frame matches it exactly',()=>{
 assert.equal(oracleFixture.expectedText,'00:44.308');assert.equal(oracleFixture.staleText,'00:44.300');assert.ok(Math.abs(oracleFixture.endpoint-oracleFixture.staleTime-1/120)<1e-9);
 for(const sample of oracleFixture.cases){
  const oracle=unpackOracle(sample),stale=pixels(sample.samples.stale),{width,height}=oracle.region;
  const matchingStaleCapture=compareClockSamples(stale,stale,width,height,oracleFixture.staleText,{landscape:oracle.landscape,glyphBounds:oracle.glyphBounds});
  assert.equal(clockSamplesMatch(matchingStaleCapture,.97),true,'the capture agrees with its stale source');
  const independent=compareClockOracle(oracle,stale);
  assert.ok(independent.glyphs.slice(0,-1).every(glyph=>glyph.agreement>.97),'only the final 8 changed to 0');assert.ok(independent.glyphs.at(-1).agreement<.8);
  assert.equal(clockSamplesMatch(independent,.97),false,sample.name);assert.equal(clockSamplesMatch(independent,.92),false,sample.name);
 }
});

test('the independent endpoint oracle rejects a source with no clock',()=>{
 for(const sample of oracleFixture.cases){const oracle=unpackOracle(sample),empty=new Uint8ClampedArray(oracle.pixels.length),result=compareClockOracle(oracle,empty);assert.equal(clockSamplesMatch(result,.97),false);assert.equal(result.minimumGlyphAgreement,0);}
});
