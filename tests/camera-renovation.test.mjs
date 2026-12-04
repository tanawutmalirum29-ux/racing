import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, DT } from '../game/physics.mjs';
import { Race } from '../game/race.mjs';
import { Camera, CameraRig, introCamera, broadcastCamera, frameCamera, buildCity, cameraObstructed, cameraShotKey, selectBroadcastAnchor, racerVisibilityPoints, racersObstructed } from '../game/renderer.mjs';
import { StoryDirector, openingShot } from '../game/story-director.mjs';
import { bindSceneSubjects } from '../game/scene-subjects.mjs';
import { INTRO_END, TIMING_START, LAUNCH } from '../game/launch.mjs';

const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const relative=(view,car)=>view.eye.map((v,i)=>v-[car.x,car.y,car.z][i]);
function visible(view,car,margin=.99){
 const m=view.vp;
 for(const x of [-1.2,1.2])for(const z of [-2.4,2.4])for(const y of [0,1.5]){
  const p=[car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),car.y+y,car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)];
  const w=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  const px=(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/w,py=(m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/w;
  assert.ok(w>0&&Math.abs(px)<margin&&Math.abs(py)<margin,`car extent outside frame: ${px}, ${py}`);
 }
}

test('ten-second opening is one continuous grid location and matches chase before GO',()=>{
 assert.equal(INTRO_END,10);assert.equal(TIMING_START+LAUNCH.window,10);
 for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback'])for(const count of [1,6,8]){
  const track=new Track(trackId),race=new Race(track).reset(count,307,1);
  // Choose the actual grid leader, which is deliberately not assumed to be CRIMSON/id0.
  const focus=race.entries.find(e=>e.grid===0),camera=new Camera(),follow=camera.update(focus.car,track,0,'chase');
  const before=JSON.stringify(race.save());
  for(const aspect of [16/9,9/16]){
   let previous=null,previousVelocity=null,maxSpeed=0,maxAcceleration=0;
   for(let frame=0;frame<=600;frame++){
    const t=frame/60,view=introCamera(track,focus.car,t,aspect,follow,race.entries);
    assert.deepEqual(view.ids,[focus.id]);assert.ok(view.vp.every(Number.isFinite));
    assert.ok(distance(view.eye,[focus.car.x,focus.car.y,focus.car.z])<75,'opening must stay on this grid, not teleport to a remote bridge');
    if(previous){const velocity=view.eye.map((v,i)=>(v-previous.eye[i])*60);maxSpeed=Math.max(maxSpeed,Math.hypot(...velocity));if(previousVelocity)maxAcceleration=Math.max(maxAcceleration,distance(velocity,previousVelocity)*60);previousVelocity=velocity;}
    previous=view;
   }
   assert.ok(maxSpeed<45,`dolly speed ${maxSpeed}`);assert.ok(maxAcceleration<65,`dolly acceleration ${maxAcceleration}`);
   const wide=introCamera(track,focus.car,LAUNCH.preview,aspect,follow,race.entries);for(const entry of race.entries)visible(wide,entry.car);
   const low=introCamera(track,focus.car,0,aspect,follow,race.entries);visible(low,focus.car);
   const last=introCamera(track,focus.car,INTRO_END,aspect,follow,race.entries);assert.deepEqual(last.eye,follow.eye);assert.deepEqual(last.target,follow.target);assert.equal(last.fov,follow.fov);
   const settled=introCamera(track,focus.car,INTRO_END-.75,aspect,follow,race.entries);assert.deepEqual(settled.eye,last.eye,'the camera settles before movement begins');
  }
  assert.equal(JSON.stringify(race.save()),before,'opening composition cannot change a seeded race');
 }
});

test('low-to-high camera moves are damped, frame-rate stable and never pass through the car',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),entry=race.entries.find(e=>e.grid===0),car=entry.car,base=new Camera().update(car,track,0,'chase');
 const low={...base,mode:'chase',ids:[entry.id]},high={...base,mode:'pair',ids:[entry.id],eye:[base.eye[0]-8,car.y+17,base.eye[2]-12],fov:68*Math.PI/180};
 const results=[];
 for(const fps of [30,60,120]){
  const rig=new CameraRig();rig.update(low,track,race.entries,0,16/9);let last=rig.view,maxStep=0;
  for(let frame=1;frame<=fps*4;frame++){
   const view=rig.update(high,track,race.entries,1/fps,16/9);assert.equal(view.cameraCut,false);
   const move=distance(view.eye,last.eye);maxStep=Math.max(maxStep,move*fps);if(frame===1)assert.ok(move<.30*(30/fps)**2,`mode change cannot teleport at ${fps}fps`);
   assert.ok(view.eye[1]>car.y+.9);assert.ok(distance(view.eye,[car.x,car.y+.72,car.z])>5);assert.ok(view.vp.every(Number.isFinite));last=view;
  }
  assert.ok(maxStep<21,`boom speed ${maxStep}`);assert.ok(distance(last.eye,high.eye)<.03);results.push(last);
 }
 assert.ok(distance(results[0].eye,results[2].eye)<.03);
});

test('tracking compensates real translation immediately at 220km/h without camera lag',()=>{
 const track=new Track(),race=new Race(track).reset(1,3,1),car=race.car,camera=new Camera(),rig=new CameraRig();
 const entry=race.entries[0];const base=camera.update(car,track,0,'chase'),start=rig.update({...base,ids:[0],mode:'chase'},track,race.entries,0);
 const expected=relative(start,car),speed=220/3.6;
 for(let frame=0;frame<120;frame++){
  car.z+=speed/60;const shift=(frame+1)*speed/60;
  const view=rig.update({...base,eye:[base.eye[0],base.eye[1],base.eye[2]+shift],target:[base.target[0],base.target[1],base.target[2]+shift],ids:[entry.id],mode:'chase'},track,race.entries,1/60);
  // Height follows the deck floor; horizontal displacement must have no damping delay.
  const offset=relative(view,car);assert.ok(Math.abs(offset[0]-expected[0])<1e-8);assert.ok(Math.abs(offset[2]-expected[2])<1e-8);
 }
});

test('selected crane rises smoothly and actual opening-to-race handoff keeps the same racer',()=>{
 const track=new Track(),race=new Race(track).reset(8,307,1),entry=race.entries.find(e=>e.grid===0),camera=new Camera(),rig=new CameraRig();
 const car=entry.car,follow=camera.update(car,track,0,'chase'),opening=introCamera(track,car,INTRO_END,16/9,follow,race.entries);
 rig.update(opening,track,race.entries,0,16/9,{analytic:true});
 const handoff=rig.update({...follow,mode:'chase',ids:[entry.id]},track,race.entries,1/60);assert.ok(distance(handoff.eye,opening.eye)<1e-8);assert.equal(handoff.cameraCut,false);
 const crane=new Camera();let previous=null,first=null,last=null,maxRelativeStep=0;
 race.start(true);
 for(let frame=0;frame<60*6;frame++){
  race.step(DT,{intensity:1,drift:true,boost:true,technique:'auto',laps:1});race.step(DT,{intensity:1,drift:true,boost:true,technique:'auto',laps:1});
  const view=crane.update(car,track,1/60,'crane');const offset=relative(view,car);
  if(previous)maxRelativeStep=Math.max(maxRelativeStep,distance(offset,previous));previous=offset;first??=offset;last=offset;
 }
 assert.ok(last[1]>first[1]+4,'crane should actually rise, not be a renamed chase view');assert.ok(maxRelativeStep<.35,`crane jump ${maxRelativeStep}`);
});

test('pair boom lowers before Metro roof instead of snapping down at its portal',()=>{
 const track=new Track(),race=new Race(track).reset(2,3,1),rig=new CameraRig();let previous=null,maxVerticalStep=0;
 for(let frame=0;frame<480;frame++){
  for(const entry of race.entries){
   const car=entry.car,s=1980+frame+entry.id*8,p=track.at(s),lane=entry.id?2:-2;
   Object.assign(car,{x:p.x+p.rx*lane,y:p.height,z:p.z+p.rz*lane,yaw:p.yaw,s,roadS:s,roadId:'main',index:Math.round(s/track.step)});
  }
  const desired=broadcastCamera(track,race.entries,{mode:'pair',ids:[0,1]},16/9),view=rig.update(desired,track,race.entries,1/60);
  if(previous)maxVerticalStep=Math.max(maxVerticalStep,Math.abs(view.eye[1]-previous.eye[1]));
  assert.equal(view.cameraCut,frame===0);previous=view;
 }
 assert.ok(maxVerticalStep<.15,`the moving boom dropped ${maxVerticalStep}m in one 60Hz frame`);
});

// Exercise the actual generated gantries/buildings, not just ideal endpoints.
test('first director handoffs keep both named cars visible and avoid safety-cut chatter',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),director=new StoryDirector(),camera=new Camera(),rig=new CameraRig(),world=buildCity(track,'low');
 const rules={intensity:1,drift:true,boost:true,technique:'auto',laps:1};let shot=openingShot(race),focus=race.entries[shot.ids[0]].car;
 const follow=frameCamera({...camera.update(focus,track,0,'chase'),...shot},race.entries);
 rig.update(introCamera(track,focus,INTRO_END,16/9,follow,race.entries),track,race.entries,0,16/9,{analytic:true});race.start(true);
 let key='',anchor=null,clearCorridor=false,avoidancePreset=null;const cuts=[];
 for(let frame=0;frame<60*16;frame++){
  race.step(DT,rules);race.step(DT,rules);shot=director.update(race,1/60,[],rules);focus=race.entries[shot.ids[0]].car;
  const moving=frameCamera({...camera.update(focus,track,1/60,'chase'),...shot,mode:'chase'},race.entries);
  const broadcast=['pair','junction','finish','trackside'].includes(shot.mode),next=cameraShotKey(shot);
  if(key!==next){key=next;anchor=broadcast?selectBroadcastAnchor(track,race.entries,shot):null;clearCorridor=false;avoidancePreset=null;}
  const desired=broadcast?broadcastCamera(track,race.entries,{...shot,cameraId:anchor?.id,clearCorridor,avoidancePreset},16/9,world.cameraOccluders):moving;
  if(desired.obstructionAvoided){clearCorridor=true;avoidancePreset=desired.avoidancePreset;}
  const view=rig.update(desired,track,race.entries,1/60,16/9,{key,obstacles:world.cameraOccluders});
  if(view.cameraCut)cuts.push({time:race.time,reason:view.cutReason});
  const presented=bindSceneSubjects(race.entries,shot,view);
  assert.ok(presented.shot.ids.length,'a scenic handoff must have real visible subjects');
  for(const id of presented.shot.ids){const car=race.entries[id].car;visible(view,car,.99);assert.equal(cameraObstructed(view.eye,[car.x,car.y+.8,car.z],world.cameraOccluders),false,'the actual camera and bound HUD may not announce a car through a building');}
 }
 assert.ok(cuts.some(c=>c.reason==='scene-change'),'entering a mounted scene gets one clean intentional cut');
 for(let i=1;i<cuts.length;i++)assert.ok(cuts[i].time-cuts[i-1].time>.4,'safety fallback cannot alternate heights in adjacent frames');
});

test('manual side-to-crane transition holds the same visible pair without a mode cut',()=>{
 const track=new Track(),race=new Race(track).reset(2,3,1),camera=new Camera(),rig=new CameraRig(),world=buildCity(track,'low'),ids=[0,1],car=race.car;
 let previous=null;const cuts=[];
 for(let frame=0;frame<60*7;frame++){
  const mode=frame<60?'side':'crane';
  const desired=frameCamera({...camera.update(car,track,1/60,mode),mode,ids},race.entries);
  const view=rig.update(desired,track,race.entries,1/60,16/9,{key:mode,obstacles:world.cameraOccluders});
  for(const entry of race.entries)visible(view,entry.car,.99);
  if(frame&&view.cameraCut)cuts.push(frame);
  if(previous)assert.ok(distance(view.eye,previous.eye)<.35,'changing camera mode cannot reset its eye');previous=view;
 }
 assert.deepEqual(cuts,[]);
});

function bodyScreenBounds(view,car){
 const m=view.vp,points=[];
 for(const x of [-1.2,1.2])for(const z of [-2.4,2.4])for(const y of [0,1.5]){
  const p=[car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),car.y+y,car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)],w=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  points.push({x:(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/w,y:(m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/w});
 }
 return {bottomPixels:(.5-Math.min(...points.map(p=>p.y))/2)*1080};
}

test('CI101 grid reveal clears the real gantry and traffic bodies through a continuous horizon',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),world=buildCity(track,'low'),before=JSON.stringify(race.save());
 const normal=v=>v.map(x=>x/Math.hypot(...v)),angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,a.reduce((sum,x,i)=>sum+x*b[i],0))))*180/Math.PI;
 // Actual CI protagonists plus both manually selected rear-grid cars.
 for(const selectedIds of [openingShot(race).ids,[0],[5]]){
  const id=selectedIds[0],focus=race.entries[id],shot=openingShot(race,selectedIds),follow=frameCamera({...new Camera().update(focus.car,track,0,'chase'),...shot},race.entries);let previous=null;
  for(let frame=0;frame<=600;frame++){
   const time=frame/60,view=introCamera(track,focus.car,time,16/9,follow,race.entries),direction=normal(view.target.map((v,i)=>v-view.eye[i])),right=normal([direction[2],0,-direction[0]]);
   visible(view,focus.car,.99);assert.ok(Math.hypot(direction[0],direction[2])>.3,'opening cannot approach the vertical lookAt singularity');
   if(previous){assert.ok(angle(direction,previous.direction)<2,`${focus.name} at ${time}s: look direction step ${angle(direction,previous.direction)}°`);assert.ok(angle(right,previous.right)<2.5,`${focus.name} at ${time}s: horizon step ${angle(right,previous.right)}°`);}
   previous={direction,right};
   const reveal=time>=3.75&&time<=4.45,selected=reveal?race.entries:[focus];
   for(const entry of selected){
    if(reveal)visible(view,entry.car,.99);
    assert.equal(racersObstructed(view.eye,[entry],world.cameraOccluders),false,`gantry/pole occludes ${entry.name} at ${time}s`);
    const traffic=race.entries.filter(other=>other!==entry).map(other=>({center:[other.car.x,other.car.y+.65,other.car.z],half:[1.05,.65,2.2],yaw:other.car.yaw}));
    for(const target of racerVisibilityPoints(entry.car))assert.equal(cameraObstructed(view.eye,target,traffic),false,`foreground car occludes ${entry.name} at ${time}s`);
   }
   if(time<LAUNCH.preview)assert.ok(bodyScreenBounds(view,focus.car).bottomPixels<740,'hero body must stay above the opening title at y760');
  }
  const last=introCamera(track,focus.car,INTRO_END,16/9,follow,race.entries);assert.deepEqual(last.eye,follow.eye);assert.deepEqual(last.ids,selectedIds);
 }
 assert.equal(JSON.stringify(race.save()),before,'visibility composition cannot change grid, physics or AI state');
});

test('actual CI101 trackside lamp crossing is detected across the fascia and corrected',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),world=buildCity(track,'low'),rules={intensity:1,drift:true,boost:true,technique:'auto',laps:1};race.start(true);
 while(race.time+DT/2<13.616666666666534)race.step(DT,rules);
 const ids=[4,7],selected=ids.map(id=>race.entries[id]);
 // Eye/target/FOV captured in CI101 browser-renovation.json for after-trackside.png.
 const old={eye:[286.30092654978665,30.395262054131734,-113.15112735231529],target:[299.73644191317544,28.30131668765959,-127.77263215283597],fov:.9497659758342982,mode:'trackside',ids};
 const lamps=world.cameraOccluders.filter(o=>o.kind==='street-lamp-pole'||o.kind==='street-lamp-arm');
 assert.ok(lamps.length>100);assert.equal(racersObstructed(old.eye,selected,lamps),true,'the exact observed pole crossing must be reproducible');
 const desired=broadcastCamera(track,race.entries,{mode:'trackside',ids},16/9,world.cameraOccluders),rig=new CameraRig();
 rig.update(old,track,race.entries,0,16/9,{analytic:true});const view=rig.update(desired,track,race.entries,1/60,16/9,{key:'trackside',obstacles:world.cameraOccluders});
 assert.equal(racersObstructed(view.eye,selected,world.cameraOccluders),false);for(const entry of selected)visible(view,entry.car,.99);
 const held=broadcastCamera(track,race.entries,{mode:'trackside',ids,fixedCameraOffset:desired.fixedCameraOffset},16/9,world.cameraOccluders);
 assert.deepEqual(held.eye,desired.eye,'a clear fixed shoulder should hold its side rather than alternate at each pole');
});
