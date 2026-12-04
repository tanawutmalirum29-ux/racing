import {GAME_VERSION} from '../game/version.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {cpus,totalmem,platform,release} from 'node:os';
import {checkPresentation} from './browser-presentation.mjs';
import {timeText} from '../game/broadcast.mjs';
import {clockSamplesMatch} from './clock-comparison.mjs';
import {fitsHostedSnapshot} from '../game/hosted-snapshot.mjs';
// Default retains the complete sequential suite for local and legacy use.
// CI runs independent recording and presentation phases on separate runners.
const suite=process.env.NITRO_BROWSER_SUITE??'all';
assert.ok(['all','recordings','presentation'].includes(suite),'unknown browser suite');
const runRecordings=suite!=='presentation',runPresentation=suite!=='recordings';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
const errors=[],report={environment:{os:platform()+' '+release(),cpu:cpus()[0]?.model,logicalCPUs:cpus().length,memoryGB:totalmem()/1024**3,node:process.version,renderer:'SwiftShader software WebGL 2, not a physical mobile GPU'},checks:[],clips:[],playback:[],failedRequests:[]};
page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text()+' '+JSON.stringify(m.location()));});
page.on('requestfailed',request=>report.failedRequests.push({url:request.url(),resourceType:request.resourceType(),failure:request.failure()}));
const check=(name,detail={})=>{report.checks.push({name,...detail,pass:true});console.log('PASS',name);};
const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
const control=(id,value)=>page.evaluate(({id,value})=>window.__registered.scene.controls.find(c=>c.id===id).apply(value),{id,value});
const capture=async name=>{await page.locator('#game').screenshot({path:'artifacts/'+name+'.png'});};
const clickHighlight=async shot=>{
 const item=page.locator('.highlight').filter({hasText:timeText(shot.time)+' · '+shot.title}).first();
 while(await item.count()===0){const more=page.getByRole('button',{name:/แสดงช็อตเพิ่ม/});assert.equal(await more.count(),1,'the requested real highlight must be reachable');await more.click();}
 await item.click();
};
const downloadRecording=async (index,base,{seed,start,end}={})=>{
 const promise=page.waitForEvent('download');await page.locator('#downloads .video-download').nth(index).click();const download=await promise,name=base+'.webm';await download.saveAs('artifacts/'+name);
 const mapPromise=page.waitForEvent('download');await page.locator('#downloads .recording-map-download').nth(index).click();const mapDownload=await mapPromise,mapName=base+'-recording-map.json',mapPath='artifacts/'+mapName;await mapDownload.saveAs(mapPath);
 const mapping=JSON.parse(readFileSync(mapPath,'utf8'));
 if(mapping.tailNormalization?.status==='trimmed'){
  const native=page.locator('#downloads article').nth(index).locator('.native-recording-download');assert.equal(await native.count(),1,'a normalized recording must retain its native source');
  mkdirSync('artifacts/raw-native',{recursive:true});const original=page.waitForEvent('download');await native.click();await (await original).saveAs('artifacts/raw-native/'+name);
  assert.ok(mapping.tailNormalization.silenceProof?.silent);assert.ok(mapping.nativeMediaDuration>mapping.mediaDuration);
 }
 const rawProof=await page.evaluate(async ({label,expectedTime})=>{
  const feed=window.RacingDiagnostics.getCaptureFrameInfo(label),png=feed?.rawPng,referencePng=feed?.referencePng;if(!png||!referencePng)return null;
  const image=new Image(),reference=new Image();image.src=png;reference.src=referencePng;await Promise.all([image.decode(),reference.decode()]);
  const output=document.createElement('canvas');output.width=image.width;output.height=image.height;const context=output.getContext('2d');context.drawImage(image,0,0);
  const frozen=document.createElement('canvas');frozen.width=reference.width;frozen.height=reference.height;const source=frozen.getContext('2d');source.drawImage(reference,0,0);
  const template=document.createElement('canvas');template.width=image.width;template.height=image.height;
  const {compareClockSamples,drawClockOracle,compareClockOracle}=await import('/tests/clock-comparison.mjs'),{timeText}=await import('/game/broadcast.mjs');
  const landscape=image.width===1920,state=window.RacingDiagnostics.getState(),settings=window.RacingDiagnostics.getSnapshot().settings,text=timeText(expectedTime);
  const oracle=drawClockOracle(template.getContext('2d',{alpha:false}),{landscape,raceNumber:settings.raceNumber,laps:settings.laps,lap:Math.min(settings.laps,state.car.lap+1),text}),{x,y,width,height}=oracle.region,expected=source.getImageData(x,y,width,height).data;
  const referenceClock=compareClockOracle(oracle,expected),clock=compareClockSamples(expected,context.getImageData(x,y,width,height).data,width,height,text,{landscape,glyphBounds:oracle.glyphBounds});
  return {png,referencePng,oraclePng:template.toDataURL('image/png'),referenceClock,glyphBounds:oracle.glyphBounds,clockGlyphDice:clock.legacyDice,expectedClockPixels:clock.expectedClockPixels,expectedClock:text,expectedRaceTime:expectedTime,sourceRaceTime:state.race.time,region:oracle.region,clock};
 },{label:base.endsWith('landscape')?'master-1920x1080':'portrait-1080x1920',expectedTime:end});
 const rawFile=base+'-captured-track-frame.png';if(rawProof)writeFileSync('artifacts/'+rawFile,Buffer.from(rawProof.png.split(',')[1],'base64'));
 const referenceFile=base+'-frozen-source.png',oracleFile=base+'-expected-clock.png';if(rawProof){writeFileSync('artifacts/'+referenceFile,Buffer.from(rawProof.referencePng.split(',')[1],'base64'));writeFileSync('artifacts/'+oracleFile,Buffer.from(rawProof.oraclePng.split(',')[1],'base64'));}
 const {png:rawPng,referencePng,oraclePng,...rawResult}=rawProof??{};(report.captureDiagnostics??=[]).push({file:name,rawFrame:rawProof?{file:rawFile,referenceFile,oracleFile,...rawResult}:null,captureFlush:mapping.captureFlush});
 assert.equal(mapping.schema,'nitro-fury.recording-map.v1');assert.equal(mapping.seed,seed);assert.equal(mapping.frames[0].mediaTime,0);assert.ok(mapping.frames.length>2);assert.ok(mapping.mediaDuration>0);
 assert.equal(mapping.captureFlush?.confirmed,true,'the captured video track must acknowledge the final painted frame');assert.equal(mapping.captureFlush.rounds,1);assert.equal(mapping.captureFlush.pixelProof?.matched,true);assert.ok(mapping.captureFlush.pacedFrames>0);assert.ok(Math.abs(mapping.captureFlush.finalRaceTime-end)<=1/120+.001);
 assert.ok(rawProof,'the final captured track must retain its observed raw pixels');assert.ok(rawProof.expectedClockPixels>200);
 assert.ok(clockSamplesMatch(rawProof.referenceClock,.97),`the frozen source must depict the independently drawn endpoint ${rawProof.expectedClock}: global ${rawProof.referenceClock.globalAgreement}, worst glyph ${rawProof.referenceClock.minimumGlyphAgreement}`);
 assert.ok(clockSamplesMatch(rawProof.clock,.97),`every raw clock glyph must match ${rawProof.expectedClock}: global ${rawProof.clock.globalAgreement}, worst glyph ${rawProof.clock.minimumGlyphAgreement}`);
 assert.ok(Math.abs(rawProof.sourceRaceTime-end)<=1/120+.001);
 assert.ok(Math.abs(mapping.frames[0].raceTime-start)<=1/120+.001);assert.ok(mapping.frames.at(-1).raceTime>=end-1/120-.001);
 for(let frame=1;frame<mapping.frames.length;frame++){assert.ok(mapping.frames[frame].mediaTime>mapping.frames[frame-1].mediaTime);assert.ok(mapping.frames[frame].raceTime>=mapping.frames[frame-1].raceTime);}
 mapping.sourceFile=mapping.file;mapping.file=name;writeFileSync(mapPath,JSON.stringify(mapping,null,2));
 const video=page.locator('#downloads video').nth(index);await video.evaluate(v=>v.play());await page.waitForTimeout(250);const decoded=await video.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,ready:v.readyState,time:v.currentTime,duration:v.duration,error:v.error?.message??null}));assert.ok(decoded.ready>=2);assert.equal(decoded.error,null);assert.ok(decoded.width>0&&decoded.height>0);assert.ok(Number.isFinite(decoded.duration)&&decoded.duration>0,'a completed local recording must expose a finite seekable duration');await video.evaluate(v=>v.pause());
 const seeks=[];
 for(const fraction of [.85,.15,.99999]){
  const target=decoded.duration*fraction;
  const result=await video.evaluate((v,target)=>new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);v.removeEventListener('seeked',done);v.removeEventListener('error',fail);};
   const done=()=>{cleanup();resolve({time:v.currentTime,ready:v.readyState,error:v.error?.message??null});};
   const fail=()=>{cleanup();reject(Error(v.error?.message??'Recorded video seek failed'));};
   const timer=setTimeout(()=>{cleanup();reject(Error('Recorded video seek timed out'));},15000);
   v.addEventListener('seeked',done,{once:true});v.addEventListener('error',fail,{once:true});v.currentTime=target;
  }),target);
  assert.ok(result.ready>=2);assert.equal(result.error,null);assert.ok(Math.abs(result.time-target)<.1);seeks.push({target,...result});
 }
 const proof=await video.evaluate(async (v,{expectedTime,referencePng,region,glyphBounds})=>{
  await new Promise(requestAnimationFrame);
  const output=document.createElement('canvas');output.width=v.videoWidth;output.height=v.videoHeight;const context=output.getContext('2d');context.drawImage(v,0,0);
  const reference=new Image();reference.src=referencePng;await reference.decode();const frozen=document.createElement('canvas');frozen.width=reference.width;frozen.height=reference.height;const source=frozen.getContext('2d');source.drawImage(reference,0,0);
  const {compareClockSamples}=await import('/tests/clock-comparison.mjs'),{timeText}=await import('/game/broadcast.mjs');
  const landscape=v.videoWidth===1920,state=window.RacingDiagnostics.getState(),text=timeText(expectedTime),{x,y,width,height}=region;
  const clock=compareClockSamples(source.getImageData(x,y,width,height).data,context.getImageData(x,y,width,height).data,width,height,text,{landscape,glyphBounds});
  return {png:output.toDataURL('image/png'),clockGlyphDice:clock.legacyDice,expectedClockPixels:clock.expectedClockPixels,raceTime:state.race.time,expectedClock:timeText(expectedTime),expectedRaceTime:expectedTime,region,clock};
 },{expectedTime:end,referencePng,region:rawProof.region,glyphBounds:rawProof.glyphBounds});
 const lastFrameFile=base+'-last-frame.png';writeFileSync('artifacts/'+lastFrameFile,Buffer.from(proof.png.split(',')[1],'base64'));
 const {png,...frameResult}=proof;report.playback.push({file:name,...decoded,seeks,lastFrame:{file:lastFrameFile,...frameResult}});
 assert.ok(proof.expectedClockPixels>200);assert.ok(clockSamplesMatch(proof.clock,.92),`every decoded clock glyph must match ${proof.expectedClock}: global ${proof.clock.globalAgreement}, worst glyph ${proof.clock.minimumGlyphAgreement}`);assert.ok(Math.abs(proof.raceTime-end)<=1/120+.001);
 return [name,mapName];
};
mkdirSync('artifacts',{recursive:true});
try{
 await page.addInitScript(()=>{window.SimVerse={register(r){window.__registered=r;}};});
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL??'http://127.0.0.1:8000').href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000,polling:250});
 let s=await state();assert.equal(s.version,GAME_VERSION);assert.equal(s.scenarioId,'race-one');assert.equal(s.scenarioTitle,'การแข่ง1');assert.equal(s.seed,0);assert.equal(s.race.count,8);assert.equal(s.camera.introStage,'course-corner');assert.equal(s.autoDrive,true);assert.deepEqual(s.canvas,{width:1920,height:1080});assert.equal(s.registered,true);
 assert.equal(await page.locator('#autoDrive').count(),0);assert.equal(await page.evaluate(()=>window.__registered.scene.controls.some(c=>c.id==='autoDrive')),false);
 assert.equal(await page.locator('#seed').count(),0);assert.equal(await page.locator('#random-race').count(),0);assert.equal(await page.evaluate(()=>window.__registered.scene.controls.some(c=>['seed','random-race'].includes(c.id))),false);
 check('Authored Race1 producer startup, no random-generation controls, and SimVerse registration',{scenarioId:s.scenarioId});
 await page.screenshot({path:'artifacts/producer-studio.png',fullPage:true});
 // The ready view presents one course feature, so grid cars may be culled.
 // Verify all eight rendered models at the settled grid shot instead, without
 // advancing the competitive race or leaving the producer in a test state.
 const gridOpening=await page.evaluate(async()=>{
  const reg=window.__registered,saved=reg.snapshot.save();
  reg.snapshot.restore({...saved,phase:'intro',introTime:9.4});await new Promise(requestAnimationFrame);
  const grid=window.RacingDiagnostics.getState();reg.snapshot.restore(saved);await new Promise(requestAnimationFrame);
  return {count:grid.race.count,rendered:grid.race.rendered,time:grid.race.time,stage:grid.camera.introStage,unchanged:JSON.stringify(reg.snapshot.save().race)===JSON.stringify(saved.race)};
 });
 assert.equal(gridOpening.count,8);assert.equal(gridOpening.rendered,8);assert.equal(gridOpening.time,0);assert.equal(gridOpening.stage,'focus');assert.equal(gridOpening.unchanged,true);
 check('Course vignettes settle on all eight rendered grid cars before the clock starts',gridOpening);
 const deterministic=await page.evaluate(()=>{const reg=window.__registered,before=reg.snapshot.save();reg.scene.controls.find(c=>c.id==='camera').apply('side');reg.scene.controls.find(c=>c.id==='quality').apply('low');reg.recording.prepareRestart();const after=reg.snapshot.save();return {before:{seed:before.race.seed,race:before.race,vehicle:before.vehicle,driver:before.driver},after:{seed:after.race.seed,race:after.race,vehicle:after.vehicle,driver:after.driver},audioTracks:reg.audioStream.getAudioTracks().length,schema:reg.snapshot.schema};});
 assert.deepEqual(deterministic.after,deterministic.before);assert.equal(deterministic.audioTracks,1);assert.equal(deterministic.schema,'racing.phase01.v3');check('Camera, quality and prepareRestart preserve authored physics and shared capture audio');
 for(const size of [{width:390,height:844},{width:844,height:390},{width:1024,height:768}]){await page.setViewportSize(size);const b=await page.locator('#game').boundingBox();assert.ok(b&&b.width>0&&b.height>0);assert.ok(Math.abs(b.width/b.height-16/9)<.025);assert.deepEqual((await state()).canvas,{width:1920,height:1080});}
 await page.setViewportSize({width:1600,height:1000});check('Portrait and landscape devices keep a fixed 1920x1080 SimVerse master');
 await page.locator('#create-episode').click();assert.equal((await state()).race.count,8);assert.equal((await state()).episode.format,'scenario');assert.equal((await state()).episode.results,0);check('Race1 UI creates the complete authored roster and episode');
 if(runRecordings){
 // The existing native media regression deliberately reopens a legacy race;
 // the new authored default is recorded end to end by browser-race-one.mjs.
 await page.evaluate(async()=>{
  const [{Track},{Race},{saveVehicle,saveDriver},{createEpisode,nextEpisodeRace}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/snapshot.mjs'),import('/game/production.mjs')]);
  const base=window.__registered.snapshot.save(),track=new Track('neon-rush'),roster=[0,1,2,3,4,5],rules={laps:1,intensity:.7,drift:true,boost:true,technique:'auto'};
  const race=new Race(track).reset(6,3,.7,{roster}),episode=createEpisode({format:'race',seed:3,trackId:track.trackId,roster,rules}),activeRace=nextEpisodeRace(episode);
  window.__registered.snapshot.restore({...base,trackId:track.trackId,trackVersion:track.version,race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),phase:'ready',introTime:0,finishedTime:0,paused:true,settings:{...base.settings,...rules,scenarioId:null,scenarioVersion:null,seed:3,trackId:track.trackId,format:'race',racers:6,camera:'director',quality:'low'},producer:{roster,episode,activeRace,rerunGrid:null,replaying:false,replaySelection:null,live:null},replay:null});
 });
 await control('quality','low');await control('camera','director');
 assert.deepEqual((await state()).race.entries.map(e=>e.racerId).sort((a,b)=>a-b),[0,1,2,3,4,5]);
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();await page.locator('#record-start').click();
 assert.equal((await state()).recording,true,'recording a new episode must survive its initial setup');
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='running',undefined,{timeout:150000,polling:250});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().car.speed>8,undefined,{timeout:150000,polling:250});
 await control('pause',true);const paused=(await state()).race.time;await page.waitForTimeout(300);assert.equal((await state()).race.time,paused);assert.equal((await state()).recording,true);
 await capture('actual-start');check('Live recording survives new episode setup, countdown, all-AI launch, driving and pause');
 await page.locator('#start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().race.done&&!window.RacingDiagnostics.getState().recording,undefined,{timeout:240000,polling:250});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().downloads.length===2,undefined,{timeout:30000});
 const liveFinished=await page.evaluate(()=>window.RacingDiagnostics.getSnapshot()),liveState=await state(),referenceFinished=JSON.parse(readFileSync('artifacts/fixtures/neon-rush-3.json','utf8'));
 for(const expected of referenceFinished.race.entries){const actual=liveState.race.entries.find(e=>e.racerId===expected.racerId);assert.ok(Math.abs(actual.finishTime-expected.finishTime)<=1/120,'live UI finish tick must equal the deterministic reference');}
 const shownGolden=liveState.presentation.entries.find(e=>e.number===55),shownCrimson=liveState.presentation.entries.find(e=>e.number===11);
 const finishSeparation=Math.hypot(shownGolden.x-shownCrimson.x,shownGolden.z-shownCrimson.z);
 assert.ok(shownGolden.finishRunout&&shownCrimson.finishRunout);assert.ok(finishSeparation>4,'finished cars must clear the line rather than pile up in the final picture');
 report.finishPresentation={version:liveState.presentation.version,separationMetres:finishSeparation,entries:liveState.presentation.entries};
 check('Finished cars coast beyond the line with shared presentation poses and unchanged finish ticks',{separationMetres:finishSeparation});
 assert.equal(liveState.episode.results,1);writeFileSync('artifacts/live-seed3-save.json',JSON.stringify(liveFinished));
 const replayDownload=page.waitForEvent('download');await page.locator('#replay-export').click();await (await replayDownload).saveAs('artifacts/live-seed3-replay.json');
 const liveFiles=[];
 for(const [label,orientation] of [['master-1920x1080','landscape'],['portrait-1080x1920','portrait']]){
  const index=liveState.downloads.findIndex(item=>item.label===label);assert.ok(index>=0);liveFiles.push(...await downloadRecording(index,`live-seed3-${orientation}`,{seed:3,start:0,end:liveFinished.race.time}));
 }
 report.liveRace={seed:3,files:liveFiles,finishTimes:liveState.race.entries.map(e=>({name:e.name,time:e.finishTime})),performance:liveState.performance};
 check('Complete live producer race records both orientations and matches every reference finish tick',{files:liveFiles});
 const hostSave=await page.evaluate(()=>window.__registered.snapshot.save());
 assert.ok(fitsHostedSnapshot(hostSave),'actual host save must obey the 512 KiB / 50k nodes / 32 depth SDK limits');
 assert.equal(hostSave.hostedSnapshot?.historyOmitted,true);assert.equal(hostSave.replay,null);
 assert.deepEqual(hostSave.race,liveFinished.race);assert.deepEqual(hostSave.producer.episode,liveFinished.producer.episode);
 await page.evaluate(s=>window.__registered.snapshot.restore(s),hostSave);
 const restoredHost=await state();assert.equal(restoredHost.phase,'finished');assert.equal(restoredHost.paused,true);assert.equal(restoredHost.episode.results,1);
 assert.deepEqual(restoredHost.race.entries.map(e=>[e.racerId,e.finishTime]),liveState.race.entries.map(e=>[e.racerId,e.finishTime]));
 check('SimVerse SDK bounded scene save preserves the completed race and standings',{hostBytes:Buffer.byteLength(JSON.stringify(hostSave)),fullBytes:Buffer.byteLength(JSON.stringify(liveFinished))});
 await page.evaluate(s=>window.__registered.snapshot.restore(s),liveFinished);
 // Old v5 payload restores into Neon Rush, even when the current selection is another course.
 const baseline=JSON.parse(readFileSync(new URL('../docs/verification/baseline-66661c6.json',import.meta.url),'utf8')).runs[1],pose=baseline.poses[3];
 await page.evaluate(({pose})=>{const base=window.RacingDiagnostics.getSnapshot();window.__registered.snapshot.restore({...base,version:5,phase:'running',introTime:9.1,finishedTime:0,vehicle:pose.vehicle,driver:pose.driver,race:pose.race,replay:null,producer:undefined,settings:{...base.settings,quality:'low',racers:6,camera:'chase',intensity:.86}});},{pose});
 s=await state();assert.equal(s.trackId,'neon-rush');assert.equal(s.seed,307);assert.ok(Math.abs(s.race.time-pose.time)<1e-8);const beforeResume=s.race.time;await control('start');await page.waitForFunction(t=>window.RacingDiagnostics.getState().race.time>t+.05,beforeResume,{timeout:60000});await control('pause',true);assert.equal((await state()).seed,307);check('Legacy v5 save migrates to Neon Rush and resumes without resetting');
 // End-to-end replay import uses the actual file input and validates every saved checkpoint.
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
 await page.locator('#import-file').setInputFiles('artifacts/fixtures/neon-rush-307.json');
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='finished'&&window.RacingDiagnostics.getState().seed===307,undefined,{timeout:90000});
 s=await state();assert.ok(s.highlights.length>5);assert.ok(s.events>20);check('Open completed save and discover events from every racer',{events:s.events,highlights:s.highlights.length});
 const snapshot=await page.evaluate(()=>window.RacingDiagnostics.getSnapshot());
 await page.evaluate(s=>window.__registered.snapshot.restore(s),snapshot);assert.equal((await state()).episode,null);check('Reopening a completed replay does not add episode points');
 const shot=s.highlights.find(h=>h.cars.length===2&&h.start<snapshot.replay.duration-10)??s.highlights[0];await clickHighlight(shot);
 s=await state();assert.equal(s.replaying,true);assert.ok(Math.abs(s.race.time-shot.start)<=1/120+.001);assert.deepEqual(s.shot.ids,shot.cars.slice(0,2));check('Highlight starts before the event and locks its actual pair',{shot:shot.title,cars:shot.cars,start:shot.start});
 const lockedSnapshot=await page.evaluate(()=>window.RacingDiagnostics.getSnapshot());await page.evaluate(s=>window.__registered.snapshot.restore(s),lockedSnapshot);assert.deepEqual((await state()).shot.ids,shot.cars.slice(0,2));check('Saved replay restores the selected camera pair');
 const hostedPreview=await page.evaluate(()=>window.__registered.snapshot.save());
 assert.ok(fitsHostedSnapshot(hostedPreview));assert.equal(hostedPreview.hostedSnapshot?.savedLive,true);assert.equal(hostedPreview.producer.replaying,false);
 assert.equal(hostedPreview.phase,'finished');assert.ok(Math.abs(hostedPreview.race.time-snapshot.race.time)<1e-8);
 await page.evaluate(s=>window.__registered.snapshot.restore(s),hostedPreview);
 assert.equal((await state()).replaying,false);assert.equal((await state()).phase,'finished');
 await page.evaluate(s=>window.__registered.snapshot.restore(s),lockedSnapshot);
 check('Oversized hosted replay saves official race, while full replay export restores selected preview');
 const beforeReturnDownloads=(await state()).downloads.length;await page.locator('#record-start').click();
 await page.waitForFunction(start=>window.RacingDiagnostics.getState().race.time>start+.05,shot.start,{timeout:60000});
 await page.locator('#return-result').click();await page.waitForFunction(()=>!window.RacingDiagnostics.getState().recording,undefined,{timeout:20000,polling:100});
 await page.waitForFunction(n=>window.RacingDiagnostics.getState().downloads.length>=n+2,beforeReturnDownloads,{timeout:30000});
 const stoppedMap=await page.locator('#downloads .recording-map-download').nth(beforeReturnDownloads).evaluate(async a=>await (await fetch(a.href)).json());
 assert.ok(stoppedMap.frames.at(-1).raceTime<snapshot.replay.duration-1,'returning to results must not fabricate a race-time jump in the recording map');
 check('Returning to results closes recording and preserves its actual time coverage');
 await page.locator('#replay-time').evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));},snapshot.replay.duration);
 s=await state();for(const e of snapshot.race.entries){const actual=s.race.entries.find(r=>r.id===e.id);assert.ok(Math.abs(actual.finishTime-e.finishTime)<=1/120);}
 check('Browser replay seek reproduces all finish times within one 120Hz tick');
 // Actual recorded landscape and portrait clips. Each is played from a persisted deterministic race.
 const fixtureIndex=JSON.parse(readFileSync('artifacts/fixtures/index.json','utf8'));
 const pickFixture=fixtureIndex.find(x=>x.file==='neon-rush-3.json');
 const finished=liveFinished;assert.equal(finished.race.seed,pickFixture.seed);
 const selections=[['junction',h=>h.types.includes('shortcut_enter')&&h.types.includes('shortcut_exit')],['overtake',h=>h.types.includes('overtake')],['finish',h=>h.types.includes('close_finish')||h.types.includes('finish')]];
 for(const [kind,find] of selections){
  await page.evaluate(s=>window.__registered.snapshot.restore(s),finished);
  await control('quality','low');await control('camera','director');await control('audioPreset','race');await control('portraitPreview',true);
  if(kind==='junction'){const promise=page.waitForEvent('download');await page.locator('#timeline-export').click();await (await promise).saveAs('artifacts/sample-timeline.json');}
  let hs=(await state()).highlights;const chosen=hs.find(find);assert.ok(chosen,'required real highlight '+kind);
  await clickHighlight(chosen);
  const expectedMode=chosen.types.some(t=>t==='close_finish'||t==='finish')?'finish':chosen.types.some(t=>t.startsWith('shortcut')||t==='route-decision')?'junction':chosen.types.includes('jump')?'side':chosen.cars.length>1?'pair':'chase';assert.equal((await state()).shot.mode,expectedMode,'locking the pair must retain the highlight camera');
  await capture('shot-'+kind+'-start');
  await page.evaluate(()=>{window.__priorVideoPreview=document.querySelector('#downloads video');});
  const oldCount=(await state()).downloads.length;
  await page.locator('#record-start').click();
  await page.waitForFunction(()=>window.RacingDiagnostics.getState().recording,undefined,{timeout:10000});
  await page.waitForFunction(()=>!window.RacingDiagnostics.getState().recording,undefined,{timeout:240000,polling:250});
  assert.ok((await state()).race.time>=chosen.end-1/120-.001,'record the complete decision and outcome');
  await control('pause',true);await page.waitForFunction(n=>window.RacingDiagnostics.getState().downloads.length>=n+2,oldCount,{timeout:30000});
  assert.equal(await page.evaluate(()=>window.__priorVideoPreview===document.querySelector('#downloads video')),true,'another encoder finishing must retain the existing preview player');
  const items=[],completed=(await state()).downloads.slice(oldCount,oldCount+2);
  // Independent encoders may finish in either order; match each real output by its label.
  for(const [label,orientation] of [['master-1920x1080','landscape'],['portrait-1080x1920','portrait']]){
   assert.equal(completed.filter(item=>item.label===label).length,1,'one completed recording is required for '+label);
   const i=oldCount+completed.findIndex(item=>item.label===label);
   items.push(...await downloadRecording(i,`sample-${kind}-${orientation}`,{seed:finished.race.seed,start:chosen.start,end:chosen.end}));
  }
  await capture('shot-'+kind+'-end');
  await page.locator('#portrait-output').screenshot({path:'artifacts/shot-'+kind+'-portrait.png'});
  const actual=await state();assert.equal(actual.episode.results,1,'retaking a highlight must retain exactly one episode result');report.clips.push({kind,sourceSeed:finished.race.seed,shot:chosen,files:items,performance:actual.performance,decoded:true});check('Playable '+kind+' landscape + portrait recordings with shared audio',{files:items});
 }
 const allDownloads=(await state()).downloads;assert.equal(new Set(allDownloads.map(d=>d.file)).size,allDownloads.length,'every take must have a unique video filename and matching map');
 await control('portraitPreview',false);
 }
 if(runPresentation){
 const eightCars=JSON.parse(readFileSync('artifacts/fixtures/neon-rush-91.json','utf8'));report.eightCarPerformance=[];
 for(const quality of ['low','medium','high']){
  await page.evaluate(s=>window.__registered.snapshot.restore(s),eightCars);await control('quality',quality);await control('camera','director');
  await page.locator('#replay-time').evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));},15);
  const started=Date.now();await control('start');await page.waitForTimeout(8000);await control('pause',true);
  const measured=await state();
  // Save the failing sample too: the original gate lost precisely the quality
  // and dropped-time diagnostics needed to distinguish a stall from a pause.
  report.eightCarPerformance.push({quality,seed:91,trackId:measured.trackId,wallSeconds:(Date.now()-started)/1000,simulationStart:15,simulationEnd:measured.race.time,phase:measured.phase,paused:measured.paused,error:measured.error,visible:await page.evaluate(()=>!document.hidden),...measured.performance});
  writeFileSync('artifacts/eight-car-frame-performance.json',JSON.stringify({environment:report.environment,samples:report.eightCarPerformance},null,2));
  assert.equal(measured.race.count,8);assert.ok(measured.performance.frame.samples>0,'sustained eight-car run must render frames');
  const clock=measured.performance.clock;assert.ok(Math.abs(clock.simulationSeconds-clock.acceptedWallSeconds)<1/120+.001,'slow rendering must preserve accepted wall-clock time');
  assert.ok(Math.abs(measured.race.time-15-clock.simulationSeconds)<1/120+.001);assert.ok(clock.simulationSeconds>4,'eight wall seconds must not become a sub-second race');
  assert.equal(clock.droppedWallSeconds,0,'a visible renderer stall is not a suspended tab');
 }
 writeFileSync('artifacts/eight-car-frame-performance.json',JSON.stringify({environment:report.environment,note:'Eight real wall-clock seconds per quality on the renderer identified below. Missed60HzFrames is an estimate from frame intervals, not a browser presentation-counter reading. This is not a physical-device benchmark.',samples:report.eightCarPerformance},null,2));check('Sustained eight-car frame timing and frame-drop estimates at every quality');
 await checkPresentation(page);check('Presentation and eight-car audio probes');
 }
 assert.deepEqual(errors,[]);assert.deepEqual(report.failedRequests.filter(request=>request.failure?.errorText!=='net::ERR_ABORTED'),[]);check(runRecordings?'No browser runtime or media range errors; recordings support forward and backward seeking':'No presentation browser runtime or media range errors');
 writeFileSync('artifacts/producer-browser-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch(error){
 report.error=String(error.stack??error);report.consoleErrors=errors;
 // Preserve both orientations when one feed fails the shared capture barrier.
 // These diagnostics explain a failure; they never turn a failed gate into a pass.
 report.failedCaptureFeeds=[];
 for(const label of ['master-1920x1080','portrait-1080x1920']){
  const info=await page.evaluate(label=>window.RacingDiagnostics?.getCaptureFrameInfo(label),label).catch(()=>null);if(!info)continue;
  const {rawPng,referencePng,...detail}=info;
  for(const [kind,png] of [['raw',rawPng],['reference',referencePng]])if(png){const file=`failure-${label}-${kind}.png`;writeFileSync('artifacts/'+file,Buffer.from(png.split(',')[1],'base64'));detail[kind+'File']=file;}
  report.failedCaptureFeeds.push(detail);
 }
 writeFileSync('artifacts/producer-browser-report.json',JSON.stringify(report,null,2));await page.screenshot({path:'artifacts/failure.png',fullPage:true}).catch(()=>{});throw error;
}
finally{await browser.close();}
