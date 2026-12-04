// Real Canvas2D pixels in Chromium and WebKit. The fault-injected cases model
// WebKit 316235's zero draw-advance while leaving measureText intact. They are
// explicitly reported separately from native engine behavior and physical iPad QA.
import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {cpus,platform} from 'node:os';
import {GAME_VERSION} from '../game/version.mjs';

const output=process.env.NITRO_TEXT_REVIEW_OUTPUT??'artifacts/text-tunnel/text';
mkdirSync(output,{recursive:true});
const report={schema:'nitro-fury.text-review.v1',gameVersion:GAME_VERSION,baseline:'a73287620664f81438bd2aa608111fb8acc2f197',
 environment:{cpu:cpus()[0]?.model,platform:platform(),node:process.version},engines:[],
 limitations:['Linux WebKit is not the user’s installed iPad engine or fonts.','The known WebKit alignment regression is deliberately emulated in separately identified cases. No screenshot from an emulated case is labelled a native-device reproduction.']};
try{
 for(const [engine,launcher] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await launcher.launch({headless:true,...(engine==='chromium'?{args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
  try{
   const record={engine,version:browser.version(),cases:[]};report.engines.push(record);
   for(const [label,base] of [['before',process.env.NITRO_TEXT_BASELINE_URL??'http://127.0.0.1:8003'],['after',process.env.RACING_BASE_URL??'http://127.0.0.1:8000']]){
    const page=await browser.newPage({viewport:{width:1536,height:1067}}),errors=[];
    page.on('pageerror',error=>errors.push(String(error)));
    await page.route('**/canvas-review.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="th"><meta charset="utf-8"><title>Canvas text review</title><style>body{margin:0;background:#101724}canvas{display:block;max-width:100%;height:auto}</style><canvas id="review"></canvas></html>'}));
    await page.goto(base+'/canvas-review.html');
    const {cases,fonts}=await page.evaluate(async({label})=>{
     const [{Track},{Race},{drawBroadcast,drawPortrait},{LAUNCH,TIMING_START,INTRO_END}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/broadcast.mjs'),import('/game/launch.mjs')]);
     // Load an existing local Thai face under a probe-only family. A successful
     // FontFace load proves the font exists; fonts.check alone can accept a
     // missing family through fallback. Production still uses system-ui.
     const thaiFace=new FontFace('NitroReviewThai','local("Noto Sans Thai"), local("Noto Sans Thai Regular"), local("NotoSansThai-Regular")');
     await thaiFace.load();document.fonts.add(thaiFace);
     await document.fonts.ready;
     const results=[],nativeFill=CanvasRenderingContext2D.prototype.fillText,transformValues=m=>[m.a,m.b,m.c,m.d,m.e,m.f];
     const fontCanvas=document.createElement('canvas');fontCanvas.width=1200;fontCanvas.height=130;
     const fontContext=fontCanvas.getContext('2d',{willReadFrequently:true}),thaiSample='พร้อมสร้างการแข่งขัน';
     const sampleFont=font=>{
      fontContext.clearRect(0,0,fontCanvas.width,fontCanvas.height);fontContext.font=font;fontContext.textAlign='left';fontContext.textBaseline='middle';fontContext.fillStyle='#fff';
      nativeFill.call(fontContext,thaiSample,12,65);const metrics=fontContext.measureText(thaiSample),pixels=fontContext.getImageData(0,0,fontCanvas.width,fontCanvas.height).data;let inkPixels=0;
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]>32)inkPixels++;
      return {font,available:document.fonts.check(font,thaiSample),advance:metrics.width,inkPixels};
     };
     const fonts={sample:thaiSample,localThaiFace:{family:thaiFace.family,status:thaiFace.status},system:sampleFont('700 46px system-ui,sans-serif'),knownThai:sampleFont('700 46px NitroReviewThai'),note:'The local Thai face is verified and both samples contain ink; production system-ui fallback and physical iPad font selection are not asserted to be identical.'};
     if(thaiFace.status!=='loaded'||![fonts.system,fonts.knownThai].every(f=>f.available&&f.advance>0&&f.inkPixels>0))throw Error('Thai Canvas font samples are unavailable; install fonts-noto-core before reviewing text alignment');
     const titles=['neon-rush','saltline-speedway','terrace-switchback'];
     const specs=titles.map(track=>({id:'ready-'+track,track,phase:'ready',need:[{y:455,x:960,kind:'center'}]}));
     specs.push(...titles.map(track=>({id:'preview-'+track,track,phase:'intro',introTime:1,need:[{y:904,x:82,kind:'left'}]})),
      ...[3,2,1].map(digit=>({id:'countdown-'+digit,phase:'intro',introTime:INTRO_END-digit+.1,need:[{y:235,x:960,kind:'center'}]})),
      {id:'go-count',phase:'intro',introTime:INTRO_END+.1,need:[{y:235,x:960,kind:'center'}]},
      {id:'paused-input-story',phase:'running',paused:true,inputHud:true,need:[{y:160,x:960,kind:'center'},{y:88,x:1866,kind:'right'}]},
      {id:'results',phase:'finished',need:[{y:262,x:960,kind:'center'},{y:88,x:1866,kind:'right'}]},
      {id:'ready-half-size',phase:'ready',width:960,height:540,need:[{y:455,x:960,kind:'center'}]},
      {id:'ready-inherited-transform',phase:'ready',stale:true,need:[{y:455,x:960,kind:'center'}]},
      ...titles.map(track=>({id:'portrait-'+track,track,phase:'ready',portrait:true,need:[{y:1280,x:540,kind:'center'}]})),
      {id:'portrait-half-size',phase:'ready',portrait:true,width:540,height:960,need:[{y:1280,x:540,kind:'center'}]},
      {id:'portrait-countdown',phase:'intro',introTime:INTRO_END-2.5,portrait:true,need:[{y:1280,x:540,kind:'center'}]},
      {id:'portrait-results',phase:'finished',portrait:true,need:[{y:1182,x:540,kind:'center'}]});
     // The before snapshots retain their original product expectations. The
     // audience redesign removes setup metadata and commentary, while keeping
     // the independent Thai alignment and transform-restoration checks.
     const selected=label==='before'?[
      {id:'ready-neon-rush',phase:'ready',need:[{y:455,x:960,kind:'center'},{y:523,x:960,kind:'center'},{y:88,x:1866,kind:'right'}]},
      {id:'paused-input-story',phase:'running',paused:true,inputHud:true,need:[{y:160,x:960,kind:'center'},{y:888,x:965,kind:'center'},{y:927,x:965,kind:'center'},{y:1028,x:960,kind:'center'}]},
      {id:'results',phase:'finished',need:[{y:262,x:960,kind:'center'}]}
     ]:specs;
     for(const emulate of [false,true])for(const spec of selected){
      const track=new Track(spec.track??'neon-rush'),race=new Race(track).reset(8,3,1),portrait=!!spec.portrait;
      const canvas=document.querySelector('#review');canvas.width=spec.width??(portrait?1080:1920);canvas.height=spec.height??(portrait?1920:1080);
      const ctx=canvas.getContext('2d'),calls=[],scale=canvas.width/(portrait?1080:1920);
      ctx.fillStyle='#101724';ctx.fillRect(0,0,canvas.width,canvas.height);
      if(spec.stale)ctx.setTransform(1.4,.015,0,.7,31,-18);
      const initialTransform=transformValues(ctx.getTransform());
      ctx.fillText=function(value,x,y,...rest){
       const text=String(value),intendedAlign=this.textAlign,savedAlign=intendedAlign;
       const fault=emulate&&/[\u0E00-\u0E7F]/u.test(text)&&['center','right','end'].includes(intendedAlign);
       if(fault)this.textAlign='left';
       const transform=transformValues(this.getTransform());
       calls.push({text,x,y,font:this.font,align:this.textAlign,intendedAlign,baseline:this.textBaseline,direction:this.direction,transform,fault});
       nativeFill.call(this,text,x,y,...rest);this.textAlign=savedAlign;
      };
      const settings={hud:true,inputHud:!!spec.inputHud,raceNumber:1,laps:1,intensity:1};
      const state={track,race,settings,phase:spec.phase,introTime:spec.introTime??0,paused:!!spec.paused,replaying:!!spec.paused,prepared:false,shot:{ids:[0,1],mode:'pair',reason:'ออกจากโค้ง · ใครรักษาความเร็วได้'},view:null};
      if(portrait){const source=document.createElement('canvas');source.width=1920;source.height=1080;source.getContext('2d').fillRect(0,0,1920,1080);drawPortrait(ctx,source,state);}else drawBroadcast(ctx,state);
      const afterTransform=transformValues(ctx.getTransform());
      const checks=spec.need.map(expected=>{
       // Anchor expectations come from the design coordinates, independent of
       // the label helper's measured-left implementation.
       const call=calls.find(c=>Math.abs(c.y-expected.y)<.01&&(expected.kind!=='right'||/^\d\d:\d\d\.\d\d\d$/.test(c.text)));
       if(!call)return {expected,found:false};
       const size=Number(call.font.match(/([\d.]+)px/)?.[1]??24),mask=document.createElement('canvas');
       mask.width=canvas.width;mask.height=Math.ceil(size*4*scale+20);const m=mask.getContext('2d',{willReadFrequently:true});
       const [a,b,c,d,e,f]=call.transform,top=(call.y-size*2)*scale;
       m.setTransform(a,b,c,d,e,f-top);m.font=call.font;m.direction=call.direction;m.textAlign='left';m.textBaseline=call.baseline;m.fillStyle='#fff';
       const metrics=m.measureText(call.text),advance=metrics.width;
       if(!Number.isFinite(advance)||advance<=0)throw Error('Native Canvas advance is unavailable for '+call.text);
       // Canvas centers advance, including trailing spaces. WebKit can report
       // actualBoundingBoxRight as the advance even when the final spaces have
       // no ink. Measure the visible bounds independently by rasterizing the
       // complete string LEFT-aligned; never reuse the production x coordinate,
       // center/right draw alignment, or their potentially faulty ink metrics.
       const reference=document.createElement('canvas'),referenceOrigin=Math.ceil(size*3*scale+8);
       reference.width=Math.ceil((advance+size*6)*scale+32);reference.height=mask.height;
       const r=reference.getContext('2d',{willReadFrequently:true});
       r.setTransform(scale,0,0,scale,0,0);r.font=call.font;r.direction=call.direction;r.textAlign='left';r.textBaseline=call.baseline;r.fillStyle='#fff';
       nativeFill.call(r,call.text,referenceOrigin/scale,size*2);
       const referencePixels=r.getImageData(0,0,reference.width,reference.height).data;let referenceLeft=reference.width,referenceRight=-1,referenceCount=0;
       for(let y=0;y<reference.height;y++)for(let x=0;x<reference.width;x++)if(referencePixels[(y*reference.width+x)*4+3]>32){referenceLeft=Math.min(referenceLeft,x);referenceRight=Math.max(referenceRight,x);referenceCount++;}
       if(!referenceCount)throw Error('Native left-aligned reference has no ink for '+call.text);
       const referenceInk=expected.kind==='left'?referenceLeft:expected.kind==='right'?referenceRight:(referenceLeft+referenceRight)/2;
       const inkBias=(referenceInk-referenceOrigin)/scale-advance*(expected.kind==='left'?0:expected.kind==='right'?1:.5);
       m.textAlign=call.align;nativeFill.call(m,call.text,call.x,call.y);
       const pixels=m.getImageData(0,0,mask.width,mask.height).data;let left=mask.width,right=-1,topInk=mask.height,bottomInk=-1,count=0;
       for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++)if(pixels[(y*mask.width+x)*4+3]>32){left=Math.min(left,x);right=Math.max(right,x);topInk=Math.min(topInk,y);bottomInk=Math.max(bottomInk,y);count++;}
       const observed=expected.kind==='left'?left:expected.kind==='right'?right:(left+right)/2,anchor=expected.x*scale,wanted=anchor+inkBias*scale,tolerance=Math.max(3,size*scale*.12);
       return {text:call.text,expected,found:count>0,left,right,inkPixels:count,observed,anchor,advance,inkBias,inkBiasMethod:'native-left-raster',reference:{origin:referenceOrigin,left:referenceLeft,right:referenceRight,inkPixels:referenceCount},wanted,error:Math.abs(observed-wanted),tolerance,pass:count>0&&Math.abs(observed-wanted)<=tolerance,drawAlign:call.align,faultTriggered:call.fault};
      });
      const forbidden=/\bSEED\b|\bRACE 1\b|AI RACERS|นักแข่ง AI|S\+|AI INPUT|THROTTLE|BRAKE|ระยะห่าง|ห่างประมาณ|ผลต่าง|นอกเฟรม|แยกเส้นทาง|ต่างเส้นทาง|เข้าแล้ว|ออกจากโค้ง|กล้องประจำ|ผู้ผลิต/;
      results.push({id:spec.id,emulation:emulate?'webkit-316235-draw-advance-zero':'none',width:canvas.width,height:canvas.height,checks,audienceTextClean:calls.every(call=>!forbidden.test(call.text)),transformRestored:JSON.stringify(initialTransform)===JSON.stringify(afterTransform),png:canvas.toDataURL('image/png')});
      delete ctx.fillText;
     }
     return {cases:results,fonts};
    },{label});
    (record.fontSamples??=[]).push({label,...fonts});
    for(const result of cases){
     const name=`${engine}-${label}-${result.id}-${result.emulation==='none'?'native':'emulated'}.png`;
     writeFileSync(`${output}/${name}`,Buffer.from(result.png.split(',')[1],'base64'));delete result.png;
     record.cases.push({label,...result,file:name});
     if(label==='after'){
      assert.ok(result.transformRestored,`${engine}/${result.id} must restore drawing transform`);
      assert.ok(result.audienceTextClean,`${engine}/${result.id} must omit producer metadata, gaps and internal camera commentary`);
      for(const check of result.checks)assert.ok(check.pass,`${engine}/${result.id}/${result.emulation}: ${JSON.stringify(check)}`);
     }
    }
    assert.deepEqual(errors,[]);await page.close();
   }
   const old=record.cases.find(c=>c.label==='before'&&c.id==='ready-neon-rush'&&c.emulation!=='none');
   assert.ok(old.checks[0].error>50,'the emulated previous release must reproduce the reported rightward Thai displacement');
   const current=record.cases.find(c=>c.label==='after'&&c.id==='ready-neon-rush'&&c.emulation!=='none');
   assert.ok(current.checks.every(c=>c.pass),'the workaround must tolerate the known shaped-text alignment defect');
  }finally{await browser.close();}
 }
 report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{writeFileSync(`${output}/text-review.json`,JSON.stringify(report,null,2));}
console.log(JSON.stringify({status:report.status,engines:report.engines.map(e=>({engine:e.engine,cases:e.cases.length,afterChecks:e.cases.filter(c=>c.label==='after').reduce((n,c)=>n+c.checks.length,0)}))}));
