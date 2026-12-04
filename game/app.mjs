import {Track,DT,clamp} from './physics.mjs';
import {readVehicle,saveVehicle,readDriver,saveDriver} from './snapshot.mjs';
import {Renderer} from './renderer.mjs';
import {RaceAudio} from './audio.mjs';
import {AUDIO_PRESETS} from './audio-model.mjs';
import {Race,RACERS,AI_POLICY_VERSION,racerSkill} from './race.mjs';
import {RACE_ONE_ID,SCENARIOS,getScenario,scenarioBeat} from './scenarios.mjs';
import {TRACKS,validateTrackReference} from './tracks.mjs';
import {RaceReplay,raceRules} from './replay.mjs';
import {StoryDirector,openingShot,OPENING_HOLD_SECONDS} from './story-director.mjs';
import {GAME_VERSION,compatibleGameVersion,compatibleScenarioVersion,recordingVersions} from './version.mjs';
import {createEpisode,nextEpisodeRace,episodeRace,recordEpisodeResult,episodeStandings,saveEpisode,restoreEpisode,compareShortcut} from './production.mjs';
import {drawBroadcast,drawPortrait,timeText} from './broadcast.mjs';
import {bindSceneSubjects} from './scene-subjects.mjs';
import {LAUNCH,INTRO_END,TIMING_START} from './launch.mjs';
import {advanceOpeningTime,MAX_OPENING_FRAME_SECONDS} from './opening-programme.mjs';
import {framePhysicsBudget,MAX_FRAME_WALL_SECONDS} from './simulation-clock.mjs';
import {CanvasCaptureFeed,createCaptureStartup,flushCaptureFeeds,encoderDrainBudget,pauseAndDrainRecorders} from './capture.mjs';
import {finishRunoutView,FINISH_RUNOUT_VERSION,FINISH_HOLD_SECONDS} from './finish-runout.mjs';

import {normalizeWebmTail} from './webm-tail.mjs';
import {compactHostedSnapshot} from './hosted-snapshot.mjs';

let captureFinalization=Promise.resolve();
const OUTPUT_WIDTH=1920,OUTPUT_HEIGHT=1080;
const $=id=>document.getElementById(id);
const canvas=$('game'),surface=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
const portrait=$('portrait-output'),portraitContext=portrait.getContext('2d',{alpha:false});
const qualities={low:60,medium:80,high:120};
const settings={autoDrive:true,scenarioId:RACE_ONE_ID,scenarioVersion:getScenario(RACE_ONE_ID).version,trackId:'neon-rush',seed:0,raceNumber:1,format:'scenario',quality:'medium',camera:'director',hud:true,inputHud:false,effects:true,technique:'auto',intensity:1,drift:true,boost:true,timeScale:1,laps:1,racers:8,volume:.8,musicVolume:0,engineVolume:1,fieldVolume:.8,audioPreset:'race',portraitPreview:false,recordPortrait:true,focus:-1,focusPair:-1};
let roster=RACERS.map((_,id)=>id),track=new Track(settings.trackId),race=new Race(track),car=race.car,driver=race.driver;
let renderer=null,phase='ready',paused=true,prepared=false,introTime=0,accumulator=0,last=0,error='',registered=false,pageVisible=!document.hidden;
let episode=null,activeRace=null,replay=null,replaying=false,replaySelection=null,liveState=null,rerunGrid=null,shot={ids:[0],mode:'chase',reason:'เตรียมออกตัว'};
let physicsRules=raceRules(settings),finishedTime=0,recorders=[],downloads=[],clipEnd=null,shortcutResult=null,captureStopAt=null,recordingSession=null,captureSequence=0,captureFlushCount=0,capturePreparing=false;
let latestCaptureFeeds=new Map(),presentedRace=race,finishHoldElapsed=null,captureStartupSession=null,captureStartupPaintAt=0;
const director=new StoryDirector(),audio=new RaceAudio($('live-audio'),$('unlock-audio'),settings);
const performanceSamples=[],renderSamples=[];let fps=0,lastUI=0,renderCost=0,storageNotice='',portraitLayout='follow';
let clockMetrics={wallSeconds:0,acceptedWallSeconds:0,droppedWallSeconds:0,simulationSeconds:0};
function resetPerformance(){performanceSamples.length=0;renderSamples.length=0;clockMetrics={wallSeconds:0,acceptedWallSeconds:0,droppedWallSeconds:0,simulationSeconds:0};}
const running=()=>phase==='running'||phase==='intro';
const captureActive=()=>recorders.length>0||captureFlushCount>0;
const finishHolding=()=>finishHoldElapsed!==null&&finishHoldElapsed<FINISH_HOLD_SECONDS;
const finishPresentationSeconds=()=>finishHoldElapsed??(phase==='finished'&&race.done?FINISH_HOLD_SECONDS:0);
const setMessage=message=>{$('producer-message').textContent=message;};
const safely=fn=>{try{return fn();}catch(e){setMessage('ทำรายการไม่สำเร็จ: '+e.message);console.error(e);return null;}};
function useRace(next){race=next;car=next.car;driver=next.driver;presentedRace=next;finishHoldElapsed=null;}
function resetAudio(){audio.resetRace?.(race.entries,phase==='intro'?countdownDigit(introTime):null);}
function restoreDirectorLock(){
 const ids=settings.focus>=0?[settings.focus,...(settings.focusPair>=0?[settings.focusPair]:[])]:[];
 const present=[...new Set(ids)].filter(id=>race.entries.some(e=>e.id===id));
 const selected=replaying?replaySelection?.cars?.slice(0,2):null;
 const highlight=selected&&selected.length===present.length&&selected.every(id=>present.includes(id));
 const types=highlight&&Array.isArray(replaySelection.types)?replaySelection.types:[];
 const mode=types.some(t=>t==='close_finish'||t==='finish')?'finish':types.some(t=>t.startsWith('shortcut')||t==='route-decision')?'junction':types.includes('jump')?'side':present.length>1?'pair':'chase';
 if(present.length)director.lock(present,highlight?{mode,reason:replaySelection.title}:{});else director.unlock();
}
function switchTrack(id){if(track.trackId===id)return;const next=new Track(id);track=next;renderer?.setTrack(next);settings.trackId=id;}
function resize(){canvas.width=OUTPUT_WIDTH;canvas.height=OUTPUT_HEIGHT;const q=qualities[settings.quality];renderer?.resize(16*q,9*q);renderer?.setQuality(settings.quality);}
function countdownDigit(time){return time>=INTRO_END-3&&time<INTRO_END?Math.ceil(INTRO_END-time):time>=INTRO_END?0:null;}
function ready({keepEpisode=true}={}){
 if(captureActive())stopRecording();
 if(!keepEpisode){episode=null;activeRace=null;rerunGrid=null;}
 if(settings.scenarioId){const scenario=getScenario(settings.scenarioId,settings.scenarioVersion);Object.assign(settings,scenario.rules,{scenarioVersion:scenario.version,trackId:scenario.trackId,seed:0,format:'scenario'});roster=[...scenario.roster];}
 switchTrack(settings.trackId);physicsRules=raceRules(settings);
 const fixedGrid=activeRace?.grid??rerunGrid;
 const config={roster:settings.format==='duel'?roster.slice(0,2):roster,...(fixedGrid?{grid:fixedGrid}:{}),...(settings.scenarioId?{scenarioId:settings.scenarioId,scenarioVersion:settings.scenarioVersion}:{})};
 settings.racers=config.roster.length;useRace(new Race(track).reset(settings.racers,settings.seed,settings.intensity,config));
 phase='ready';paused=true;prepared=false;introTime=0;accumulator=0;finishedTime=0;
 replay=null;replaying=false;replaySelection=null;liveState=null;clipEnd=null;highlightLimit=30;director.reset();restoreDirectorLock();shot=openingShot(race,settings.focus>=0?[settings.focus,settings.focusPair]:[]);renderer?.reset();resetAudio();resetPerformance();
 syncUI();render(0);
}
function makeEpisode(){
 if(settings.format==='duel'&&roster.length!==2)throw Error('ดวลสองสไตล์ต้องเลือกนักแข่งสองคัน');
 episode=createEpisode({format:settings.format,scenarioId:settings.scenarioId??undefined,scenarioVersion:settings.scenarioVersion??undefined,seed:settings.seed,number:settings.raceNumber,trackId:settings.trackId,roster,rules:settings,gameVersion:GAME_VERSION});activeRace=nextEpisodeRace(episode);loadHeat(activeRace);persistEpisode();setMessage(race.scenario?race.scenario.title+' พร้อมแล้ว · เริ่มถ่ายการแข่งขันได้เลย':'เปิดรายการเดิมแล้ว · พร้อมถ่ายต่อ');
}
function loadHeat(spec){
 if(!spec)return;activeRace=spec;rerunGrid=null;Object.assign(settings,spec.rules,{scenarioId:spec.scenarioId??null,scenarioVersion:spec.scenarioVersion??null,seed:spec.seed,trackId:spec.trackId,format:episode?.format??settings.format});roster=[...spec.roster];ready();
}
function nextHeat(){
 if(!episode)return makeEpisode();const next=nextEpisodeRace(episode);if(!next){setMessage('รายการนี้ครบทุกเที่ยวแล้ว · ดูสรุปด้านล่างหรือสร้างรายการใหม่');return;}
 loadHeat(next);if(episode.format==='championship'&&next.heat===3)setMessage('สนามสุดท้าย · ตรวจตารางคะแนนก่อนกดเริ่มการแข่งขัน');else setMessage(`พร้อมเที่ยวที่ ${next.heat} / ${next.totalHeats}`);
}
function launch(){
 if(error||captureStartupSession)return;audio.unlock();
 if(replaying){if(phase==='finished'||race.done||clipEnd!==null&&race.time>=clipEnd-DT/2)seekReplay(replaySelection?.start??0,{end:replaySelection?.end??replay.duration});physicsRules=raceRules(replay.metadata.rules);paused=false;prepared=false;accumulator=0;last=performance.now();syncUI();return;}
 if(phase==='finished')ready();
 if(phase==='ready'&&!episode&&!rerunGrid)makeEpisode();
 if(phase==='ready'||prepared){phase='intro';introTime=0;prepared=false;accumulator=0;}
 paused=false;last=performance.now();syncUI();
}
function prepareRestart(){
 if(replaying&&replay){seekReplay(replaySelection?.start??0,{end:replaySelection?.end??replay.duration});prepared=true;render(0);return;}
 ready();prepared=true;render(0);
}
function settleActiveTime(){const now=performance.now();if(!paused&&pageVisible&&!error&&last)advanceSimulation(Math.max(0,(now-last)/1000));last=now;}
function setPause(value){if(captureStartupSession&&!value)return;if(!value&&phase==='ready')return launch();if(value)settleActiveTime();paused=phase==='finished'||!!value;if(!paused)last=performance.now();syncUI();if(value)render(0);}
function configure(key,value){
 const physicsKeys=['trackId','seed','raceNumber','format','intensity','drift','boost','technique','laps','racers'];
 if(key==='scenarioId'){if(!running()&&!captureActive())selectScenario(value);return;}
 if(settings.scenarioId&&physicsKeys.includes(key)&&key!=='raceNumber')return;
 if(physicsKeys.includes(key)&&running())return;
 if(captureActive()&&['quality','trackId','seed','format','raceNumber','racers'].includes(key))return;
 if(key==='quality'&&!Object.hasOwn(qualities,value))return;
 if(key==='camera'&&!['director','chase','hood','side','orbit','crane','trackside','pair','finish'].includes(value))return;
 if(key==='trackId'&&!TRACKS.some(t=>t.id===value))return;
 if(key==='seed'){value=Number(value);if(!Number.isInteger(value)||value<0||value>4294967295){setMessage('seed ต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 4294967295');syncUI();return;}}
 if(key==='raceNumber')value=clamp(Math.round(Number(value)||1),1,999999);
 if(key==='intensity')value=clamp(Number(value),.35,1);
 if(key==='timeScale')value=clamp(Number(value),.25,2);
 if(key==='laps')value=clamp(Math.round(Number(value)||1),1,5);
 if(['volume','musicVolume','engineVolume','fieldVolume'].includes(key))value=clamp(Number(value)||0,0,1);
 if(key==='format'&&!['race','duel','shortcut','championship'].includes(value))return;
 if(key==='technique'&&!['auto','ww','cww','wcw'].includes(value))return;
 if(key==='racers'){value=clamp(Math.round(Number(value)||1),1,8);roster=roster.slice(0,value);for(let i=0;roster.length<value&&i<8;i++)if(!roster.includes(i))roster.push(i);}
 if(key==='format'&&value==='duel'){roster=[3,4];settings.racers=2;}
 if(key==='focus'||key==='focusPair')value=Number(value);
 if(typeof settings[key]==='boolean')value=!!value;
 settings[key]=value;
 if(key==='audioPreset'){const preset=AUDIO_PRESETS[value];if(preset)Object.assign(settings,preset);}
 if(key==='focus'||key==='focusPair'){
  if(settings.focus>=0)director.lock([settings.focus,...(settings.focusPair>=0&&settings.focusPair!==settings.focus?[settings.focusPair]:[])]);else director.unlock();if(renderer)renderer.history=null;
 }
 if(physicsKeys.includes(key)){episode=null;activeRace=null;ready({keepEpisode:false});}
 else if(key==='quality')resize();
 else if(key==='camera'){if(renderer)renderer.history=null;}
 if(['volume','musicVolume','engineVolume','fieldVolume','audioPreset'].includes(key))audio.setLevels(settings);
 syncUI();if(paused)render(0);
}
function selectScenario(id=RACE_ONE_ID){
 if(running()||captureActive())return;
 const scenario=getScenario(id);Object.assign(settings,scenario.rules,{scenarioId:scenario.id,scenarioVersion:scenario.version,trackId:scenario.trackId,format:'scenario',seed:0,racers:scenario.roster.length,timeScale:1,camera:'director',focus:-1,focusPair:-1});
 roster=[...scenario.roster];ready({keepEpisode:false});setMessage(scenario.title+' พร้อมแล้ว · ชมสนามและรถก่อนออกตัว 10 วินาที');
}
function toggleRacer(id){
 if(settings.scenarioId||running()||captureActive())return;
 if(roster.includes(id)){if(roster.length===1)return;roster=roster.filter(x=>x!==id);}else {if(settings.format==='duel'&&roster.length>=2)roster=roster.slice(1);roster.push(id);}
 settings.racers=roster.length;ready({keepEpisode:false});
}
function persistEpisode(){if(!episode)return;try{localStorage.setItem('nitro-fury.episode.v1',JSON.stringify(saveEpisode(episode)));}catch{storageNotice='บันทึกในเบราว์เซอร์ไม่ได้ กรุณาส่งออกไฟล์รายการ';}}
function openEpisode(saved){episode=restoreEpisode(saved);settings.format=episode.format;settings.raceNumber=Number(episode.number)||1;roster=[...episode.roster];const next=nextEpisodeRace(episode);loadHeat(next??episodeRace(episode,Math.max(0,episode.results.length-1)));return next;}
function resumeEpisode(){const saved=localStorage.getItem('nitro-fury.episode.v1');if(!saved){setMessage('ยังไม่มีรายการที่บันทึกไว้ในเบราว์เซอร์นี้');return;}const next=openEpisode(JSON.parse(saved));setMessage(next?'โหลดรายการแล้ว · คะแนนเดิมยังอยู่':'รายการนี้แข่งครบแล้ว · แสดงผลเดิมและเตรียมถ่ายเที่ยวสุดท้ายซ้ำโดยไม่เพิ่มคะแนน');}
function commitRace(){
 if(replaying||!episode||!activeRace)return;
 const added=recordEpisodeResult(episode,race,{key:activeRace.key,metadata:replay?.metadata,events:replay?.events??[]});
 if(added){persistEpisode();setMessage(`จบเที่ยวที่ ${activeRace.heat} / ${activeRace.totalHeats} · บันทึกผลแล้ว${storageNotice?' · '+storageNotice:''}`);}
 else setMessage('ถ่ายเรซเดิมเสร็จแล้ว · ใช้ผลรายการเดิม');
}
function beginRace(){race.start(true);phase='running';accumulator=0;replay=new RaceReplay(track,{gameVersion:activeRace?.gameVersion??GAME_VERSION,rules:physicsRules,raceNumber:activeRace?.raceNumber??settings.raceNumber}).begin(race);resetAudio();syncUI();}
function seekReplay(seconds,{end=null}={}){
 if(!replay)return;if(captureActive())stopRecording();const next=replay.seek(seconds);
 if(!replaying)liveState={race,phase,paused,finishedTime};
 useRace(next);physicsRules=raceRules(replay.metadata.rules);replaying=true;phase='running';paused=true;prepared=false;introTime=0;accumulator=0;clipEnd=end;director.reset();
 restoreDirectorLock();resetPerformance();
 renderer?.reset();resetAudio();syncUI();render(0);
}
function playHighlight(id){if(!replay)return;const selected=replay.highlights().find(s=>s.id===id);if(!selected)return;replaySelection=selected;settings.focus=selected.cars[0]??-1;settings.focusPair=selected.cars[1]??-1;seekReplay(selected.start,{end:selected.end});setMessage(`ดูช็อต: ${selected.title} · เริ่มก่อนเหตุการณ์ 3 วินาที`);}
function returnToResult(){if(!liveState)return;if(captureActive())stopRecording();useRace(liveState.race);phase=liveState.phase;paused=true;finishedTime=liveState.finishedTime;replaying=false;replaySelection=null;liveState=null;clipEnd=null;director.reset();restoreDirectorLock();resetAudio();renderer?.reset();syncUI();render(0);}
function downloadJSON(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);}
const raceFileKey=()=>race.scenarioId??'archive-'+race.seed;
function exportTimeline(){if(replay)downloadJSON(replay.timeline(),`nitro-fury-${raceFileKey()}-timeline.json`);else setMessage('เริ่มเรซก่อนเพื่อสร้างรายการเหตุการณ์');}
function exportReplay(){if(replay)downloadJSON(replay.save(),`nitro-fury-${raceFileKey()}-replay.json`);}
function exportEpisode(){if(episode)downloadJSON(saveEpisode(episode),`nitro-fury-episode-${episode.number}.json`);}
function exportSave(){downloadJSON(snapshot(),`nitro-fury-${raceFileKey()}-save.json`);}
async function importFile(file){
 if(!file)return;if(file.size>32*1024*1024)throw Error('ไฟล์ใหญ่เกิน 32 MB');const data=JSON.parse(await file.text());
 if(captureActive())stopRecording();
 if(data.schema==='nitro-fury.replay.v1'){
  validateTrackReference(data.metadata);const nextTrack=new Track(data.metadata.trackId),nextReplay=RaceReplay.restore(nextTrack,data);switchTrack(data.metadata.trackId);replay=nextReplay;track=nextTrack;renderer?.setTrack(track);Object.assign(settings,data.metadata.rules,{scenarioId:data.metadata.scenarioId??null,scenarioVersion:data.metadata.scenarioVersion??null,trackId:data.metadata.trackId,seed:data.metadata.seed,format:data.metadata.scenarioId?'scenario':'race',focus:-1,focusPair:-1});episode=null;activeRace=null;rerunGrid=[...data.metadata.racers].sort((a,b)=>a.grid-b.grid).map(e=>e.id);roster=data.metadata.racers.map(e=>e.racerId);settings.racers=roster.length;useRace(replay.seek(replay.duration));liveState={race,phase:race.done?'finished':'running',paused:true,finishedTime:race.time};replaying=true;replaySelection=null;phase='running';paused=true;seekReplay(0);setMessage('เปิดรีเพลย์แล้ว · ผลรายการจะไม่ถูกนับเพิ่ม');
 }else if(data.schema==='nitro-fury.episode.v1'){
  const next=openEpisode(data);persistEpisode();syncUI();setMessage(next?'เปิดรายการและตารางคะแนนแล้ว':'เปิดผลรายการเดิม · พร้อมถ่ายเที่ยวสุดท้ายซ้ำโดยไม่เพิ่มคะแนน');
 }else {restore(data);setMessage('เปิดเซฟแล้ว · เริ่มต่อได้โดยกดแข่งต่อ');}
}
async function runShortcut(){
 if(running())return;const branch=$('shortcut').value;if(!branch){setMessage('สนามนี้ไม่มีทางลัด');return;}
 setMessage('กำลังทดสอบทางหลักกับทางลัดจากสถานะรถเดียวกัน ทั้งทางโล่งและมีรถขวาง…');$('compare-shortcut').disabled=true;
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 try{shortcutResult=compareShortcut(track,branch,{seed:settings.seed,racerId:roster[0],rules:settings,congestion:true});renderShortcut();setMessage('ทดสอบเสร็จแล้ว · ใช้ตัวเลขเวลารวมและความเร็วตอนออกประกอบบทพากย์');}catch(e){setMessage(e.message);}finally{$('compare-shortcut').disabled=false;}
}
function appendRecordingFrame(session=recordingSession){
 if(!session)return;
 const mediaTime=Math.max(0,(performance.now()-session.startedAt)/1000),previous=session.frames.at(-1);
 if(previous&&mediaTime<=previous.mediaTime)return;
 session.frames.push({mediaTime,raceTime:race.time,phase});
}
function recorderFor(target,label,session){
 // Favor the lower-overhead live encoder while two Full HD outputs share
 // the renderer. Preserve quality bitrates, runtime support checks and the
 // existing decoded-frame/audio acceptance checks for every chosen format.
 const types=['video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/mp4'];const mimeType=types.find(type=>MediaRecorder.isTypeSupported(type));if(!mimeType)throw Error('เบราว์เซอร์นี้ไม่มีรูปแบบวิดีโอที่รองรับ');
 const feed=new CanvasCaptureFeed(target),stream=feed.stream;for(const t of audio.capture?.stream.getAudioTracks()??[])stream.addTrack(t.clone());
 const captureKey=session.scenarioId??session.seed;
 let recorder;try{recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:label.startsWith('master')?14000000:10000000,audioBitsPerSecond:192000});}catch(error){feed.close();throw error;}
 const chunks=[];recorder.captureFeed=feed;recorder.captureSource=target;recorder.captureLabel=label;latestCaptureFeeds.set(label,feed);
 recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 let completeCapture;
 recorder.captureDone=new Promise(resolve=>{completeCapture=resolve;});
 recorder.onstop=()=>{
  const original=new Blob(chunks,{type:mimeType});feed.close();
  // Process one orientation at a time to avoid decoding two long audio files
  // concurrently on mobile. The source remains available if a suffix is removed.
  captureFinalization=captureFinalization.then(async()=>{
   const {startedAt,captureFlush,...timing}=session,confirmation=captureFlush?.[label]??{confirmed:false,error:'Capture did not complete its final-frame check'};
   const result=confirmation.confirmed?await normalizeWebmTail(original,{mutedAt:confirmation.requestedAtMediaTime,minimumMediaTime:timing.frames.at(-1).mediaTime,originalMediaDuration:timing.mediaDuration}):{blob:original,receipt:{status:'refused',reason:'final captured frame was not confirmed'}};
   const {blob,receipt}=result,trimmed=receipt.status==='trimmed',url=URL.createObjectURL(blob),file='nitro-fury-'+captureKey+'-'+session.captureId+'-'+label+(mimeType.includes('mp4')?'.mp4':'.webm');
   const map={...timing,file,captureFlush:confirmation,tailNormalization:receipt,...(trimmed?{nativeMediaDuration:timing.mediaDuration,mediaDuration:receipt.outputDuration}:{})},mapFile=file.replace(/\.[^.]+$/,'-recording-map.json'),mapUrl=URL.createObjectURL(new Blob([JSON.stringify(map,null,2)],{type:'application/json'}));
   const nativeUrl=trimmed?URL.createObjectURL(original):null,nativeFile=trimmed?file.replace(/\.[^.]+$/,'-native.webm'):null;
   downloads.push({url,file,bytes:blob.size,label,mimeType,mapUrl,mapFile,nativeUrl,nativeFile,mappedFrames:map.frames.length,mediaDuration:map.mediaDuration,captureFlush:map.captureFlush,tailNormalization:receipt});renderDownloads();
  }).catch(error=>setMessage('จัดไฟล์บันทึกไม่สำเร็จ: '+error.message)).finally(completeCapture);
 };
 recorder.onerror=e=>setMessage('บันทึกไม่สำเร็จ: '+(e.error?.message??'MediaRecorder error'));
 // These are finalized local files, not a live stream. Omitting timeslice lets
 // Chromium write Duration, SeekHead and Cues instead of an unseekable WebM.
 // Native file-mode behavior and capture references are documented in CAPTURE-NOTES.md.
 recorder.captureStartup=createCaptureStartup(recorder,feed);
 try{recorder.start();feed.paint(target);}catch(error){recorder.captureStartup.cancel(error);feed.close();throw error;}return recorder;
}
function startRecording(){
 if(captureActive())return;if(!globalThis.MediaRecorder||!canvas.captureStream){setMessage('การบันทึกในเบราว์เซอร์นี้ไม่พร้อม · ใช้การบันทึกผ่าน SimVerse หรือเครื่องมือแปลงมาสเตอร์');return;}
 if(!audio.capture?.stream.getAudioTracks().length){setMessage('ไม่มีแทร็กเสียงสำหรับบันทึก กรุณาเปิดเสียงก่อน');return;}
 audio.unlock();settings.timeScale=1;
 if(!replaying){prepareRestart();if(!episode&&!rerunGrid){makeEpisode();prepared=true;}}else{seekReplay(replaySelection?.start??0,{end:replaySelection?.end??replay.duration});}
 capturePreparing=true;try{render(0);}finally{capturePreparing=false;}
 latestCaptureFeeds=new Map();
 recordingSession={schema:'nitro-fury.recording-map.v1',captureId:`t${Math.round(race.time/DT)}-${Date.now().toString(36)}-${++captureSequence}`,...recordingVersions(replaying?replay.metadata.gameVersion:GAME_VERSION),aiPolicyVersion:AI_POLICY_VERSION,finishRunoutVersion:FINISH_RUNOUT_VERSION,trackId:track.trackId,trackVersion:track.version,seed:race.seed,...(race.scenarioId?{scenarioId:race.scenarioId,scenarioVersion:race.scenarioVersion,title:race.scenario.title}:{}),startedAt:performance.now(),mediaDuration:0,frames:[{mediaTime:0,raceTime:race.time,phase}]};
 const session=recordingSession;captureStartupSession=session;captureStartupPaintAt=performance.now();
 session.captureStartup={ready:false,initialRaceTime:race.time,initialPhase:phase};
 try{
  recorders.push(recorderFor(canvas,'master-1920x1080',session));if(settings.recordPortrait)recorders.push(recorderFor(portrait,'portrait-1080x1920',session));
  const pending=[...recorders];setMessage('กำลังเตรียมการบันทึก…');
  Promise.all(pending.map(recorder=>recorder.captureStartup.ready)).then(receipts=>{
   // Stop, import, seek or restart can replace this session while its native
   // encoders are starting. A late callback must never relaunch that scene.
   if(captureStartupSession!==session||recordingSession!==session)return;
   if(pending.some(recorder=>recorder.state!=='recording'||recorder.captureFeed.closed||recorder.captureFeed.acks.error||recorder.captureFeed.track.readyState!=='live'))throw Error('ตัวบันทึกหยุดระหว่างเตรียมการบันทึก');
   const launchAt=performance.now();
   session.captureStartup={...session.captureStartup,ready:true,launchAtMediaTime:(launchAt-session.startedAt)/1000,feeds:receipts.map((receipt,index)=>({label:pending[index].captureLabel,startedAtMediaTime:(receipt.startedAt-session.startedAt)/1000,firstFrameAtMediaTime:(receipt.firstFrameAt-session.startedAt)/1000}))};
   // Preparation pictures are part of the actual file. Keep startedAt and
   // its paused prefix in the map rather than silently shifting media time.
   appendRecordingFrame();captureStartupSession=null;launch();setMessage('กำลังบันทึกภาพพร้อมเสียง · กรอบไกด์ไม่อยู่ในไฟล์');syncUI();
  }).catch(e=>{if(recordingSession!==session)return;stopRecording();setMessage('เริ่มบันทึกไม่ได้: '+e.message);});
 }catch(e){stopRecording();setMessage('เริ่มบันทึกไม่ได้: '+e.message);}
 syncUI();
}
function finishRecordingAfterFrame(){if(recorders.length)captureStopAt=true;}
function stopRecording(){
 captureStartupSession=null;
 if(!recorders.length){recordingSession=null;captureStopAt=null;return;}
 captureStopAt=null;appendRecordingFrame();
 const pending=recorders,session=recordingSession,frozen={raceTime:race.time,phase},requestedAtMediaTime=(performance.now()-session.startedAt)/1000,recentFrameIntervals=performanceSamples.slice(-120);
 recorders=[];recordingSession=null;captureFlushCount++;
 for(const recorder of pending)recorder.captureStartup?.cancel(Error('Recording stopped before launch'));
 // A seek or a new result screen may follow immediately. Each private feed keeps
 // the final rendered pixels; silence its audio tail while those pixels flush.
 for(const recorder of pending)for(const track of recorder.captureFeed.stream.getAudioTracks())track.enabled=false;
 syncUI();setMessage('กำลังส่งภาพสุดท้ายและรอตัวเข้ารหัสปิดไฟล์…');
 (async()=>{
  let acknowledgements=[],drain=null,flushError=null;
  try{
   acknowledgements=await flushCaptureFeeds(pending.map(recorder=>recorder.captureFeed),{holdMs:encoderDrainBudget(recentFrameIntervals).encoderDrainMs,paceMs:100});
   drain=await pauseAndDrainRecorders(pending,{frameIntervalsMs:recentFrameIntervals});
  }catch(error){flushError=String(error.message??error);}
  const stoppedAt=performance.now();session.mediaDuration=((drain?.pausedAt??stoppedAt)-session.startedAt)/1000;session.captureFlush={};
  const finalFrameMediaTime=acknowledgements.length?Math.max(...acknowledgements.map(frame=>(frame.at-session.startedAt)/1000)):null;
  if(finalFrameMediaTime!==null&&finalFrameMediaTime>session.frames.at(-1).mediaTime)session.frames.push({mediaTime:finalFrameMediaTime,...frozen});
  for(const [index,recorder] of pending.entries()){
   const acknowledgement=acknowledgements[index];
   session.captureFlush[recorder.captureLabel]={confirmed:!flushError,confirmationScope:'captured-track',encodedFileVerified:false,method:recorder.captureFeed.method,rounds:acknowledgement?.rawFramesConfirmed??0,requestedAtMediaTime,finalRaceTime:frozen.raceTime,finalFrameMediaTime:acknowledgement?(acknowledgement.at-session.startedAt)/1000:null,pixelProof:acknowledgement?.pixelProof??recorder.captureFeed.lastPixelProof??null,lastMatchedPixelProof:recorder.captureFeed.acks.last?.pixelProof??null,holdMs:acknowledgement?.holdMs??0,heldMs:acknowledgement?.heldMs??0,pacedFrames:acknowledgement?.pacedFrames??0,proofRequests:acknowledgement?.proofRequests??0,lastRequestedMediaTime:acknowledgement?(acknowledgement.lastRequestedAt-session.startedAt)/1000:null,pausedAtMediaTime:drain?(drain.pausedAt-session.startedAt)/1000:null,encoderDrainMs:drain?.encoderDrainMs??0,recentFrameP95Ms:drain?.recentFrameP95Ms??null,encoderDrainWallSeconds:drain?(drain.drainedAt-drain.pausedAt)/1000:0,...(flushError?{error:flushError}:{})};
  }
  for(const recorder of pending)if(recorder.state!=='inactive')recorder.stop();
  await Promise.all(pending.map(recorder=>recorder.captureDone));
  captureFlushCount--;syncUI();if(flushError)setMessage('ไฟล์บันทึกแล้ว แต่ส่งภาพสุดท้ายเข้าตัวบันทึกไม่สำเร็จ: '+flushError);
 })().catch(error=>{captureFlushCount=Math.max(0,captureFlushCount-1);for(const recorder of pending)if(recorder.state!=='inactive')recorder.stop();syncUI();setMessage('ปิดการบันทึกไม่สำเร็จ: '+error.message);});
}
function renderDownloads(){
 const root=$('downloads');
 // Encoders finish independently. Keep existing players and their seek position
 // alive when the companion orientation arrives; load a file only when played.
 for(const item of downloads.slice(root.childElementCount)){
  const box=document.createElement('article'),a=document.createElement('a'),map=document.createElement('a'),video=document.createElement('video');
  a.className='video-download';a.href=item.url;a.download=item.file;a.textContent=`ดาวน์โหลด ${item.file} (${(item.bytes/1024/1024).toFixed(1)} MB)`;
  map.className='recording-map-download';map.href=item.mapUrl;map.download=item.mapFile;map.textContent='ดาวน์โหลดเวลาจับคู่เรซกับไฟล์ JSON';
  video.controls=true;video.playsInline=true;video.preload='none';video.src=item.url;
  box.append(a,map,video);root.append(box);
  if(item.nativeUrl){const native=document.createElement('a');native.className='native-recording-download';native.href=item.nativeUrl;native.download=item.nativeFile;native.textContent='ดาวน์โหลดไฟล์ดิบก่อนตัดเสียงเงียบส่วนท้าย';box.append(native);}
  if(item.tailNormalization?.status==='refused'){const warning=document.createElement('p');warning.className='hint';warning.textContent='ไม่ได้ตัดช่วงเสียงท้ายอัตโนมัติ · กรุณาตรวจภาพและเสียงท้ายคลิป';box.append(warning);}
  if(!item.captureFlush.confirmed){const warning=document.createElement('p');warning.className='hint';warning.textContent='ส่งภาพสุดท้ายเข้าตัวบันทึกไม่สำเร็จ กรุณาตรวจท้ายคลิปก่อนนำไปใช้';box.append(warning);}
 }
 if(downloads.length)setMessage(downloads.at(-1).captureFlush.confirmed?'ไฟล์พร้อมแล้ว · เปิดตรวจภาพ เสียง และท้ายคลิปด้านล่างก่อนดาวน์โหลด':'ไฟล์พร้อมดาวน์โหลด แต่ส่งภาพสุดท้ายเข้าตัวบันทึกไม่สำเร็จ กรุณาตรวจท้ายคลิป');
}
function snapshot(includeReplay=true){
 return {version:6,gameVersion:GAME_VERSION,trackId:track.trackId,trackVersion:track.version,vehicle:saveVehicle(car),driver:saveDriver(driver),race:race.save(),phase,paused,introTime,finishedTime,settings:{...settings,autoDrive:true},producer:{roster:[...roster],episode:episode?saveEpisode(episode):null,activeRace:activeRace?{...activeRace}:null,rerunGrid:rerunGrid?[...rerunGrid]:null,replaying,replaySelection,live:liveState?{race:liveState.race.save(),vehicle:saveVehicle(liveState.race.car),driver:saveDriver(liveState.race.driver),phase:liveState.phase,finishedTime:liveState.finishedTime}:null},replay:includeReplay?(replay?.save()??null):null};
}
function hostedSnapshot(){
 const includeReplay=!replay||replay.frames.length<=8;
 return compactHostedSnapshot(snapshot(includeReplay),{replayWasOmitted:!includeReplay});
}
function restore(data){
 if(!data||![1,2,3,4,5,6].includes(data.version)||!data.settings||!data.vehicle||!data.driver?.command||!['ready','intro','running','finished'].includes(data.phase))throw Error('Invalid snapshot');
 if(data.version===6&&!compatibleGameVersion(data.gameVersion))throw Error('Snapshot game version mismatch');
 const reference=data.version<6?{trackId:'neon-rush',trackVersion:new Track('neon-rush').version}:data;validateTrackReference(reference);
 const nextTrack=new Track(reference.trackId),st={...settings,...data.settings,autoDrive:true,trackId:reference.trackId};
 if(!Object.hasOwn(qualities,st.quality)||!['director','chase','hood','side','orbit','crane','trackside','pair','finish'].includes(st.camera))throw Error('Invalid display settings');
 for(const k of ['hud','inputHud','effects','drift','boost'])if(typeof st[k]!=='boolean')throw Error('Invalid '+k);
 for(const [k,min,max] of [['intensity',.35,1],['timeScale',.25,2],['laps',1,5],['volume',0,1],['musicVolume',0,1],['engineVolume',0,1],['fieldVolume',0,1]])if(!Number.isFinite(st[k])||st[k]<min||st[k]>max)throw Error('Invalid '+k);
 if(!Number.isFinite(data.introTime)||data.introTime<0||data.introTime>INTRO_END+.001||!Number.isFinite(data.finishedTime)||data.finishedTime<0)throw Error('Invalid timer');
 const vehicle=readVehicle(data.vehicle,data.version,nextTrack),restoredDriver=readDriver(data.driver,data.version,nextTrack,st.boost);
 let next;
 if(data.version>=4)next=Race.restore(nextTrack,data.race,vehicle,restoredDriver,st.boost,data.version);
 else{next=new Race(nextTrack);Object.assign(next.car,vehicle);Object.assign(next.driver,restoredDriver);next.time=vehicle.time;if(data.phase==='finished'){next.player.status='finished';next.player.finishTime=data.finishedTime;next.done=true;}}
 st.racers=next.entries.length;st.seed=next.seed;st.scenarioId=next.scenarioId??null;st.scenarioVersion=next.scenarioVersion??null;
 if(st.scenarioId){if(!compatibleScenarioVersion(data.gameVersion,next.scenarioVersion)||JSON.stringify(raceRules(st))!==JSON.stringify(raceRules(next.scenario.rules)))throw Error('Snapshot scenario rules mismatch');st.format='scenario';}else if(st.format==='scenario')st.format='race';
 const nextReplay=data.version===6&&data.replay?RaceReplay.restore(nextTrack,data.replay):null;
 const nextEpisode=data.version===6&&data.producer?.episode?restoreEpisode(data.producer.episode):null;
 const playingReplay=!!(nextReplay&&data.producer?.replaying),savedActive=data.version===6?data.producer?.activeRace??null:null;
 const sameRules=(a,b)=>JSON.stringify(raceRules(a))===JSON.stringify(raceRules(b));
 if(nextReplay&&((nextReplay.metadata.scenarioId??null)!==(next.scenarioId??null)||(nextReplay.metadata.scenarioVersion??null)!==(next.scenarioVersion??null)||nextReplay.metadata.seed!==next.seed||!sameRules(nextReplay.metadata.rules,st)||nextReplay.metadata.racers.some((e,i)=>e.racerId!==(next.entries[i]?.racerId??next.entries[i]?.id))||nextReplay.metadata.racers.length!==next.entries.length||playingReplay&&next.time>nextReplay.duration+DT/2||!playingReplay&&Math.abs(next.time-nextReplay.duration)>DT/2))throw Error('Snapshot and replay do not describe the same race');
 if(savedActive){const expected=nextEpisode&&episodeRace(nextEpisode,savedActive.index);if(!expected||expected.key!==savedActive.key||(expected.scenarioId??null)!==(next.scenarioId??null)||(expected.scenarioVersion??null)!==(next.scenarioVersion??null)||expected.seed!==next.seed||expected.trackId!==nextTrack.trackId||!sameRules(expected.rules,st)||JSON.stringify(expected.roster)!==JSON.stringify(next.entries.map(e=>e.racerId??e.id))||expected.grid&&JSON.stringify(expected.grid)!==JSON.stringify([...next.entries].sort((a,b)=>a.grid-b.grid).map(e=>e.id)))throw Error('Snapshot episode heat mismatch');}
 const savedGrid=data.version===6?data.producer?.rerunGrid??null:null;if(savedGrid&&(!Array.isArray(savedGrid)||savedGrid.length!==next.entries.length||new Set(savedGrid).size!==savedGrid.length||savedGrid.some(id=>!Number.isInteger(id)||id<0||id>=next.entries.length)))throw Error('Invalid saved replay grid');
 let nextLive=null;if(data.producer?.live){const q=data.producer.live,nextRace=Race.restore(nextTrack,q.race,readVehicle(q.vehicle,6,nextTrack),readDriver(q.driver,6,nextTrack,st.boost),st.boost,6);if(!nextReplay||!['ready','intro','running','finished'].includes(q.phase)||!Number.isFinite(q.finishedTime)||q.finishedTime<0||(nextRace.scenarioId??null)!==(next.scenarioId??null)||(nextRace.scenarioVersion??null)!==(next.scenarioVersion??null)||nextRace.seed!==next.seed||Math.abs(nextRace.time-nextReplay.duration)>DT/2)throw Error('Invalid saved live race');nextLive={race:nextRace,phase:q.phase,paused:true,finishedTime:q.finishedTime};}
 if(captureActive())stopRecording();track=nextTrack;renderer?.setTrack(track);useRace(next);Object.assign(settings,st);physicsRules=raceRules(st);roster=next.entries.map(e=>e.racerId??e.id);
 episode=nextEpisode;activeRace=savedActive;rerunGrid=savedGrid;replay=nextReplay;replaying=playingReplay;replaySelection=data.producer?.replaySelection??null;liveState=nextLive;if(replaying)physicsRules=raceRules(nextReplay.metadata.rules);
 phase=data.phase;paused=true;prepared=false;introTime=data.introTime;finishedTime=data.finishedTime;accumulator=0;clipEnd=null;director.reset();restoreDirectorLock();resetPerformance();
 if(!replay&&phase==='running')replay=new RaceReplay(track,{gameVersion:GAME_VERSION,rules:physicsRules,raceNumber:settings.raceNumber}).begin(race);
 resetAudio();audio.setLevels(settings);renderer?.reset();resize();syncUI();render(0);
 if(data.hostedSnapshot?.historyOmitted||data.hostedSnapshot?.telemetryHistoryOmitted)setMessage('เปิดเซฟ SimVerse แล้ว · เก็บสถานะรถและคะแนนไว้'+(data.hostedSnapshot.savedLive?' · กลับสู่เรซหลัก':'')+' · ใช้ไฟล์รีเพลย์เต็มเพื่อดูเหตุการณ์ย้อนหลังที่ไม่ได้เก็บในเซฟโฮสต์');
}
const options=rows=>rows.map(([label,value])=>({label,value}));
function control(id,group,label,kind,read,apply,extra={}){return {id,group,label,kind,...(read?{read}:{}),...(apply?{apply}:{}),...extra};}
const configDisabled=()=>running()||captureActive();
const controls=[
 control('start','การแข่งขัน','เริ่ม / แข่งต่อ','action',null,launch,{disabled:()=>!!captureStartupSession||!!error||!paused&&phase!=='finished'}),
 control('pause','การแข่งขัน','หยุดเวลา','boolean',()=>paused,setPause,{disabled:()=>!!captureStartupSession||phase==='finished'||!!error}),
 control('restart','การแข่งขัน','ถ่ายเรซเดิมอีกครั้ง','action',null,()=>ready()),
 control('scenario','การแข่งขัน','การแข่งขัน','select',()=>settings.scenarioId??'',v=>configure('scenarioId',v),{options:SCENARIOS.map(s=>({label:s.title,value:s.id})),disabled:configDisabled}),
 control('load-scenario','การแข่งขัน','เตรียม การแข่ง1','action',null,()=>selectScenario(),{disabled:configDisabled}),
 control('opening-duration','กล้องและภาพ','ช่วงเปิดสนาม','status',()=>INTRO_END+' วินาที'),
 control('create-episode','รายการ','สร้างรายการ','action',null,makeEpisode,{disabled:configDisabled}),
 control('next-heat','รายการ','ไปเที่ยว / สนามถัดไป','action',null,nextHeat,{disabled:()=>running()||captureActive()||!!episode&&!nextEpisodeRace(episode)}),
 control('speed','กติกา','ความเร็วเวลา','number',()=>settings.timeScale,v=>configure('timeScale',v),{min:.25,max:2,step:.25,disabled:captureActive}),
 control('camera','กล้องและภาพ','มุมกล้อง','select',()=>settings.camera,v=>configure('camera',v),{options:options([['ถ่ายทอดผสม · อัตโนมัติ','director'],['ติดตามท้ายรถ','chase'],['เครนต่ำสู่สูง','crane'],['ฝากระโปรง','hood'],['ติดตามด้านข้าง','side'],['โคจรรอบรถ','orbit'],['ข้างสนาม','trackside'],['ติดตามรถคู่','pair'],['เส้นชัย','finish']])}),
 control('quality','กล้องและภาพ','คุณภาพภาพ','select',()=>settings.quality,v=>configure('quality',v),{options:options([['Low · ประหยัด','low'],['Medium · สมดุล','medium'],['High · สูง','high']]),lockDuringRecording:true,disabled:captureActive}),
 control('hud','กล้องและภาพ','HUD ผู้ชม','boolean',()=>settings.hud,v=>configure('hud',v)),
 control('effects','กล้องและภาพ','เอฟเฟกต์','boolean',()=>settings.effects,v=>configure('effects',v)),
 control('portraitPreview','ส่งออก','พรีวิวแนวตั้งและกรอบไกด์','boolean',()=>settings.portraitPreview,v=>configure('portraitPreview',v)),
 control('recordPortrait','ส่งออก','บันทึกแนวตั้งพร้อมมาสเตอร์','boolean',()=>settings.recordPortrait,v=>configure('recordPortrait',v),{disabled:captureActive}),
 control('record-start','ส่งออก','ถ่ายคลิปพร้อมเสียง','action',null,startRecording,{disabled:()=>captureActive()||!!error}),
 control('record-stop','ส่งออก','หยุดบันทึก','action',null,stopRecording,{disabled:()=>!captureActive()}),
 control('audioPreset','เสียง','ชุดเสียง','select',()=>settings.audioPreset,v=>configure('audioPreset',v),{options:options([['เสียงแข่งล้วน','race'],['พร้อมพากย์','commentary'],['แข่งพร้อมเพลงต้นฉบับ','music']])}),
 ...[['volume','เสียงรวม'],['musicVolume','เพลง'],['engineVolume','เครื่องยนต์'],['fieldVolume','เสียงสนาม']].map(([key,title])=>control(key,'เสียง',title+' (%)','number',()=>Math.round(settings[key]*100),v=>configure(key,v/100),{min:0,max:100,step:5})),
 control('state','สถานะ','สถานะรายการ','status',()=>error?'ไม่รองรับ WebGL 2':phase==='finished'?'จบแล้ว':replaying?'รีเพลย์':paused?'พร้อม / พัก':'กำลังแข่ง'),
 control('frameRate','สถานะ','เฟรมเรต','status',()=>Math.round(fps)+' fps'),
 control('timeline-export','ไฮไลต์','ส่งออกเวลา JSON','action',null,exportTimeline),
 control('replay-export','ไฮไลต์','ส่งออกรีเพลย์','action',null,exportReplay),
 control('episode-export','รายการ','ส่งออกผลรายการ','action',null,exportEpisode),
 control('save-export','รายการ','บันทึกเซฟ','action',null,exportSave)
];
function fillControls(){for(const c of controls){const el=$(c.id);if(!el)continue;if(c.kind==='select'){el.replaceChildren();for(const o of c.options??[]){const option=document.createElement('option');option.value=o.value;option.textContent=o.label;el.append(option);}}if(!c.apply)continue;el.addEventListener(c.kind==='action'||c.kind==='boolean'?'click':'change',()=>safely(()=>{audio.unlock();return c.apply(c.kind==='boolean'?!c.read():c.kind==='number'?Number(el.value):el.value);}));}}
function syncUI(){
 for(const c of controls){const el=$(c.id);if(!el)continue;if(['select','number'].includes(c.kind))el.value=c.read();if(c.kind==='boolean'){el.setAttribute('aria-pressed',String(c.read()));el.textContent=c.read()?'เปิด':'ปิด';}el.disabled=typeof c.disabled==='function'?c.disabled():!!c.disabled;}
 $('start').textContent=replaying?'เล่นรีเพลย์':phase==='finished'?'ถ่ายเรซเดิม':paused&&phase==='running'?'แข่งต่อ':paused?'เริ่มการแข่งขัน':'กำลังแข่ง';
 $('mode-status').textContent=error?'WebGL 2 ไม่พร้อม':captureStartupSession?'กำลังเตรียมบันทึก':captureActive()?'กำลังบันทึก':replaying?'ดูรีเพลย์':phase==='finished'?'จบการแข่งขัน':phase==='intro'?'เตรียมออกตัว':phase==='running'?(paused?'พัก':'กำลังแข่ง'):'พร้อม';
 $('race-label').textContent=race.scenario?.title??track.title??track.name;$('version-label').textContent='v'+GAME_VERSION;
 $('episode-state').textContent=race.scenario?`${race.scenario.title} · ${episode?.results.length?'บันทึกผลแล้ว พร้อมถ่ายซ้ำ':'พร้อมเริ่มการแข่งขัน'}`:episode?`${episode.format==='duel'?'ดวลสองสไตล์':episode.format==='championship'?'ชิงแชมป์สามสนาม':episode.format==='shortcut'?'ทางลัดคุ้มไหม':'เรซเดี่ยว'} · จบ ${episode.results.length} / ${episode.format==='duel'?2:episode.format==='championship'?3:1} เที่ยว`:'เปิดรายการเดิมจากไฟล์';
 $('next-heat').hidden=!!race.scenario;$('legacy-shortcut').hidden=!!race.scenario;
 document.body.classList.toggle('portrait-preview',settings.portraitPreview);$('portrait-panel').hidden=!settings.portraitPreview;
 renderRoster();renderStandings();renderHighlights();refreshFocus();refreshBranches();
 $('replay-controls').hidden=!replay;$('replay-time').min=String(replay?.startTime??0);$('replay-time').max=String(replay?.duration??0);$('replay-time').value=String(race.time);
 $('return-result').disabled=!liveState;$('replay-export').disabled=!replay;$('timeline-export').disabled=!replay;$('episode-export').disabled=!episode;
}
function renderRoster(){const root=$('roster');root.replaceChildren();for(const [id,r] of RACERS.entries()){const b=document.createElement(race.scenario?'div':'button');if(!race.scenario)b.type='button';b.className='racer-choice'+(race.scenario?' scenario-racer':'');b.style.setProperty('--racer',r.color);if(race.scenario)b.style.borderColor=r.color;else{b.setAttribute('aria-pressed',String(roster.includes(id)));b.disabled=configDisabled();}const name=document.createElement('strong'),style=document.createElement('small');name.textContent=`${r.symbol??'◆'} #${r.number??id+1} ${r.name}`;style.textContent=(race.scenario?'':settings.intensity===1?'S+ · ':'')+({drifter:'ดริฟต์เมื่อโค้งเปิด',strategist:'เก็บไนโตรไว้ทางออก',aggressive:'ชิงช่องด้านใน',technical:'รักษาไลน์สะอาด',balanced:'ปรับตามสถานการณ์',opportunist:'รอจังหวะเปิด'}[r.style]??r.style);b.append(name,style);if(!race.scenario)b.addEventListener('click',()=>toggleRacer(id));root.append(b);}}
function refreshFocus(){for(const [id,key,none] of [['focus','focus','เลือกตามการแข่งขัน'],['focusPair','focusPair','ไม่เลือกรถร่วมภาพ']]){const root=$(id);root.replaceChildren();const auto=document.createElement('option');auto.value=-1;auto.textContent=none;root.append(auto);for(const e of race.entries){const o=document.createElement('option');o.value=e.id;o.textContent=`#${e.number??e.id+1} ${e.name}`;root.append(o);}root.value=settings[key];if(id==='focusPair')root.disabled=settings.focus<0;}}
function refreshBranches(){const root=$('shortcut'),old=root.value;root.replaceChildren();for(const b of track.branches){const o=document.createElement('option');o.value=b.id;o.textContent=b.name;root.append(o);}if(track.branches.some(b=>b.id===old))root.value=old;}
function renderStandings(){const root=$('standings');root.replaceChildren();if(!episode||!episode.results.length)return;const title=document.createElement('h3');title.textContent=episode.format==='duel'?'เวลารวมสองเที่ยว':'ตารางคะแนนรายการ';root.append(title);const table=document.createElement('table');table.innerHTML='<thead><tr><th>อันดับ / รถ</th><th>คะแนน</th><th>เวลารวม</th></tr></thead>';const body=document.createElement('tbody');for(const r of episodeStandings(episode)){const row=document.createElement('tr');for(const value of [`${r.position}. #${r.number} ${r.name}`,r.points,timeText(r.totalSeconds)]){const td=document.createElement('td');td.textContent=value;row.append(td);}body.append(row);if(r.advantages.length){const detail=document.createElement('p');detail.className='hint';detail.textContent=r.name+' ได้เปรียบ: '+r.advantages.slice(0,3).map(a=>`${a.sector} ${a.seconds.toFixed(3)} วินาที`).join(' · ');root.append(detail);}}table.append(body);root.append(table);}
let highlightsSignature='',highlightLimit=30;
function renderHighlights(){const root=$('highlights'),shots=replay?.highlights()??[],sig=shots.map(s=>s.id+':'+s.end).join(',');if(sig===highlightsSignature)return;highlightsSignature=sig;root.replaceChildren();if(!shots.length){const p=document.createElement('p');p.className='hint';p.textContent='เมื่อแข่งแล้ว จะมีช็อตแซง ทางแยก และเส้นชัยจากรถทุกอันดับ';root.append(p);return;}for(const s of shots.slice(0,highlightLimit)){const b=document.createElement('button');b.type='button';b.className='highlight';const title=document.createElement('strong'),detail=document.createElement('small');title.textContent=`${timeText(s.time)} · ${s.title}`;detail.textContent=s.cars.map(id=>race.entries.find(e=>e.id===id)?.name??'#'+id).join(' / ')+' · '+s.sector;b.append(title,detail);b.addEventListener('click',()=>playHighlight(s.id));root.append(b);}if(shots.length>highlightLimit){const more=document.createElement('button');more.type='button';more.className='wide-button';more.textContent=`แสดงช็อตเพิ่ม (${shots.length-highlightLimit} ช็อต)`;more.onclick=()=>{highlightLimit+=30;highlightsSignature='';renderHighlights();};root.append(more);}}
function renderShortcut(){const root=$('shortcut-results');root.replaceChildren();if(!shortcutResult)return;for(const c of shortcutResult.comparisons){const p=document.createElement('p');p.textContent=c.summary+(c.valid?'':' · เส้นทางทดสอบไม่ครบ โปรดตรวจรูปทรงถนน');root.append(p);}const b=document.createElement('button');b.textContent='ส่งออกข้อมูลสำหรับบทพากย์';b.onclick=()=>downloadJSON(shortcutResult,`shortcut-${track.trackId}-${race.seed}.json`);root.append(b);}
function render(dt){
 if(captureFlushCount>0)return;
 const start=performance.now();
 if(!renderer||error){ctx.fillStyle='#0d1725';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='bold 72px system-ui';ctx.fillStyle='#7fe8ff';ctx.fillText('NITRO FURY',110,180);ctx.font='36px system-ui';ctx.fillStyle='#c2cfdf';ctx.fillText('WebGL 2 is required',110,250);return;}
 const events=replay?.events.filter(e=>e.time<=race.time+.001).slice(-24)??[];
 const viewRace=presentedRace=finishRunoutView(race,{postFinishSeconds:finishPresentationSeconds()});
 const opening=phase==='ready'||phase==='intro'||!replaying&&phase==='running'&&race.time<OPENING_HOLD_SECONDS;
 shot=opening?openingShot(viewRace,settings.focus>=0?[settings.focus,settings.focusPair]:[]):director.update(viewRace,dt,events,physicsRules);
 const focus=viewRace.entries.find(e=>e.id===shot.ids[0])??viewRace.player;
 let selected=shot;if(settings.camera!=='director'&&!opening){
  // A manual follow mode must not inherit an automatic scene mount. Fixed
  // finish/trackside modes choose their own registry anchor in the renderer.
  const {id,cameraId,zoneId,sceneRange,sceneLap,scenic,finishSession,pendingIds,finishedIds,startedAt,...manual}=shot;
  selected={...manual,mode:settings.camera};
 }
 const mode=['chase','hood','side','orbit','crane'].includes(selected.mode)?selected.mode:'chase';
 renderer.render(focus.car,dt,mode,settings.effects,!paused&&phase==='running',viewRace.entries,phase==='intro'?introTime:phase==='ready'?0:null,selected);
 const presentation=bindSceneSubjects(viewRace.entries,selected,renderer.lastView,{automatic:settings.camera==='director'});
 if(settings.camera==='director'&&!opening)director.observe(presentation.view,viewRace);
 shot=presentation.shot;
 ctx.drawImage(surface,0,0,canvas.width,canvas.height);
 // Keep the finish crossing in the recording before a results overlay replaces it.
 const state={race:viewRace,track,settings,shot,phase:captureStopAt!==null||finishHolding()?'running':phase,introTime,paused:paused&&!captureActive()&&!capturePreparing&&!finishHolding(),prepared,replaying,view:presentation.view};drawBroadcast(ctx,state);
 // The portrait feed has its own composition; the DOM safe-area guide is never composited.
 portraitLayout=drawPortrait(portraitContext,surface,state).layout;
 audio.updateRace(viewRace.entries,finishHolding()||!paused&&(phase==='intro'||phase==='running'),presentation.view,track,shot.ids[0]??focus.id);
 for(const recorder of recorders)recorder.captureFeed.paint(recorder.captureSource);
 appendRecordingFrame();
 renderCost=performance.now()-start;if(!paused&&phase==='running'&&renderSamples.length<18000)renderSamples.push(renderCost);
}
function advanceSimulation(rawElapsed){
 // Keep the finish scene and shared audio alive for the last car's coast.
 // This is a presentation clock: never step Race or append replay events here.
 if(finishHolding()&&!error&&!captureFlushCount){finishHoldElapsed=Math.min(FINISH_HOLD_SECONDS,finishHoldElapsed+Math.min(rawElapsed,MAX_FRAME_WALL_SECONDS));if(!finishHolding())finishRecordingAfterFrame();}
 let physicsElapsed=rawElapsed;
 if(!paused&&!error&&phase==='intro'){
  const nextIntro=advanceOpeningTime(introTime,rawElapsed);introTime=Math.min(INTRO_END,nextIntro);const digit=countdownDigit(introTime);if(digit!==null)audio.countdown(digit);
  if(introTime>=TIMING_START)for(const e of race.entries)if(e.launchAt===null&&introTime-TIMING_START>=e.plannedLaunch)race.pressLaunch(e.id,e.plannedLaunch);
  if(introTime>=INTRO_END){beginRace();physicsElapsed=Math.max(0,nextIntro-INTRO_END);}
 }
 if(!paused&&!error&&phase==='running'){
  const budget=framePhysicsBudget(accumulator,physicsElapsed,settings.timeScale);accumulator=budget.remainder;
  clockMetrics.wallSeconds+=physicsElapsed;clockMetrics.acceptedWallSeconds+=budget.acceptedWallSeconds;clockMetrics.droppedWallSeconds+=budget.droppedWallSeconds;
  for(let steps=0;steps<budget.steps;steps++){
   const events=race.step(DT,physicsRules);if(!replaying)replay?.record(race,events);
   audio.stepRace(race.entries,events,settings.laps);renderer.raceEffects(race.entries,events,DT,settings.effects);renderer.effects(car,DT,settings.effects&&['active','ghost'].includes(race.player.status));
   clockMetrics.simulationSeconds+=DT;
   if(replaying&&clipEnd!==null&&race.time>=clipEnd-DT/2){paused=true;accumulator=0;if(race.done){finishedTime=race.time;phase='finished';finishHoldElapsed=0;}else finishRecordingAfterFrame();syncUI();break;}
   if(race.done){finishedTime=race.time;phase='finished';paused=true;accumulator=0;finishHoldElapsed=0;if(!replaying)safely(commitRace);syncUI();break;}
  }
 }
}
// rAF timestamps can lag synchronous scene commands. Use the same monotonic
// clock as launch/pause, and settle the last pending interval before pausing.
function tick(){requestAnimationFrame(tick);const now=performance.now(),rawElapsed=last?Math.max(0,(now-last)/1000):1/60,elapsed=Math.min(rawElapsed,.25);last=now;fps=rawElapsed>0?1/rawElapsed:0;
 if(document.hidden)return;
 if(captureStartupSession){
  // The prepared scene is frozen while native encoders initialize. Reuse its
  // real composed pixels; do not queue fresh city renders or advance a race.
  if(now-captureStartupPaintAt>=100){for(const recorder of recorders)recorder.captureFeed.paint(recorder.captureSource);appendRecordingFrame();captureStartupPaintAt=now;}
  return;
 }
 if(!paused&&!error&&phase==='running'&&performanceSamples.length<18000)performanceSamples.push(rawElapsed*1000);
 advanceSimulation(rawElapsed);
 render(elapsed);
 if(captureStopAt!==null)stopRecording();
 if(now-lastUI>250){lastUI=now;$('speed-value').textContent=Math.round((presentedRace.entries.find(e=>e.id===shot.ids[0])??presentedRace.player).car.speed*3.6)+' km/h';$('fps-value').textContent=error?'—':Math.round(fps)+' fps';$('lap-value').textContent=timeText(race.time);$('shot-reason').textContent=shot.displayReason??shot.reason??'';$('replay-time').value=String(race.time);$('replay-position').textContent=timeText(race.time);if(phase==='finished'||paused)renderHighlights();}
}
function register(){if(registered||!window.SimVerse?.register)return;const reg={canvas,scene:{setHostedUI(enabled){document.body.classList.toggle('studio-hosted',!!enabled);},controls},recording:{prepareRestart,launch},snapshot:{schema:'racing.phase01.v3',save:hostedSnapshot,restore}};if(audio.ctx&&audio.capture){reg.audioContext=audio.ctx;reg.audioStream=audio.capture.stream;}window.SimVerse.register(reg);registered=true;}
fillControls();for(const [id,key] of [['focus','focus'],['focusPair','focusPair']])$(id).addEventListener('change',()=>configure(key,$(id).value));
$('compare-shortcut').addEventListener('click',runShortcut);$('resume-episode').addEventListener('click',()=>safely(resumeEpisode));$('return-result').addEventListener('click',returnToResult);
$('replay-time').addEventListener('input',()=>safely(()=>seekReplay(Number($('replay-time').value))));
$('import-file').addEventListener('change',async e=>{try{await importFile(e.target.files[0]);}catch(error){setMessage('เปิดไฟล์ไม่ได้: '+error.message);}e.target.value='';});
for(const tab of document.querySelectorAll('[data-panel]'))tab.addEventListener('click',()=>{for(const b of document.querySelectorAll('[data-panel]'))b.setAttribute('aria-selected',String(b===tab));for(const panel of document.querySelectorAll('.tab-panel'))panel.hidden=panel.id!==tab.dataset.panel;});
window.addEventListener('keydown',e=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.ctrlKey||e.metaKey||e.altKey)return;if(e.code==='Space'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();setPause(!paused);}if(e.code==='KeyV'){const cams=['director','chase','trackside','pair','finish'];configure('camera',cams[(cams.indexOf(settings.camera)+1)%cams.length]);}});
canvas.addEventListener('pointerdown',()=>audio.unlock());
// A background tab freezes its game clock. Becoming visible starts a new
// interval, so minutes away cannot become a giant catch-up burst.
document.addEventListener('visibilitychange',()=>{if(pageVisible&&document.hidden)settleActiveTime();pageVisible=!document.hidden;last=performance.now();});
resize();try{renderer=new Renderer(surface,track);resize();}catch(e){error=String(e.message||e);console.error(e);$('error-message').textContent='เปิดเกม 3D ไม่สำเร็จ: '+error;$('error-message').hidden=false;}
surface.addEventListener('webglcontextlost',e=>{e.preventDefault();paused=true;error='WebGL context lost';$('error-message').textContent='GPU หยุดทำงาน · บันทึกเซฟแล้วโหลดเกมใหม่';$('error-message').hidden=false;syncUI();});
ready();register();requestAnimationFrame(tick);
function perfSummary(){const stat=values=>{const a=[...values].sort((a,b)=>a-b);return {samples:a.length,meanMs:a.reduce((x,y)=>x+y,0)/Math.max(1,a.length),p95Ms:a[Math.floor((a.length-1)*.95)]??0,maxMs:a.at(-1)??0};};return {quality:settings.quality,frame:stat(performanceSamples),render:stat(renderSamples),clock:{...clockMetrics,remainderSeconds:accumulator,maxFrameWallSeconds:null,suspendedFrameWallSeconds:MAX_FRAME_WALL_SECONDS,introMaxFrameWallSeconds:MAX_OPENING_FRAME_SECONDS},over33ms:performanceSamples.filter(x=>x>33.34).length,over50ms:performanceSamples.filter(x=>x>50).length,estimatedMissed60HzFrames:performanceSamples.reduce((n,x)=>n+Math.max(0,Math.round(x/(1000/60))-1),0),renderer:renderer?.gpuInfo??null,userAgent:navigator.userAgent};}
function captureFrameInfo(label){const feed=latestCaptureFeeds.get(label);if(!feed)return null;return {label,method:feed.method,lastPixelProof:feed.lastPixelProof??null,lastMatchedPixelProof:feed.acks.last?.pixelProof??null,acknowledgements:feed.acks.count,rawPng:(feed.confirmedFrame??feed.lastObservedFrame)?.toDataURL('image/png')??null,referencePng:feed.referenceFrame?.toDataURL('image/png')??null};}
window.RacingDiagnostics=Object.freeze({getSnapshot:()=>snapshot(),getCaptureFrameInfo:captureFrameInfo,getCaptureFrame:label=>{const feed=latestCaptureFeeds.get(label);return (feed?.confirmedFrame??feed?.lastObservedFrame)?.toDataURL('image/png')??null;},getState:()=>({version:GAME_VERSION,aiPolicyVersion:AI_POLICY_VERSION,introDuration:INTRO_END,phase,paused,error,introTime,seed:race.seed,scenarioId:race.scenarioId??null,scenarioVersion:race.scenarioVersion??null,scenarioTitle:race.scenario?.title??null,scenarioBeat:scenarioBeat(race),trackId:track.trackId,trackVersion:track.version,autoDrive:true,replaying,recording:captureActive(),captureStarting:!!captureStartupSession,canvas:{width:canvas.width,height:canvas.height},portrait:{width:portrait.width,height:portrait.height,layout:portraitLayout},race:{playerHp:race.player.hp,time:race.time,count:race.entries.length,done:race.done,rendered:renderer?.racerDrawCount??0,entries:race.rank().map(e=>({id:e.id,racerId:e.racerId,number:e.number,name:e.name,color:e.color,skill:racerSkill(physicsRules.intensity,e.skill),skillOffset:e.skill,style:e.style,status:e.status,finishTime:e.finishTime,grid:e.grid,roadId:e.car.roadId,speed:e.car.speed,progress:e.car.progress,telemetry:e.telemetry}))},car:{speed:car.speed,lap:car.lap,time:car.time,progress:car.progress,s:car.s,height:car.y,roadId:car.roadId,airborne:car.airborne},shot:{...shot},events:replay?.events.length??0,highlights:replay?.highlights()??[],episode:episode?{format:episode.format,results:episode.results.length,standings:episodeStandings(episode)}:null,downloads:downloads.map(({url,mapUrl,nativeUrl,...d})=>d),gpu:!!renderer&&!error,registered,fps,presentation:{version:FINISH_RUNOUT_VERSION,postFinishSeconds:finishPresentationSeconds(),holdingFinish:finishHolding(),entries:presentedRace.entries.map(e=>({id:e.id,name:e.name,number:e.number,finishRunout:!!e.finishRunout,parked:!!e.finishParked,parkingPlanned:!!e.finishParkingPlanned,parkingIssue:e.finishParkingBlocked??null,crossingRecovery:e.finishCrossingRecovery??[],parkingBay:e.parkingBay??null,x:e.car.x,y:e.car.y,z:e.car.z,speed:e.car.speed,finishTime:e.finishTime}))},camera:renderer?.lastView?{eye:renderer.lastView.eye,target:renderer.lastView.target,fov:renderer.lastView.fov,mode:renderer.lastView.mode,mounted:!!renderer.lastView.mounted,worldFixed:!!renderer.lastView.worldFixed,sceneId:renderer.lastView.sceneId??null,cameraId:renderer.lastView.cameraId??null,introStage:renderer.lastView.introStage??null,introTitle:renderer.lastView.introTitle??null,introCaption:renderer.lastView.introCaption??null,cinematicTracking:!!renderer.lastView.cinematicTracking,finishStage:renderer.lastView.finishStage??null,finishPhase:renderer.lastView.finishPhase??null,readableIds:renderer.lastView.readableIds??[],maximumBodyWidth:renderer.lastView.maximumBodyWidth??0,sceneStation:renderer.lastView.sceneStation??null,sceneVisibleIds:renderer.lastView.sceneVisibleIds??[],hudIds:shot.ids,ids:renderer.lastView.ids,visibleIds:renderer.lastView.visibleIds??renderer.lastView.ids,offscreenIds:renderer.lastView.offscreenIds??[],framingReason:renderer.lastView.framingReason??null,cut:renderer.lastView.cameraCut,transitioning:renderer.lastView.transitioning}:null,world:renderer?.worldStats??null,renderStats:renderer?.renderStats??null,motion:renderer?.motionStats??null,audio:audio.mixStats??null,performance:perfSummary()})});
