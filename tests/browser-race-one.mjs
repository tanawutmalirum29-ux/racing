// Complete default user flow. The recorded WebM comes only from the actual
// producer Start/MediaRecorder path; observer hooks never drive physics or
// insert frames. Native keyframes are unmodified composed game canvases.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {cpus,platform} from 'node:os';
import {isDeepStrictEqual} from 'node:util';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RACE_ONE} from '../game/scenarios.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {GAME_VERSION} from '../game/version.mjs';
import {readBodyDamage} from '../game/body-damage.mjs';
import {INTRO_END} from '../game/launch.mjs';
import {FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';
import {clockSamplesMatch} from './clock-comparison.mjs';
import {reviewOpeningEvidence} from './opening-evidence.mjs';

const output=process.env.NITRO_RACE_ONE_OUTPUT??'artifacts/race-one',base=process.env.RACING_BASE_URL??'http://127.0.0.1:8000';
mkdirSync(output,{recursive:true});
const writeJSON=(name,value)=>writeFileSync(join(output,name),JSON.stringify(value,null,2));
const writePNG=(name,data)=>writeFileSync(join(output,name),Buffer.from(data.split(';base64,')[1],'base64'));
// Chromium and Node use different V8 releases. CI128 retained every contact,
// decision and finish tick but accumulated at most 3.96e-12 in the available
// continuous telemetry. Compare object keys semantically, preserve array order,
// and permit only this explicit set of derived values a 1e-10 absolute bound.
// IDs, counts, timestamps, timers, routes and authored choices remain exact.
const derivedNumbers=new Set(['x','y','z','vx','vy','vz','yaw','yawRate','steer','throttle','brake','drift','slip','speed','roll','pitch','ax','ay','rpm','wheelSpin','s','roadS','progress','maxSlip','maxSpeed','wallImpact','smoke','driftScore','boost','boostForce','driftCharge','hp','minimumHP','station','entrySpeed','exitSpeed','distance','targetSpeed','exitDistance','impact']);
// CI129's complete state measured 2.04e-10 RPM as the largest V8 difference;
// the speed-derived tachometer uses larger units than the other measurements.
// A 1e-9 RPM bound leaves about five times that observed numerical margin; it
// does not apply to clocks, speed or boost decisions.
const derivedAbsoluteBounds=Object.freeze({rpm:1e-9});
function comparePhysicalState(actual,reference){
 const differences=[],violations=[];let numericFields=0,maximumNumericDelta=0;
 const visit=(a,b,path,key)=>{
  if(key==='bodyDamage'){readBodyDamage(a);readBodyDamage(b);}
  if(typeof a==='number'&&typeof b==='number')numericFields++;
  if(a===b)return;
  if(typeof a==='number'&&typeof b==='number'){
   // These bounded visual accumulators derive from the same physical impulse.
   // Panel IDs, patch counts and every competitive discrete field stay exact.
   const cosmetic=/\.bodyDamage\.patches\.\d+\.(wear|dent)$/.test(path)&&a>=0&&a<=1&&b>=0&&b<=1;
   const delta=Math.abs(a-b),bound=derivedNumbers.has(key)||cosmetic?derivedAbsoluteBounds[key]??1e-10:0,allowed=bound>0&&Number.isFinite(a)&&Number.isFinite(b)&&!Number.isInteger(a)&&!Number.isInteger(b)&&delta<=bound;
   maximumNumericDelta=Math.max(maximumNumericDelta,delta);const detail={path,actual:a,reference:b,delta,bound,allowed};differences.push(detail);if(!allowed)violations.push(detail);return;
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)){
   if(Array.isArray(a)&&a.length!==b.length)violations.push({path,actualLength:a.length,referenceLength:b.length});
   for(const k of new Set([...Object.keys(a),...Object.keys(b)]))visit(a[k],b[k],path?path+'.'+k:k,k);return;
  }
  const detail={path,actual:a,reference:b,actualType:typeof a,referenceType:typeof b};differences.push(detail);violations.push(detail);
 };
 visit(actual,reference,'','');return {matched:violations.length===0,numericFields,maximumNumericDelta,absoluteBound:1e-10,fieldAbsoluteBounds:derivedAbsoluteBounds,differences,violations};
}
const expected=new Race(new Track(RACE_ONE.trackId)).resetScenario(RACE_ONE.id);expected.start();
const actualEvents=[],leaders=[];let leaderId=null;
while(!expected.done&&expected.time<120){
 const events=expected.step(DT,RACE_ONE.rules);
 for(const event of events)if(event.type==='contact')actualEvents.push({...event,time:expected.time});
 const lead=expected.rank()[0].id;if(lead!==leaderId){leaders.push({time:expected.time,id:lead});leaderId=lead;}
}
assert.equal(expected.done,true);assert.ok(expected.entries.every(e=>e.status==='finished'));
const finish=expected.rank().map(e=>({id:e.id,name:e.name,time:e.finishTime,tick:Math.round(e.finishTime/DT)}));
const report={schema:'nitro-fury.race-one-native.v1',status:'running',version:GAME_VERSION,
 source:{head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()},
 scenario:{id:RACE_ONE.id,version:RACE_ONE.version,title:RACE_ONE.title,rules:RACE_ONE.rules,finish,leaders,contactOnsets:actualEvents.length,firstContact:actualEvents[0]},
 environment:{platform:platform(),cpu:cpus()[0]?.model,node:process.version,renderer:'Native Chromium + SwiftShader software WebGL; not an iPad GPU/FPS benchmark'},
 provenance:{recording:'Actual default application, actual record button, full ten-second intro, continuously stepped physical race and production finish/parking hold. No imported/replaced race state and no inserted video frames.',
  reference:'Independent complete 120 Hz Race.resetScenario simulation from the same authored definition.',
  keyframes:'Copies of actual composed live master canvases. Event time and first subsequently observed render time are recorded separately; sparse software-GPU samples are not claimed to show an exact collision tick.'},
 checks:[],violations:[],files:[],consoleErrors:[],failedRequests:[]};
const persist=()=>writeJSON('race-one-native-report.json',report);
const check=(name,condition,details={})=>{report.checks.push({name,pass:!!condition,...details});if(!condition)report.violations.push(name);console.log((condition?'PASS ':'FAIL ')+name);persist();};
writeJSON('expected-race-one.json',{scenario:report.scenario,race:expected.save(),vehicle:saveVehicle(expected.car),driver:saveDriver(expected.driver)});persist();
let browser,page;
try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 report.environment.browser=browser.version();page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
 page.on('pageerror',error=>report.consoleErrors.push(String(error)));
 page.on('requestfailed',request=>report.failedRequests.push({url:request.url(),failure:request.failure()}));
 await page.addInitScript(()=>{window.SimVerse={register(registration){window.__registered=registration;}};});
 await page.goto(new URL('/game/',base).href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu&&window.__registered,undefined,{timeout:90000,polling:250});
 const initial=await page.evaluate(()=>({state:window.RacingDiagnostics.getState(),controls:window.__registered.scene.controls.map(c=>({id:c.id,label:c.label,options:c.options}))}));
 assert.equal(initial.state.scenarioId,RACE_ONE.id);assert.equal(initial.state.scenarioVersion,RACE_ONE.version);assert.equal(initial.state.scenarioTitle,'การแข่ง1');
 assert.equal(initial.state.race.count,8);assert.equal(initial.state.phase,'ready');
 const forbidden=['seed','random','new-race','new-seed','racers','intensity','autoDrive'];
 assert.ok(initial.controls.every(c=>!forbidden.includes(c.id)),'new UI must not expose seed/random/roster/AI controls');
 assert.equal(await page.locator('#seed').count(),0);assert.equal(await page.locator('#autoDrive').count(),0);
 check('Default user flow exposes การแข่ง1 and no seed/random generation controls',true,{controls:initial.controls.map(c=>c.id)});
 await page.evaluate(async()=>{
  for(const [id,value]of [['quality','low'],['recordPortrait',false],['camera','director']])window.__registered.scene.controls.find(c=>c.id===id).apply(value);
  await document.fonts.ready;
  const [{Renderer},{Race},{openingEvidenceCandidate}]=await Promise.all([import('/game/renderer.mjs'),import('/game/race.mjs'),import('/tests/opening-evidence.mjs')]);
  const master=document.querySelector('#game'),context=master.getContext('2d'),nativeText=context.fillText,nativeRender=Renderer.prototype.render,nativeStart=Race.prototype.start,nativeStep=Race.prototype.step;
  const proof=window.__raceOneProof={active:false,frames:[],keyframes:{},events:[],starts:[],painted:[],seenStages:new Set(),seenBeats:new Set(),seenFinish:new Set(),leader:null,latestContact:null,latestPass:null};
  const freeze=()=>{const copy=document.createElement('canvas');copy.width=master.width;copy.height=master.height;copy.getContext('2d',{alpha:false}).drawImage(master,0,0);return copy;};
  proof.export=()=>({frames:proof.frames,events:proof.events,starts:proof.starts,startWall:proof.startWall,
   keyframes:Object.fromEntries(Object.entries(proof.keyframes).map(([key,{canvas,...metadata}])=>[key,{...metadata,png:canvas.toDataURL('image/png')}]))});
  context.fillText=function(text,...args){if(proof.active)proof.painted.push(String(text));return nativeText.call(this,text,...args);};
  Race.prototype.start=function(...args){if(proof.active&&this.scenarioId==='race-one'){const s=window.RacingDiagnostics.getState();proof.starts.push({wall:performance.now(),introTime:s.introTime,raceTime:this.time,phase:s.phase});}return nativeStart.apply(this,args);};
  Race.prototype.step=function(...args){
   const result=nativeStep.apply(this,args);
   if(proof.active&&this.scenarioId==='race-one'){
    for(const event of result)if(['contact','finish'].includes(event.type)){const record={...event,time:this.time};proof.events.push(record);if(event.type==='contact'&&!proof.latestContact)proof.latestContact=record;}
    const id=this.rank()[0].id;if(proof.leader!==id){const record={type:'lead-change',id,time:this.time};proof.events.push(record);if(this.time>65)proof.latestPass=record;proof.leader=id;}
   }
   return result;
  };
  Renderer.prototype.render=function(...args){
   if(proof.active)proof.painted=[];const result=nativeRender.apply(this,args),renderer=this;
   if(proof.active)queueMicrotask(()=>{
    if(!proof.active||proof.frames.length>=8000)return;
    const s=window.RacingDiagnostics.getState(),view=renderer.lastView,finished=s.race.entries.filter(e=>e.finishTime!==null);
    const frame={index:proof.frames.length,wall:performance.now(),raceTime:s.race.time,introTime:s.introTime,phase:s.phase,recording:s.recording,
     camera:s.camera,shot:{id:s.shot.id,mode:s.shot.mode,ids:s.shot.ids,beatId:s.shot.beatId,cinematicTracking:!!s.shot.cinematicTracking},
     introRoadRange:view?.introRoadRange??null,finished:finished.map(e=>({id:e.id,time:e.finishTime})),
     postFinishSeconds:s.presentation.postFinishSeconds,holdingFinish:s.presentation.holdingFinish,poses:s.presentation.entries,
     resultCard:proof.painted.includes('ผลการแข่งขัน'),forbiddenText:proof.painted.filter(text=>/\bSEED\b|8 BOTS|AI INPUT|ระยะห่าง|ห่างประมาณ|ผลต่าง/.test(text)),glError:renderer.gl.getError()};
    proof.frames.push(frame);
    const save=(name,detail={})=>{if(!proof.keyframes[name])proof.keyframes[name]={frameIndex:frame.index,raceTime:s.race.time,introTime:s.introTime,...detail,canvas:freeze()};};
    if(s.phase==='intro'){
     const slot=openingEvidenceCandidate(frame,proof.keyframes);
     if(slot)proof.keyframes[slot.key]={frameIndex:frame.index,raceTime:s.race.time,introTime:s.introTime,stage:slot.stage,targetTime:slot.target,preferred:s.introTime>=slot.target,canvas:freeze()};
    }
    if(s.phase==='running'){
     if(proof.latestContact)save('first-contact-observed',{event:proof.latestContact});
     if(proof.latestPass)save('late-overtake-observed',{event:proof.latestPass});
     if(s.camera?.cinematicTracking&&s.shot.beatId)save('follow-'+s.shot.beatId);
     if(s.camera?.worldFixed&&s.race.time>5&&s.race.time<60&&!s.shot.finishSession)save('fixed-road-receiver');
     if(s.race.time>=30.4&&s.race.time<32.2)save('bridge-jump-observed');
    }
    if(s.presentation.holdingFinish)save('last-crossing');
    if(s.camera?.finishStage==='parking')save('parking-pan');
    if(s.presentation.entries.every(e=>e.parked))save('all-parked');
    if(s.presentation.postFinishSeconds>=15.5&&!frame.resultCard)save('last-coast');
    if(frame.resultCard&&!s.recording)save('results');
   });return result;
  };
  document.querySelector('#record-start').addEventListener('click',()=>{proof.startWall=performance.now();proof.active=true;},{once:true,capture:true});
 });
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
 await page.locator('#record-start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().recording,undefined,{timeout:30000});
 await page.waitForFunction(()=>{const s=window.RacingDiagnostics.getState();return s.race.done&&s.phase==='finished'&&!s.recording&&s.downloads.length===1&&!!window.__raceOneProof.keyframes.results;},undefined,{timeout:720000,polling:250});
 await page.evaluate(()=>{window.__raceOneProof.active=false;});
 const completed=await page.evaluate(()=>window.RacingDiagnostics.getState()),saved=await page.evaluate(()=>window.RacingDiagnostics.getSnapshot()),proof=await page.evaluate(()=>window.__raceOneProof.export());
 const actualState={race:saved.race,vehicle:saved.vehicle,driver:saved.driver},referenceState={race:expected.save(),vehicle:saveVehicle(expected.car),driver:saveDriver(expected.driver)};
 writeJSON('actual-race-one.json',actualState);
 // The observer is inactive and MediaRecorder has stopped. This isolated race
 // never replaces or drives the application race or its recorded presentation.
 const browserReference=await page.evaluate(async()=>{
  const [{Track,DT},{Race},{RACE_ONE},{saveVehicle,saveDriver}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/scenarios.mjs'),import('/game/snapshot.mjs')]);
  const reference=new Race(new Track(RACE_ONE.trackId)).resetScenario(RACE_ONE.id),contacts=[],leaders=[];let leader=null;reference.start();
  while(!reference.done&&reference.time<120){
   for(const event of reference.step(DT,RACE_ONE.rules))if(event.type==='contact')contacts.push({...event,time:reference.time});
   const id=reference.rank()[0].id;if(id!==leader){leaders.push({id,time:reference.time});leader=id;}
  }
  return {state:{race:reference.save(),vehicle:saveVehicle(reference.car),driver:saveDriver(reference.driver)},contacts,leaders};
 });
 writeJSON('browser-reference-race-one.json',browserReference);
 report.performance=completed.performance;report.observedRenderFrames=proof.frames.length;
 report.framesFile='rendered-race-one-trace.json';writeJSON(report.framesFile,proof.frames);writeJSON('actual-race-one-events.json',proof.events);
 report.keyframes={};for(const [name,{png,...details}]of Object.entries(proof.keyframes)){const file=name+'.png';writePNG(file,png);report.keyframes[name]={...details,file};report.files.push(file);}
 report.actualFinish=completed.race.entries.map(e=>({id:e.id,time:e.finishTime,tick:Math.round(e.finishTime/DT)}));
 check('Actual live race reaches the identical eight physical finish ticks and one scenario result',
  completed.scenarioId===RACE_ONE.id&&completed.scenarioVersion===RACE_ONE.version&&completed.episode?.format==='scenario'&&completed.episode.results===1&&
  report.actualFinish.length===finish.length&&finish.every(e=>report.actualFinish.some(a=>a.id===e.id&&a.tick===e.tick)),{finish:report.actualFinish,episode:completed.episode});
 const stateComparison=comparePhysicalState(actualState,referenceState);writeJSON('cross-engine-state-comparison.json',stateComparison);
 check('Live full driving state matches the independent 120 Hz authored race',stateComparison.matched,
  {numericFields:stateComparison.numericFields,maximumNumericDelta:stateComparison.maximumNumericDelta,absoluteBound:stateComparison.absoluteBound,fieldAbsoluteBounds:stateComparison.fieldAbsoluteBounds,differenceCount:stateComparison.differences.length,violations:stateComparison.violations,detailsFile:'cross-engine-state-comparison.json'});
 const actualContacts=proof.events.filter(e=>e.type==='contact'),actualLeaders=proof.events.filter(e=>e.type==='lead-change').map(({id,time})=>({id,time}));
 const contactComparison=comparePhysicalState(actualContacts,actualEvents);writeJSON('cross-engine-contact-comparison.json',contactComparison);
 check('Live contacts and lead changes are generated by physics, including the late pass',contactComparison.matched&&isDeepStrictEqual(actualLeaders,leaders),
  {contactOnsets:actualContacts.length,leaders:actualLeaders,maximumImpactDelta:contactComparison.maximumNumericDelta,violations:contactComparison.violations,detailsFile:'cross-engine-contact-comparison.json'});
 check('An isolated same-browser 120 Hz reference exactly reproduces the live state, contacts and leader timeline',
  isDeepStrictEqual(actualState,browserReference.state)&&isDeepStrictEqual(actualContacts,browserReference.contacts)&&isDeepStrictEqual(actualLeaders,browserReference.leaders));
 const opening=reviewOpeningEvidence(proof.frames,report.keyframes),start=proof.starts[0];
 report.intro={...opening,startWall:proof.startWall,startEvent:start,elapsedSeconds:start?(start.wall-proof.startWall)/1000:null};
 check('Actual Start waits ten seconds and shows separate course, feature, grid and countdown scenes',
  proof.starts.length===1&&start.introTime===INTRO_END&&start.raceTime===0&&start.wall-proof.startWall>=INTRO_END*1000-5&&opening.matched,report.intro);
 const moving=proof.frames.filter(f=>f.phase==='running'&&f.camera?.cinematicTracking),fixed=proof.frames.filter(f=>f.phase==='running'&&f.camera?.worldFixed&&f.raceTime>5);
 const movingGroups=moving.reduce((groups,frame)=>{(groups[frame.camera.sceneId]??=[]).push(frame);return groups;},{}),motion=Object.entries(movingGroups).map(([id,frames])=>({id,count:frames.length,distance:Math.hypot(...frames.at(-1).camera.eye.map((v,i)=>v-frames[0].camera.eye[i])),lensDrift:Math.max(...frames.map(f=>Math.abs(f.camera.fov-frames[0].camera.fov)))}));
 check('Mixed broadcast actually includes moving car shots and fixed road receivers with steady lenses',moving.length>=3&&fixed.length>=3&&motion.some(m=>m.count>=2&&m.distance>1)&&motion.every(m=>m.lensDrift<1e-8),{movingFrames:moving.length,fixedFrames:fixed.length,motion});
 const lastPass=actualLeaders.at(-1),finalRivals=actualLeaders.slice(-2).map(event=>event.id),duel=moving.filter(frame=>frame.shot.beatId==='final-sprint');
 const beforePass=proof.frames.findLast(frame=>frame.phase==='running'&&frame.raceTime<lastPass.time),afterPass=proof.frames.find(frame=>frame.phase==='running'&&frame.raceTime>=lastPass.time),line=proof.frames.find(frame=>frame.phase==='running'&&frame.camera?.cameraId==='finish-all');
 const beforeCrossing=proof.frames.findLast(frame=>frame.raceTime<finish[0].time),firstCrossing=proof.frames.find(frame=>frame.finished.some(entry=>entry.id===finish[0].id));
 const readableRivals=frame=>frame&&finalRivals.every(id=>frame.camera?.readableIds?.includes(id));
 check('The actual final duel keeps both rivals readable through the last pass and a timely finish handoff',
  duel.length>=2&&duel.every(readableRivals)&&beforePass?.shot.beatId==='final-sprint'&&readableRivals(beforePass)&&readableRivals(afterPass)&&
  line&&line.raceTime-duel[0].raceTime>=3-1e-7&&line.raceTime>lastPass.time&&beforeCrossing&&firstCrossing&&line.index<=firstCrossing.index&&firstCrossing.raceTime-beforeCrossing.raceTime<=1.1,
  {rivals:finalRivals,lastPass,duelFrames:duel.map(frame=>({index:frame.index,time:frame.raceTime,readableIds:frame.camera.readableIds})),beforePass:beforePass?.index,afterPass:afterPass?.index,lineTime:line?.raceTime,crossingBracket:[beforeCrossing?.raceTime,firstCrossing?.raceTime]});
 const coast=proof.frames[report.keyframes['last-coast']?.frameIndex],parked=coast?.poses??[];
 check('All eight cars coast into unique bays before results while the official finish clock stays fixed',
  coast&&coast.postFinishSeconds===FINISH_HOLD_SECONDS&&coast.raceTime===expected.time&&!coast.resultCard&&parked.length===8&&new Set(parked.map(e=>e.parkingBay?.index)).size===8&&parked.every(e=>e.parked&&e.speed===0&&Math.hypot(e.x-e.parkingBay.x,e.z-e.parkingBay.z)<.05),{poses:parked,postFinishSeconds:coast?.postFinishSeconds});
 check('Native frames remain free of WebGL errors and audience seed/debug text',proof.frames.every(f=>f.glError===0&&f.forbiddenText.length===0));

 const download=async(selector,name)=>{const pending=page.waitForEvent('download');await page.locator(selector).click();const item=await pending;await item.saveAs(join(output,name));report.files.push(name);return item.suggestedFilename();};
 const originalName=await download('#downloads .video-download','race-one-full.webm');
 await download('#downloads .recording-map-download','race-one-recording-map.json');
 const mapping=JSON.parse(readFileSync(join(output,'race-one-recording-map.json'),'utf8'));
 if(mapping.tailNormalization?.status==='trimmed')await download('#downloads .native-recording-download','race-one-full-native.webm');
 report.mapping={...mapping,frames:undefined,frameCount:mapping.frames.length,first:mapping.frames[0],last:mapping.frames.at(-1)};
 check('Production recording map identifies the authored scenario and the complete race/parking timeline',
  mapping.schema==='nitro-fury.recording-map.v1'&&mapping.scenarioId===RACE_ONE.id&&mapping.scenarioVersion===RACE_ONE.version&&mapping.title===RACE_ONE.title&&mapping.gameVersion===GAME_VERSION&&
  mapping.file===originalName&&mapping.frames[0].mediaTime===0&&mapping.frames[0].raceTime===0&&Math.abs(mapping.frames.at(-1).raceTime-expected.time)<DT/2&&
  mapping.frames.every((f,i)=>i===0||f.mediaTime>=mapping.frames[i-1].mediaTime&&f.raceTime>=mapping.frames[i-1].raceTime)&&
  mapping.captureFlush?.confirmed===true&&mapping.captureFlush.pixelProof?.matched===true&&Math.abs(mapping.captureFlush.finalRaceTime-expected.time)<DT/2,report.mapping);
 const file=join(output,'race-one-full.webm'),probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',file],{encoding:'utf8'}));
 const videoStream=probe.streams.filter(s=>s.codec_type==='video'),audioStream=probe.streams.filter(s=>s.codec_type==='audio');
 const volume=spawnSync('ffmpeg',['-hide_banner','-i',file,'-vn','-af','volumedetect','-f','null','-'],{encoding:'utf8',maxBuffer:4*1024*1024});
 const meanVolume=Number(volume.stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/)?.[1]??-Infinity);
 report.media={file:'race-one-full.webm',duration:Number(probe.format.duration),video:videoStream,audio:audioStream,meanVolumeDb:meanVolume};
 check('Actual full WebM decodes at 1920×1080 with one audible game-audio track',
  videoStream.length===1&&videoStream[0].width===1920&&videoStream[0].height===1080&&Number(videoStream[0].nb_read_frames)>50&&audioStream.length===1&&Number(audioStream[0].nb_read_frames)>0&&volume.status===0&&meanVolume> -65&&Number(probe.format.duration)>=INTRO_END+expected.time+FINISH_HOLD_SECONDS-1,report.media);
 const video=page.locator('#downloads video');await video.evaluate(element=>{element.muted=true;return element.play();});await page.waitForTimeout(250);
 const playback=await video.evaluate(element=>{element.pause();return {width:element.videoWidth,height:element.videoHeight,duration:element.duration,ready:element.readyState,error:element.error?.message??null};});report.playback=playback;
 assert.equal(playback.error,null);assert.ok(playback.ready>=2&&Number.isFinite(playback.duration));
 const decoded=await video.evaluate(async(element,expectedTime)=>{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Full recording final seek timed out')),20000);element.addEventListener('seeked',()=>{clearTimeout(timer);resolve();},{once:true});element.addEventListener('error',()=>{clearTimeout(timer);reject(Error(element.error?.message??'Video decode failed'));},{once:true});element.currentTime=element.duration*.99999;});
  await new Promise(requestAnimationFrame);
  const info=window.RacingDiagnostics.getCaptureFrameInfo('master-1920x1080'),reference=new Image();reference.src=info.referencePng;await reference.decode();
  const canvas=document.createElement('canvas');canvas.width=1920;canvas.height=1080;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(element,0,0);
  const source=document.createElement('canvas');source.width=1920;source.height=1080;const sourceCtx=source.getContext('2d',{willReadFrequently:true});sourceCtx.drawImage(reference,0,0);
  const [{timeText},{drawClockOracle,compareClockOracle,compareClockSamples},{sampleCapturePixels,compareCapturePixels}]=await Promise.all([import('/game/broadcast.mjs'),import('/tests/clock-comparison.mjs'),import('/game/capture.mjs')]);
  const template=document.createElement('canvas');template.width=1920;template.height=1080;
  const text=timeText(expectedTime),oracle=drawClockOracle(template.getContext('2d',{alpha:false}),{landscape:true,lap:1,laps:1,text}),{x,y,width,height}=oracle.region;
  const referenceClock=compareClockOracle(oracle,sourceCtx.getImageData(x,y,width,height).data),clock=compareClockSamples(sourceCtx.getImageData(x,y,width,height).data,ctx.getImageData(x,y,width,height).data,width,height,text,{landscape:true,glyphBounds:oracle.glyphBounds});
  const scene=compareCapturePixels(sampleCapturePixels(sourceCtx.getImageData(0,0,1920,1080).data,1920,1080).data,sampleCapturePixels(ctx.getImageData(0,0,1920,1080).data,1920,1080).data);
  return {expectedClock:text,referenceClock,clock,scene,png:canvas.toDataURL('image/png'),referencePng:info.referencePng,rawPng:info.rawPng,oraclePng:template.toDataURL('image/png')};
 },expected.time);
 for(const [key,name]of [['png','decoded-final.png'],['referencePng','frozen-final.png'],['rawPng','captured-final.png'],['oraclePng','clock-oracle.png']]){writePNG(name,decoded[key]);delete decoded[key];report.files.push(name);}
 report.decodedFinal=decoded;
 check('Decoded final pixels preserve the parked scene and every official clock glyph',decoded.scene.matched&&clockSamplesMatch(decoded.referenceClock,.97)&&clockSamplesMatch(decoded.clock,.92),decoded);
 check('No runtime errors or failed application requests',report.consoleErrors.length===0&&report.failedRequests.every(r=>r.failure?.errorText==='net::ERR_ABORTED'),{consoleErrors:report.consoleErrors,failedRequests:report.failedRequests});
 assert.deepEqual(report.violations,[],'Race One native acceptance failed: '+report.violations.join('; '));report.status='passed';
}catch(error){
 report.status='failed';report.error=String(error.stack??error);
 if(page){
  report.failureState=await page.evaluate(()=>window.RacingDiagnostics?.getState()).catch(()=>null);
  const partial=await page.evaluate(()=>{if(!window.__raceOneProof)return null;window.__raceOneProof.active=false;return window.__raceOneProof.export();}).catch(()=>null);
  if(partial){writeJSON('failure-live-trace.json',partial.frames);for(const [name,frame]of Object.entries(partial.keyframes))writePNG('failure-'+name+'.png',frame.png);}
  await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});
 }
 throw error;
}finally{persist();if(browser)await browser.close();}
