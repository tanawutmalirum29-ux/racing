import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {StoryDirector,openingShot} from '../game/story-director.mjs';
import {buildCity,buildCar,carPose,CameraRig,broadcastCamera,cameraShotKey,introCamera} from '../game/renderer.mjs';

const mesh=buildCar().body.a,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
for(let i=0;i<mesh.length;i+=11)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],mesh[i+axis]);max[axis]=Math.max(max[axis],mesh[i+axis]);}
const distance=(a,b)=>Math.hypot(...a.map((value,index)=>value-b[index]));
const aimAngle=(a,b)=>{
 const u=a.target.map((value,index)=>value-a.eye[index]),v=b.target.map((value,index)=>value-b.eye[index]);
 return Math.acos(Math.max(-1,Math.min(1,u.reduce((sum,value,index)=>sum+value*v[index],0)/(Math.hypot(...u)*Math.hypot(...v)))))*180/Math.PI;
};
function bodyWidth(view,car){
 const pose=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch),sr=Math.sin(pose.roll),cr=Math.cos(pose.roll),xs=[],ys=[];
 for(const x of [min[0],max[0]])for(const y of [min[1],max[1]])for(const z of [min[2],max[2]]){
  const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,m=view.vp,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
  if(w<=0)return 0;xs.push(((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920);ys.push((.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080);
 }
 if(Math.min(...xs)<0||Math.max(...xs)>1920||Math.min(...ys)<0||Math.max(...ys)>1080||Math.max(...ys)-Math.min(...ys)<12)return 0;
 return Math.max(...xs)-Math.min(...xs);
}

test('Race One mixes road receivers with restrained rail duels and preserves the actual final pass',()=>{
 const results=[];
 for(const hz of [30,60]){
  const track=new Track(),race=new Race(track).resetScenario(),director=new StoryDirector(),rig=new CameraRig(),obstacles=buildCity(track,'low').cameraOccluders,poses=new Map(),spans=[],tracking=new Map();
  const launch=introCamera(track,race.car,10,16/9,{ids:openingShot(race).ids},race.entries,obstacles);race.start(true);
  let key=null,preset=null,previous=null,unreadable=0,maxUnreadable=0,firstLine=null,leader=null,lastPass=null;
  const finalDuelFrames=[],strongContacts=[],readableContacts=[];
  for(let tick=1;tick<=120*85&&!race.done;tick++){
   const events=race.step(DT,race.scenario.rules),nextLeader=race.rank()[0].id;
   if(leader!==null&&nextLeader!==leader)lastPass={time:race.time,ids:[leader,nextLeader]};leader=nextLeader;
   for(const event of events)if(event.type==='contact'&&event.impact>=5)strongContacts.push({...event,time:race.time});
   if(tick%(120/hz))continue;
   const before=tick%120===0?JSON.stringify(race.save()):null,shot=director.update(race,1/hz,[],race.scenario.rules),next=cameraShotKey(shot);
   if(next!==key){key=next;preset=null;spans.push({time:race.time,id:key,tracking:!!shot.cinematicTracking});}
   const desired=broadcastCamera(track,race.entries,{...shot,avoidancePreset:preset},16/9,obstacles);if(desired.obstructionAvoided)preset=desired.avoidancePreset;
   const view=rig.update(desired,track,race.entries,1/hz,16/9,{key,obstacles});director.observe(view,race);
   assert.ok(view.vp.every(Number.isFinite));
   const pixels=Math.max(0,...race.entries.filter(entry=>view.sceneVisibleIds.includes(entry.id)).map(entry=>bodyWidth(view,entry.car)));
   unreadable=pixels>=48?0:unreadable+1/hz;maxUnreadable=Math.max(maxUnreadable,unreadable);
   if(view.worldFixed){const prior=poses.get(view.sceneId);if(prior){assert.deepEqual(view.eye,prior.eye);assert.deepEqual(view.target,prior.target);assert.equal(view.fov,prior.fov);}else poses.set(view.sceneId,view);}
   if(view.cinematicTracking){
    if(previous?.cinematicTracking&&!view.cameraCut)assert.ok(aimAngle(previous,view)*hz<45,`${key} turns too quickly at ${race.time.toFixed(3)}s`);
    assert.ok(pixels>=80,`${key} must show contact detail at ${race.time.toFixed(3)}s, got ${pixels.toFixed(1)}px`);
    const subject=race.entries.find(entry=>entry.id===shot.ids[0]);
    assert.ok(view.visibleIds.includes(subject.id)&&bodyWidth(view,subject.car)>=80,`${key} must keep its named subject readable at ${race.time.toFixed(3)}s`);
    const record=tracking.get(key)??{fov:view.fov,firstEye:view.eye,lastEye:view.eye,cuts:0};
    assert.ok(Math.abs(view.fov-record.fov)<1e-8,`${key} cannot pump its lens with speed or collision`);
    if(view.cameraCut&&previous?.sceneId===view.sceneId)record.cuts++;
    record.lastEye=view.eye;tracking.set(key,record);
    if(shot.beatId==='final-sprint')finalDuelFrames.push({time:race.time,ids:shot.ids.filter(id=>view.visibleIds.includes(id)&&bodyWidth(view,race.entries.find(entry=>entry.id===id).car)>=80)});
    for(const contact of strongContacts.filter(contact=>race.time-contact.time<=1/hz+DT)){
     const ids=[contact.a,contact.b],widths=ids.map(id=>view.sceneVisibleIds.includes(id)?bodyWidth(view,race.entries.find(entry=>entry.id===id).car):0);
     if(widths.every(width=>width>=90))readableContacts.push({time:contact.time,shot:key,ids,widths});
    }
   }
   if(shot.finishSession&&!firstLine)firstLine={time:race.time,visible:view.sceneVisibleIds};
   if(race.time<3){assert.deepEqual(view.eye,launch.eye);assert.deepEqual(view.target,launch.target);assert.equal(view.fov,launch.fov);}
   if(before)assert.equal(JSON.stringify(race.save()),before,'the edited programme cannot move or modify cars');previous=view;
  }
  assert.ok(tracking.size>=6,'show distinct authored car-following battles as well as trackside views');
  assert.ok(new Set(readableContacts.map(contact=>contact.shot)).size>=4,'at least four real strong-contact episodes must show both physical bodies at a useful scale');
  assert.ok(poses.size>=8,'retain enough local road receivers to explain the circuit');
  for(let i=1;i<spans.length;i++)assert.ok(spans[i].time-spans[i-1].time>=3-1/hz,`${spans[i-1].id} must have time to read before the next edit`);
  for(const [id,record] of tracking){assert.ok(distance(record.firstEye,record.lastEye)>15,`${id} genuinely travels with the cars`);assert.ok(record.cuts<=1,`${id} may not chatter through safety cuts`);}
  assert.ok(maxUnreadable<=.25+1e-8,`unreadable road held ${maxUnreadable.toFixed(3)}s`);
  assert.ok(lastPass&&race.entries.some(entry=>entry.id===lastPass.ids[1]&&entry.finishTime===Math.min(...race.entries.map(entry=>entry.finishTime))),'the final lead change belongs to the actual winner');
  const finalDuel=finalDuelFrames.find(frame=>frame.time>=lastPass.time&&frame.time-lastPass.time<=1/hz+DT&&lastPass.ids.every(id=>frame.ids.includes(id)));
  assert.ok(finalDuel,'show both real protagonists of the last lead change together, without an obsolete scripted timestamp');
  assert.ok(firstLine&&firstLine.time>lastPass.time&&firstLine.time<Math.min(...race.entries.map(entry=>entry.finishTime)),'receive the finish after the pass and before the first crossing');
  results.push({hz,spans,finishTimes:race.entries.map(entry=>entry.finishTime)});
 }
 assert.deepEqual(results[0].finishTimes,results[1].finishTimes,'camera sampling never changes the authored competition');
 assert.deepEqual(results[0].spans.map(span=>span.id),results[1].spans.map(span=>span.id),'the same story beats survive frame-rate changes');
 for(let i=0;i<results[0].spans.length;i++)assert.ok(Math.abs(results[0].spans[i].time-results[1].spans[i].time)<=1/30+1e-7,`${results[0].spans[i].id} cut timing must agree within one 30 Hz frame`);
});
