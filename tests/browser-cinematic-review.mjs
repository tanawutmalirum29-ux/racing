// Native Chromium review of the actual producer opening and the user's exact
// race-state complaints. Keyframes use the app's snapshot restore; the short
// opening clip runs the real Start action. Relay windows then reuse the same
// renderer/director modules with sequential poses from one deterministic race.
// This is software-WebGL composition evidence, never an iPad FPS benchmark.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {cpus,platform} from 'node:os';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {GAME_VERSION} from '../game/version.mjs';
import {INTRO_END} from '../game/launch.mjs';
import {clockSamplesMatch} from './clock-comparison.mjs';

const output=process.env.NITRO_CINEMATIC_OUTPUT??'artifacts/cinematic',base=process.env.RACING_BASE_URL??'http://127.0.0.1:8000';
mkdirSync(output,{recursive:true});
const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'},openingTimes=[0,1.6,3.1,4.4,5.8,7.2,8.33,9.4,10],raceTimes=[15.55,17.3,29,54];
const windows=[[14,19],[27,31],[52,56]],requested=new Set(raceTimes.map(time=>Math.round(time/DT)));
for(const [start,end] of windows)for(let time=start;time<=end+.001;time+=.25)requested.add(Math.round(time/DT));
const track=new Track('neon-rush'),race=new Race(track).reset(8,3,1),poses=new Map();race.start(true);
const replay=new RaceReplay(track,{gameVersion:GAME_VERSION,rules,raceNumber:1}).begin(race);
for(let tick=1;tick<=Math.max(...requested);tick++){
 replay.record(race,race.step(DT,rules));
 if(requested.has(tick))poses.set(tick,{time:race.time,race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),events:structuredClone(replay.events.slice(-24))});
}
assert.equal(poses.size,requested.size);
const report={schema:'nitro-fury.cinematic-review.v1',version:GAME_VERSION,status:'running',
 environment:{cpu:cpus()[0]?.model,platform:platform(),node:process.version,render:[960,540],master:[1920,1080],portrait:[1080,1920]},
 provenance:{race:'One actual 120 Hz eight-car seed-3 race with standard S+ rules; no racing state fabricated.',keyframes:'Actual app snapshot restore and its production Renderer + broadcast/portrait pipeline.',openingClip:'Actual Start action and app audio stream, using the production CanvasCaptureFeed/flush/drain lifecycle with file-mode MediaRecorder. Final raw-track pixels and the decoded file endpoint are checked independently; production export normalization is covered by the recording suites.',relayWindows:'Sequential actual race poses, production StoryDirector.observe and Renderer. Each window starts with a fresh camera/director.'},
 limitations:['Linux Chromium and SwiftShader are not a physical iPad or its GPU.','Projected body bounds and occlusion metadata are geometry checks; the saved PNGs and native opening clip require visual review.','Relay windows sample at4Hz; continuous recordings are separately exercised by production and finish suites.'],opening:[],race:[],relayWindows:[]};
const persist=()=>writeFileSync(`${output}/review-report.json`,JSON.stringify(report,null,2));
function saveFrame(frame,stem){
 for(const kind of ['master','portrait'])if(frame[kind]){writeFileSync(`${output}/${stem}-${kind}.png`,Buffer.from(frame[kind],'base64'));delete frame[kind];frame[kind+'File']=stem+'-'+kind+'.png';}
 persist();return frame;
}
function clean(frame,stem){assert.equal(frame.glError,0,stem+' WebGL error');assert.deepEqual(frame.forbiddenTexts,[],stem+' leaks audience-irrelevant text');}
let browser,page;
try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});report.environment.browser=browser.version();
 page=await browser.newPage({viewport:{width:1600,height:1000}});const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await page.addInitScript(()=>{window.SimVerse={register(registration){window.__registered=registration;}};});
 await page.goto(new URL('/game/',base).href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000,polling:250});
 await page.evaluate(async()=>{
  const [{Renderer,buildCar,carPose},{Race}]=await Promise.all([import('/game/renderer.mjs'),import('/game/race.mjs')]);
  const body=buildCar().body.a,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<body.length;i+=11)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],body[i+axis]);max[axis]=Math.max(max[axis],body[i+axis]);}
  const nativeFill=CanvasRenderingContext2D.prototype.fillText,nativeRender=Renderer.prototype.render,nativeRaceStart=Race.prototype.start;
  const review=window.__cinematic={texts:[],liveFrames:[],raceStarts:[],recording:false,renderSerial:0,last:null,min,max};
  Race.prototype.start=function(...args){
   if(review.recording){const state=window.RacingDiagnostics.getState();review.raceStarts.push({wall:performance.now(),introTime:state.introTime,raceTime:this.time,phase:state.phase});}
   return nativeRaceStart.apply(this,args);
  };
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){if(['game','portrait-output'].includes(this.canvas.id))review.texts.push({surface:this.canvas.id,text:String(text)});return nativeFill.call(this,text,...args);};
  Renderer.prototype.render=function(...args){
   review.texts=[];const result=nativeRender.apply(this,args);review.last={renderer:this,entries:args[5],view:this.lastView};
   if(review.recording){
    const serial=++review.renderSerial;
    // The app composites the broadcast/portrait canvases after Renderer.render.
    // Observe and paint the capture feed only after that synchronous work ends.
    queueMicrotask(()=>{
     if(!review.recording||serial!==review.renderSerial)return;
     const state=window.RacingDiagnostics.getState();review.liveFrames.push({wall:performance.now(),introTime:state.introTime,raceTime:state.race.time,phase:state.phase,introStage:this.lastView?.introStage,eye:this.lastView?.eye,target:this.lastView?.target,featuredIds:this.lastView?.featuredIds??[]});
     review.captureFeed?.paint(document.querySelector('#game'));
    });
   }
   return result;
  };
  review.bodyBounds=(entry,view)=>{
   const car=entry.car,pose=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch),sr=Math.sin(pose.roll),cr=Math.cos(pose.roll),points=[];
   for(const x of [min[0],max[0]])for(const y of [min[1],max[1]])for(const z of [min[2],max[2]]){
    const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,m=view.vp,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
    if(w<=0)return null;points.push({x:((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920,y:(.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080});
   }
   const xs=points.map(p=>p.x),ys=points.map(p=>p.y);return {x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
  };
  review.capture=()=>{
   const {renderer,entries,view}=review.last,state=window.RacingDiagnostics.getState(),visibleIds=view.sceneVisibleIds??view.visibleIds??view.ids??[];
   const forbidden=/\bSEED\b|\bRACE 1\b|AI RACERS|นักแข่ง AI|S\+|AI INPUT|THROTTLE|BRAKE|ระยะห่าง|ห่างประมาณ|ผลต่าง|นอกเฟรม|แยกเส้นทาง|ต่างเส้นทาง|เข้าแล้ว|กล้องประจำ|ผู้ผลิต/;
   return {introTime:state.introTime,time:state.race.time,phase:state.phase,introStage:view.introStage??null,featuredIds:view.featuredIds??[],visibleIds,readableIds:view.readableIds??[],cameraId:view.cameraId??null,sceneId:view.sceneId??null,eye:view.eye,target:view.target,fov:view.fov,mounted:!!view.mounted,parking:view.finishStage==='parking',
    bodies:entries.filter(e=>visibleIds.includes(e.id)).map(e=>({id:e.id,name:e.name,bounds:review.bodyBounds(e,view)})),world:renderer.worldStats,gpu:renderer.gpuInfo,glError:renderer.gl.getError(),texts:review.texts,forbiddenTexts:review.texts.filter(call=>forbidden.test(call.text)),
    master:document.querySelector('#game').toDataURL('image/png').split(',')[1],portrait:document.querySelector('#portrait-output').toDataURL('image/png').split(',')[1]};
  };
  window.__registered.scene.controls.find(control=>control.id==='quality').apply('low');
  review.base=window.RacingDiagnostics.getSnapshot();await document.fonts.ready;
 });
 for(const time of openingTimes){
  const frame=await page.evaluate(async time=>{
   const review=window.__cinematic,snapshot=structuredClone(review.base);snapshot.phase='intro';snapshot.introTime=time;snapshot.settings.inputHud=true;snapshot.settings.focus=-1;snapshot.settings.focusPair=-1;snapshot.settings.camera='director';
   window.__registered.snapshot.restore(snapshot);await new Promise(requestAnimationFrame);return review.capture();
  },time),stem='opening-'+time.toFixed(2).replace('.','-');
  report.opening.push(saveFrame(frame,stem));clean(frame,stem);
  assert.equal(frame.time,0,'the cinematic cannot advance the official race');assert.equal(frame.introTime,time);
  if(time<3.2){assert.equal(frame.introStage,'map');assert.deepEqual(frame.featuredIds,[]);assert.equal(frame.texts.some(call=>/#[0-9]+ /.test(call.text)),false);}
  else {assert.ok(frame.featuredIds.length>0&&frame.featuredIds.length<=2,stem+' must feature visible grid cars');assert.ok(frame.featuredIds.every(id=>frame.visibleIds.includes(id)));}
  if(Math.abs(time-8.33)<.001)assert.ok(frame.bodies.some(body=>{
   const b=body.bounds;return frame.featuredIds.includes(body.id)&&b&&b.width>=48&&b.height>=12&&b.x>=0&&b.y>=0&&b.x+b.width<=1920&&b.y+b.height<=1080;
  }),stem+' must retain a complete readable featured car throughout the return arc');
 }
 assert.ok(Math.hypot(...report.opening[0].eye.map((v,i)=>v-report.opening[2].eye[i]))>35,'the opening actually surveys the course');
 assert.notDeepEqual(report.opening[3].eye,report.opening[4].eye,'the grid pass travels from front to rear');
 const lastPose=report.opening.at(-1),settled=report.opening.at(-2);assert.ok(Math.hypot(...lastPose.eye.map((v,i)=>v-settled.eye[i]))<.05,'the launch view settles before GO');
 const city=report.opening[0].world;assert.ok(city.city?.buildings>50&&city.city.facadePanels>100,'the native renderer must load articulated building facades');assert.ok(city.cityStreets>100,'the connected city streets must be present');assert.equal(city.parkingBays,8,'the finish service apron has a bay for every racer');
 console.log('PASS actual-app map/grid/focus keyframes, rebuilt city and clean HUD');
 for(const time of raceTimes){
  const pose=poses.get(Math.round(time/DT)),frame=await page.evaluate(async pose=>{
   const review=window.__cinematic,snapshot={...structuredClone(review.base),race:pose.race,vehicle:pose.vehicle,driver:pose.driver,phase:'running',introTime:10,replay:null,producer:undefined};
   snapshot.settings.inputHud=true;window.__registered.snapshot.restore(snapshot);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return review.capture();
  },pose),stem='race-'+time.toFixed(2).replace('.','-');
  report.race.push(saveFrame(frame,stem));clean(frame,stem);assert.ok(Math.abs(frame.time-time)<DT/2);
  assert.ok(frame.bodies.some(body=>body.bounds&&body.bounds.width>=48&&body.bounds.height>=12),stem+' needs a readable visible car, not an empty panorama');
 }
 console.log('PASS actual-app race keyframes at the reported failure locations');
 // A separate real Start run proves the programme is used by the product,
 // including the full ten seconds before the official race clock advances.
 await page.evaluate(async()=>{
  const review=window.__cinematic;window.__registered.snapshot.restore(structuredClone(review.base));
  review.captureHelpers=await import('/game/capture.mjs');
  review.liveFrames=[];review.raceStarts=[];review.startWall=null;review.recording=true;review.chunks=[];
  document.querySelector('#start').addEventListener('click',()=>{review.startWall=performance.now();},{once:true,capture:true});
  review.captureFeed=new review.captureHelpers.CanvasCaptureFeed(document.querySelector('#game'));
  const stream=review.captureFeed.stream,audio=window.__registered.audioStream?.getAudioTracks()[0];if(audio)stream.addTrack(audio.clone());
  // Match the producer's WebM codec order and master encoding rates. The
  // former 3 Mbps VP8 preview blurred the small clock colon despite capturing
  // the correct running frame; keep the existing per-glyph quality threshold.
  const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus'].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mime)throw Error('No production WebM encoder is supported');
  review.recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:14000000,audioBitsPerSecond:192000});
  review.recorder.addEventListener('dataavailable',event=>{if(event.data.size)review.chunks.push(event.data);});
  // File mode writes seekable WebM metadata. Timesliced chunks were also
  // stopping before the last composed frame reached the asynchronous track.
  review.recordingWall=performance.now();review.recorder.start();review.captureFeed.paint(document.querySelector('#game'));
 });
 await page.locator('#start').click();
 await page.waitForFunction(()=>{
  const state=window.RacingDiagnostics.getState(),frame=window.__cinematic.liveFrames.at(-1);
  return state.phase==='running'&&state.race.time>.1&&frame?.phase==='running'&&Math.abs(frame.raceTime-state.race.time)<1e-8;
 },undefined,{timeout:150000,polling:100});
 const clip=await page.evaluate(async()=>{
  const review=window.__cinematic,state=window.RacingDiagnostics.getState(),settings=window.RacingDiagnostics.getSnapshot().settings;
  const last=review.liveFrames.at(-1);if(last?.phase!=='running'||state.race.time<=.1||Math.abs(last.raceTime-state.race.time)>1e-8)throw Error('No composed running frame to finish the opening');
  review.finalState={phase:state.phase,introTime:state.introTime,raceTime:state.race.time,lap:Math.min(settings.laps,state.car.lap+1),laps:settings.laps};
  // Stop simulation after a visible racing frame. Further paused UI paints
  // cannot replace the private capture feed or its frozen final reference.
  window.__registered.scene.controls.find(control=>control.id==='pause').apply(true);review.recording=false;
  const feed=review.captureFeed,stream=feed.stream,audioTracks=stream.getAudioTracks().length;
  feed.paint(document.querySelector('#game'));for(const track of stream.getAudioTracks())track.enabled=false;
  const frameIntervalsMs=review.liveFrames.slice(1).map((frame,index)=>frame.wall-review.liveFrames[index].wall);
  const {flushCaptureFeeds,encoderDrainBudget,pauseAndDrainRecorders}=review.captureHelpers;
  const [acknowledgement]=await flushCaptureFeeds([feed],{holdMs:encoderDrainBudget(frameIntervalsMs).encoderDrainMs,paceMs:100});
  const drain=await pauseAndDrainRecorders([review.recorder],{frameIntervalsMs});
  await new Promise((resolve,reject)=>{review.recorder.addEventListener('stop',resolve,{once:true});review.recorder.addEventListener('error',reject,{once:true});review.recorder.stop();});
  const blob=new Blob(review.chunks,{type:review.recorder.mimeType});review.videoURL=URL.createObjectURL(blob);
  const data=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(';base64,')[1]);reader.readAsDataURL(blob);});
  const referencePng=feed.referenceFrame.toDataURL('image/png'),capturedPng=feed.confirmedFrame.toDataURL('image/png');feed.close();
  return {data,bytes:blob.size,mime:review.recorder.mimeType,encoding:{videoBitsPerSecond:review.recorder.videoBitsPerSecond,audioBitsPerSecond:review.recorder.audioBitsPerSecond},audioTracks,frames:review.liveFrames,recordingWall:review.recordingWall,startWall:review.startWall,raceStarts:review.raceStarts,finalState:review.finalState,
   captureFlush:{confirmed:acknowledgement.pixelProof?.matched===true,method:feed.method,acknowledgement,drain},referencePng,capturedPng};
 });
 const clipBytes=Buffer.from(clip.data,'base64');
 assert.equal(clipBytes.length,clip.bytes,'the saved opening must contain the entire recorded Blob, including a MIME type with codec commas');
 assert.equal(clipBytes.subarray(0,4).toString('hex'),'1a45dfa3','the saved opening has a real WebM EBML header');
 writeFileSync(`${output}/actual-opening.webm`,clipBytes);delete clip.data;
 for(const [field,file]of [['referencePng','actual-opening-final-source.png'],['capturedPng','actual-opening-final-captured.png']]){
  writeFileSync(`${output}/${file}`,Buffer.from(clip[field].split(';base64,')[1],'base64'));delete clip[field];clip[field.replace('Png','File')]=file;
 }
 const decoded=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,nb_read_frames','-of','json',`${output}/actual-opening.webm`],{encoding:'utf8'}));
 const video=decoded.streams.find(stream=>stream.codec_type==='video'),audio=decoded.streams.find(stream=>stream.codec_type==='audio');
 assert.ok(video&&Number(video.nb_read_frames)>=8,'the written opening must decode actual video frames');
 assert.equal(video.width,1920);assert.equal(video.height,1080);assert.ok(audio&&Number(audio.nb_read_frames)>0,'the written opening must decode game audio');
 report.actualOpening={file:'actual-opening.webm',...clip,decoded};persist();
 assert.ok(clip.bytes>10000);assert.equal(clip.audioTracks,1,'the review clip includes the real game audio stream');assert.equal(clip.captureFlush.confirmed,true);
 assert.equal(clip.finalState.phase,'running');assert.equal(clip.finalState.introTime,INTRO_END);assert.ok(clip.finalState.raceTime>.1);
 // Track acknowledgement alone cannot prove an encoder retained the endpoint.
 // Decode the actual finished Blob, seek to its last frame, and compare both
 // the complete composed scene and every glyph of an independent clock oracle.
 await page.evaluate(async()=>{
  const video=document.createElement('video');video.id='cinematic-review-video';video.muted=true;video.playsInline=true;video.preload='auto';video.src=window.__cinematic.videoURL;document.body.append(video);await video.play();
 });
 await page.waitForTimeout(250);
 const playback=await page.locator('#cinematic-review-video').evaluate(video=>{video.pause();return {width:video.videoWidth,height:video.videoHeight,duration:video.duration,ready:video.readyState,error:video.error?.message??null};});
 assert.equal(playback.error,null);assert.ok(playback.ready>=2&&Number.isFinite(playback.duration)&&playback.duration>0);assert.equal(playback.width,1920);assert.equal(playback.height,1080);
 const lastFrame=await page.locator('#cinematic-review-video').evaluate(async video=>{
  await new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);video.removeEventListener('error',fail);};
   const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error(video.error?.message??'Opening video seek failed'));};
   const timer=setTimeout(()=>{cleanup();reject(Error('Opening video seek timed out'));},15000);
   video.addEventListener('seeked',done,{once:true});video.addEventListener('error',fail,{once:true});video.currentTime=video.duration*.99999;
  });
  await new Promise(requestAnimationFrame);
  const review=window.__cinematic,{finalState,captureFeed}=review;
  const actual=document.createElement('canvas');actual.width=video.videoWidth;actual.height=video.videoHeight;const context=actual.getContext('2d',{alpha:false,willReadFrequently:true});context.drawImage(video,0,0);
  const reference=captureFeed.referenceFrame,source=reference.getContext('2d'),expectedPixels=source.getImageData(0,0,reference.width,reference.height).data,actualPixels=context.getImageData(0,0,actual.width,actual.height).data;
  const {sampleCapturePixels,compareCapturePixels}=review.captureHelpers;
  const scene=compareCapturePixels(sampleCapturePixels(expectedPixels,reference.width,reference.height).data,sampleCapturePixels(actualPixels,actual.width,actual.height).data);
  const {drawClockOracle,compareClockOracle,compareClockSamples}=await import('/tests/clock-comparison.mjs'),{timeText}=await import('/game/broadcast.mjs');
  const template=document.createElement('canvas');template.width=reference.width;template.height=reference.height;
  const text=timeText(finalState.raceTime),oracle=drawClockOracle(template.getContext('2d',{alpha:false}),{landscape:true,lap:finalState.lap,laps:finalState.laps,text}),{x,y,width,height}=oracle.region;
  const expected=source.getImageData(x,y,width,height).data,referenceClock=compareClockOracle(oracle,expected),clock=compareClockSamples(expected,context.getImageData(x,y,width,height).data,width,height,text,{landscape:true,glyphBounds:oracle.glyphBounds});
  return {time:video.currentTime,ready:video.readyState,expectedClock:text,scene,referenceClock,clock,png:actual.toDataURL('image/png'),oraclePng:template.toDataURL('image/png')};
 });
 for(const [field,file]of [['png','actual-opening-final-decoded.png'],['oraclePng','actual-opening-final-clock.png']]){writeFileSync(`${output}/${file}`,Buffer.from(lastFrame[field].split(';base64,')[1],'base64'));delete lastFrame[field];}
 report.actualOpening.playback=playback;report.actualOpening.decodedFinal={...lastFrame,file:'actual-opening-final-decoded.png',oracleFile:'actual-opening-final-clock.png'};persist();
 assert.ok(lastFrame.ready>=2&&Math.abs(lastFrame.time-playback.duration)<.1);assert.equal(lastFrame.scene.matched,true,'the encoded opening must end on the acknowledged running scene, not a stale countdown');
 assert.ok(clockSamplesMatch(lastFrame.referenceClock,.97),'the frozen source must show the independently drawn nonzero race clock');
 assert.ok(clockSamplesMatch(lastFrame.clock,.92),'every decoded final clock glyph must match the actual post-GO state');
 await page.evaluate(()=>{document.querySelector('#cinematic-review-video').remove();URL.revokeObjectURL(window.__cinematic.videoURL);});
 const introFrames=clip.frames.filter(frame=>frame.phase==='intro'),firstRunning=clip.frames.find(frame=>frame.phase==='running');
 assert.ok(introFrames.length>=8);assert.ok(introFrames.every(frame=>frame.raceTime===0));
 // A slow native renderer can sample 9.63 s and then the first racing frame.
 // Prove the actual start boundary and elapsed time instead of assuming that
 // the browser happens to paint a frame within the last 300 ms of the tour.
 assert.equal(clip.raceStarts.length,1);assert.ok(Number.isFinite(clip.startWall));
 const startEvent=clip.raceStarts[0];assert.equal(startEvent.phase,'intro');assert.equal(startEvent.introTime,INTRO_END);assert.equal(startEvent.raceTime,0);
 assert.ok(startEvent.wall-clip.startWall>=INTRO_END*1000-5,'the actual Start action must allow the entire ten-second opening before Race.start');
 assert.deepEqual([...new Set(introFrames.map(frame=>frame.introStage))],['map','grid','focus']);assert.ok(firstRunning);assert.equal(firstRunning.introTime,INTRO_END);
 console.log('PASS native actual-start opening video with game audio');
 // Review camera relay over adjacent seeded poses without replaying the race
 // physics separately for each image or requiring a minute of real-time GPU.
 await page.evaluate(async()=>{
  const [{Track},{Race},{Renderer},{StoryDirector},{bindSceneSubjects},{drawBroadcast,drawPortrait}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs'),import('/game/story-director.mjs'),import('/game/scene-subjects.mjs'),import('/game/broadcast.mjs')]);
  const track=new Track('neon-rush'),surface=document.createElement('canvas'),renderer=new Renderer(surface,track);renderer.setQuality('low');renderer.resize(960,540);
  const master=document.createElement('canvas'),portrait=document.createElement('canvas');master.width=1920;master.height=1080;portrait.width=1080;portrait.height=1920;
  master.id='game';portrait.id='portrait-output';const ctx=master.getContext('2d'),portraitCtx=portrait.getContext('2d');let director,playback;
  window.__relay={reset(){director=new StoryDirector();playback=null;renderer.reset();},render(pose,capture){
   const restored=Race.restore(track,pose.race,pose.vehicle,pose.driver);
   // Real playback retains vehicle identities. Preserve them while applying
   // successive recorded poses so camera caches are not reset every sample.
   if(!playback)playback=restored;
   else {
    const entries=playback.entries;
    for(let i=0;i<entries.length;i++){
     const entry=entries[i],next=restored.entries[i],car=entry.car,driver=entry.driver;
     Object.assign(car,next.car);Object.assign(driver,next.driver);Object.assign(entry,next,{car,driver});
    }
    Object.assign(playback,restored,{entries,car:entries[0].car,driver:entries[0].driver});
   }
   const race=playback,before=JSON.stringify(race.save()),shot=director.update(race,.25,pose.events,{laps:1}),focus=race.entries.find(e=>e.id===shot.ids[0])??race.player;
   renderer.render(focus.car,.25,'chase',true,true,race.entries,null,shot);const view=renderer.lastView,presentation=bindSceneSubjects(race.entries,shot,view);director.observe(presentation.view,race);
   ctx.drawImage(surface,0,0,1920,1080);const state={race,track,settings:{hud:true,inputHud:true,laps:1,raceNumber:1,intensity:1},shot:presentation.shot,phase:'running',view:presentation.view};drawBroadcast(ctx,state);drawPortrait(portraitCtx,surface,state);
   const review=window.__cinematic,ids=view.sceneVisibleIds??view.visibleIds??view.ids??[],bodies=race.entries.filter(e=>ids.includes(e.id)).map(e=>({id:e.id,bounds:review.bodyBounds(e,view)})),texts=[...review.texts],forbidden=/\bSEED\b|\bRACE 1\b|AI INPUT|THROTTLE|ระยะห่าง|ห่างประมาณ|ผลต่าง|นอกเฟรม|เข้าแล้ว/;
   return {time:race.time,cameraId:view.cameraId,sceneId:view.sceneId,eye:view.eye,target:view.target,mounted:!!view.mounted,visibleIds:ids,readableIds:view.readableIds??[],bodies,glError:renderer.gl.getError(),unchanged:before===JSON.stringify(race.save()),forbiddenTexts:texts.filter(call=>forbidden.test(call.text)),master:capture?master.toDataURL('image/png').split(',')[1]:null,portrait:capture?portrait.toDataURL('image/png').split(',')[1]:null};
  },close(){renderer.dispose();renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();}};
 });
 for(const [start,end] of windows){
  const windowRecord={start,end,samples:[]};report.relayWindows.push(windowRecord);await page.evaluate(()=>window.__relay.reset());
  for(let time=start;time<=end+.001;time+=.25){
   const pose=poses.get(Math.round(time/DT)),capture=Math.abs(time-start)<.001||Math.abs(time-end)<.001||Math.abs(time-(start+end)/2)<.13;
   const frame=await page.evaluate(({pose,capture})=>window.__relay.render(pose,capture),{pose,capture});windowRecord.samples.push(saveFrame(frame,'relay-'+time.toFixed(2).replace('.','-')));clean(frame,'relay '+time);assert.equal(frame.unchanged,true);
  }
  const stations=[...new Set(windowRecord.samples.map(frame=>frame.cameraId).filter(Boolean))];windowRecord.cameraStations=stations;
  assert.ok(stations.length>=2,`camera relay ${start}–${end}s must hand the race between multiple map stations`);
  const empty=windowRecord.samples.filter(frame=>!frame.bodies.some(body=>body.bounds&&body.bounds.width>=48&&body.bounds.height>=12));windowRecord.unreadableSamples=empty.map(frame=>frame.time);
  assert.ok(empty.length<=1,`camera relay ${start}–${end}s leaves cars unreadable at ${windowRecord.unreadableSamples.join(', ')}`);
 }
 await page.evaluate(()=>window.__relay.close());assert.deepEqual(errors,[]);report.status='passed';console.log('PASS native camera handoff windows and unchanged race states');
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{persist();if(browser)await browser.close();}
