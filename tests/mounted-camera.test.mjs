import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {StoryDirector,scenicCameraPlan,cameraStations} from '../game/story-director.mjs';
import {finishRunoutView,FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';
import {Camera,CameraRig,frameCamera,broadcastCamera,buildCity,cameraShotKey,racersObstructed,tunnelExposure} from '../game/renderer.mjs';
import {bindSceneSubjects} from '../game/scene-subjects.mjs';
import {bodyInFrame,tunnelTriangles,tunnelRayHit} from './tunnel-camera-fixture.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'},reports=[];
const delta=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const widthOnScreen=(view,car)=>{
 const m=view.vp,values=[];
 for(const x of [-1.2,1.2])for(const z of [-2.4,2.4]){
  const X=car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),Y=car.y+.8,Z=car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw),w=m[3]*X+m[7]*Y+m[11]*Z+m[15];values.push((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w);
 }
 return (Math.max(...values)-Math.min(...values))/2;
};

for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback'])test(`${trackId}: surveyed field cameras remain still and show all eight actual finish crossings`,()=>{
 const track=new Track(trackId),race=new Race(track).reset(8,3,1),replay=new RaceReplay(track,{rules}).begin(race),director=new StoryDirector(),rig=new CameraRig(),obstacles=buildCity(track,'low').cameraOccluders;
 const triangles=trackId==='neon-rush'?tunnelTriangles(track):[],scenes=new Map(),crossings=new Set();let firstFinishView=null,lastFinishView=null,finishShot=null,checks=0,minimumCrossingWidth=1,minimumFieldBodyDepth=Infinity;
 race.start(true);
 for(let tick=1;!race.done&&tick<180*120;tick++){
  replay.record(race,race.step(DT,rules));if(tick%2)continue;
  const presentation=finishRunoutView(race),shot=director.update(presentation,1/60,replay.events.slice(-24),rules);if(!shot.scenic)continue;
  const before=tick%120===0?JSON.stringify(race.save()):null;
  const desired=broadcastCamera(track,presentation.entries,shot,16/9,obstacles),view=rig.update(desired,track,presentation.entries,1/60,16/9,{key:cameraShotKey(shot),obstacles});
  director.observe(view,presentation);
  assert.equal(view.mounted,true);assert.equal(view.sceneId,shot.id);assert.deepEqual(view.ids,shot.ids);assert.equal(view.cameraId,shot.cameraId);
  const item=scenes.get(shot.id)??{cameraId:shot.cameraId,sceneId:shot.id,finishSession:!!shot.finishSession,range:shot.sceneRange,start:race.time,end:race.time,frames:0,empty:0,cuts:0,eye:view.eye,target:view.target,sceneStation:view.sceneStation,visible:0,subjects:new Set(),firstVisibleTime:null,maxEyeDelta:0,maxAimDelta:0,maxFovRate:0,lastFov:view.fov,lastPreset:view.mountPreset,lastEye:view.eye};
  if(item.frames){item.maxEyeDelta=Math.max(item.maxEyeDelta,delta(view.eye,item.eye));item.maxAimDelta=Math.max(item.maxAimDelta,delta(view.target,item.target));item.maxFovRate=Math.max(item.maxFovRate,Math.abs(view.fov-item.lastFov)*60);if(!shot.finishSession){assert.deepEqual(view.eye,item.eye);assert.deepEqual(view.target,item.target);assert.equal(view.fov,item.lastFov);assert.equal(view.worldFixed,true);}if(view.mountPreset===item.lastPreset){assert.equal(view.cameraCut,false,'a held physical mount must not cut for badge changes');assert.deepEqual(view.eye,item.lastEye);}else assert.equal(view.cameraCut,true,'a new surveyed receiving mount requires a deliberate cut');}
  item.lastFov=view.fov;item.lastPreset=view.mountPreset;item.lastEye=view.eye;item.frames++;item.end=race.time;item.cuts+=Number(view.cameraCut);item.empty+=Number(!view.sceneVisibleIds.length);item.visible+=view.sceneVisibleIds.length;if(view.sceneVisibleIds.length)item.firstVisibleTime??=race.time;
  assert.ok(view.sceneVisibleIds.length,`${shot.cameraId} at ${race.time}: director entered an empty scene`);
  if(view.worldFixed){
   assert.equal(view.nearClip,1,'installed field cameras reserve depth precision without changing manual or finish optics');
   for(const entry of presentation.entries.filter(e=>view.sceneVisibleIds.includes(e.id))){
    const c=entry.car,m=view.vp,depth=m[3]*c.x+m[7]*(c.y+.8)+m[11]*c.z+m[15]-3.25;
    // A 3.25 m sphere encloses the whole rotated body, including the visual
    // airborne pitch and suspension travel omitted by the flat road probes.
    minimumFieldBodyDepth=Math.min(minimumFieldBodyDepth,depth);
    assert.ok(depth>view.nearClip,`${shot.cameraId}: a complete visible body must stay beyond the fixed near plane`);
   }
  }
  const bound=bindSceneSubjects(presentation.entries,shot,view);assert.ok(bound.shot.ids.length,'real scene has an on-screen HUD subject');
  for(const id of bound.shot.ids){
   item.subjects.add(id);const e=presentation.entries.find(e=>e.id===id);assert.ok(bodyInFrame(view,e.car,.98),'complete HUD body must be inside the actual projection');assert.equal(racersObstructed(view.eye,[e],obstacles),false,'named car must not be behind a solid fixture');
   if(triangles.length)assert.equal(tunnelRayHit(view.eye,[e.car.x,e.car.y+.9,e.car.z],triangles),null,'independent tunnel roof/wall oracle');
  }
  assert.ok(Number.isFinite(tunnelExposure(track,view.sceneStation)),'exposure follows the active physical camera station');
  scenes.set(shot.id,item);
  if(shot.finishSession){
   firstFinishView??=view;lastFinishView=view;finishShot=shot;
   assert.deepEqual(view.eye,firstFinishView.eye);
   for(const e of presentation.entries){const lineDistance=e.status==='finished'?e.car.s:track.length-e.car.s;if(lineDistance<5&&lineDistance>=0){assert.ok(view.sceneVisibleIds.includes(e.id),`${trackId}: ${e.name} crossing is obscured or clipped`);crossings.add(e.id);minimumCrossingWidth=Math.min(minimumCrossingWidth,widthOnScreen(view,e.car));}}
  }
  if(before){assert.equal(JSON.stringify(race.save()),before,'scene/visibility evaluation must not mutate the scored race');checks++;}
 }
 assert.equal(race.done,true);assert.equal(crossings.size,8);assert.ok(minimumCrossingWidth>.027,'finish bodies must occupy at least 2.7% of the 1920-wide master at the line');
 const expected=new Set(cameraStations(track).map(c=>c.id));assert.ok([...scenes.values()].every(s=>expected.has(s.cameraId)));assert.ok(scenes.size>=track.cameras.length,'the action is relayed through more than the old landmark-only network');
 for(const s of scenes.values())assert.ok(s.cuts>=1);
 for(const scene of [...scenes.values()].filter(s=>!s.finishSession)){assert.equal(scene.maxEyeDelta,0);assert.equal(scene.maxAimDelta,0);assert.equal(scene.maxFovRate,0,'neither passing cars nor changed HUD subjects may rotate or zoom the fixed road view');}
 assert.ok([...scenes.values()].some(s=>s.subjects.size>2),'at least one mount receives more than two racers without being reselected');
 assert.equal([...scenes.values()].filter(s=>s.finishSession).length,1);
 const before=JSON.stringify(race.save());
 for(let frame=0;frame<=Math.ceil(FINISH_HOLD_SECONDS*60);frame++){
  const postFinishSeconds=Math.min(FINISH_HOLD_SECONDS,frame/60);
  const presentation=finishRunoutView(race,{postFinishSeconds}),shot=director.update(presentation,1/60,[],rules),desired=broadcastCamera(track,presentation.entries,shot,16/9,obstacles),view=rig.update(desired,track,presentation.entries,1/60,16/9,{key:cameraShotKey(shot),obstacles});
  assert.equal(shot.id,finishShot.id);if(postFinishSeconds<1.2){assert.deepEqual(view.eye,lastFinishView.eye);assert.equal(view.cameraCut,false);}else assert.equal(view.finishStage,'parking');assert.ok(view.sceneVisibleIds.length);if(postFinishSeconds===FINISH_HOLD_SECONDS)assert.ok(view.sceneVisibleIds.includes(race.rank().at(-1).id),'show the final car in the parked field');
 }
 assert.equal(JSON.stringify(race.save()),before);assert.ok(checks>20);
 reports.push({trackId,seed:3,count:8,rules,renderCadence:'60 Hz derived from 120 Hz fixed physics',finishTimes:race.rank().map(e=>({id:e.id,name:e.name,time:e.finishTime,tick:Math.round(e.finishTime/DT)})),crossings:[...crossings],minimumCrossingWidth,minimumFieldBodyDepth,mutationChecks:checks,scenes:[...scenes.values()].map(({lastFov,subjects,...s})=>({...s,subjects:[...subjects]}))});
});

test('manual finish lock preserves the place while selected identities and reasons change',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders,rig=new CameraRig(),anchor=track.cameras.find(c=>c.kind==='finish');let original=null;
 for(const ids of [[7,4],[0,5],[3,1],[7]]){
  const shot={id:`locked:finish:${ids.join(':')}`,mode:'finish',cameraId:anchor.id,ids,reason:ids.join(' / '),locked:true},desired=broadcastCamera(track,race.entries,shot,16/9,obstacles),view=rig.update(desired,track,race.entries,1/60,16/9,{key:cameraShotKey(shot),obstacles});
  assert.equal(view.mounted,true);assert.deepEqual(view.ids,ids);assert.deepEqual(view.offscreenIds,ids.filter(id=>!view.sceneVisibleIds.includes(id)));
  if(original){assert.equal(view.cameraCut,false);assert.deepEqual(view.eye,original.eye);assert.deepEqual(view.target,original.target);assert.equal(view.sceneId,original.sceneId);}original=view;
 }
 const shot={mode:'finish',ids:[7,4],locked:true},view=broadcastCamera(track,race.entries,shot,16/9,obstacles),bound=bindSceneSubjects(race.entries,shot,view,{automatic:false});assert.deepEqual(bound.shot.ids,[7,4],'manual requested identities must not be silently replaced');
});

test('mount solutions do not depend on selected HUD car, render cadence or caller iteration order',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders;
 for(const anchor of track.cameras){
  const shot={scenic:true,id:`test:${anchor.id}`,mode:anchor.kind==='finish'?'finish':'trackside',cameraId:anchor.id,sceneRange:scenicCameraPlan(track,anchor),ids:[0]},a=broadcastCamera(track,race.entries,shot,16/9,obstacles),b=broadcastCamera(track,[...race.entries].reverse(),{...shot,ids:[7,3]},16/9,obstacles);
  assert.deepEqual(a.eye,b.eye);assert.deepEqual(a.target,b.target);assert.equal(a.fov,b.fov);assert.equal(a.sceneStation,b.sceneStation);
  for(const dt of [1/60,.25,1/15]){const rig=new CameraRig();for(let i=0;i<4;i++){const v=rig.update(i%2?a:b,track,race.entries,dt,16/9,{key:shot.id,obstacles});assert.deepEqual(v.eye,a.eye);assert.deepEqual(v.target,a.target);assert.equal(v.cameraCut,i===0);}}
 }
});

test('Neon jump and hairpin receivers stay readable without rapid mount swaps on the reported alternative grids',()=>{
 const track=new Track(),obstacles=buildCity(track,'low').cameraOccluders;
 for(const [seed,intensity] of [[91,.7],[307,.86]]){
  const race=new Race(track).reset(8,seed,intensity),director=new StoryDirector(),rig=new CameraRig(),moving=new Camera(),localRules={...rules,intensity};
  let lastCut=-Infinity,hairpinEye=null,hairpinFrames=0,descentFrames=0;race.start(true);
  for(let tick=1;race.time<42;tick++){
   race.step(DT,localRules);if(tick%12)continue;
   const shot=director.update(race,.1,[],localRules),focus=race.entries.find(e=>e.id===shot.ids[0]).car;
   const desired=shot.scenic?broadcastCamera(track,race.entries,shot,16/9,obstacles):frameCamera({...moving.update(focus,track,.1,'chase'),mode:'chase',ids:shot.ids},race.entries);
   const view=rig.update(desired,track,race.entries,.1,16/9,{key:cameraShotKey(shot),obstacles});director.observe(view,race);
   if(view.cameraCut){if(race.time>=29&&shot.scenic)assert.ok(race.time-lastCut>=.399,`seed${seed}: receiving cameras cut again after${(race.time-lastCut).toFixed(3)}s at${race.time.toFixed(3)}s`);lastCut=race.time;}
   if(race.time<29||!shot.scenic)continue;
   assert.ok(view.sceneVisibleIds.length,`seed${seed}: empty ${shot.cameraId}`);assert.ok(view.maximumBodyWidth>=.025,'at least one complete car remains readable in the master');
   if(shot.cameraId==='relay-1370')descentFrames++;
   if(shot.cameraId==='hairpin-merge'){hairpinFrames++;assert.equal(view.worldFixed,true);hairpinEye??=view.eye;assert.deepEqual(view.eye,hairpinEye,'the surveyed hairpin view keeps its optical position through both routes');}
  }
  assert.ok(hairpinFrames>10&&descentFrames>10,'exercise the actual descents and both branch routes');
 }
});

// Reproduce the sparse native capture window from CI #115, not just the
// +/-5 m used by the line readability check. The reference clock is the
// immutable official crossing; all intermediate poses use the real runout.
test('Neon finish pan covers every racer through the native crossing allowance',()=>{
 const track=new Track('neon-rush'),obstacles=buildCity(track,'low').cameraOccluders,anchor=track.cameras.find(c=>c.kind==='finish');
 const shot={id:'neon-rush:finish:1',mode:'finish',cameraId:anchor.id,scenic:true,finishSession:true,sceneRange:scenicCameraPlan(track,anchor),coverageFollow:true,ids:[]};
 for(const [seed,count,intensity] of [[3,8,1],[3,6,.7],[91,8,.86],[307,6,.86],[11,8,1]]){
  const rules={laps:1,intensity,drift:true,boost:true,technique:'auto'},race=new Race(track).reset(count,seed,intensity),trace=[];
  race.start(true);let session=false,tick=0,first=null;
  const sample=(postFinishSeconds=0)=>{
   const presented=finishRunoutView(race,{postFinishSeconds}),view=broadcastCamera(track,presented.entries,{...shot,presentationTime:presented.presentationTime??race.time},16/9,obstacles);
   first??=view;
   assert.deepEqual(view.eye,first.eye);
   if(!race.done)assert.ok(view.sceneVisibleIds.length, 'the mounted finish scene must not be empty');
   trace.push({time:race.time+postFinishSeconds,ids:[...view.sceneVisibleIds],entries:presented.entries.map(e=>({id:e.id,status:e.status,s:e.car.s,width:widthOnScreen(view,e.car)}))});
  };
  while(!race.done&&tick<180*120){
   race.step(DT,rules);tick++;
   session||=race.entries.some(e=>e.status==='finished'||e.car.s>=track.length-120);
   if(session&&(tick%4===0||race.done))sample();
  }
  assert.equal(race.done,true);for(let n=1;n<=34;n++)sample(n/30);
  for(const entry of race.rank()){
   const near=trace.filter(f=>Math.abs(f.time-entry.finishTime)<=1.1+DT);
   assert.ok(near.some(f=>f.time<entry.finishTime)&&near.some(f=>f.time>entry.finishTime),'sample both sides of the official crossing');
   for(const frame of near){
    assert.ok(frame.ids.includes(entry.id),`seed ${seed} ${entry.name} at ${(frame.time-entry.finishTime).toFixed(3)} s from crossing is not wholly visible`);
    const pose=frame.entries.find(e=>e.id===entry.id);
    if((pose.status==='finished'?pose.s:track.length-pose.s)<5)assert.ok(pose.width>.027,'retain the original line readability bound');
   }
  }
 }
});

after(()=>{
 if(process.env.NITRO_MOUNTED_REPORT)writeFileSync(process.env.NITRO_MOUNTED_REPORT,JSON.stringify({schema:'nitro-fury.mounted-camera.v1',sourceClip:{sha256:'db26cd328b5aa45d5cc41e3d3757062d9d002189dfbdbaf2b8c919ed703967fb',videoSeconds:[78,80,82,83,84,87]},scope:'Actual seeded races and projected geometry, not GPU pixels or physical-device FPS. The opening remains its separate ten-second continuous camera.',runs:reports},null,2));
});
