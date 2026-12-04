import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Track,Vehicle,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {readVehicle,readDriver,saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {legacyNeonTrack} from '../game/legacy-neon-rush.mjs';

const historical=JSON.parse(readFileSync(new URL('../docs/verification/baseline-66661c6.json',import.meta.url))),edges=JSON.parse(readFileSync(new URL('./fixtures/legacy-v5-edge-cases.json',import.meta.url)));
const track=new Track(),legacy=legacyNeonTrack();
const stateFor=(pose,id)=>id===0?pose.vehicle:pose.race.entries[id].vehicle;
const restore=pose=>Race.restore(track,pose.race,readVehicle(pose.vehicle,5,track),readDriver(pose.driver,5,track,true),true,5);

test('the frozen legacy course matches the original loop and all original shortcut poses',()=>{
 assert.equal(edges.sourceCommit,'66661c6d687cb83a4c4b427384201dbea5dc8a78');
 assert.ok(Math.abs(legacy.length-2538.6228617193983)<1e-10);assert.equal(legacy.count,1411);
 for(const run of historical.runs)for(const pose of run.poses)for(const e of pose.race.entries)assert.doesNotThrow(()=>readVehicle(stateFor(pose,e.id),6,legacy));
 assert.throws(()=>new Track('not-a-course',{}),/Unknown track/,'the internal geometry argument cannot bypass registered track names');
});

test('real v3–v5 Sky Link, Inside Cut and Cargo Alley saves migrate only after old-layout validation',()=>{
 const cases=[[2,3],[4,2],[6,3]],roads=new Set();
 for(const [poseIndex,id] of cases){
  const original=stateFor(historical.runs[0].poses[poseIndex],id);roads.add(original.roadId);
  assert.throws(()=>readVehicle(original,6,track),/Invalid route or checkpoint/,'current snapshots never silently use a legacy road');
  for(const version of [3,4,5]){
   const migrated=readVehicle(original,version,track),road=track.road(migrated.roadId);
   assert.doesNotThrow(()=>readVehicle(migrated,6,track));
   assert.equal(migrated.roadId,original.roadId);assert.equal(migrated.lap,original.lap);assert.equal(migrated.nextGate,original.nextGate);
   assert.ok(Math.abs(track.station(road,migrated.roadS)-migrated.s)<1e-10);
   assert.ok(Math.abs(migrated.roadS/road.length-original.roadS/legacy.road(original.roadId).length)<1e-10);
   assert.ok(Math.abs(Math.hypot(migrated.vx,migrated.vz)-Math.hypot(original.vx,original.vz))<1e-10);
   for(const key of ['time','nitroStock','nitroRemaining','driftCharge','airborne','vy','jumps','padHits','wallHits'])assert.equal(migrated[key],original[key],key);
  }
 }
 assert.deepEqual(roads,new Set(['sky-link','inside-cut','cargo-alley']));
});

test('every archived six-car race restores without changing time, health, grid or classification',()=>{
 for(const run of historical.runs)for(const pose of run.poses){
  const resumed=restore(pose);assert.equal(resumed.seed,run.seed);assert.equal(resumed.time,pose.time);assert.equal(resumed.done,pose.race.done);
  for(const e of resumed.entries){
   const old=pose.race.entries[e.id],vehicle=stateFor(pose,e.id);
   for(const key of ['hp','status','finishTime','grid','deaths'])assert.equal(e[key],old[key],key);
   assert.equal(e.car.nextGate,vehicle.nextGate);assert.equal(e.car.lap,vehicle.lap);assert.equal(e.car.roadId,vehicle.roadId);
   assert.doesNotThrow(()=>readVehicle(saveVehicle(e.car),6,track));
  }
  if(!resumed.done){const before=resumed.time;for(let i=0;i<12;i++)resumed.step(DT,{laps:1,intensity:run.intensity,drift:true,boost:true,technique:'auto'});assert.ok(resumed.time>before);}
 }
});

test('an actual old airborne save preserves its flight and a shortened final sector grants no checkpoint',()=>{
 const airborne=edges.cases.airborne.vehicle;assert.equal(airborne.airborne,true);assert.ok(airborne.jumps>0);
 for(const version of [3,4,5]){
  const migrated=readVehicle(airborne,version,track);assert.equal(migrated.airborne,true);assert.equal(migrated.vy,airborne.vy);assert.equal(migrated.airRemaining,airborne.airRemaining);assert.equal(migrated.airUsed,airborne.airUsed);assert.equal(migrated.nextGate,airborne.nextGate);assert.doesNotThrow(()=>readVehicle(migrated,6,track));
 }
 const pose=edges.cases.nearFinish,original=stateFor(pose,pose.focusId);assert.ok(original.s>track.length);assert.ok(original.s<legacy.length);
 const resumed=restore(pose),migrated=resumed.entries[pose.focusId].car;
 assert.ok(migrated.s<track.length);assert.equal(migrated.nextGate,original.nextGate);assert.equal(migrated.lap,0);assert.equal(resumed.entries[pose.focusId].finishTime,null);assert.equal(resumed.done,false);
 for(let i=0;i<120&&!resumed.entries[pose.focusId].finishTime;i++)resumed.step(DT,edges.rules);
 assert.ok(resumed.entries[pose.focusId].finishTime>pose.time,'finish is earned by stepping the migrated car through the gate');
});

test('a completed original race retains every official result when reopened and stepped',()=>{
 const pose=edges.cases.finished,resumed=restore(pose),before=resumed.rank().map(e=>[e.id,e.finishTime,e.status,e.hp]);
 assert.equal(resumed.done,true);assert.equal(resumed.time,pose.time);
 assert.deepEqual(resumed.rank().map(e=>[e.name,e.finishTime]),historical.runs[0].rank.map(e=>[e.name,e.finishTime]));
 resumed.step(DT,edges.rules);assert.deepEqual(resumed.rank().map(e=>[e.id,e.finishTime,e.status,e.hp]),before);assert.equal(resumed.time,pose.time);
});

test('migrated shortcut races at20,42 and65 seconds all finish without lost gates or recovery',()=>{
 for(const index of [2,4,6]){
  const pose=historical.runs[0].poses[index],resumed=restore(pose),slow=Array(6).fill(0),maximumSlow=Array(6).fill(0);
  while(!resumed.done&&resumed.time<pose.time+120){
   resumed.step(DT,edges.rules);
   for(const e of resumed.entries){slow[e.id]=['active','ghost'].includes(e.status)&&e.car.speed<1.5?slow[e.id]+DT:0;maximumSlow[e.id]=Math.max(maximumSlow[e.id],slow[e.id]);}
  }
  assert.equal(resumed.done,true,'all cars must finish from '+pose.time);
  for(const e of resumed.entries){assert.equal(e.status,'finished');assert.equal(e.car.lap,1);assert.equal(e.car.nextGate,0);assert.ok(e.finishTime>pose.time&&e.finishTime<pose.time+120);assert.equal(e.telemetry.recoveries,0);assert.ok(maximumSlow[e.id]<2);}
 }
});

test('migration preserves the checkpoint cap when reversing over the line or missing a gate',()=>{
 const s=legacy.length-1,p=legacy.at(s),car=new Vehicle(legacy);
 for(const lap of [0,1,2]){
  Object.assign(car,{x:p.x,z:p.z,y:p.height,s,roadS:s,index:Math.round(s/legacy.step)%legacy.count,roadId:'main',yaw:p.yaw,lap,nextGate:0,progress:lap*legacy.length});
  const old=saveVehicle(car);assert.doesNotThrow(()=>readVehicle(old,6,legacy));
  const migrated=readVehicle(old,5,track);assert.equal(migrated.lap,lap);assert.equal(migrated.nextGate,0);assert.equal(migrated.progress,lap*track.length);
  const stationary={...migrated};track.updateProgress(stationary,stationary.x,stationary.z,0);assert.equal(stationary.progress,migrated.progress);
 }
 const branch={...stateFor(historical.runs[0].poses[2],3),nextGate:0,progress:legacy.gates[0]};assert.doesNotThrow(()=>readVehicle(branch,6,legacy));
 const migrated=readVehicle(branch,5,track);assert.ok(migrated.s>track.gates[0]);assert.equal(migrated.nextGate,0);assert.equal(migrated.progress,track.gates[0],'position beyond an unearned gate is capped, not awarded');
});

test('legacy fallback rejects corrupt route, checkpoint, pose, flight and boost data',()=>{
 const original=stateFor(historical.runs[0].poses[2],3);
 for(const change of [{roadId:'missing'},{roadS:500},{nextGate:99},{index:9999},{x:original.x+50},{y:-10},{airRemaining:2},{nitroStock:99},{speed:NaN}])for(const version of [3,4,5,6])assert.throws(()=>readVehicle({...original,...change},version,track),JSON.stringify(change));
 for(const version of [undefined,NaN,'5',3.5,6,7])assert.throws(()=>readVehicle(original,version,track),'unsupported migration schema '+String(version));
});

test('current valid poses are unchanged under legacy schema wrappers, while default v6 rejects a legacy secondary pose',()=>{
 const current=new Race(track).reset(4,3,1);current.start();for(let i=0;i<120*20;i++)current.step(DT,{laps:1,intensity:1});
 for(const e of current.entries)for(const version of [3,4,5,6])assert.deepEqual(readVehicle(saveVehicle(e.car),version,track),saveVehicle(e.car));
 const saved=current.save(),restored=Race.restore(track,saved,saveVehicle(current.car),saveDriver(current.driver));assert.deepEqual(restored.save(),saved);
 const invalid=structuredClone(saved);invalid.entries[3].vehicle=stateFor(historical.runs[0].poses[2],3);
 assert.throws(()=>Race.restore(track,invalid,saveVehicle(current.car),saveDriver(current.driver)),/Invalid route or checkpoint/);
});
