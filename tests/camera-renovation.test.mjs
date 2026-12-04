import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, DT } from '../game/physics.mjs';
import { Race } from '../game/race.mjs';
import { Camera, CameraRig, introCamera, launchCamera, broadcastCamera, frameCamera, buildCity, cameraObstructed, cameraShotKey, selectBroadcastAnchor, racerVisibilityPoints, racersObstructed } from '../game/renderer.mjs';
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

test('ten-second opening introduces four distinct local road features, scans every grid row, and settles before GO',()=>{
 assert.equal(INTRO_END,10);assert.equal(TIMING_START+LAUNCH.window,10);
 for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback'])for(const count of [1,6,8]){
  const track=new Track(trackId),race=new Race(track).reset(count,307,1),focus=race.entries.find(e=>e.grid===0),follow=new Camera().update(focus.car,track,0,'chase'),before=JSON.stringify(race.save());
  for(const aspect of [16/9,9/16]){
   const seen=new Set(),courseViews=new Map(),stages=new Set();let previous=null;
   for(let frame=0;frame<=600;frame++){
    const t=frame/60,view=introCamera(track,focus.car,t,aspect,follow,race.entries);
    assert.deepEqual(view.ids,[focus.id]);assert.ok(view.vp.every(Number.isFinite));stages.add(view.introStage);
    if(view.introStage.startsWith('course-')){
     const views=courseViews.get(view.introStage)??[];views.push(view);courseViews.set(view.introStage,views);
     assert.deepEqual(view.featuredIds,[]);assert.ok(view.introTitle&&view.introCaption,'each vignette names the actual local feature');
     assert.ok(view.introRoadRange.end-view.introRoadRange.start<420,'one shot explains a local stretch instead of the entire map');
     assert.ok(distance(view.eye,view.target)<250,'road features fill a local composition');
     assert.ok(view.eye[1]-track.at(view.sceneStation).height<65,'the opening does not become a whole-city aerial');
    }
    if(view.introStage==='grid')for(const id of view.featuredIds){seen.add(id);visible(view,race.entries.find(e=>e.id===id).car,.99);}
    if(previous&&previous.introStage===view.introStage)assert.ok(distance(view.eye,previous.eye)<4,'motion within a deliberate shot stays continuous');
    previous=view;
   }
   assert.deepEqual([...stages],['course-corner','course-feature','course-descent','course-shortcut','grid','focus']);
   assert.equal(courseViews.size,4);
   for(const views of courseViews.values()){
    assert.ok(distance(views[0].eye,views.at(-1).eye)>1&&distance(views[0].eye,views.at(-1).eye)<1.5,'a short deliberate dolly shows depth without flying over the map');
    assert.equal(views[0].fov,views.at(-1).fov,'each local shot holds its lens');
   }
   assert.equal(new Set([...courseViews.values()].map(views=>views[0].introCameraId)).size,4,'four actual locations, not repeated angles at the same two points');
   assert.deepEqual([...seen].sort(),race.entries.map(e=>e.id).sort(),'front-to-rear pass must introduce every row');
   const last=introCamera(track,focus.car,INTRO_END,aspect,follow,race.entries),installed=launchCamera(track,aspect);assert.deepEqual(last.eye,installed.eye);assert.deepEqual(last.target,installed.target);assert.equal(last.fov,installed.fov);
   const settled=introCamera(track,focus.car,7,aspect,follow,race.entries);assert.deepEqual(settled.eye,last.eye,'the complete 3–2–1 countdown uses a still camera');
  }
  assert.equal(JSON.stringify(race.save()),before);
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

test('countdown-to-race uses the same installed start view and the manual crane still rises smoothly',()=>{
 const track=new Track(),race=new Race(track).reset(8,307,1),entry=race.entries.find(e=>e.grid===0),camera=new Camera(),rig=new CameraRig();
 const car=entry.car,follow=camera.update(car,track,0,'chase'),opening=introCamera(track,car,INTRO_END,16/9,follow,race.entries);
 rig.update(opening,track,race.entries,0,16/9,{analytic:true});
 const handoff=rig.update(broadcastCamera(track,race.entries,openingShot(race),16/9),track,race.entries,1/60);assert.ok(distance(handoff.eye,opening.eye)<1e-8);assert.deepEqual(handoff.target,opening.target);assert.equal(handoff.fov,opening.fov);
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
  if(view.cameraCut)cuts.push({time:race.time,reason:view.cutReason,cameraId:view.cameraId,preset:view.mountPreset});
  const presented=bindSceneSubjects(race.entries,shot,view);director.observe(presented.view,race);
  assert.ok(presented.shot.ids.length,'a scenic handoff must have real visible subjects');
  for(const id of presented.shot.ids){const car=race.entries[id].car;visible(view,car,.99);assert.equal(cameraObstructed(view.eye,[car.x,car.y+.8,car.z],world.cameraOccluders),false,'the actual camera and bound HUD may not announce a car through a building');}
 }
 assert.ok(cuts.some(c=>c.reason==='scene-change'),'entering a mounted scene gets one clean intentional cut');
 for(let i=1;i<cuts.length;i++)assert.ok(cuts[i].time-cuts[i-1].time>.4,'safety fallback cannot alternate heights in adjacent frames: '+JSON.stringify(cuts));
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

test('course tour and front-to-rear grid pass keep their declared subjects clear of real fixtures',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),world=buildCity(track,'low'),before=JSON.stringify(race.save());
 for(const selectedIds of [openingShot(race).ids,[0],[5]]){
  const focus=race.entries.find(e=>e.id===selectedIds[0]),shot=openingShot(race,selectedIds),follow=frameCamera({...new Camera().update(focus.car,track,0,'chase'),...shot},race.entries);let previous=null;
  for(let frame=0;frame<=600;frame++){
   const time=frame/60,view=introCamera(track,focus.car,time,16/9,follow,race.entries),direction=view.target.map((v,i)=>v-view.eye[i]),length=Math.hypot(...direction);
   assert.ok(Math.hypot(direction[0],direction[2])/length>.2,'the camera never looks vertically down through a horizon singularity');
   if(!view.introStage.startsWith('course-'))for(const id of view.featuredIds){const entry=race.entries.find(e=>e.id===id);visible(view,entry.car,.99);assert.equal(racersObstructed(view.eye,[entry],world.cameraOccluders),false,`opening fixture occludes ${entry.name} at ${time}s`);}
   previous=view;
  }
  const last=introCamera(track,focus.car,INTRO_END,16/9,follow,race.entries);assert.deepEqual(last.eye,launchCamera(track).eye);assert.deepEqual(last.ids,selectedIds);
 }
 assert.equal(JSON.stringify(race.save()),before);
});

test('countdown is exactly stationary at 30, 60 and 120 Hz while complete featured cars remain visible',()=>{
 // Production renders one 16:9 master. Its portrait opening preserves that
 // whole scene; the native review separately checks the 9:16 exported frame.
 const aspect=16/9;
 for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback']){
  const track=new Track(trackId),world=buildCity(track,'low');
  for(const seed of [3,307]){
   const race=new Race(track).reset(8,seed,1),before=JSON.stringify(race.save());
   for(const selectedIds of [openingShot(race).ids,[0],[5]]){
    const focus=race.entries.find(e=>e.id===selectedIds[0]),shot=openingShot(race,selectedIds);
    const follow=frameCamera({...new Camera().update(focus.car,track,0,'chase',aspect),...shot},race.entries,aspect);
    const installed=launchCamera(track,aspect);
    for(const fps of [30,60,120])for(let frame=0;frame<=fps*3;frame++){
     const time=7+frame/fps,view=introCamera(track,focus.car,time,aspect,follow,race.entries),context=`${trackId} seed${seed} ids${selectedIds} ${fps}Hz t${time}`;
     assert.deepEqual(view.eye,installed.eye,context);assert.deepEqual(view.target,installed.target,context);assert.equal(view.fov,installed.fov,context);assert.equal(view.worldFixed,true,context);
     assert.ok(view.featuredIds.length>0,`a still countdown retains a visible featured car: ${context}`);
     assert.ok(distance(view.eye,view.target)>=6.5-1e-7,context);
     assert.equal(cameraObstructed(view.eye,view.eye,world.cameraOccluders),false,`start camera enters a fixture: ${context}`);
     const surface=track.nearest(view.eye[0],view.eye[2],focus.car.index);
     assert.ok(view.eye[1]>surface.height+.75,`start camera crosses the road surface: ${context}`);
     for(const id of view.featuredIds){
      const entry=race.entries.find(e=>e.id===id);assert.ok(view.visibleIds.includes(id),context);visible(view,entry.car,.99);
      assert.equal(racersObstructed(view.eye,[entry],world.cameraOccluders),false,`start car is obscured by a fixture: ${context}`);
     }
    }
    const settled=introCamera(track,focus.car,9.25,aspect,follow,race.entries);
    assert.deepEqual(settled.eye,installed.eye);assert.deepEqual(settled.target,installed.target);assert.equal(settled.fov,installed.fov);
   }
   assert.equal(JSON.stringify(race.save()),before,'the opening cannot alter competitive state');
  }
 }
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
