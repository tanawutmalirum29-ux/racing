// Actual UI capture on both immutable 0.5.2 and the candidate. Frame timing is
// reported as observed; this is not a physical-device performance certification.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {cpus,platform} from 'node:os';
import {GAME_VERSION} from '../game/version.mjs';

const output='artifacts/renovation';mkdirSync(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={version:GAME_VERSION,environment:{cpu:cpus()[0]?.model,logicalCPUs:cpus().length,platform:platform(),node:process.version,browser:browser.version(),renderer:'SwiftShader software WebGL2'},runs:[]};
try{
 for(const [label,base] of [['before',process.env.NITRO_PREVIOUS_URL??'http://127.0.0.1:8002'],['after',process.env.RACING_BASE_URL??'http://127.0.0.1:8000']]){
  const page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true}),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{window.SimVerse={register(r){window.__registered=r;}};});
  await page.goto(base+'/game/');await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000});
  const control=(id,value)=>page.evaluate(({id,value})=>window.__registered.scene.controls.find(c=>c.id===id).apply(value),{id,value});
  const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
  await control('quality','low');if(label==='before'){await control('racers',8);await control('intensity',100);await control('seed',3);}await control('camera','director');await control('recordPortrait',label==='after');
  const initial=await state(),openingProtagonist=initial.race.entries.find(e=>e.grid===0).id;assert.equal(initial.race.count,8);if(label==='before')assert.equal(initial.version,'0.5.2');
  if(label==='after'){assert.equal(initial.version,GAME_VERSION);assert.equal(initial.scenarioId,'race-one');assert.equal(initial.introDuration,10);assert.ok(initial.race.entries.every(e=>e.skill===1));assert.equal(initial.camera.introStage,'course-corner');}
  await page.screenshot({path:`${output}/${label}-producer.png`,fullPage:true});
  await page.evaluate(async()=>{
   const {Renderer}=await import('/game/renderer.mjs');
   const original=Renderer.prototype.render;window.__unwrappedRender=original;window.__cameraSamples=[];window.__openingFrames={};
   Renderer.prototype.render=function(...args){
    const result=original.apply(this,args),view=this.lastView,c=args[0],roster=args[5],intro=args[6];
    if(window.__cameraSamples.length<1800&&view){
     const s=window.RacingDiagnostics.getState(),entry=roster?.find(e=>e.car===c);
     window.__cameraSamples.push({wallTime:performance.now()/1000,phase:s.phase,intro,raceTime:s.race.time,id:entry?.id,eye:view.eye,target:view.target,fov:view.fov,mode:view.mode,car:[c.x,c.y,c.z],speed:c.speed,cut:view.cameraCut??this.camera.cut,entries:roster?.map(e=>({id:e.id,speedKmh:e.car.speed*3.6,roadId:e.car.roadId,boosting:e.car.boosting,padRemaining:e.car.padRemaining,airRemaining:e.car.airRemaining,landingRemaining:e.car.landingRemaining,slip:e.car.slip,airborne:e.car.airborne}))});
     // Preparing a recorder paints a paused ready frame before launch(). Do not
     // let that frame consume the first actual opening screenshot.
     const key=s.phase==='intro'&&intro!==null&&intro!==undefined?Math.floor(intro):s.phase==='running'&&s.race.time<3?'go':null;
     if(key!==null&&!window.__openingFrames[key])queueMicrotask(()=>{window.__openingFrames[key]={png:document.querySelector('#game').toDataURL('image/png'),portraitPng:document.querySelector('#portrait-output').toDataURL('image/png'),portraitLayout:window.RacingDiagnostics.getState().portrait.layout,intro,raceTime:s.race.time,focus:entry?.id};});
    }
    return result;
   };
  });
  await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();await page.locator('#record-start').click();
  // Keep the candidate recording running through its first high-speed battle.
  // The opening and action therefore come from one unmodified live authored race.
  const captureUntil=30;
  await page.waitForFunction(t=>window.RacingDiagnostics.getState().phase==='running'&&window.RacingDiagnostics.getState().race.time>=t,captureUntil,{timeout:180000,polling:100});
  await control('pause',true);await page.locator('#record-stop').click();
  const count=label==='after'?2:1;
  await page.waitForFunction(n=>!window.RacingDiagnostics.getState().recording&&window.RacingDiagnostics.getState().downloads.length===n,count,{timeout:45000});
  const captured=await page.evaluate(()=>({samples:window.__cameraSamples,frames:window.__openingFrames})),files=[];
  for(const [key,frame] of Object.entries(captured.frames)){
   if(!['0','2','4','6','8','9','go'].includes(key))continue;
   const name=`${label}-opening-${key}.png`;writeFileSync(`${output}/${name}`,Buffer.from(frame.png.split(',')[1],'base64'));files.push(name);
   if(label==='after'){
    assert.equal(frame.portraitLayout,'wide','the portrait opening must keep a stable full-width composition through GO');
    const portraitName=`${label}-opening-portrait-${key}.png`;writeFileSync(`${output}/${portraitName}`,Buffer.from(frame.portraitPng.split(',')[1],'base64'));files.push(portraitName);
   }
  }
  const completedDownloads=(await state()).downloads;
  for(const [recordingLabel,orientation] of [['master-1920x1080','landscape'],...(count===2?[['portrait-1080x1920','portrait']]:[])]){
   const i=completedDownloads.findIndex(d=>d.label===recordingLabel);assert.ok(i>=0,'recording orientation must match its actual label');
   const d=page.waitForEvent('download');await page.locator('#downloads .video-download').nth(i).click();const video=await d;
   const name=`${label}-opening-${orientation}.webm`;await video.saveAs(`${output}/${name}`);files.push(name);
   const m=page.waitForEvent('download');await page.locator('#downloads .recording-map-download').nth(i).click();await (await m).saveAs(`${output}/${name.replace('.webm','-map.json')}`);
  }
  const last=await state(),introSamples=captured.samples.filter(s=>s.phase==='intro'),goSamples=captured.samples.filter(s=>s.phase==='running'&&s.raceTime<2.9);
  if(label==='after'){
   assert.ok(introSamples.length>=5,'the recorded opening needs real rendered frames');
   assert.ok(goSamples.length>0);assert.ok([...introSamples,...goSamples].every(s=>s.id===openingProtagonist),'the opening protagonist must remain the same after GO');
  }
  const opening=await page.evaluate(()=>window.RacingDiagnostics.getSnapshot());
  const modes=[];
  if(label==='after'){
   for(const mode of ['chase','crane','side','orbit','trackside','pair']){
    await control('camera',mode);await control('start');
    const start=(await state()).race.time;
    await page.waitForFunction(t=>window.RacingDiagnostics.getState().race.time>=t+1.2,start,{timeout:60000,polling:100});
    await control('pause',true);const s=await state();
    assert.ok(s.camera.eye.every(Number.isFinite)&&s.camera.target.every(Number.isFinite));
    const png=await page.locator('#game').evaluate(c=>c.toDataURL('image/png'));
    const name=`after-${mode}.png`;writeFileSync(`${output}/${name}`,Buffer.from(png.split(',')[1],'base64'));files.push(name);modes.push({mode,raceTime:s.race.time,camera:s.camera});
   }
   await page.evaluate(s=>window.__registered.snapshot.restore(s),opening);
   assert.ok(Math.abs((await state()).race.time-opening.race.time)<1/120);
  }
  // Fixed opening poses make composition review possible even when the software
  // recorder skips an entire second. They are separate from the live video.
  const poses=await page.evaluate(async({ids})=>{
   const [{Track},{Race},{Renderer}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs')]);
   Renderer.prototype.render=window.__unwrappedRender;
   const track=new Track(),race=new Race(track).reset(8,3,1),canvas=document.createElement('canvas'),renderer=new Renderer(canvas,track);
   renderer.setQuality('low');renderer.resize(1920,1080);
   const car=race.entries.find(e=>e.id===ids[0]).car,identity=JSON.stringify(race.save()),pictures=[];
   for(const time of [0,2,4,6,8,9,10]){
    renderer.render(car,1/60,'chase',true,false,race.entries,time,{mode:'chase',ids,opening:true,reason:'launch-pack'});
    pictures.push({time,view:renderer.lastView,glError:renderer.gl.getError(),poseUnchanged:identity===JSON.stringify(race.save()),png:canvas.toDataURL('image/png').split(',')[1]});
    await new Promise(requestAnimationFrame);
   }
   renderer.dispose();renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();return pictures;
  },{ids:initial.shot.ids});
  for(const pose of poses){
   assert.equal(pose.glError,0);assert.equal(pose.poseUnchanged,true);
   const name=`${label}-opening-pose-${pose.time}.png`;writeFileSync(`${output}/${name}`,Buffer.from(pose.png,'base64'));delete pose.png;files.push(name);
  }
  assert.deepEqual(errors,[]);
  const samples=captured.samples,intervals=samples.slice(1).map((s,i)=>(s.wallTime-samples[i].wallTime)*1000).sort((a,b)=>a-b);
  const action=samples.filter(s=>s.phase==='running'&&s.raceTime>=5),unassisted=action.flatMap(s=>(s.entries??[]).filter(e=>!e.boosting&&!e.airborne&&!(e.padRemaining>0)&&!(e.airRemaining>0)&&!(e.landingRemaining>0)).map(e=>({raceTime:s.raceTime,id:e.id,speedKmh:e.speedKmh})));
  report.runs.push({label,source:label==='before'?'04aa03a97ddf95268740d2ef16045611bcaf7711':'candidate',version:initial.version,initial,finishedCapture:last,captureUntil,files,frameMoments:Object.fromEntries(Object.entries(captured.frames).map(([key,{png,portraitPng,...metadata}])=>[key,metadata])),fixedOpeningPoses:poses,modes,samples,action:{renderedFrames:action.length,maximumObservedKmhWithoutActiveAssist:unassisted.length?Math.max(...unassisted.map(e=>e.speedKmh)):null,note:'Observed live rendered samples with no assist currently active; earlier boosts may still affect momentum. The controlled 24-car no-assist sweep is the sustained-speed gate.'},observedFrameIntervalMs:{median:intervals[Math.floor(intervals.length*.5)]??null,p95:intervals[Math.floor(intervals.length*.95)]??null},errors});
  writeFileSync(`${output}/browser-renovation.json`,JSON.stringify(report,null,2));
  await page.close();console.log('PASS renovation UI recording',label,files.length,'files',samples.length,'rendered samples');
 }
}finally{await browser.close();}
