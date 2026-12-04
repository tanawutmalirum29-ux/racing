import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {StoryDirector,cameraStations,MINIMUM_FIELD_HOLD_SECONDS} from '../game/story-director.mjs';
import {buildCity,buildCar,carPose,broadcastCamera,CameraRig,cameraShotKey} from '../game/renderer.mjs';
import {bindSceneSubjects} from '../game/scene-subjects.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
const mesh=buildCar().body.a,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
for(let i=0;i<mesh.length;i+=11)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],mesh[i+axis]);max[axis]=Math.max(max[axis],mesh[i+axis]);}
function readableBody(car,view){
 const attitude=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(attitude.pitch),cp=Math.cos(attitude.pitch),sr=Math.sin(attitude.roll),cr=Math.cos(attitude.roll),xs=[],ys=[];
 for(const x of [min[0],max[0]])for(const y of [min[1],max[1]])for(const z of [min[2],max[2]]){
  const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,m=view.vp,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
  if(w<=0)return false;xs.push(((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920);ys.push((.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080);
 }
 return Math.min(...xs)>=0&&Math.max(...xs)<=1920&&Math.min(...ys)>=0&&Math.max(...ys)<=1080&&Math.max(...xs)-Math.min(...xs)>=48&&Math.max(...ys)-Math.min(...ys)>=12;
}

test('fresh replay windows hand off an empty fixed view without waiting for normal dwell',()=>{
 const track=new Track('neon-rush'),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders;
 race.start(true);let tick=0;
 for(const [start,end] of [[14,19],[27,31],[52,56]]){
  const director=new StoryDirector(),rig=new CameraRig(),empty=[],cuts=[];let previous=null,startedAt=start;
  for(let sample=start;sample<=end+.001;sample+=.25){
   const sampleTick=Math.round(sample/DT);while(tick<sampleTick){race.step(DT,rules);tick++;}
   const state=JSON.stringify(race.save()),shot=director.update(race,.25,[],rules),desired=broadcastCamera(track,race.entries,shot,16/9,obstacles),view=rig.update(desired,track,race.entries,.25,16/9,{key:cameraShotKey(shot),obstacles});
   director.observe(view,race);assert.equal(JSON.stringify(race.save()),state,'presentation cannot change the real racing state');
   assert.equal(view.worldFixed,true);const visible=view.sceneVisibleIds??[];
   if(!race.entries.some(entry=>visible.includes(entry.id)&&readableBody(entry.car,view)))empty.push(sample);
   if(previous&&view.cameraCut){
    const dwell=sample-startedAt;cuts.push({time:sample,dwell,from:previous.cameraId,to:view.cameraId,previousVisibleIds:previous.sceneVisibleIds});
    assert.ok(dwell>=MINIMUM_FIELD_HOLD_SECONDS-1e-7||previous.sceneVisibleIds.length===0,'only an observed empty road may interrupt the normal minimum hold');startedAt=sample;
   }else if(previous){
    assert.deepEqual(view.eye,previous.eye);assert.deepEqual(view.target,previous.target);assert.equal(view.fov,previous.fov);
   }
   previous=view;
  }
  assert.ok(empty.length<=1,`${start}–${end}s fresh window leaves actual48×12px bodies unreadable at ${empty.join(', ')}`);
  if(start===14){assert.ok(cuts.some(cut=>cut.from==='relay-490'&&cut.to==='sky-choice'&&cut.dwell<MINIMUM_FIELD_HOLD_SECONDS),'the reported late relay490 seek receives the clear bend without a forced3s empty hold');}
 }
});

test('the native Terrace rock and pine occlusion cannot label hidden GOLDEN or MINT',()=>{
 const track=new Track('terrace-switchback'),race=new Race(track).reset(8,3,1),obstacles=buildCity(track,'low').cameraOccluders;
 const rural=obstacles.filter(obstacle=>['rural-stone','rural-pine'].includes(obstacle.kind));
 assert.ok(rural.some(obstacle=>obstacle.kind==='rural-stone'&&obstacle.triangles?.length),'rendered stone cone sides participate in visibility');
 assert.ok(rural.some(obstacle=>obstacle.kind==='rural-pine'&&obstacle.triangles?.length),'rendered pine foliage participates in visibility');
 race.start(true);for(let tick=0;tick<1212;tick++)race.step(DT,rules);
 const state=JSON.stringify(race.save()),anchor=cameraStations(track).find(camera=>camera.id==='brake-one'),original=anchor.optics;
 // CI124 native brake-one-middle.png at10.100s visibly placed both lower-third
 // subjects behind rocks. Preserve that measured pose/range as a negative
 // oracle independently of the replacement installation's current optics.
 const native={eye:[48.304414791796866,51.271011119536894,-81.64533214946292],target:[188.1972834696353,35.13500361394998,-144],fov:30.2};
 const shot={id:'native:terrace-brake-one-10.1',ids:[4,7],cameraId:'brake-one',scenic:true,worldFixed:true,mode:'trackside',sceneRange:{start:300,end:597.5},sceneLap:0};
 try{
  anchor.optics=native;
  const old=broadcastCamera(track,race.entries,shot,16/9,obstacles.filter(obstacle=>!rural.includes(obstacle))),actual=broadcastCamera(track,race.entries,shot,16/9,obstacles);
  assert.deepEqual(actual.eye,native.eye);assert.deepEqual(actual.target,native.target);assert.equal(actual.fov,native.fov*Math.PI/180);
  for(const id of [4,7]){
   assert.ok(old.sceneVisibleIds.includes(id),'the old fixture-only visibility really advertised the reported hidden subject');
   assert.ok(!actual.sceneVisibleIds.includes(id),'the real rock/pine surfaces must reject the hidden car');
  }
  const presented=bindSceneSubjects(race.entries,shot,actual);
  assert.ok(presented.shot.ids.every(id=>![4,7].includes(id)),'audience badges cannot identify cars hidden by terrain landmarks');
  assert.equal(JSON.stringify(race.save()),state,'occlusion and HUD binding cannot alter the competitive race');
 }finally{anchor.optics=original;}
});
