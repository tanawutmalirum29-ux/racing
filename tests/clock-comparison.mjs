// Test-only comparison of the rendered clock with raw/decoded capture pixels.
// Chroma subsampling changes RGB edge colours without changing glyph geometry.
// Keep antialiasing as soft luminance coverage and check every glyph: a whole
// clock overlap can conceal one changed millisecond digit among eight matches.
export function compareClockSamples(expected,actual,width,height,expectedText,{landscape=true,glyphBounds=null}={}){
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
 const global=agreement(0,width),glyphs=glyphBounds?glyphBounds.map((bounds,index)=>({...bounds,index,character:expectedText[index]??null,...agreement(bounds.left,bounds.right)})):runs.map((run,index)=>{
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

function clockTypography(context,{landscape,raceNumber=1,laps=1,lap=1}){
 context.font=`700 ${landscape?32:26}px system-ui,sans-serif`;context.textAlign=landscape?'right':'left';context.textBaseline='middle';
 return {x:landscape?1866:64+context.measureText(`RACE ${raceNumber}  ·  LAP ${lap} / ${laps}  ·  `).width,y:landscape?88:206};
}

// Use the same font metrics as the HUD. A fixed 230px landscape box included
// unrelated bright road markings in CI103 and misidentified one as a digit.
export function clockSampleRegion(context,options){
 context.save();const anchor=clockTypography(context,options),metrics=context.measureText(options.text);
 const x=Math.floor(anchor.x-metrics.actualBoundingBoxLeft)-2,y=Math.floor(anchor.y-metrics.actualBoundingBoxAscent)-2;
 const right=Math.ceil(anchor.x+metrics.actualBoundingBoxRight)+2,bottom=Math.ceil(anchor.y+metrics.actualBoundingBoxDescent)+2;
 context.restore();return {x,y,width:right-x,height:bottom-y};
}

// This is an independent timestamp oracle, not a copy of the frozen frame.
// The caller draws its intended endpoint on a separate opaque canvas with the
// HUD's exact font/coordinates. White-on-black pixels retain glyph coverage,
// including antialiasing; foreground is the actual HUD text colour.
export function drawClockOracle(context,options){
 const region=clockSampleRegion(context,options);context.save();
 const anchor=clockTypography(context,options),textStart=anchor.x-(options.landscape?context.measureText(options.text).width:0);
 // Advance boundaries belong to the independently rendered string. They do
 // not discover characters in the scene, and remain distinct if glyphs touch.
 const boundaries=Array.from({length:options.text.length+1},(_,i)=>Math.floor(textStart+context.measureText(options.text.slice(0,i)).width-region.x));
 const glyphBounds=Array.from(options.text,(_character,i)=>({left:i?boundaries[i]:0,right:i===options.text.length-1?region.width:boundaries[i+1]}));
 context.fillStyle='#000';context.fillRect(region.x,region.y,region.width,region.height);context.fillStyle='#fff';context.fillText(options.text,anchor.x,anchor.y);context.restore();
 return {text:options.text,landscape:options.landscape,region,glyphBounds,foreground:options.landscape?[255,255,255]:[188,203,223],pixels:context.getImageData(region.x,region.y,region.width,region.height).data};
}

// A translucent landscape HUD permits a changing scene behind its clock. For
// each font-coverage pixel, bound the possible displayed RGB from the actual
// HUD gradient and any underlying RGB in [0,255]. An incorrect white stroke
// or missing stroke lies outside those bounds; a road moving behind it does
// not. Two RGB levels cover integer compositing, not a changed glyph.
export function compareClockOracle(oracle,actual){
 const {region:{width,height,y:top},pixels,foreground,text,landscape,glyphBounds}=oracle;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||pixels.length!==width*height*4||actual.length!==pixels.length)throw Error('Clock oracle requires matching RGBA dimensions');
 if(!/^\d+:\d{2}\.\d{3}$/.test(text))throw Error('Clock oracle requires the intended timestamp');
 const coverage=Float64Array.from({length:width*height},(_,i)=>(pixels[i*4]+pixels[i*4+1]+pixels[i*4+2])/(255*3));
 const agreement=(left,right)=>{
  let expectedCoverage=0,error=0;
  for(let y=0;y<height;y++){
   // Broadcast: #050c18eb at y0 fades to transparent at y190.
   // Portrait: the clock is above the world image on solid #07101d.
   const opacity=landscape?235/255*Math.max(0,1-(top+y+.5)/190):1,base=landscape?[5,12,24]:[7,16,29];
   const backgroundMax=base.map(channel=>channel*opacity+255*(1-opacity));
   for(let x=left;x<right;x++){
    const index=(y*width+x)*4;expectedCoverage+=coverage[y*width+x];
    for(let channel=0;channel<3;channel++){
     const alpha=pixels[index+channel]/255,low=foreground[channel]*alpha,high=low+backgroundMax[channel]*(1-alpha),value=actual[index+channel];
     const outside=Math.max(0,low-value-2,value-high-2);
     error+=Math.min(1,outside/Math.max(1,foreground[channel]-backgroundMax[channel]))/3;
    }
   }
  }
  return {agreement:Math.max(0,1-error/Math.max(1,expectedCoverage)),expectedCoverage,error};
 };
 const global=agreement(0,width),glyphs=glyphBounds.map((bounds,index)=>({...bounds,index,character:text[index]??null,...agreement(bounds.left,bounds.right)}));
 return {method:'independent-font-clock-oracle-v1',expectedText:text,width,height,valid:glyphs.length===text.length&&glyphs.every(glyph=>glyph.expectedCoverage>4),globalAgreement:global.agreement,minimumGlyphAgreement:glyphs.length?Math.min(...glyphs.map(glyph=>glyph.agreement)):0,glyphs};
}
