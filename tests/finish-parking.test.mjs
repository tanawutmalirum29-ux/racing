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
function penetration(a,b){
 const ca=corners(a),cb=corners(b);let depth=Infinity;
 for(const polygon of [ca,cb])for(const [i,j] of [[0,1],[0,2]]){
  const dx=polygon[j].x-polygon[i].x,dz=polygon[j].z-polygon[i].z,length=Math.hypot(dx,dz),normal={x:dz/length,z:-dx/length};
  const pa=ca.map(p=>p.x*normal.x+p.z*normal.z),pb=cb.map(p=>p.x*normal.x+p.z*normal.z);
  const overlap=Math.min(Math.max(...pa),Math.max(...pb))-Math.max(Math.min(...pa),Math.min(...pb));
  if(overlap<=0)return 0;depth=Math.min(depth,overlap);
 }
 return depth;
}
function inspect(view){
 const finished=view.entries.filter(e=>e.finishRunout);
 for(let i=0;i<finished.length;i++)for(let j=i+1;j<finished.length;j++){
  const a=finished[i],b=finished[j];if(separate(a.car,b.car))continue;
  const inherited=a.finishCrossingRecovery?.find(x=>x.id===b.id)??b.finishCrossingRecovery?.find(x=>x.id===a.id);
  const recovering=a.finishCrossingRecovery?.includes(inherited)?a:b;
  assert.ok(inherited&&recovering.finishRunoutElapsed<=inherited.clearanceTime+DT/2&&penetration(a.car,b.car)<=inherited.depth+.035+1e-8,
   `${view.track.trackId} seed${view.seed} t${view.presentationTime}: ${a.name}/${b.name} bodies overlap without an inherited crossing recovery`);
 }

 for(const entry of finished){
  assert.ok(Number.isFinite(entry.car.speed)&&entry.car.speed>=0);
  assert.ok(entry.car.s<=entry.parkingBay.station+.01,'a classified car must stop at its bay rather than continue around the circuit');
 }
}
const result=view=>view.rank().map(e=>({id:e.id,car:saveVehicle(e.car),driver:saveDriver(e.driver),parked:e.finishParked}));

const fixtures=['neon-rush','saltline-speedway','terrace-switchback'].flatMap(trackId=>[3,11,91].map(seed=>({trackId,seed,count:8,intensity:1})));
fixtures.push({trackId:'neon-rush',seed:3,count:6,intensity:.7},{trackId:'neon-rush',seed:307,count:8,intensity:.86});
for(const {trackId,seed,count,intensity} of fixtures)test(`${trackId} seed${seed} ${count}cars intensity${intensity}: real finishers pull off, remain separated and park before results`,context=>{
 const track=new Track(trackId),race=new Race(track).reset(count,seed,intensity);race.start(true);
 let tick=0,maxPlanningMs=0,totalPlanningMs=0,known=0;
 const motion=new Map(),metrics={30:{acceleration:0,displacement:0,speedError:0},60:{acceleration:0,displacement:0,speedError:0}};
 const render=(postFinishSeconds=0)=>{
  const start=performance.now(),view=finishRunoutView(race,{postFinishSeconds}),elapsed=performance.now()-start;
  const classified=view.entries.filter(e=>e.finishRunout);if(classified.length>known){maxPlanningMs=Math.max(maxPlanningMs,elapsed);totalPlanningMs+=elapsed;known=classified.length;}
  inspect(view);
  for(const fps of [30,60]){
   if(tick%(120/fps))continue;
   for(const entry of classified){
    const key=`${fps}:${entry.id}`,old=motion.get(key),car=entry.car,dt=1/fps,now={x:car.x,z:car.z,speed:car.speed};
    if(old){
     now.vx=(car.x-old.x)/dt;now.vz=(car.z-old.z)/dt;
     metrics[fps].displacement=Math.max(metrics[fps].displacement,Math.hypot(car.x-old.x,car.z-old.z));
     metrics[fps].speedError=Math.max(metrics[fps].speedError,Math.abs(Math.hypot(now.vx,now.vz)-(car.speed+old.speed)/2));
     if(Number.isFinite(old.vx))metrics[fps].acceleration=Math.max(metrics[fps].acceleration,Math.hypot(now.vx-old.vx,now.vz-old.vz)/dt);
    }
    motion.set(key,now);
   }
  }
  return view;
 };
 while(!race.done&&race.time<190){race.step(DT,{...rules,intensity});if(++tick%2===0)render();}
 assert.equal(race.done,true);assert.equal(race.entries.filter(e=>e.status==='finished').length,count);
 const source=JSON.stringify({race:race.save(),car:saveVehicle(race.car),driver:saveDriver(race.driver)}),official=race.rank().map(e=>[e.id,e.finishTime]);
 // Keep one continuous presentation clock across the classification boundary.
 // The independent 30/60 Hz finite differences below use rendered positions,
 // so a smooth-looking speed field cannot hide a one-frame stop or restart.
 if(tick%2)render();
 motion.clear();tick=0;render();
 for(let t=2;t<=Math.round(FINISH_HOLD_SECONDS/DT);t+=2){tick=t;render(t*DT);}
 for(const fps of [30,60]){
  assert.ok(metrics[fps].acceleration<45,`${fps}Hz actual vector acceleration ${metrics[fps].acceleration} m/s² indicates a motion discontinuity`);
  assert.ok(metrics[fps].speedError<1.5,`${fps}Hz speed differs from actual travel by ${metrics[fps].speedError} m/s`);
 }
 context.diagnostic(JSON.stringify({maxPlanningMs:Math.round(maxPlanningMs),totalPlanningMs:Math.round(totalPlanningMs),motion:metrics}));
 const final=finishRunoutView(race,{postFinishSeconds:FINISH_HOLD_SECONDS});inspect(final);
 assert.equal(new Set(final.entries.map(e=>e.parkingBay.index)).size,count);
 final.rank().forEach(entry=>{
  const bay=finishParkingBay(track,entry.parkingBay.index);
  assert.equal(entry.finishParkingPlanned,true,`${entry.name} has a cleared complete parking path`);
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

// This exception is independently grounded in an exact competitive snapshot.
// It cannot authorize contact created later by a parking trajectory.
test('the production seed307 inherited crossing overlap clears physically before any parking manoeuvre',context=>{
 const track=new Track('neon-rush'),race=new Race(track).reset(8,307,.86);race.start(true);
 while(race.entries.find(e=>e.name==='FROST').status!=='finished'&&race.time<120){race.step(DT,{...rules,intensity:.86});finishRunoutView(race);}
 const source=race.entries.find(e=>e.name==='FROST'),before=JSON.stringify({race:race.save(),car:saveVehicle(race.car),driver:saveDriver(race.driver)});
 const view=finishRunoutView(race),frost=view.entries.find(e=>e.name==='FROST'),venom=view.entries.find(e=>e.name==='VENOM');
 assert.deepEqual(saveVehicle(frost.car),saveVehicle(source.car),'the exact crossing pose must remain immutable');
 const initial=penetration(source.car,venom.car),recovery=frost.finishCrossingRecovery.find(x=>x.id===venom.id);
 assert.ok(initial>.5&&initial<.8,'the existing competitive crossing already overlaps the preceding rendered body');
 assert.ok(recovery);assert.ok(Math.abs(recovery.depth-initial)<1e-8);assert.ok(recovery.clearanceTime>0&&recovery.clearanceTime<=.75);
 assert.equal(JSON.stringify({race:race.save(),car:saveVehicle(race.car),driver:saveDriver(race.driver)}),before);
 let separated=false,maximum=initial;
 for(let tick=1;tick<=120;tick++){
  race.step(DT,{...rules,intensity:.86});const current=finishRunoutView(race),a=current.entries.find(e=>e.id===frost.id),b=current.entries.find(e=>e.id===venom.id),depth=penetration(a.car,b.car);
  maximum=Math.max(maximum,depth);assert.ok(depth<=initial+.035,'physical braking must not deepen the inherited contact materially');
  if(separated)assert.equal(depth,0,'once clear, the pair must remain strictly separated');
  if(!depth)separated=true;
  if(tick===90)assert.equal(separated,true,'the inherited overlap clears inside the crossing coast');
 }
 assert.ok(maximum<=initial+.035);
 context.diagnostic(JSON.stringify({initialPenetration:initial,maximumPenetration:maximum,increase:maximum-initial,clearedAfterSeconds:recovery.clearanceTime}));
});
