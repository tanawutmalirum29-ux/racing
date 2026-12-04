// Test-only comparison of the rendered clock with raw/decoded capture pixels.
// Chroma subsampling changes RGB edge colours without changing glyph geometry.
// Keep antialiasing as soft luminance coverage and check every glyph: a whole
// clock overlap can conceal one changed millisecond digit among eight matches.
export function compareClockSamples(expected,actual,width,height,expectedText,{landscape=true}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||expected.length!==width*height*4||actual.length!==expected.length)throw Error('Clock samples require matching RGBA dimensions');
 if(!/^\d+:\d{2}\.\d{3}$/.test(expectedText))throw Error('Expected clock must contain minutes, seconds and milliseconds');
 const percentile=(values,fraction)=>{const sorted=[...values].sort((a,b)=>a-b),position=(sorted.length-1)*fraction,index=Math.floor(position);return sorted[index]+(sorted[Math.min(index+1,sorted.length-1)]-sorted[index])*(position-index);};
 const coverage=pixels=>{
  const luminance=Float64Array.from({length:width*height},(_,i)=>.2126*pixels[i*4]+.7152*pixels[i*4+1]+.0722*pixels[i*4+2]);
  const background=percentile(luminance,.2),foreground=percentile(luminance,.98),contrast=foreground-background;
  // Suppress the dark panel's small texture variation. Preserve the middle
  // 80% of edge coverage instead of making a binary RGB/saturation decision.
  const values=Float64Array.from(luminance,value=>contrast>0?Math.max(0,Math.min(1,(value-background-.1*contrast)/(.8*contrast))):0);
  return {values,background,foreground,contrast};
 };
 const a=coverage(expected),b=coverage(actual),runs=[];
 let start=null;
 for(let x=0;x<=width;x++){
  let ink=false;if(x<width)for(let y=0;y<height;y++)if(a.values[y*width+x]>.5){ink=true;break;}
  if(ink&&start===null)start=x;
  if(!ink&&start!==null){runs.push({start,end:x});start=null;}
 }
 const agreement=(left,right)=>{
  let expectedCoverage=0,actualCoverage=0,shared=0;
  for(let y=0;y<height;y++)for(let x=left;x<right;x++){const i=y*width+x;expectedCoverage+=a.values[i];actualCoverage+=b.values[i];shared+=Math.min(a.values[i],b.values[i]);}
  return {agreement:2*shared/Math.max(1e-9,expectedCoverage+actualCoverage),expectedCoverage,actualCoverage};
 };
 const global=agreement(0,width),glyphs=runs.map((run,index)=>{
  const left=index?Math.floor((runs[index-1].end+run.start)/2):0,right=index<runs.length-1?Math.floor((run.end+runs[index+1].start)/2):width;
  return {index,character:expectedText[index]??null,left,right,inkStart:run.start,inkEnd:run.end,...agreement(left,right)};
 });
 let expectedClockPixels=0,actualClockPixels=0,intersection=0;
 const white=(pixels,i)=>Math.min(pixels[i],pixels[i+1],pixels[i+2])>(landscape?190:145)&&Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])<(landscape?35:65);
 for(let i=0;i<expected.length;i+=4){const x=white(expected,i),y=white(actual,i);expectedClockPixels+=x;actualClockPixels+=y;intersection+=x&&y;}
 const valid=a.contrast>=80&&b.contrast>=80&&global.expectedCoverage>200&&glyphs.length===expectedText.length&&glyphs.every(glyph=>glyph.expectedCoverage>4);
 return {method:'soft-luminance-per-glyph-v1',expectedText,width,height,valid,globalAgreement:global.agreement,minimumGlyphAgreement:glyphs.length?Math.min(...glyphs.map(glyph=>glyph.agreement)):0,expectedCoverage:global.expectedCoverage,actualCoverage:global.actualCoverage,expectedContrast:a.contrast,actualContrast:b.contrast,glyphs,legacyDice:2*intersection/Math.max(1,expectedClockPixels+actualClockPixels),expectedClockPixels,actualClockPixels};
}

export function clockSamplesMatch(comparison,threshold){
 return comparison.valid&&comparison.globalAgreement>threshold&&comparison.minimumGlyphAgreement>threshold;
}

// The page's source context supplies the exact font metrics used by its HUD.
export function clockSampleRegion(context,{landscape,raceNumber=1,laps=1,lap=1,text}){
 if(landscape)return {x:1655,y:65,width:230,height:46};
 context.save();context.font='700 26px system-ui,sans-serif';
 const x=Math.floor(64+context.measureText(`RACE ${raceNumber}  ·  LAP ${lap} / ${laps}  ·  `).width)-2,width=Math.ceil(context.measureText(text).width)+4;
 context.restore();return {x,y:185,width,height:42};
}
