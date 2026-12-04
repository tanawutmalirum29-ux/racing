import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {finishRunoutView,FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';
import {StoryDirector,openingShot,OPENING_HOLD_SECONDS,scenicCameraPlan,FINISH_APPROACH_METRES} from '../game/story-director.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
const runs=new Map();
const physicalState=race=>({race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver)});
function observer(){return {director:new StoryDirector(),cameras:new Set(),finishIds:new Set(),spans:[],finishFrames:0,seenFinishCars:new Set(),last:null};}
function observe(value,race,events,dt){
 const view=finishRunoutView(race),shot=race.time<OPENING_HOLD_SECONDS?openingShot(view):value.director.update(view,dt,events,rules);
 if(shot.cameraId)value.cameras.add(shot.cameraId);
 if(shot.id!==value.last){value.spans.push({id:shot.id,mode:shot.mode,cameraId:shot.cameraId,zoneId:shot.zoneId,scenic:!!shot.scenic,finishSession:!!shot.finishSession,start:race.time,end:race.time,sceneRange:shot.sceneRange,subjects:new Set()});value.last=shot.id;}
 const span=value.spans.at(-1);span.end=race.time;for(const id of shot.ids)span.subjects.add(id);
 if(shot.finishSession){value.finishFrames++;value.finishIds.add(shot.id);for(const id of shot.ids)value.seenFinishCars.add(id);}
 assert.ok(shot.ids.length>=1&&shot.ids.length<=2);assert.ok(shot.ids.every(id=>race.entries.some(entry=>entry.id===id)));
 return shot;
}
function actualRun(trackId){
 if(runs.has(trackId))return runs.get(trackId);
 const track=new Track(trackId),race=new Race(track).reset(8,3,1),replay=new RaceReplay(track,{rules}).begin(race),sixty=observer(),four=observer();race.start(true);
 let mutationChecks=0,firstFinisher=null;
 for(let tick=1;!race.done&&tick<180*120;tick++){
  replay.record(race,race.step(DT,rules));
  if(!firstFinisher&&race.entries.some(entry=>entry.status==='finished'))firstFinisher={time:race.time,shot:new StoryDirector().update(race,0,[],rules)};
  const before=[1200,4800,8400].includes(tick)?physicalState(race):null;
  if(tick%2===0)observe(sixty,race,replay.events.slice(-24),1/60);
  if(tick%30===0)observe(four,race,replay.events.slice(-24),.25);
  if(before){assert.deepEqual(physicalState(race),before,'director and runout view must not mutate the scored race');mutationChecks++;}
 }
 assert.equal(race.done,true);
 observe(sixty,race,replay.events.slice(-24),1/60);observe(four,race,replay.events.slice(-24),.25);
 const value={track,race,replay,sixty,four,firstFinisher,mutationChecks};runs.set(trackId,value);return value;
}

for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback'])test(`${trackId}: real eight-car race schedules every authored camera scene and retains close-action shots`,()=>{
 const {track,sixty,four,mutationChecks}=actualRun(trackId);
 for(const trace of [sixty,four]){
  assert.deepEqual([...trace.cameras].sort(),track.cameras.map(camera=>camera.id).sort(),'all course sectors must get their authored view');
  assert.ok(trace.spans.some(span=>span.mode==='pair'&&!span.scenic),'use close action between mounted scenic views');
  const scenes=trace.spans.filter(span=>span.scenic&&!span.finishSession);
  assert.ok(scenes.some(span=>span.subjects.size>2),'a scene must follow the passing pack without a new scene for each badge');
  assert.equal(new Set(scenes.map(span=>span.id)).size,scenes.length,'never cut back to the same scene repeatedly on one lap');
  for(const span of scenes){
   const anchor=track.cameras.find(camera=>camera.id===span.cameraId);
   assert.equal(span.zoneId,anchor.sectorId);assert.deepEqual(span.sceneRange,scenicCameraPlan(track,anchor));
   assert.ok(span.end-span.start>1,'a useful scenic view must survive multiple rendered frames');
  }
 }
 assert.ok(mutationChecks>=2);
});

test('the uploaded seed 3 result gets one finish scene before the winner through all eight finishers and the last coast',()=>{
 const {race,track,sixty,four,firstFinisher}=actualRun('neon-rush');
 assert.deepEqual(race.rank().map(entry=>[entry.name,Math.round(entry.finishTime/DT)]),[
  ['GOLDEN',8535],['CRIMSON',8733],['VENOM',8854],['MINT',9004],['PHANTOM',9072],['EMBER',9162],['COBALT',9200],['FROST',9225]
 ],'times from the actual uploaded video remain the same to one exact physics tick');
 const finishAnchor=track.cameras.find(camera=>camera.kind==='finish');
 for(const trace of [sixty,four]){
  const spans=trace.spans.filter(span=>span.finishSession);
  assert.equal(spans.length,1);assert.equal(trace.finishIds.size,1);
  assert.equal(spans[0].cameraId,finishAnchor.id);
  assert.ok(spans[0].start<race.rank()[0].finishTime-1,'the solo leader must trigger finish coverage before crossing');
  assert.equal(spans[0].end,race.time);
  assert.deepEqual([...trace.seenFinishCars].sort(),race.entries.map(entry=>entry.id).sort());
  const before=physicalState(race),initial=trace.director.shot;
  for(const postFinishSeconds of [0,.5,1.2,FINISH_HOLD_SECONDS]){
   const shot=trace.director.update(finishRunoutView(race,{postFinishSeconds}),.1,[],rules);
   assert.equal(shot.id,initial.id);assert.equal(shot.cameraId,finishAnchor.id);assert.equal(shot.finishSession,true);
   assert.deepEqual(shot.ids,[race.rank().at(-2).id,race.rank().at(-1).id]);
   assert.deepEqual(shot.pendingIds,[]);assert.equal(shot.finishedIds.length,8);
  }
  assert.deepEqual(physicalState(race),before);
 }
 assert.equal(firstFinisher.shot.id,sixty.director.shot.id,'seeking after the first crossing recreates the same finish session without old event history');
});

test('director selection and different render rates leave complete simulation state unchanged',()=>{
 const {race,track}=actualRun('neon-rush'),control=new Race(track).reset(8,3,1),replay=new RaceReplay(track,{rules}).begin(control);control.start(true);
 while(!control.done&&control.time<180)replay.record(control,control.step(DT,rules));
 assert.deepEqual(physicalState(race),physicalState(control));
});

test('the mounted Neon scenes span the actual jump landing and shortcut merge outcomes',()=>{
 const {replay,sixty,four}=actualRun('neon-rush');
 for(const trace of [sixty,four]){
  const bridge=trace.spans.find(span=>span.cameraId==='bridge-jump');
  const jumps=replay.events.filter(event=>event.type==='jump'),landings=replay.events.filter(event=>event.type==='landing');
  assert.ok(bridge.start<jumps[0].time-.5,'show the first jumping car before takeoff');
  assert.ok(bridge.end>landings.at(-1).time+.25,'keep the flat and jumping paths until the last landing settles');
  for(const [cameraId,roadId] of [['sky-choice','sky-link'],['hairpin-merge','inside-cut'],['cargo-result','cargo-alley']]){
   const scene=trace.spans.find(span=>span.cameraId===cameraId);
   const enter=replay.events.find(event=>event.type==='shortcut_enter'&&event.details.to===roadId);
   const exit=replay.events.findLast(event=>event.type==='shortcut_exit'&&event.details.from===roadId);
   assert.ok(enter&&exit,roadId+' must be exercised by the actual race');
   assert.ok(scene.start<enter.time-.5,cameraId+' must precede the route decision');
   assert.ok(scene.end>exit.time+2,cameraId+' must retain the post-merge speed outcome');
  }
 }
});

test('finish scenes wait for the final lap and still work for a solo winner and replay seek',()=>{
 const track=new Track('saltline-speedway'),race=new Race(track).reset(1,307,1),twoLaps={...rules,laps:2},director=new StoryDirector();race.start(true);
 let firstSession=null,checkedPriorLap=false;
 for(let tick=1;!race.done&&tick<180*120;tick++){
  race.step(DT,twoLaps);if(tick%4)continue;
  const shot=director.update(race,1/30,[],twoLaps);
  if(race.car.lap===0&&race.car.s>track.length-FINISH_APPROACH_METRES){assert.equal(!!shot.finishSession,false);checkedPriorLap=true;}
  if(shot.finishSession){firstSession??={time:race.time,lap:race.car.lap,id:shot.id};assert.equal(shot.id,firstSession.id);assert.deepEqual(shot.ids,[0]);}
 }
 assert.ok(checkedPriorLap);assert.equal(race.done,true);assert.ok(firstSession);
 assert.equal(firstSession.lap,1);assert.ok(firstSession.time<race.entries[0].finishTime);
 const seek=new StoryDirector().update(race,0,[],twoLaps);
 assert.equal(seek.id,firstSession.id);assert.equal(seek.finishSession,true);
 const locked=director.lock([0],{mode:'chase',reason:'ผู้ผลิตเลือก'}).update(race,0,[],twoLaps);
 assert.equal(locked.mode,'chase');assert.equal(locked.locked,true);assert.equal(!!locked.scenic,false);
 director.unlock();assert.equal(director.update(race,0,[],twoLaps).id,firstSession.id);
});

after(()=>{
 if(!process.env.NITRO_DIRECTOR_REPORT)return;
 const summary={schema:'nitro-fury.director-scenes.v1',sourceClip:{file:'simverse-1796362303462.mp4',sha256:'db26cd328b5aa45d5cc41e3d3757062d9d002189dfbdbaf2b8c919ed703967fb',firstCrossing:71.125,lastCrossing:76.875},note:'Deterministic real-race director schedule, not a raster/visibility or physical-device performance assertion.',runs:[...runs].map(([trackId,value])=>({trackId,seed:3,count:8,rules,mutationChecks:value.mutationChecks,finishTimes:value.race.rank().map(entry=>({id:entry.id,name:entry.name,time:entry.finishTime,tick:Math.round(entry.finishTime/DT)})),traces:[['60Hz',value.sixty],['4Hz',value.four]].map(([rate,trace])=>({rate,cameras:[...trace.cameras],finishSceneCount:trace.finishIds.size,finishFrames:trace.finishFrames,finishSubjects:[...trace.seenFinishCars],spans:trace.spans.map(span=>({...span,subjects:[...span.subjects]}))}))}))};
 mkdirSync(dirname(process.env.NITRO_DIRECTOR_REPORT),{recursive:true});writeFileSync(process.env.NITRO_DIRECTOR_REPORT,JSON.stringify(summary,null,2));
});
