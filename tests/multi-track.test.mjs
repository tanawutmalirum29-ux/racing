import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,Driver,DT} from '../game/physics.mjs';
import {TRACKS,validateTrackReference} from '../game/tracks.mjs';
import {Race} from '../game/race.mjs';
import {saveVehicle,saveDriver,readVehicle,readDriver} from '../game/snapshot.mjs';

function finish(race,options={}){race.start();while(!race.done&&race.time<180)race.step(DT,{laps:1,intensity:.86,...options});return race;}
function place(track,car,road,station,offset=0,speed=20){
 const p=road.at(station);Object.assign(car,{x:p.x+p.rx*offset,z:p.z+p.rz*offset,y:p.height,yaw:p.yaw,vx:Math.sin(p.yaw)*speed,vz:Math.cos(p.yaw)*speed,speed,roadId:road.id,roadS:p.s,s:track.station(road,p.s),index:Math.round(p.s/road.step),nextGate:track.gates.findIndex(s=>s>track.station(road,p.s))});
}

test('versioned courses have continuous roads, unambiguous gates, complete presentation and recovery metadata',()=>{
 assert.equal(TRACKS.length,3);assert.deepEqual(validateTrackReference({}),{trackId:'neon-rush',trackVersion:3});
 for(const descriptor of TRACKS){
  const track=new Track(descriptor.id);assert.equal(track.trackId,descriptor.id);assert.equal(track.version,descriptor.version);
  assert.ok(Math.abs(track.length-descriptor.length)<1);
  assert.ok(track.cameras.length>=track.sectors.length);assert.ok(track.respawns.length>0);assert.ok(track.landmarks.length>=3);
  for(const road of track.roads){
   for(const p of road.nodes)assert.ok(Object.values(p).every(Number.isFinite));
   assert.ok(road.nodes.every(p=>p.width>=6&&p.grip>0&&p.speed>0)||track.trackId==='neon-rush');
  }
  for(const branch of track.branches){
   assert.ok(branch.length<branch.exit-branch.entry,'branch must actually be shorter');
   assert.ok(!track.gates.some(s=>s>branch.entry&&s<branch.exit),'shared gates must lie outside forks');
   for(const [s,mainS]of [[0,branch.entry],[branch.length,branch.exit]]){
    const a=branch.at(s),b=track.at(mainS);assert.ok(Math.hypot(a.x-b.x,a.z-b.z,a.height-b.height)<1e-6);
   }
   assert.ok(branch.links.some(Boolean));
   if(track.trackId!=='neon-rush')assert.ok(branch.nodes.filter((p,i)=>!branch.links[i]).length*branch.step>30,'new narrow branch needs a real isolated interior');
  }
  const a=track.at(.001),b=track.at(track.length-.001);assert.ok(Math.hypot(a.x-b.x,a.z-b.z,a.height-b.height)<.01);
 }
 assert.throws(()=>new Track('unknown'));assert.throws(()=>validateTrackReference({trackId:'terrace-switchback',trackVersion:99}));
});

test('one, six and eight autonomous cars finish every course through ordered gates',()=>{
 for(const descriptor of TRACKS)for(const count of [1,6,8]){
  const race=finish(new Race(new Track(descriptor.id)).reset(count,307,.86));
  assert.equal(race.done,true,descriptor.id+' '+count);
  for(const e of race.entries){assert.equal(e.status,'finished',descriptor.id+' '+e.name);assert.equal(e.car.lap,1);assert.equal(e.car.nextGate,0);assert.equal(e.deaths,0);assert.ok(e.hp>0);}
  const ordered=race.rank().map(e=>e.finishTime);assert.deepEqual(ordered,[...ordered].sort((a,b)=>a-b));
 }
});

test('each shortcut can be driven physically or bypassed without losing gates',()=>{
 for(const descriptor of TRACKS.filter(t=>t.id!=='neon-rush'))for(const useCut of [false,true]){
  const track=new Track(descriptor.id),car=new Vehicle(track),driver=new Driver(track),seen=new Set();driver.chooseCut=()=>useCut;
  while(!car.lap&&car.time<120){car.step(driver.update(car,DT,{intensity:.86}));seen.add(car.roadId);}
  assert.equal(car.lap,1);assert.equal(car.wallHits,0);assert.equal(seen.has(track.branches[0].id),useCut);
 }
});

test('selected identities and explicit grids survive snapshot; old saves choose Neon Rush',()=>{
 const track=new Track('terrace-switchback'),r=new Race(track).reset(2,3,.86,{roster:[3,4],grid:[1,0]});
 assert.deepEqual(r.entries.map(e=>[e.name,e.number,e.grid]),[['PHANTOM',44,1],['GOLDEN',55,0]]);
 r.start();for(let i=0;i<120*26;i++)r.step(DT,{laps:1,intensity:.86});
 const data=r.save(),copy=Race.restore(track,data,readVehicle(saveVehicle(r.car),6,track),readDriver(saveDriver(r.driver),6,track,true));
 for(let i=0;i<120*3;i++){r.step(DT,{laps:1,intensity:.86});copy.step(DT,{laps:1,intensity:.86});}
 assert.deepEqual(copy.save(),r.save());assert.deepEqual(saveVehicle(copy.car),saveVehicle(r.car));
 assert.throws(()=>Race.restore(new Track(),data,saveVehicle(r.car),saveDriver(r.driver)));
 const neon=new Race(new Track()).reset(1,3),legacy=neon.save();delete legacy.trackId;delete legacy.trackVersion;delete legacy.aiPolicyVersion;
 for(const e of legacy.entries){delete e.racerId;delete e.telemetry;delete e.passCooldown;}
 const old=Race.restore(new Track(),legacy,saveVehicle(neon.car),saveDriver(neon.driver),true,5);assert.equal(old.track.trackId,'neon-rush');assert.equal(old.player.racerId,0);
});

test('same seed and settings reproduce finish ticks despite camera, quality and recording flags',()=>{
 for(const descriptor of TRACKS){
  const a=finish(new Race(new Track(descriptor.id)).reset(6,3,.70),{intensity:.70,camera:'chase',quality:'low'});
  const b=finish(new Race(new Track(descriptor.id)).reset(6,3,.70),{intensity:.70,camera:'director',quality:'high',preparingRecording:true});
  assert.deepEqual(a.entries.map(e=>e.finishTime),b.entries.map(e=>e.finishTime));
  assert.deepEqual(a.entries.map(e=>e.telemetry),b.entries.map(e=>e.telemetry));
 }
});

test('a closed passing gap cancels the lane and a conflicting merge yields',()=>{
 const track=new Track(),r=new Race(track).reset(2,3),[a,b]=r.entries;
 place(track,a.car,track,205,0,30);place(track,b.car,track,210,3,20);a.lane=3;a.laneHold=1;
 const traffic=r.trafficFor(a,DT);assert.equal(traffic.offset,null);assert.ok(traffic.maxSpeed<=27);assert.equal(a.telemetry.abortedPasses,1);assert.ok(a.passCooldown>.7);
 const branch=track.branches[0];place(track,a.car,branch,branch.length-2,0,30);place(track,b.car,track,branch.exit-4,0,20);a.laneHold=0;
 const merge=r.trafficFor(a,DT);assert.ok(merge.mergeRisk>.5);assert.ok(merge.maxSpeed<=15);
});

test('traffic keeps both tunnel island lanes and cancels cross-separator passing',()=>{
 const track=new Track(),race=new Race(track).reset(6,509,.86,{grid:[0,1,2,3,4,5]});
 for(const side of [-1,1]){
  const e=race.entries[1];place(track,e.car,track,track.island.start-20,side*3.8,35);e.lane=-side*3.45;e.laneHold=1;
  const traffic=race.trafficFor(e,DT);assert.ok(traffic.offset*side>=3.5);assert.equal(e.laneHold,0);assert.equal(race.events.at(-1).reason,'island-corridor');
 }
 // Reproduce the actual six-car regression; a lane change at s2196 previously
 // sent COBALT into the island nose at71.291667s with a16.12m/s normal impact.
 for(const count of [6,8]){
  const r=new Race(track).reset(count,509,.86,{grid:Array.from({length:count},(_,i)=>i)});r.start();let previousHits=r.entries.map(e=>e.car.wallHits),islandImpacts=0;
  while(!r.done&&r.time<150){r.step(DT,{laps:1,intensity:.86});for(const e of r.entries){if(e.car.wallHits>previousHits[e.id]&&e.car.s>=track.island.start&&e.car.s<=track.island.end)islandImpacts++;previousHits[e.id]=e.car.wallHits;}}
  assert.equal(r.done,true);assert.equal(islandImpacts,0,'island nose regression '+count);
 }
});

test('telemetry demonstrates style differences using identical physical rules',()=>{
 const runs=[1,3,4].map(racerId=>finish(new Race(new Track()).reset(1,3,.86,{roster:[racerId]})).player);
 const [cobalt,phantom,golden]=runs;assert.ok(phantom.car.driftTime>cobalt.car.driftTime+2);
 assert.ok(phantom.telemetry.drifts.every(d=>d.distance>0&&d.end>=d.start&&d.maxSlip>.075));
 assert.ok(golden.telemetry.nitro.length>0);assert.ok(golden.telemetry.nitro.every(n=>n.exitDistance>=65));
 for(const e of runs){assert.ok(e.telemetry.routes.length>0);assert.equal(e.car.nitroCount,e.telemetry.nitro.length);assert.equal(e.car.earnedStock>=e.car.nitroCount,true);}
 const original=golden.telemetry.nitro[0].time,source=new Race(new Track()).reset(1,3);source.player.telemetry=structuredClone(golden.telemetry);const saved=source.save();source.player.telemetry.nitro[0].time=999;assert.equal(saved.entries[0].telemetry.nitro[0].time,original);
});

test('grip styles use the narrow-road envelope and clear Cargo Alley without a repeatable solo wall hit',()=>{
 for(const racerId of [1,3,7])for(const intensity of [.86,1]){
  const race=new Race(new Track()).reset(1,73,intensity,{roster:[racerId]});race.start();let previous=0,cargoHits=0;
  while(!race.done&&race.time<150){race.step(DT,{laps:1,intensity});if(race.car.wallHits>previous&&race.car.roadId==='cargo-alley')cargoHits++;previous=race.car.wallHits;}
  assert.equal(race.done,true);assert.equal(cargoHits,0,race.player.name+' '+intensity);
 }
 const r=new Race(new Track()).reset(1,3);r.player.hp=4;r.damage(r.player,[],DT,false,{impact:10,rub:0,presses:[]});assert.equal(r.player.telemetry.minimumHP,0);
});
