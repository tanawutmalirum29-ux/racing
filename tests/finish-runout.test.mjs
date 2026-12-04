import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {readVehicle,readDriver,saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {finishRunoutView,FINISH_RUNOUT_VERSION,FINISH_HOLD_SECONDS} from '../game/finish-runout.mjs';
import {StoryDirector} from '../game/story-director.mjs';
import {timeGap} from '../game/broadcast.mjs';

const competitiveState=race=>JSON.stringify({race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver)});
const motion=entry=>({vehicle:saveVehicle(entry.car),driver:saveDriver(entry.driver)});
function crossing(entry,track,{time=10,s=.2,speed=50,lane=.4}={}){
 const q=track.at(s),car=entry.car;
 Object.assign(car,{x:q.x+q.rx*lane,y:q.height,z:q.z+q.rz*lane,yaw:q.yaw,
  vx:Math.sin(q.yaw)*speed,vz:Math.cos(q.yaw)*speed,speed,throttle:1,
  s,roadS:s,roadId:'main',index:Math.round(s/track.step)%track.count,
  lap:1,nextGate:0,progress:track.length+s,time,lapTime:0});
 entry.status='finished';entry.finishTime=time;
}
function sampleRace(){const race=new Race(new Track()).reset(2,3,.7);crossing(race.entries[0],race.track);race.time=10;return race;}

test('finished cars physically coast beyond the line without changing competitive state',()=>{
 const race=sampleRace(),source=race.entries[0],start={x:source.car.x,z:source.car.z};
 race.time=10.1;const before=competitiveState(race),a=finishRunoutView(race),first=motion(a.player);
 assert.equal(competitiveState(race),before);assert.notEqual(a.player,source);assert.notEqual(a.player.car,source.car);assert.notEqual(a.player.driver,source.driver);
 assert.equal(a.entries[1],race.entries[1]);assert.equal(a.player.finishTime,source.finishTime);assert.equal(a.player.status,'finished');
 assert.equal(a.finishRunoutVersion,FINISH_RUNOUT_VERSION);assert.equal(a.player.finishRunout,true);assert.equal(a.player.finishRunoutElapsed,12*DT);
 assert.ok(Math.hypot(a.car.x-start.x,a.car.z-start.z)>4.5);assert.ok(Math.hypot(a.car.x-start.x,a.car.z-start.z)<5.5);
 assert.ok(a.car.wheelSpin!==source.car.wheelSpin);assert.ok(a.car.throttle<source.car.throttle);assert.ok(a.car.brake>source.car.brake);
 const again=finishRunoutView(race);assert.equal(again.car,a.car);assert.deepEqual(motion(again.player),first);
 race.time=10.2;const stateAtNextTime=competitiveState(race),b=finishRunoutView(race);
 assert.equal(b.car,a.car);assert.ok(Math.hypot(b.car.x-start.x,b.car.z-start.z)>9);assert.ok(Math.hypot(b.car.x-start.x,b.car.z-start.z)<11);
 assert.equal(competitiveState(race),stateAtNextTime);assert.equal(source.car.time,10);assert.equal(source.car.x,start.x);assert.equal(source.car.z,start.z);
});

test('30 Hz, 60 Hz, 2.5 Hz and irregular queries converge to identical 120 Hz runout',()=>{
 const schedules=[Array.from({length:72},(_,i)=>(i+1)/30),Array.from({length:144},(_,i)=>(i+1)/60),[.4,.8,1.2,1.6,2,2.4],[.017,.19,.203,.79,1.81,2.4],[2.4]];
 const results=schedules.map(times=>{const race=sampleRace();for(const t of times){race.time=10+t;const before=competitiveState(race);finishRunoutView(race);assert.equal(competitiveState(race),before);}return motion(finishRunoutView(race).player);});
 for(const result of results.slice(1))assert.deepEqual(result,results[0]);
 assert.ok(results[0].vehicle.speed<45,'the longer service apron must still shed at least10percent of the crossing speed by2.4s');
});

test('backward replay seeks rebuild motion and in-place source restores invalidate the cache',()=>{
 const race=sampleRace();race.time=10.2;const long=finishRunoutView(race);
 race.time=10.1;const short=finishRunoutView(race),reference=sampleRace();reference.time=10.1;
 assert.notEqual(short.car,long.car);assert.deepEqual(motion(short.player),motion(finishRunoutView(reference).player));
 race.time=10;const atCrossing=finishRunoutView(race);assert.deepEqual(saveVehicle(atCrossing.car),saveVehicle(race.car));
 race.time=10.2;finishRunoutView(race);crossing(race.player,race.track,{s:20,lane:-1});
 const restored=finishRunoutView(race),fresh=sampleRace();crossing(fresh.player,fresh.track,{s:20,lane:-1});fresh.time=10.2;
 assert.deepEqual(motion(restored.player),motion(finishRunoutView(fresh).player));
});

test('the view keeps original finish order and times while director, HUD and player share poses',()=>{
 const race=sampleRace();crossing(race.entries[1],race.track,{time:9.9,s:.3});race.time=10;race.done=true;
 const before=competitiveState(race),view=finishRunoutView(race),rank=view.rank();
 assert.deepEqual(rank.map(e=>[e.id,e.finishTime]),race.rank().map(e=>[e.id,e.finishTime]));
 assert.equal(rank[0],view.entries[1]);assert.equal(rank[1],view.entries[0]);assert.equal(view.player,view.entries[0]);assert.equal(view.car,view.player.car);assert.equal(view.driver,view.player.driver);
 assert.equal(view.time,race.time);assert.equal(view.done,true);assert.deepEqual(timeGap(...rank),{seconds:Math.abs(9.9-10),exact:true});
 const director=new StoryDirector().lock([1,0],{mode:'finish'});assert.deepEqual(director.update(view,DT).ids,[1,0]);
 assert.equal(competitiveState(race),before);
});

test('every racer identity uses the same post-finish rules and inactive nonfinishers are unchanged',()=>{
 const race=new Race(new Track()).reset(4,3,.7);crossing(race.entries[0],race.track);crossing(race.entries[1],race.track);
 race.entries[0].style='drifter';race.entries[0].skill=.9;race.entries[1].style='strategist';race.entries[1].skill=-.9;
 race.entries[2].status='dnf';race.entries[3].status='wrecked';race.time=10.5;
 const before=competitiveState(race),view=finishRunoutView(race);
 assert.deepEqual(motion(view.entries[0]),motion(view.entries[1]));assert.equal(view.entries[2],race.entries[2]);assert.equal(view.entries[3],race.entries[3]);
 assert.equal(competitiveState(race),before);assert.throws(()=>finishRunoutView({...race,time:NaN}),/race time/);
});

test('the last finisher gets a visible coast while the official finish clock and classification remain frozen',()=>{
 const make=()=>{const race=sampleRace();crossing(race.entries[1],race.track,{time:9.9,s:.3});race.time=10;race.done=true;return race;};
 const race=make(),before=competitiveState(race),origin={x:race.car.x,z:race.car.z};
 const view=finishRunoutView(race,{postFinishSeconds:FINISH_HOLD_SECONDS});
 assert.equal(view.time,10);assert.equal(view.presentationTime,10+FINISH_HOLD_SECONDS);
 assert.equal(view.player.finishRunoutElapsed,FINISH_HOLD_SECONDS);
 assert.ok(Math.hypot(view.car.x-origin.x,view.car.z-origin.z)>10,'the final crossing must not freeze under the result card');
 assert.deepEqual(view.rank().map(e=>[e.id,e.finishTime]),race.rank().map(e=>[e.id,e.finishTime]));
 assert.equal(competitiveState(race),before);
 const regular=make();for(let i=1;i<=144;i++)finishRunoutView(regular,{postFinishSeconds:i/60});
 assert.deepEqual(motion(finishRunoutView(regular,{postFinishSeconds:FINISH_HOLD_SECONDS}).player),motion(view.player));
 const restored=finishRunoutView(race);assert.equal(restored.presentationTime,race.time);assert.deepEqual(saveVehicle(restored.car),saveVehicle(race.car));
 race.done=false;assert.equal(finishRunoutView(race,{postFinishSeconds:FINISH_HOLD_SECONDS}).presentationTime,race.time,'a presentation hold cannot advance cars during an active race');
 for(const postFinishSeconds of [-.1,NaN,Infinity,FINISH_HOLD_SECONDS+.1])assert.throws(()=>finishRunoutView(race,{postFinishSeconds}),/presentation time/);
 race.done=true;assert.equal(competitiveState(race),before);
});

// Optional validation against an actual CI recording save, kept outside git:
// NITRO_FINISH_FIXTURE=/absolute/path/live-seed3-save.json node --test tests/finish-runout.test.mjs
if(process.env.NITRO_FINISH_FIXTURE)test('actual seed 3 CI save separates GOLDEN and CRIMSON without changing any race bytes',()=>{
 const data=JSON.parse(readFileSync(process.env.NITRO_FINISH_FIXTURE,'utf8')),track=new Track(data.trackId);
 const race=Race.restore(track,data.race,readVehicle(data.vehicle,6,track),readDriver(data.driver,6,track,true),true,6);
 const before=competitiveState(race),a=race.entries.find(e=>e.name==='GOLDEN'),b=race.entries.find(e=>e.name==='CRIMSON');
 assert.equal(race.seed,3);assert.ok(Math.abs(race.time-84.6)<1e-8);assert.ok(Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z)<.3);
 const view=finishRunoutView(race),golden=view.entries.find(e=>e.id===a.id),crimson=view.entries.find(e=>e.id===b.id);
 const separation=Math.hypot(golden.car.x-crimson.car.x,golden.car.z-crimson.car.z);
 assert.ok(separation>4.8&&separation<5.5,'the actual physical coast must clear the overlapping finish poses: '+separation);
 assert.equal(competitiveState(race),before);assert.deepEqual(view.rank().map(e=>[e.id,e.finishTime]),race.rank().map(e=>[e.id,e.finishTime]));
});
