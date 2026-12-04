import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {readVehicle,readDriver,saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {finishRunoutView,FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';
import {finishParkingBay,FINISH_PARKING} from '../game/finish-parking.mjs';

const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
function corners(car){
 return [-1,1].flatMap(side=>[-1,1].map(end=>({
  x:car.x+side*1.3*Math.cos(car.yaw)+end*2.6*Math.sin(car.yaw),
  z:car.z-side*1.3*Math.sin(car.yaw)+end*2.6*Math.cos(car.yaw)
 })));
}
function separate(a,b){
 const ca=corners(a),cb=corners(b);
 for(const polygon of [ca,cb])for(const [i,j] of [[0,1],[0,2]]){
  const normal={x:polygon[j].z-polygon[i].z,z:polygon[i].x-polygon[j].x};
  const project=points=>points.map(p=>p.x*normal.x+p.z*normal.z),pa=project(ca),pb=project(cb);
  if(Math.max(...pa)<=Math.min(...pb)||Math.max(...pb)<=Math.min(...pa))return true;
 }
 return false;
}
function inspect(view){
 const finished=view.entries.filter(e=>e.finishRunout);
 for(let i=0;i<finished.length;i++)for(let j=i+1;j<finished.length;j++)assert.ok(separate(finished[i].car,finished[j].car),
  `${view.track.trackId} seed${view.seed} t${view.presentationTime}: ${finished[i].name}/${finished[j].name} bodies overlap`);
 for(const entry of finished){
  assert.ok(Number.isFinite(entry.car.speed)&&entry.car.speed>=0);
  assert.ok(entry.car.s<=entry.parkingBay.station+.01,'a classified car must stop at its bay rather than continue around the circuit');
 }
}
const result=view=>view.rank().map(e=>({id:e.id,car:saveVehicle(e.car),driver:saveDriver(e.driver),parked:e.finishParked}));

for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback'])for(const seed of [3,11,91])test(`${trackId} seed${seed}: eight real finishers pull off, remain separated and park before results`,()=>{
 const track=new Track(trackId),race=new Race(track).reset(8,seed,1);race.start(true);
 let tick=0;
 while(!race.done&&race.time<190){race.step(DT,rules);if(++tick%4===0)inspect(finishRunoutView(race));}
 assert.equal(race.done,true);assert.equal(race.entries.filter(e=>e.status==='finished').length,8);
 const source=JSON.stringify({race:race.save(),car:saveVehicle(race.car),driver:saveDriver(race.driver)}),official=race.rank().map(e=>[e.id,e.finishTime]);
 for(let t=0;t<Math.round(FINISH_HOLD_SECONDS/DT);t+=4)inspect(finishRunoutView(race,{postFinishSeconds:t*DT}));
 const final=finishRunoutView(race,{postFinishSeconds:FINISH_HOLD_SECONDS});inspect(final);
 final.rank().forEach((entry,place)=>{
  const bay=finishParkingBay(track,place);
  assert.equal(entry.finishParked,true,`${entry.name} reaches its assigned bay`);
  assert.equal(entry.car.speed,0);assert.equal(entry.car.vx,0);assert.equal(entry.car.vz,0);
  assert.ok(Math.hypot(entry.car.x-bay.x,entry.car.z-bay.z)<1e-7);
  assert.ok(Math.abs(entry.car.y-bay.y)<1e-7,'parking deck and car use the same grade');
  assert.ok(bay.offset>track.at(bay.station).width/2+entry.parkingBay.width/2,'parked bodies clear the racing lane');
 });
 assert.deepEqual(final.rank().map(e=>[e.id,e.finishTime]),official);
 assert.equal(JSON.stringify({race:race.save(),car:saveVehicle(race.car),driver:saveDriver(race.driver)}),source,'parking changes no competitive bytes');
 const fresh=Race.restore(track,structuredClone(race.save()),readVehicle(saveVehicle(race.car),6,track),readDriver(saveDriver(race.driver),6,track,true),true,6);
 assert.deepEqual(result(finishRunoutView(fresh,{postFinishSeconds:FINISH_HOLD_SECONDS})),result(final),'a direct replay seek produces exactly the same parking as30Hz playback');
});

test('the apron has eight distinct sequential bays outside the timed lane',()=>{
 const track=new Track(),bays=Array.from({length:8},(_,i)=>finishParkingBay(track,i));
 assert.equal(new Set(bays.map(b=>b.station)).size,8);
 for(const bay of bays){assert.ok(bay.station>FINISH_PARKING.start+bay.length);assert.ok(bay.station<FINISH_PARKING.end-bay.length/2);}
 for(let i=1;i<bays.length;i++)assert.ok(bays[i-1].station-bays[i].station>bays[i].length);
});

test('the real Neon seed3 last finisher brakes continuously and its speed matches rendered travel',()=>{
 const track=new Track('neon-rush'),race=new Race(track).reset(8,3,1);race.start(true);
 while(!race.done&&race.time<190)race.step(DT,rules);assert.equal(race.done,true);
 const last=race.rank().at(-1);assert.equal(last.name,'FROST');let previous=null,maximumJump=0,maximumSpeedError=0;
 // The old first derivative nearly doubled FROST's displayed speed at.758s;
 // endpoint-only collision prediction then froze/restarted it near1.25s.
 // Examine the actual per-tick poses around both failures, not just final bays.
 for(let tick=0;tick<=Math.round(2.5/DT);tick++){
  const view=finishRunoutView(race,{postFinishSeconds:tick*DT}),car=view.entries.find(e=>e.id===last.id).car;
  if(previous){
   maximumJump=Math.max(maximumJump,Math.abs(car.speed-previous.speed));
   const travelSpeed=Math.hypot(car.x-previous.x,car.z-previous.z)/DT;
   maximumSpeedError=Math.max(maximumSpeedError,Math.abs(travelSpeed-(car.speed+previous.speed)/2));
  }
  previous={x:car.x,z:car.z,speed:car.speed};
 }
 assert.ok(maximumJump<4,`one-tick speed jump ${maximumJump} m/s indicates a freeze/restart`);
 assert.ok(maximumSpeedError<1.5,`HUD/audio speed differs from actual travel by ${maximumSpeedError} m/s`);
});
