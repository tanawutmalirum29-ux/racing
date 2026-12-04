import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {StoryDirector,openingShot,OPENING_HOLD_SECONDS,MINIMUM_FIELD_HOLD_SECONDS} from '../game/story-director.mjs';
import {buildCity,CameraRig,broadcastCamera,introCamera,launchCamera,cameraShotKey} from '../game/renderer.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
const pose=view=>({eye:view.eye,target:view.target,fov:view.fov});

test('the reported first 26 seconds use exact static field poses at 30, 60 and 120 Hz',()=>{
 const track=new Track(),obstacles=buildCity(track,'low').cameraOccluders,results=[];
 for(const fps of [30,60,120]){
  const race=new Race(track).reset(8,3,1),director=new StoryDirector(),rig=new CameraRig(),spans=[],scenePoses=new Map();
  const launch=launchCamera(track),intro=introCamera(track,race.car,10,16/9,{ids:openingShot(race).ids},race.entries);
  assert.deepEqual(pose(intro),pose(launch));race.start(true);
  let previous=null;
  for(let tick=1;tick<=3140;tick++){
   race.step(DT,rules);if(tick%(120/fps))continue;
   const before=tick%120===0?JSON.stringify(race.save()):null,shot=director.update(race,1/fps,[],rules),desired=broadcastCamera(track,race.entries,shot,16/9,obstacles);
   const view=rig.update(desired,track,race.entries,1/fps,16/9,{key:cameraShotKey(shot),obstacles});director.observe(view,race);
   assert.equal(shot.scenic,true,'automatic broadcast cannot fall back to a moving event/chase camera');
   assert.equal(view.worldFixed,true);assert.equal(!!view.panMounted,false);assert.equal(view.transitioning,false);
   assert.ok(view.sceneVisibleIds.length,`empty fixed view ${shot.cameraId} at ${race.time}`);
   const saved=scenePoses.get(view.sceneId);if(saved){assert.deepEqual(pose(view),saved,'the road, buildings and horizon stay at the same screen coordinates');assert.equal(view.cameraCut,false);}
   else{scenePoses.set(view.sceneId,pose(view));spans.push({id:view.cameraId,time:race.time});if(previous)assert.equal(view.cameraCut,true,'change installations with a clean cut, not a cross-world flight');}
   if(race.time<OPENING_HOLD_SECONDS)assert.deepEqual(pose(view),pose(launch),'GO must retain the entire settled countdown pose');
   if(before)assert.equal(JSON.stringify(race.save()),before,'camera calculations do not change racing physics');previous=view;
  }
  for(let i=1;i<spans.length;i++)assert.ok(spans[i].time-spans[i-1].time>=MINIMUM_FIELD_HOLD_SECONDS-1/fps,`rushed cut ${JSON.stringify(spans)}`);
  assert.ok(spans.length>=4&&spans.length<=9,'use a small sequence of readable field cameras through the reported clip');
  results.push({fps,spans,state:JSON.stringify(race.save())});
 }
 for(const result of results.slice(1)){
  assert.equal(result.state,results[0].state,'render cadence may not change the race');
  assert.deepEqual(result.spans.map(s=>s.id),results[0].spans.map(s=>s.id),'the same road receives the same ordered camera programme');
  result.spans.forEach((span,i)=>assert.ok(Math.abs(span.time-results[0].spans[i].time)<.08,'cuts should be cadence independent within one observed frame'));
 }
});

test('changing subject labels cannot pan or zoom a fixed installation',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders,director=new StoryDirector();race.start(true);
 while(race.time<15)race.step(DT,rules);
 const shot=director.update(race,0,[],rules),a=broadcastCamera(track,race.entries,shot,16/9,obstacles);
 for(const ids of [[0],[5,7],[3,1]]){
  const b=broadcastCamera(track,[...race.entries].reverse(),{...shot,ids,reason:'Different lower-third'},16/9,obstacles);
  assert.deepEqual(pose(b),pose(a));assert.deepEqual([...b.vp],[...a.vp]);
 }
});
