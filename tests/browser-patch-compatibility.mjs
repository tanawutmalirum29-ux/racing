// Real app/SimVerse and native-media proof for the presentation-only patch.
// Serve the repository root, then run with Playwright Chromium, Python 3 and
// ffprobe installed. The retained archive starts at 70 s: no full race is run.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cpus,platform,release} from 'node:os';
import {GAME_VERSION} from '../game/version.mjs';
import {Track,DT} from '../game/physics.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {fitsHostedSnapshot} from '../game/hosted-snapshot.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=join(root,'artifacts/text-tunnel/compatibility');
const releaseManifest=JSON.parse(readFileSync(new URL('../simverse.game.json',import.meta.url),'utf8'));
const fixture=JSON.parse(readFileSync(new URL('./fixtures/patch-0.5.0-production107.json',import.meta.url),'utf8'));
const archivedReplay=RaceReplay.restore(new Track(fixture.replay.metadata.trackId),fixture.replay);
const expectedTimeline=archivedReplay.timeline(),start=archivedReplay.startTime,end=archivedReplay.duration;
const originalEpisode=fixture.snapshot.producer.episode;
const finishTicks=entries=>entries.map(e=>({racerId:e.racerId,tick:Math.round(e.finishTime/DT)})).sort((a,b)=>a.racerId-b.racerId);
const expectedFinish=finishTicks(fixture.snapshot.race.entries);
const report={status:'running',presentationVersion:GAME_VERSION,sourceGameVersion:fixture.replay.metadata.gameVersion,
 source:{head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),tree:execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim()},
 fixture:fixture.provenance,range:{start,end,startTick:Math.round(start/DT),endTick:Math.round(end/DT)},
 environment:{os:platform()+' '+release(),cpu:cpus()[0]?.model,logicalCPUs:cpus().length,node:process.version,renderer:'SwiftShader software WebGL 2; no physical-device performance claim'},
 checks:[],files:[],consoleErrors:[],failedRequests:[]};
mkdirSync(output,{recursive:true});
const writeJSON=(name,value)=>{writeFileSync(join(output,name),JSON.stringify(value,null,2));return name;};
const check=(name,detail={})=>{report.checks.push({name,pass:true,...detail});console.log('PASS',name);};
let browser,page;
try{
 assert.equal(GAME_VERSION,releaseManifest.version,'the published manifest and producer version must agree');assert.equal(fixture.replay.metadata.gameVersion,'0.5.0');
 assert.equal(start,70);assert.equal(Math.round(end/DT),9245);
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 report.environment.browser=browser.version();
 page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
 page.on('pageerror',error=>report.consoleErrors.push(String(error)));
 page.on('console',message=>{if(message.type()==='error')report.consoleErrors.push(message.text()+' '+JSON.stringify(message.location()));});
 page.on('requestfailed',request=>report.failedRequests.push({url:request.url(),failure:request.failure()}));
 await page.addInitScript(()=>{window.SimVerse={register(registration){window.__registered=registration;}};});
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL??'http://127.0.0.1:8000').href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu&&window.__registered,undefined,{timeout:90000,polling:250});
 const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
 const snapshot=()=>page.evaluate(()=>window.RacingDiagnostics.getSnapshot());
 const restore=saved=>page.evaluate(saved=>window.__registered.snapshot.restore(saved),saved);
 const control=(id,value)=>page.evaluate(({id,value})=>{
  const control=window.__registered.scene.controls.find(control=>control.id===id);
  if(!control?.apply)throw Error('Missing SimVerse control '+id);
  return control.apply(value);
 },{id,value});
 const screenshot=async name=>{
  const png=await page.locator('#game').evaluate(canvas=>canvas.toDataURL('image/png'));
  writeFileSync(join(output,name),Buffer.from(png.split(',')[1],'base64'));report.files.push(name);
 };
 const download=async selector=>{
  const pending=page.waitForEvent('download');await page.locator(selector).click();
  const item=await pending,name=basename(item.suggestedFilename());await item.saveAs(join(output,name));report.files.push(name);return name;
 };
 const importJSON=async (name,data)=>{
  await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
  await page.locator('#import-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  // The handler clears the input only after the asynchronous parse/restore has
  // completed, including its error message. Assertions below decide success.
  await page.waitForFunction(()=>document.querySelector('#import-file').files.length===0,undefined,{timeout:90000});
  assert.doesNotMatch(await page.locator('#producer-message').textContent(),/เปิดไฟล์ไม่ได้/);
 };
 const registration=await page.evaluate(()=>({schema:window.__registered.snapshot.schema,audioTracks:window.__registered.audioStream?.getAudioTracks().length,canvas:{width:window.__registered.canvas.width,height:window.__registered.canvas.height}}));
 assert.deepEqual(registration,{schema:'racing.phase01.v3',audioTracks:1,canvas:{width:1920,height:1080}});
 assert.equal((await state()).version,GAME_VERSION);
 await screenshot('initial-ready-master.png');
 check('Current app registers the actual master, audio and compact-save API with SimVerse',registration);

 // This is the untouched archived compact save, not a newly simulated pose.
 await restore(fixture.snapshot);
 const oldSaveState=await state(),oldSave=await snapshot();
 assert.equal(oldSaveState.phase,'finished');assert.equal(oldSaveState.paused,true);assert.equal(oldSaveState.episode.results,1);
 assert.deepEqual(finishTicks(oldSaveState.race.entries),expectedFinish);
 assert.deepEqual(oldSave.race,fixture.snapshot.race);
 assert.deepEqual(oldSave.producer.episode,originalEpisode);
 assert.equal(oldSave.gameVersion,GAME_VERSION);assert.equal(oldSave.producer.episode.gameVersion,'0.5.0');
 const upgradedHost=await page.evaluate(()=>window.__registered.snapshot.save());
 assert.ok(fitsHostedSnapshot(upgradedHost));assert.equal(upgradedHost.gameVersion,GAME_VERSION);
 for(let reopen=0;reopen<2;reopen++){
  await restore(upgradedHost);assert.deepEqual((await state()).episode,oldSaveState.episode);
  assert.deepEqual((await snapshot()).producer.episode,originalEpisode);
 }
 report.files.push(writeJSON('upgraded-compact-save.json',upgradedHost));
 await screenshot('old-compact-save-restored.png');
 check('Actual 0.5.0 compact save reopens in the current producer with exact finishes and one unchanged episode result',{oldBytes:Buffer.byteLength(JSON.stringify(fixture.snapshot)),newBytes:Buffer.byteLength(JSON.stringify(upgradedHost)),finishTicks:expectedFinish,standings:oldSaveState.episode.standings});

 // Import through the visible production file input; do not inject a private
 // replay object or call the simulation in place of the app import path.
 await importJSON('production107-0.5.0-replay.json',fixture.replay);
 const imported=await state(),importedSave=await snapshot();
 assert.equal(imported.replaying,true);assert.equal(imported.paused,true);assert.equal(imported.episode,null);
 assert.ok(Math.abs(imported.race.time-start)<DT/2);
 assert.deepEqual(importedSave.replay.metadata,fixture.replay.metadata);
 assert.deepEqual(importedSave.replay.events,fixture.replay.events);
 assert.equal(importedSave.replay.metadata.gameVersion,'0.5.0');
 await screenshot('old-replay-imported-at-70s.png');
 check('Production file input opens the archived 0.5.0 replay without changing its rules, events or provenance',{raceTime:imported.race.time,metadata:importedSave.replay.metadata,episode:imported.episode});

 // The archive wrapper split one real completed save into a compact scene and
 // bounded replay history. Reattach only that omitted history to its matching
 // scene so retaking the ending exercises an existing scored episode. Vehicle,
 // driver, race, settings and standings remain the original archived values.
 const savedWithHistory=structuredClone(fixture.snapshot);delete savedWithHistory.hostedSnapshot;
 savedWithHistory.replay=structuredClone(fixture.replay);
 await restore(savedWithHistory);
 assert.deepEqual((await snapshot()).producer.episode,originalEpisode);
 await page.locator('#replay-time').evaluate((element,value)=>{element.value=String(value);element.dispatchEvent(new Event('input',{bubbles:true}));},start);
 assert.equal((await state()).replaying,true);assert.deepEqual((await state()).episode,oldSaveState.episode);
 await control('recordPortrait',false); // One native 1920x1080 take is enough for this compatibility gate.
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
 await page.locator('#record-start').click();
 assert.equal((await state()).recording,true);
 await page.waitForFunction(end=>{
  const value=window.RacingDiagnostics.getState();
  return value.paused&&!value.recording&&value.race.time>=end-1/240&&value.downloads.length===1;
 },end,{timeout:150000,polling:250});
 const finished=await state(),finishedSave=await snapshot();
 assert.equal(finished.race.done,true);assert.equal(finished.replaying,true);
 assert.equal(Math.round(finished.race.time/DT),Math.round(end/DT));
 assert.deepEqual(finishTicks(finished.race.entries),expectedFinish);
 assert.deepEqual(finished.episode,oldSaveState.episode);assert.deepEqual(finishedSave.producer.episode,originalEpisode);
 assert.deepEqual(finishedSave.replay.metadata,fixture.replay.metadata);
 assert.deepEqual(finishedSave.replay.events,fixture.replay.events);
 await screenshot('old-replay-recorded-finish.png');
 const videoFile=await download('#downloads .video-download');
 const mapFile=await download('#downloads .recording-map-download');
 const timelineFile=await download('#timeline-export');
 await page.getByRole('tab',{name:'จัดรายการ'}).click();
 const episodeFile=await download('#episode-export');
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
 const mapping=JSON.parse(readFileSync(join(output,mapFile),'utf8'));
 const timeline=JSON.parse(readFileSync(join(output,timelineFile),'utf8'));
 const exportedEpisode=JSON.parse(readFileSync(join(output,episodeFile),'utf8'));
 assert.equal(mapping.file,videoFile);assert.equal(mapping.gameVersion,'0.5.0');assert.equal(mapping.presentationVersion,GAME_VERSION);
 assert.deepEqual(timeline,expectedTimeline);assert.deepEqual(timeline.metadata,fixture.replay.metadata);
 assert.deepEqual(exportedEpisode,originalEpisode);
 assert.equal(mapping.captureFlush?.confirmed,true);assert.equal(mapping.captureFlush.pixelProof?.matched,true);
 assert.ok(Math.abs(mapping.captureFlush.finalRaceTime-end)<=DT/2);
 assert.ok(Math.abs(mapping.frames[0].raceTime-start)<=DT/2);assert.ok(Math.abs(mapping.frames.at(-1).raceTime-end)<=DT/2);
 check('Recording the actual old replay preserves every finish tick and the previously scored episode',{videoFile,mapFile,timelineFile,episodeFile,sourceGameVersion:mapping.gameVersion,presentationVersion:mapping.presentationVersion,finishTicks:finishTicks(finished.race.entries),captureFlush:mapping.captureFlush});

 const video=page.locator('#downloads video');
 await video.evaluate(element=>element.play());await page.waitForTimeout(250);
 const playback=await video.evaluate(element=>{element.pause();return {width:element.videoWidth,height:element.videoHeight,duration:element.duration,readyState:element.readyState,error:element.error?.message??null};});
 assert.equal(playback.width,1920);assert.equal(playback.height,1080);assert.equal(playback.error,null);
 assert.ok(playback.readyState>=2);assert.ok(Number.isFinite(playback.duration)&&playback.duration>0);
 const lastFrame=await video.evaluate(async element=>{
  await new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);element.removeEventListener('seeked',done);element.removeEventListener('error',fail);};
   const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error(element.error?.message??'Recorded replay seek failed'));};
   const timer=setTimeout(()=>{cleanup();reject(Error('Recorded replay seek timed out'));},15000);
   element.addEventListener('seeked',done,{once:true});element.addEventListener('error',fail,{once:true});element.currentTime=element.duration*.99999;
  });
  await new Promise(requestAnimationFrame);
  const canvas=document.createElement('canvas');canvas.width=element.videoWidth;canvas.height=element.videoHeight;canvas.getContext('2d').drawImage(element,0,0);
  return {time:element.currentTime,readyState:element.readyState,png:canvas.toDataURL('image/png')};
 });
 assert.ok(lastFrame.readyState>=2);assert.ok(Math.abs(lastFrame.time-playback.duration)<.1);
 const decodedFrame='old-replay-decoded-last-frame.png';writeFileSync(join(output,decodedFrame),Buffer.from(lastFrame.png.split(',')[1],'base64'));report.files.push(decodedFrame);
 const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',join(output,videoFile)],{encoding:'utf8'}));
 assert.equal(probe.streams.filter(stream=>stream.codec_type==='video').length,1);
 assert.equal(probe.streams.filter(stream=>stream.codec_type==='audio').length,1);
 const measuredDuration=Number(probe.format.duration);assert.ok(Number.isFinite(measuredDuration)&&measuredDuration>0);
 report.files.push(writeJSON('old-replay-media-probe.json',probe));
 report.media={file:videoFile,mapFile,timelineFile,...playback,measuredDuration,decodedFrame,streams:probe.streams.map(({codec_type,codec_name,width,height,sample_rate,channels})=>({codec_type,codec_name,width,height,sample_rate,channels}))};
 check('The old replay produces a playable, seekable 1920x1080 file with one audio track',report.media);

 const strictProof=JSON.parse(execFileSync('python3',['-c',`import json,sys
sys.path.insert(0,'tools')
from recording_map import validate_recording_map,map_shot,IDENTITY_FIELDS
request=json.load(sys.stdin)
with open(request['mapFile'],encoding='utf-8') as source: data=json.load(source)
with open(request['timelineFile'],encoding='utf-8') as source: timeline=json.load(source)
valid=validate_recording_map(data,filename=request['videoFile'],media_duration=request['duration'],metadata=timeline['metadata'])
wrong={**data,'gameVersion':'0.5.1'}
try: validate_recording_map(wrong,metadata=timeline['metadata'])
except ValueError: pass
else: raise AssertionError('The strict media tool accepted relabelled simulation provenance')
shot=map_shot(valid,request['start'],request['end'],media_duration=request['duration'])
print(json.dumps({'identity':{field:data[field] for field in IDENTITY_FIELDS},'presentationVersion':data['presentationVersion'],'strictMismatchRejected':True,'frames':len(valid['frames']),'shot':shot}))
`],{cwd:root,encoding:'utf8',input:JSON.stringify({mapFile:join(output,mapFile),timelineFile:join(output,timelineFile),videoFile,duration:measuredDuration,start,end})}));
 report.files.push(writeJSON('strict-recording-identity.json',strictProof));
 check('Unchanged Python media validation accepts exact old timeline identity and rejects a relabelled source',strictProof);

 await page.locator('#return-result').click();
 assert.equal((await state()).replaying,false);assert.deepEqual((await state()).episode,oldSaveState.episode);
 await importJSON('recorded-old-episode.json',exportedEpisode);
 assert.deepEqual((await state()).episode,oldSaveState.episode);assert.deepEqual((await snapshot()).producer.episode,originalEpisode);
 const afterRetake=await page.evaluate(()=>window.__registered.snapshot.save());
 await restore(afterRetake);await restore(afterRetake);
 assert.deepEqual((await state()).episode,oldSaveState.episode);assert.deepEqual((await snapshot()).producer.episode,originalEpisode);
 check('Returning, importing exported results and reopening through SimVerse never add a second score',{results:(await state()).episode.results,episodeGameVersion:(await snapshot()).producer.episode.gameVersion});
 assert.deepEqual(report.consoleErrors,[]);
 assert.deepEqual(report.failedRequests.filter(request=>request.failure?.errorText!=='net::ERR_ABORTED'),[]);
 check('No browser runtime or unexpected request errors');
 report.status='passed';
}catch(error){
 report.status='failed';report.error=String(error.stack??error);
 if(page){
  report.failureState=await page.evaluate(()=>window.RacingDiagnostics?.getState()).catch(()=>null);
  report.producerMessage=await page.locator('#producer-message').textContent().catch(()=>null);
  await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});
 }
 throw error;
}finally{
 writeJSON('browser-patch-compatibility-report.json',report);
 if(browser)await browser.close();
}
