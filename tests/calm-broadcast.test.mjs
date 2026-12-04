import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {StoryDirector,openingShot,cameraStations,scenicCameraPlan,OPENING_HOLD_SECONDS,MINIMUM_FIELD_HOLD_SECONDS} from '../game/story-director.mjs';
import {buildCity,buildCar,carPose,CameraRig,broadcastCamera,introCamera,launchCamera,cameraShotKey} from '../game/renderer.mjs';
import {bindSceneSubjects} from '../game/scene-subjects.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
const pose=view=>({eye:view.eye,target:view.target,fov:view.fov});
const mesh=buildCar().body.a,minimum=[Infinity,Infinity,Infinity],maximum=[-Infinity,-Infinity,-Infinity];
for(let i=0;i<mesh.length;i+=11)for(let axis=0;axis<3;axis++){minimum[axis]=Math.min(minimum[axis],mesh[i+axis]);maximum[axis]=Math.max(maximum[axis],mesh[i+axis]);}
function renderedBodyWidth(view,car){
 const attitude=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(attitude.pitch),cp=Math.cos(attitude.pitch),sr=Math.sin(attitude.roll),cr=Math.cos(attitude.roll),xs=[],ys=[];
 for(const x of [minimum[0],maximum[0]])for(const y of [minimum[1],maximum[1]])for(const z of [minimum[2],maximum[2]]){
  const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,m=view.vp,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
  if(w<=0)return 0;xs.push(((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920);ys.push((.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080);
 }
 if(Math.min(...xs)<0||Math.max(...xs)>1920||Math.min(...ys)<0||Math.max(...ys)>1080||Math.max(...ys)-Math.min(...ys)<12)return 0;
 return Math.max(...xs)-Math.min(...xs);
}

test('the reported first 30 seconds use readable static field poses at 30, 60 and 120 Hz',()=>{
 const track=new Track(),obstacles=buildCity(track,'low').cameraOccluders,results=[];
 for(const fps of [30,60,120]){
  const race=new Race(track).reset(8,3,1),director=new StoryDirector(),rig=new CameraRig(),spans=[],scenePoses=new Map();
  const launch=launchCamera(track),intro=introCamera(track,race.car,10,16/9,{ids:openingShot(race).ids},race.entries);
  assert.deepEqual(pose(intro),pose(launch));race.start(true);
  let previous=null;
  for(let tick=1;tick<=3600;tick++){
   race.step(DT,rules);if(tick%(120/fps))continue;
   const before=tick%120===0?JSON.stringify(race.save()):null,shot=director.update(race,1/fps,[],rules),desired=broadcastCamera(track,race.entries,shot,16/9,obstacles);
   const view=rig.update(desired,track,race.entries,1/fps,16/9,{key:cameraShotKey(shot),obstacles});director.observe(view,race);
   assert.equal(shot.scenic,true,'automatic broadcast cannot fall back to a moving event/chase camera');
   assert.equal(view.worldFixed,true);assert.equal(!!view.panMounted,false);assert.equal(view.transitioning,false);
   assert.ok(view.sceneVisibleIds.length,`empty fixed view ${shot.cameraId} at ${race.time}`);
   const bodyPixels=Math.max(0,...race.entries.filter(entry=>view.sceneVisibleIds.includes(entry.id)).map(entry=>renderedBodyWidth(view,entry.car)));
   assert.ok(bodyPixels>=48,`the actual drawn body is too small: ${shot.cameraId} at ${race.time}, ${bodyPixels.toFixed(2)}px`);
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

test('an automatic selected car uses its fixed road camera while explicit tracking remains opt-in',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),director=new StoryDirector();race.start(true);
 while(race.time<20)race.step(DT,rules);
 director.lock([5,2]);const before=JSON.stringify(race.save()),shot=director.update(race,0,[],rules),primary=race.entries[5];
 assert.equal(shot.scenic,true);assert.equal(shot.worldFixed,true);assert.equal(shot.locked,false);assert.ok(['trackside','junction'].includes(shot.mode));
 assert.equal(shot.ids[0],5);assert.ok(primary.car.s>=shot.sceneRange.start&&primary.car.s<=shot.sceneRange.end,'the chosen installation covers the editorial subject’s road');
 assert.equal(JSON.stringify(race.save()),before);
 for(const mode of ['chase','pair','junction']){const manual=director.lock([5,2],{mode}).update(race);assert.equal(manual.mode,mode);assert.equal(manual.locked,true);assert.equal(!!manual.scenic,false);assert.deepEqual(manual.ids,[5,2]);}
 const restored=director.lock([5,2]).update(race);assert.equal(restored.worldFixed,true);assert.equal(restored.scenic,true);assert.equal(restored.locked,false);
});

test('the two native crest failures cannot advertise cars hidden by the rendered pavement',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders;
 const fixtures=obstacles.filter(obstacle=>!['road-surface','road-ramp'].includes(obstacle.kind));
 assert.ok(fixtures.length<obstacles.length,'main ribbons, blended fork mouths and ramps participate in camera visibility');
 race.start(true);
 for(const sample of [
  {tick:1264,id:'relay-365',eye:[75,17.47256780730465,-263.6],target:[223.10486883261842,25.454250659153836,-250.2520674451181],fov:12},
  {tick:3764,id:'relay-1245',eye:[-99.74836306935879,16.769521542460375,273.6],target:[19.197550336420022,24.216846534954954,248.44798224218084],fov:23.68}
 ]){
  while(Math.round(race.time/DT)<sample.tick)race.step(DT,rules);
  const anchor=cameraStations(track).find(camera=>camera.id===sample.id),original=anchor.optics,shot={id:`native:${sample.id}`,scenic:true,mode:'trackside',cameraId:anchor.id,sceneRange:scenicCameraPlan(track,anchor),ids:race.rank().slice(0,2).map(e=>e.id)};
  try{
   anchor.optics=sample;
   const oldVisibility=broadcastCamera(track,race.entries,shot,16/9,fixtures),actualVisibility=broadcastCamera(track,race.entries,shot,16/9,obstacles);
   const hidden=oldVisibility.sceneVisibleIds.filter(id=>!actualVisibility.sceneVisibleIds.includes(id));
   assert.ok(hidden.length>=2,`${sample.id}: the native crest actually hides the bodies that the old fixture-only model advertised`);
   const presented=bindSceneSubjects(race.entries,shot,actualVisibility);
   assert.ok(presented.shot.ids.every(id=>!hidden.includes(id)),'a lower third may only name a car visible above the real road');
  }finally{anchor.optics=original;}
 }
});
