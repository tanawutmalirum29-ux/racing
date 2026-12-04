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

const output=process.env.NITRO_CINEMATIC_OUTPUT??'artifacts/cinematic',base=process.env.RACING_BASE_URL??'http://127.0.0.1:8000';
mkdirSync(output,{recursive:true});
const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'},openingTimes=[0,1.6,3.1,4.4,5.8,7.2,9.4,10],raceTimes=[15.55,17.3,29,54];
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
 provenance:{race:'One actual 120 Hz eight-car seed-3 race with standard S+ rules; no racing state fabricated.',keyframes:'Actual app snapshot restore and its production Renderer + broadcast/portrait pipeline.',openingClip:'Actual Start action, direct canvas MediaRecorder with the app audio stream; not the production recording/export finalization test.',relayWindows:'Sequential actual race poses, production StoryDirector.observe and Renderer. Each window starts with a fresh camera/director.'},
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
  const [{Renderer,buildCar,carPose}]=await Promise.all([import('/game/renderer.mjs')]);
  const body=buildCar().body.a,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<body.length;i+=11)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],body[i+axis]);max[axis]=Math.max(max[axis],body[i+axis]);}
  const nativeFill=CanvasRenderingContext2D.prototype.fillText,nativeRender=Renderer.prototype.render;
  const review=window.__cinematic={texts:[],liveFrames:[],recording:false,last:null,min,max};
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){if(['game','portrait-output'].includes(this.canvas.id))review.texts.push({surface:this.canvas.id,text:String(text)});return nativeFill.call(this,text,...args);};
  Renderer.prototype.render=function(...args){
   review.texts=[];const result=nativeRender.apply(this,args);review.last={renderer:this,entries:args[5],view:this.lastView};
   if(review.recording){const state=window.RacingDiagnostics.getState();review.liveFrames.push({wall:performance.now(),introTime:state.introTime,raceTime:state.race.time,phase:state.phase,introStage:this.lastView?.introStage,eye:this.lastView?.eye,target:this.lastView?.target,featuredIds:this.lastView?.featuredIds??[]});}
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
 await page.evaluate(()=>{
  const review=window.__cinematic;window.__registered.snapshot.restore(structuredClone(review.base));
  review.liveFrames=[];review.recording=true;review.chunks=[];
  const stream=document.querySelector('#game').captureStream(15),audio=window.__registered.audioStream?.getAudioTracks()[0];if(audio)stream.addTrack(audio.clone());review.stream=stream;
  const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')?'video/webm;codecs=vp8,opus':'video/webm';review.recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3000000});
  review.recorder.addEventListener('dataavailable',event=>{if(event.data.size)review.chunks.push(event.data);});review.recorder.start(250);
 });
 await page.locator('#start').click();
 await page.waitForFunction(()=>{const state=window.RacingDiagnostics.getState();return state.phase==='running'&&state.race.time>.1;},undefined,{timeout:150000,polling:100});
 const clip=await page.evaluate(async()=>{
  const review=window.__cinematic;window.__registered.scene.controls.find(control=>control.id==='pause').apply(true);review.recording=false;
  await new Promise((resolve,reject)=>{review.recorder.addEventListener('stop',resolve,{once:true});review.recorder.addEventListener('error',reject,{once:true});review.recorder.stop();});
  const audioTracks=review.stream.getAudioTracks().length;review.stream.getTracks().forEach(track=>track.stop());
  const blob=new Blob(review.chunks,{type:review.recorder.mimeType}),data=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(';base64,')[1]);reader.readAsDataURL(blob);});
  return {data,bytes:blob.size,mime:review.recorder.mimeType,audioTracks,frames:review.liveFrames};
 });
 const clipBytes=Buffer.from(clip.data,'base64');
 assert.equal(clipBytes.length,clip.bytes,'the saved opening must contain the entire recorded Blob, including a MIME type with codec commas');
 assert.equal(clipBytes.subarray(0,4).toString('hex'),'1a45dfa3','the saved opening has a real WebM EBML header');
 writeFileSync(`${output}/actual-opening.webm`,clipBytes);delete clip.data;
 const decoded=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,nb_read_frames','-of','json',`${output}/actual-opening.webm`],{encoding:'utf8'}));
 const video=decoded.streams.find(stream=>stream.codec_type==='video'),audio=decoded.streams.find(stream=>stream.codec_type==='audio');
 assert.ok(video&&Number(video.nb_read_frames)>=8,'the written opening must decode actual video frames');
 assert.equal(video.width,1920);assert.equal(video.height,1080);assert.ok(audio&&Number(audio.nb_read_frames)>0,'the written opening must decode game audio');
 report.actualOpening={file:'actual-opening.webm',...clip,decoded};persist();
 assert.ok(clip.bytes>10000);assert.equal(clip.audioTracks,1,'the review clip includes the real game audio stream');
 const introFrames=clip.frames.filter(frame=>frame.phase==='intro');assert.ok(introFrames.length>=8);assert.ok(introFrames.at(-1).introTime>=9.7);assert.ok(introFrames.every(frame=>frame.raceTime===0));
 assert.deepEqual([...new Set(introFrames.map(frame=>frame.introStage))],['map','grid','focus']);assert.ok(clip.frames.some(frame=>frame.phase==='running'));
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
