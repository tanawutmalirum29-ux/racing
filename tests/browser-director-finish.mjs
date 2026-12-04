// Native app proof for a panning finish camera, all eight arrivals, and the
// final pull-off into eight service bays. Serve the repository root; requires Chromium,
// Python's HTTP server and ffprobe. No original user-uploaded media is copied.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cpus,platform,release} from 'node:os';
import {GAME_VERSION} from '../game/version.mjs';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {createEpisode,nextEpisodeRace,recordEpisodeResult} from '../game/production.mjs';
import {FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),output=join(root,'artifacts/director/finish');
const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'},roster=[0,1,2,3,4,5,6,7];
const track=new Track('neon-rush'),race=new Race(track).reset(8,3,1,{roster});
const episode=createEpisode({format:'race',seed:3,number:1,trackId:track.trackId,roster,rules,gameVersion:GAME_VERSION}),heat=nextEpisodeRace(episode);
const replay=new RaceReplay(track,{gameVersion:GAME_VERSION,rules,raceNumber:heat.raceNumber}).begin(race);race.start(true);
while(!race.done&&race.time<180)replay.record(race,race.step(DT,rules));
assert.equal(race.done,true);
const expected=race.rank().map(entry=>({id:entry.id,name:entry.name,time:entry.finishTime,tick:Math.round(entry.finishTime/DT)}));
assert.deepEqual(expected.map(entry=>[entry.name,entry.tick]),[['GOLDEN',8535],['CRIMSON',8733],['VENOM',8854],['MINT',9004],['PHANTOM',9072],['EMBER',9162],['COBALT',9200],['FROST',9225]]);
recordEpisodeResult(episode,race,{key:heat.key,metadata:replay.metadata,events:replay.events});
const archive=replay.save();archive.frames=archive.frames.filter(frame=>frame.tick>=66/DT);archive.events=archive.events.filter(event=>event.time>=66);
const bounded=RaceReplay.restore(track,archive),start=bounded.startTime,end=bounded.duration;
assert.equal(start,66);assert.equal(Math.round(end/DT),9225);
const report={status:'running',version:GAME_VERSION,source:{head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),tree:execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim()},
 referenceClip:{sha256:'db26cd328b5aa45d5cc41e3d3757062d9d002189dfbdbaf2b8c919ed703967fb',duration:87.866667,width:910,height:512,fps:30},
 race:{seed:3,count:8,rules,start,end,expectedFinish:expected},
 environment:{os:platform()+' '+release(),cpu:cpus()[0]?.model,logicalCPUs:cpus().length,node:process.version,renderer:'SwiftShader software WebGL 2; this is not a physical-device benchmark'},
 checks:[],files:[],media:[],consoleErrors:[],failedRequests:[]};
mkdirSync(output,{recursive:true});
const writeJSON=(name,value)=>{writeFileSync(join(output,name),JSON.stringify(value,null,2));return name;};
const check=(name,detail={})=>{report.checks.push({name,pass:true,...detail});console.log('PASS',name);};
const distance=(a,b)=>Math.hypot(...a.map((value,index)=>value-b[index]));
report.files.push(writeJSON('bounded-splus-seed3-replay.json',archive));
let browser,page;
try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});report.environment.browser=browser.version();
 page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
 page.on('pageerror',error=>report.consoleErrors.push(String(error)));
 page.on('console',message=>{if(message.type()==='error')report.consoleErrors.push(message.text()+' '+JSON.stringify(message.location()));});
 page.on('requestfailed',request=>report.failedRequests.push({url:request.url(),failure:request.failure()}));
 await page.addInitScript(()=>{window.SimVerse={register(value){window.__registered=value;}};});
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL??'http://127.0.0.1:8000').href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu&&window.__registered,undefined,{timeout:90000,polling:250});
 const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
 const snapshot=()=>page.evaluate(()=>window.RacingDiagnostics.getSnapshot());
 const importJSON=async (name,value)=>{
  await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
  await page.locator('#import-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await page.waitForFunction(()=>document.querySelector('#import-file').files.length===0,undefined,{timeout:90000});
  assert.doesNotMatch(await page.locator('#producer-message').textContent(),/เปิดไฟล์ไม่ได้/);
 };
 await importJSON('bounded-splus-seed3-replay.json',archive);
 assert.equal((await state()).replaying,true);assert.ok(Math.abs((await state()).race.time-start)<DT/2);
 assert.deepEqual((await snapshot()).replay.metadata,archive.metadata);
 const base=await snapshot(),scored={...base,version:6,gameVersion:GAME_VERSION,trackId:track.trackId,trackVersion:track.version,
  vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),race:race.save(),phase:'finished',paused:true,introTime:10,finishedTime:end,
  settings:{...base.settings,...rules,seed:3,format:'race',raceNumber:1,racers:8,quality:'low',camera:'director',focus:-1,focusPair:-1,timeScale:1,hud:true,inputHud:false,portraitPreview:false,recordPortrait:true,audioPreset:'race',musicVolume:0,engineVolume:1,fieldVolume:.8},
  producer:{roster,episode,activeRace:heat,rerunGrid:null,replaying:false,replaySelection:null,live:null},replay:archive};
 // Same deterministic race and archive, now with its already committed episode.
 // Importing this scene makes a retake exercise the actual no-double-score path.
 await importJSON('scored-splus-seed3-scene.json',scored);
 assert.deepEqual((await snapshot()).producer.episode,episode);
 await page.locator('#replay-time').evaluate((element,value)=>{element.value=String(value);element.dispatchEvent(new Event('input',{bubbles:true}));},start);
 const prepared=await state();assert.equal(prepared.replaying,true);assert.equal(prepared.episode.results,1);assert.ok(prepared.race.entries.every(entry=>entry.skill===1));
 assert.equal(await page.evaluate(()=>window.__registered.audioStream.getAudioTracks().length),1);
 check('Actual producer imports the bounded S+ replay and its scored scene without rerunning the race',{start,checkpointCount:archive.frames.length,sourceGameVersion:archive.metadata.gameVersion,results:prepared.episode.results});

 await page.evaluate(async ({holdSeconds})=>{
  const [{Renderer},{Race},{RaceAudio},{CanvasCaptureFeed}]=await Promise.all([import('/game/renderer.mjs'),import('/game/race.mjs'),import('/game/audio.mjs'),import('/game/capture.mjs')]);
  const master=document.querySelector('#game'),portrait=document.querySelector('#portrait-output');
  const context=master.getContext('2d'),fillText=context.fillText;
  const proof=window.__finishProof={active:false,frames:[],keyframes:{},seenFinished:new Set(),paintedText:[],holdSeconds,keyframeCopyMs:[],cpu:{},longTasks:[],recorderEvents:[],observers:[],lastObservedAt:null};
  // These counters observe existing work; they never add a GPU readback,
  // throttle a clock, change an encoder or supply a synthetic render frame.
  // Nested categories (capturePaint/drawImage and renderer/effects) must not
  // be added together as if they were independent total CPU measurements.
  const measure=(prototype,key,label)=>{
   const original=prototype[key];prototype[key]=function(...args){
    if(!proof.active)return original.apply(this,args);
    const started=performance.now();try{return original.apply(this,args);}finally{
     const elapsed=performance.now()-started,entry=proof.cpu[label]??={calls:0,totalMs:0,maxMs:0};entry.calls++;entry.totalMs+=elapsed;entry.maxMs=Math.max(entry.maxMs,elapsed);
    }
   };
  };
  for(const [prototype,key,label] of [[Race.prototype,'step','physics'],[RaceAudio.prototype,'stepRace','audioStep'],[RaceAudio.prototype,'updateRace','audioMix'],[Renderer.prototype,'raceEffects','contactEffects'],[Renderer.prototype,'effects','vehicleEffects'],[CanvasCaptureFeed.prototype,'paint','capturePaint'],[CanvasRenderingContext2D.prototype,'drawImage','drawImage']])measure(prototype,key,label);
  const collectTasks=entries=>{for(const entry of entries)if(entry.startTime>=proof.startedAt&&proof.longTasks.length<4000)proof.longTasks.push({type:entry.entryType,startMs:entry.startTime,durationMs:entry.duration,blockingMs:entry.blockingDuration??null,renderStartMs:entry.renderStart??null,scripts:entry.scripts?.slice(0,8).map(script=>({durationMs:script.duration,executionStartMs:script.executionStart,source:script.sourceURL,function:script.sourceFunctionName}))??[]});};
  for(const type of ['longtask','long-animation-frame'])if(PerformanceObserver.supportedEntryTypes.includes(type)){
   const observer=new PerformanceObserver(list=>collectTasks(list.getEntries()));observer.observe({type,buffered:false});proof.observers.push(observer);
  }
  const recorderStart=MediaRecorder.prototype.start,observedRecorders=new WeakSet();
  MediaRecorder.prototype.start=function(...args){
   if(proof.active&&!observedRecorders.has(this)){
    observedRecorders.add(this);const id=proof.recorderEvents.filter(event=>event.type==='start-call').length;
    const record=(type,event)=>{if(proof.recorderEvents.length<100)proof.recorderEvents.push({id,type,wallMs:performance.now(),mimeType:this.mimeType,videoBitsPerSecond:this.videoBitsPerSecond,audioBitsPerSecond:this.audioBitsPerSecond,bytes:event?.data?.size??null});};
    record('start-call');for(const type of ['start','dataavailable','pause','stop','error'])this.addEventListener(type,event=>record(type,event));
   }
   return recorderStart.apply(this,args);
  };
  // Freeze the exact composed frame now, but do not PNG-encode it in the
  // recording loop. Synchronous encoding of two full-HD canvases was adding
  // long gaps between real rendered frames on software WebGL CI.
  const freeze=source=>{const copy=document.createElement('canvas');copy.width=source.width;copy.height=source.height;copy.getContext('2d',{alpha:false}).drawImage(source,0,0);return copy;};
  proof.export=()=>{
   proof.active=false;
   for(const observer of proof.observers){collectTasks(observer.takeRecords());observer.disconnect();}
   const keyframes=Object.fromEntries(Object.entries(proof.keyframes).map(([key,{master,portrait,...meta}])=>[key,{...meta,master:master.toDataURL('image/png'),portrait:portrait.toDataURL('image/png')}]));
   return {frames:proof.frames,keyframes,keyframeCopyMs:proof.keyframeCopyMs,timing:{startedAtMs:proof.startedAt,longTasks:proof.longTasks,recorderEvents:proof.recorderEvents}};
  };
  context.fillText=function(text,...args){if(proof.active)proof.paintedText.push(String(text));return fillText.call(this,text,...args);};
  const render=Renderer.prototype.render;
  Renderer.prototype.render=function(...args){
   if(proof.active)proof.paintedText=[];
   const started=performance.now(),result=render.apply(this,args),rendererCpuMs=performance.now()-started;
   if(proof.active)queueMicrotask(()=>{
    if(!proof.active||proof.frames.length>=4000)return;
    const value=window.RacingDiagnostics.getState(),finished=value.race.entries.filter(entry=>entry.status==='finished');
    const observedAt=performance.now(),timing={intervalWallMs:proof.lastObservedAt===null?null:observedAt-proof.lastObservedAt,rendererCpuMs,observedCpu:proof.cpu,gpuMs:value.renderStats?.gpuMs??null,shaderWarmupMs:value.renderStats?.shaderWarmupMs??null};proof.cpu={};proof.lastObservedAt=observedAt;
    const frame={index:proof.frames.length,wallTime:observedAt/1000,raceTime:value.race.time,phase:value.phase,paused:value.paused,recording:value.recording,timing,
     shot:value.shot,camera:value.camera,portraitLayout:value.portrait.layout,postFinishSeconds:value.presentation.postFinishSeconds,holdingFinish:value.presentation.holdingFinish,
     resultCard:proof.paintedText.includes('ผลการแข่งขัน'),pauseCard:proof.paintedText.some(text=>text==='PAUSED'||text==='REPLAY PAUSED'),
     finished:finished.map(entry=>({id:entry.id,time:entry.finishTime})),poses:value.presentation.entries};
    proof.frames.push(frame);
    const newlyFinished=finished.filter(entry=>!proof.seenFinished.has(entry.id));for(const entry of newlyFinished)proof.seenFinished.add(entry.id);
    const save=(key,details={})=>{if(!proof.keyframes[key]){const started=performance.now();proof.keyframes[key]={frameIndex:frame.index,observedFinishedCount:finished.length,...details,master:freeze(master),portrait:freeze(portrait)};proof.keyframeCopyMs.push({key,ms:performance.now()-started});}};
    if(newlyFinished.length)save('arrivals-'+finished.length,{newlyFinishedIds:newlyFinished.map(entry=>entry.id)});
    if(value.presentation.holdingFinish)save('last-crossing');
    if(value.camera?.finishStage==='parking')save('parking-pan');
    if(value.presentation.entries.every(entry=>entry.parked))save('all-parked');
    if(value.presentation.postFinishSeconds>=holdSeconds-1e-8&&!frame.resultCard)save('last-coast');
    if(frame.resultCard&&!value.recording)save('results-after-coast');
   });
   return result;
  };
 },{holdSeconds:FINISH_HOLD_SECONDS});
 await page.evaluate(()=>{window.__finishProof.startedAt=performance.now();window.__finishProof.active=true;});
 await page.locator('#record-start').click();assert.equal((await state()).recording,true);
 await page.waitForFunction(()=>{
  const state=window.RacingDiagnostics.getState();
  return state.race.done&&state.phase==='finished'&&!state.recording&&state.downloads.length===2&&!!window.__finishProof.keyframes['results-after-coast'];
 },undefined,{timeout:360000,polling:250});
 await page.evaluate(()=>{window.__finishProof.active=false;});
 const completed=await state(),saved=await snapshot();
 assert.equal(completed.phase,'finished');assert.equal(completed.paused,true);assert.equal(completed.replaying,true);
 assert.equal(Math.round(completed.race.time/DT),9225);assert.equal(completed.presentation.postFinishSeconds,FINISH_HOLD_SECONDS);
 assert.deepEqual(completed.race.entries.map(entry=>({id:entry.id,tick:Math.round(entry.finishTime/DT)})),expected.map(entry=>({id:entry.id,tick:entry.tick})));
 assert.deepEqual(saved.producer.episode,episode);assert.equal(completed.episode.results,1);
 const proof=await page.evaluate(()=>window.__finishProof.export());
 report.keyframeCopyMs=proof.keyframeCopyMs;
 report.files.push(writeJSON('native-finish-timing.json',proof.timing));
  report.environment.quality=completed.performance.quality;
  report.performance={...completed.performance,observedNativeRenderFrames:proof.frames.length,scope:'Actual native 66-second-to-finish retake and presentation hold. Physics and render timing samples exclude paused/finished frames; observedNativeRenderFrames also includes the coast and final results paint.'};
 const keyframes={};
 for(const [key,value] of Object.entries(proof.keyframes)){
  const {master,portrait,...metadata}=value;keyframes[key]={...metadata,files:[]};
  for(const [orientation,png] of [['master',master],['portrait',portrait]]){
   const name=key+'-'+orientation+'.png';writeFileSync(join(output,name),Buffer.from(png.split(',')[1],'base64'));report.files.push(name);keyframes[key].files.push(name);
  }
 }
 report.keyframes=keyframes;report.files.push(writeJSON('rendered-finish-trace.json',proof.frames));
 const startupEvents=proof.timing.recorderEvents.filter(event=>event.type==='start');
 assert.equal(startupEvents.length,2,'both native recorders must report a real start event');
 const bothStartedAt=Math.max(...startupEvents.map(event=>event.wallMs));
 const firstAdvance=proof.frames.find(frame=>frame.raceTime>start+DT/2);
 assert.ok(firstAdvance&&firstAdvance.wallTime*1000>=bothStartedAt,'the race cannot advance before both native encoders are ready');
 for(const frame of proof.frames.filter(frame=>frame.wallTime*1000<bothStartedAt))assert.ok(Math.abs(frame.raceTime-start)<DT/2,'encoder preparation must retain the requested replay position');
 check('Native encoders and captured tracks are prepared before the race advances',{bothStartedAt,firstAdvancingFrame:firstAdvance.index,firstAdvancingWallMs:firstAdvance.wallTime*1000});
 const sceneFrames=proof.frames.filter(frame=>frame.camera?.mounted&&frame.shot.finishSession);
 const arrivals=sceneFrames.filter(frame=>frame.raceTime>=expected[0].time-DT/2&&!frame.resultCard&&frame.postFinishSeconds<1.2);
 assert.ok(arrivals.length>=5,'the stable finish must be observed repeatedly, not inferred from two stills');
 const firstView=arrivals[0].camera;
 for(const frame of arrivals){
  assert.equal(frame.camera.sceneId,firstView.sceneId);assert.equal(frame.camera.cameraId,'finish-all');
  assert.ok(distance(frame.camera.eye,firstView.eye)<.02,'changing finisher identities must not move the mount');
  assert.equal(frame.camera.cut,false,'no camera cut may interrupt the finish session');
  assert.equal(frame.portraitLayout,'wide','the portrait feed must retain the complete mounted composition');
  assert.ok(frame.shot.ids.length<=2);assert.ok(frame.shot.ids.every(id=>frame.camera.sceneVisibleIds.includes(id)),'automatic lower thirds must identify visible cars');
 }
 const panDistance=Math.max(...sceneFrames.map(frame=>distance(frame.camera.target,firstView.target)));
 assert.ok(panDistance>8,'the actual finish camera must pan from arrivals into the parking apron');
 const crossings=[];
 report.crossings=crossings;
 const crossingViolations=[];
 for(const entry of expected){
  const before=sceneFrames.findLast(frame=>frame.raceTime<entry.time-DT/2),after=sceneFrames.find(frame=>frame.raceTime>=entry.time-DT/2);
  const detail={id:entry.id,name:entry.name,time:entry.time,beforeFrame:before?.index??null,afterFrame:after?.index??null,beforeSeconds:before?entry.time-before.raceTime:null,afterSeconds:after?after.raceTime-entry.time:null,afterObservedFinishCount:after?.finished.length??null,beforeVisible:before?.camera.sceneVisibleIds.includes(entry.id)??false,afterVisible:after?.camera.sceneVisibleIds.includes(entry.id)??false};
  crossings.push(detail);
  if(!before||!after)crossingViolations.push(entry.name+' crossing must have actual frames on both sides');
  else{
   // 132 fixed 1/120 s ticks equal 1.1 s. Accumulated IEEE-754 race times
   // around 73 s can subtract to 1.1000000000008754; tolerate only numerical
   // roundoff, never another physics tick or another rendered frame.
   if(!(detail.beforeSeconds<=1.1+1e-9&&detail.afterSeconds<=1.1+1e-9))crossingViolations.push(entry.name+' crossing must be bracketed within the observed low-FPS allowance: '+JSON.stringify(detail));
   if(!detail.beforeVisible)crossingViolations.push(entry.name+' must be visible approaching the line');
   if(!detail.afterVisible)crossingViolations.push(entry.name+' must remain visible after crossing');
  }
 }
 report.crossingViolations=crossingViolations;

 const coastFrames=proof.frames.filter(frame=>frame.holdingFinish),endCoast=proof.frames[keyframes['last-coast']?.frameIndex],resultFrame=proof.frames[keyframes['results-after-coast']?.frameIndex];
 assert.ok(coastFrames.length>=2);assert.ok(endCoast&&resultFrame);
 for(const frame of coastFrames){assert.equal(frame.resultCard,false);assert.equal(frame.pauseCard,false);assert.equal(Math.round(frame.raceTime/DT),9225);}
 assert.equal(endCoast.resultCard,false);assert.equal(endCoast.pauseCard,false);assert.equal(endCoast.postFinishSeconds,FINISH_HOLD_SECONDS);
 assert.ok(resultFrame.index>endCoast.index);assert.equal(resultFrame.phase,'finished');assert.equal(resultFrame.resultCard,true);
 const tailId=expected.at(-1).id,tailAtCrossing=coastFrames[0].poses.find(entry=>entry.id===tailId),tailAfterCoast=endCoast.poses.find(entry=>entry.id===tailId);
 const moved=Math.hypot(tailAfterCoast.x-tailAtCrossing.x,tailAfterCoast.z-tailAtCrossing.z);
 assert.ok(moved>10,'the last finisher must actually coast instead of freezing underneath an overlay');
 for(let index=1;index<coastFrames.length;index++)assert.ok(coastFrames[index].postFinishSeconds>=coastFrames[index-1].postFinishSeconds);
 for(const entry of endCoast.poses){
  assert.equal(entry.parked,true,entry.name+' must be in its service bay before results');
  assert.equal(entry.speed,0,entry.name+' must stop rather than vanish from the frame');
  assert.ok(Math.hypot(entry.x-entry.parkingBay.x,entry.z-entry.parkingBay.z)<.05);
 }
 assert.ok(endCoast.camera.sceneVisibleIds.includes(tailId),'the last racer stays in the parking composition');
 assert.ok(keyframes['parking-pan']&&keyframes['all-parked'],'save actual pan and complete parking keyframes');
 check('The last car is followed into an assigned bay before results; official finish clock and episode stay fixed',{holdSeconds:FINISH_HOLD_SECONDS,observedCoastFrames:coastFrames.length,lastCar:expected.at(-1).name,movedMetres:moved,firstCoastWallTime:coastFrames[0].wallTime,endCoastWallTime:endCoast.wallTime,scoreCount:completed.episode.results});

 const download=async selector=>{const pending=page.waitForEvent('download');await page.locator(selector).click();const item=await pending,name=basename(item.suggestedFilename());await item.saveAs(join(output,name));report.files.push(name);return name;};
 for(let index=0;index<completed.downloads.length;index++){
  const item=completed.downloads[index],videoFile=await download(`#downloads article:nth-child(${index+1}) .video-download`),mapFile=await download(`#downloads article:nth-child(${index+1}) .recording-map-download`);
  const mapping=JSON.parse(readFileSync(join(output,mapFile),'utf8'));
  const nativeFile=mapping.tailNormalization?.status==='trimmed'?await download(`#downloads article:nth-child(${index+1}) .native-recording-download`):null;
  assert.equal(mapping.file,videoFile);assert.equal(mapping.gameVersion,GAME_VERSION);assert.equal(mapping.presentationVersion,GAME_VERSION);assert.equal(mapping.seed,3);
  assert.equal(mapping.captureStartup.ready,true);assert.ok(Math.abs(mapping.captureStartup.initialRaceTime-start)<1e-9);assert.equal(mapping.captureStartup.feeds.length,2);
  assert.ok(mapping.captureStartup.launchAtMediaTime>0&&mapping.captureStartup.launchAtMediaTime<mapping.mediaDuration);
  for(const frame of mapping.frames.filter(frame=>frame.mediaTime<mapping.captureStartup.launchAtMediaTime))assert.ok(Math.abs(frame.raceTime-start)<DT/2,'the real preparation prefix remains in the media map without advancing the race');
  assert.equal(mapping.captureFlush.confirmed,true);assert.equal(mapping.captureFlush.pixelProof?.matched,true);assert.ok(Math.abs(mapping.captureFlush.finalRaceTime-end)<DT/2);
  assert.ok(Math.abs(mapping.frames[0].raceTime-start)<DT/2);assert.ok(Math.abs(mapping.frames.at(-1).raceTime-end)<DT/2);
  const endPlateau=mapping.frames.filter(frame=>Math.abs(frame.raceTime-end)<DT/2);assert.ok(endPlateau.length>=3);
  for(let frame=1;frame<mapping.frames.length;frame++){assert.ok(mapping.frames[frame].mediaTime>=mapping.frames[frame-1].mediaTime);assert.ok(mapping.frames[frame].raceTime>=mapping.frames[frame-1].raceTime);}
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',join(output,videoFile)],{encoding:'utf8'}));
  const videoStream=probe.streams.filter(stream=>stream.codec_type==='video'),audioStream=probe.streams.filter(stream=>stream.codec_type==='audio');
  assert.equal(videoStream.length,1);assert.equal(audioStream.length,1);
  const dimensions=item.label.startsWith('master')?[1920,1080]:[1080,1920];assert.deepEqual([videoStream[0].width,videoStream[0].height],dimensions);
  const video=page.locator('#downloads video').nth(index);await video.evaluate(element=>element.play());await page.waitForTimeout(250);
  const playback=await video.evaluate(element=>{element.pause();return {width:element.videoWidth,height:element.videoHeight,duration:element.duration,ready:element.readyState,error:element.error?.message??null};});
  assert.equal(playback.error,null);assert.ok(playback.ready>=2&&Number.isFinite(playback.duration)&&playback.duration>0);assert.deepEqual([playback.width,playback.height],dimensions);
  const last=await video.evaluate(async element=>{
   await new Promise((resolve,reject)=>{const cleanup=()=>{clearTimeout(timer);element.removeEventListener('seeked',done);element.removeEventListener('error',fail);};const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error(element.error?.message??'Video seek failed'));};const timer=setTimeout(()=>{cleanup();reject(Error('Video seek timed out'));},15000);element.addEventListener('seeked',done,{once:true});element.addEventListener('error',fail,{once:true});element.currentTime=element.duration*.99999;});
   await new Promise(requestAnimationFrame);const canvas=document.createElement('canvas');canvas.width=element.videoWidth;canvas.height=element.videoHeight;canvas.getContext('2d').drawImage(element,0,0);return {time:element.currentTime,ready:element.readyState,png:canvas.toDataURL('image/png')};
  });
  assert.ok(last.ready>=2&&Math.abs(last.time-playback.duration)<.1);
  const decoded=item.label+'-decoded-last-frame.png';writeFileSync(join(output,decoded),Buffer.from(last.png.split(',')[1],'base64'));report.files.push(decoded);
  report.media.push({file:videoFile,mapFile,nativeFile,decodedFrame:decoded,label:item.label,playback,mediaDuration:Number(probe.format.duration),endRaceTime:end,finishPlateauFrames:endPlateau.length,finishPlateauSeconds:mapping.mediaDuration-endPlateau[0].mediaTime,audio:{codec:audioStream[0].codec_name,channels:audioStream[0].channels,sampleRate:audioStream[0].sample_rate},captureFlush:mapping.captureFlush});
 }
 check('Both actual native recordings have the expected dimensions, one audio track, seekable playback and final-clock mapping',{media:report.media});
 // Preserve native recordings and all crossing diagnostics even if the timing
 // requirement fails. The same 1.1-second bound still gates the job.
 assert.deepEqual(crossingViolations,[],'Every actual crossing must meet the original visibility and timing requirements');
 check('One mounted camera pans through all eight crossings and reveals the parked field, with clean visible-subject HUD',{sceneId:firstView.sceneId,cameraId:firstView.cameraId,frames:arrivals.length,panDistance,crossings,parked:endCoast.poses.map(e=>({id:e.id,bay:e.parkingBay.index,speed:e.speed}))});
 assert.deepEqual((await snapshot()).producer.episode,episode);assert.deepEqual(report.consoleErrors,[]);
 assert.deepEqual(report.failedRequests.filter(request=>request.failure?.errorText!=='net::ERR_ABORTED'),[]);
 report.status='passed';
}catch(error){
 report.status='failed';report.error=String(error.stack??error);
 if(page){
  report.failureState=await page.evaluate(()=>window.RacingDiagnostics?.getState()).catch(()=>null);
  const partial=await page.evaluate(()=>window.__finishProof?.export()??null).catch(()=>null);
  if(partial){writeJSON('failure-rendered-trace.json',partial.frames);writeJSON('failure-native-finish-timing.json',partial.timing);for(const [key,frame] of Object.entries(partial.keyframes))for(const orientation of ['master','portrait'])writeFileSync(join(output,'failure-'+key+'-'+orientation+'.png'),Buffer.from(frame[orientation].split(',')[1],'base64'));}
  await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});
 }
 throw error;
}finally{
 writeJSON('browser-director-finish-report.json',report);
 if(browser)await browser.close();
}
