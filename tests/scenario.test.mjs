import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RACE_ONE,getScenario,scenarioBeat,scenarioIntent} from '../game/scenarios.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';

const track=new Track();
function snapshot(race){return {race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver)};}
function restore(state){return Race.restore(track,state.race,state.vehicle,state.driver);}
test('Race One supplies every car with a complete authored route and pedal/line plan, independent of seed and manual inputs',()=>{
 assert.equal(getScenario().title,'การแข่ง1');assert.deepEqual(RACE_ONE.rules,{laps:1,intensity:1,drift:true,boost:true,technique:'auto'});
 assert.equal(RACE_ONE.drivers.length,8);assert.equal(new Set(RACE_ONE.grid).size,8);
 for(const [id,plan] of RACE_ONE.drivers.entries()){
  assert.equal(plan.id,id);assert.equal(plan.line[0][0],0);assert.ok(plan.line.at(-1)[0]>=track.length);
  assert.equal(plan.pace[0][0],0);assert.ok(plan.pace.at(-1)[0]>=track.length);
  assert.deepEqual(Object.keys(plan.cuts),track.branches.map(b=>b.id));
  assert.ok(plan.character.length>0&&plan.moves.length>=3,'all eight have a distinct intent, not one shared lane follower');
  for(const move of plan.moves){assert.ok(move.end>move.start);assert.ok(move.rival!==id&&RACE_ONE.roster.includes(move.rival));}
 }
 const a=new Race(track).resetScenario(),b=new Race(track).reset(2,4294967295,.35,{scenarioId:'race-one',roster:[7,6],grid:[1,0]});
 assert.equal(a.seed,0);assert.equal(b.seed,0);assert.deepEqual(snapshot(a),snapshot(b));
 assert.equal(a.pressLaunch(0,.1),false);a.start(false);b.start(true);
 const badInputs={steer:.55,throttle:0,brake:1,drift:false,allowBoost:false,targetSpeed:0};
 for(let tick=0;tick<120*12;tick++){
  a.step(DT,RACE_ONE.rules);b.step(DT,{laps:5,intensity:.35,drift:false,boost:false,technique:'ww'},badInputs);
 }
 assert.deepEqual(snapshot(a),snapshot(b));
});
test('Race One completes the authored encounters through physical driving with a late overtake and a close finish',()=>{
 const race=new Race(track).resetScenario();race.start();
 const contacts=[],leaders=[],beats=new Set(),maxStep=Array(8).fill(0);let lastLeader=null;
 for(let tick=0;tick<120*110&&!race.done;tick++){
  const previous=race.entries.map(e=>[e.car.x,e.car.z]);race.step(DT,RACE_ONE.rules);
  for(const event of race.events)if(event.type==='contact')contacts.push({...event,time:race.time});
  const leader=race.rank()[0];if(leader.id!==lastLeader){leaders.push({id:leader.id,time:race.time});lastLeader=leader.id;}
  const beat=scenarioBeat(race);if(beat)beats.add(beat.id);
  for(const e of race.entries){const distance=Math.hypot(e.car.x-previous[e.id][0],e.car.z-previous[e.id][1]);maxStep[e.id]=Math.max(maxStep[e.id],distance);assert.ok([e.car.x,e.car.y,e.car.z,e.car.speed].every(Number.isFinite));}
 }
 assert.equal(race.done,true);assert.ok(race.time<90);
 assert.ok(race.entries.every(e=>e.status==='finished'&&e.hp>0&&e.deaths===0&&e.telemetry.recoveries===0));
 assert.ok(maxStep.every(d=>d<1.6),'authored driving never jumps a car to a pose or progress marker');
 assert.ok(contacts.some(e=>e.a===0&&e.b===1&&e.time>3&&e.time<5),'the opening squeeze is a real rigid-body contact');
 assert.ok(contacts.length>=30&&contacts.length<200,'encounters stay active without a permanent collision pileup');
 const hard=contacts.filter(event=>event.impact>5);
 for(const [start,end] of [[6,11],[20,27],[37,45],[52,59]])assert.ok(hard.some(event=>event.time>=start&&event.time<=end),`a visible physical impact belongs to each authored action act ${start}–${end}s`);
 assert.ok(new Set(hard.map(event=>`${event.a}:${event.b}`)).size>=4,'several rivals trade blows instead of one permanently touching pair');
 assert.ok(race.entries.some(entry=>entry.hp<85),'the encounters leave an actual physical cost');
 assert.ok(new Set(leaders.map(e=>e.id)).size>=4);assert.ok(leaders.some(e=>e.id===2&&e.time>70),'the final sprint changes the lead on track');
 const finish=race.rank();assert.equal(finish[0].id,2);assert.equal(finish[1].id,3);assert.ok(finish[1].finishTime-finish[0].finishTime>.04&&finish[1].finishTime-finish[0].finishTime<.5);
 assert.ok(finish.at(-1).finishTime-finish[0].finishTime<4);
 for(const e of race.entries){const intended=Object.entries(RACE_ONE.drivers[e.racerId].cuts).filter(([,take])=>take).map(([id])=>id);assert.deepEqual(e.telemetry.routes.map(r=>r.roadId),intended,'each authored road decision must be physically traversed');}
 assert.equal(race.entries[4].car.jumps,1,'GOLDEN takes the authored bridge ramp');
 assert.deepEqual([...beats],RACE_ONE.beats.map(b=>b.id));
});
test('an authored scenario save restores driving decisions exactly across the branch and the final sprint',()=>{
 const original=new Race(track).resetScenario();original.start();
 for(let tick=0;tick<120*13;tick++)original.step(DT,RACE_ONE.rules);
 const saved=snapshot(original),copy=restore(saved);assert.deepEqual(snapshot(copy),saved);
 for(let tick=0;tick<120*65&&!original.done;tick++){original.step(DT,RACE_ONE.rules);copy.step(DT,RACE_ONE.rules);if(tick%120===0)assert.deepEqual(snapshot(copy),snapshot(original));}
 assert.deepEqual(snapshot(copy),snapshot(original));assert.equal(copy.done,true);
 for(const bad of [{scenarioVersion:RACE_ONE.version+1},{scenarioId:'missing'},{scenarioId:''},{scenarioId:null},{seed:7}])assert.throws(()=>restore({...saved,race:{...saved.race,...bad}}),/scenario/i);
 const wrongGrid=structuredClone(saved);[wrongGrid.race.entries[0].grid,wrongGrid.race.entries[1].grid]=[wrongGrid.race.entries[1].grid,wrongGrid.race.entries[0].grid];assert.throws(()=>restore(wrongGrid),/scenario/i);
});
test('switching back to a legacy race removes authored driver bindings and omits scenario metadata',()=>{
 const changed=new Race(track).resetScenario().reset(8,17,1),legacy=new Race(track).reset(8,17,1);
 assert.equal(changed.scenario,null);assert.ok(!('scenarioId' in changed.save()));assert.ok(!Object.hasOwn(changed.driver,'chooseCut'));assert.ok(!Object.hasOwn(changed.driver,'lineOffset'));
 changed.start();legacy.start();for(let tick=0;tick<120*8;tick++){changed.step(DT,{intensity:1});legacy.step(DT,{intensity:1});}
 assert.deepEqual(snapshot(changed),snapshot(legacy));
});

test('authored rivalry reacts to the actual nearby car and gives up a plan when that rival is elsewhere',()=>{
 const race=new Race(track).resetScenario(),entry=race.entries[2],rival=race.entries[0],station=350,q=track.at(station);
 const position=(car,s,offset)=>{const p=track.at(s);car.x=p.x+p.rx*offset;car.z=p.z+p.rz*offset;car.y=p.height;car.s=s;car.roadS=s;car.roadId='main';car.index=Math.round(s/track.step);};
 position(entry.car,station,-2);position(rival.car,station+12,-1);
 const inside=scenarioIntent(race,entry);assert.equal(inside.kind,'late-brake');assert.equal(inside.rivalId,0);assert.ok(inside.push>0);
 position(rival.car,station+12,3);const outside=scenarioIntent(race,entry);
 assert.ok(Math.abs(outside.lane-inside.lane)>2,'the planned move responds to where the rival actually is');
 position(rival.car,station+130,3);const absent=scenarioIntent(race,entry);
 assert.equal(absent.push,0,'a departed rival cannot pull a car along an invisible formation');
 assert.notEqual(absent.lane,outside.lane);
});

test('a saved version-one scenario keeps the original physical script and finishing result',()=>{
 const v1=getScenario('race-one',1),race=new Race(track).reset(8,0,1,{scenarioId:v1.id,scenarioVersion:v1.version});
 assert.equal(race.scenario.version,1);assert.equal(getScenario().version,2);race.start();
 for(let tick=0;tick<120*23;tick++)race.step(DT);
 const copy=restore(snapshot(race));assert.equal(copy.scenario.version,1);
 while(!race.done&&race.time<90){race.step(DT);copy.step(DT);}
 assert.deepEqual(snapshot(copy),snapshot(race));
 const finish=race.rank();assert.equal(finish[0].id,2);assert.ok(Math.abs(finish[0].finishTime-74.43333333333864)<DT/4);
 assert.ok(Math.abs(finish.at(-1).finishTime-76.59166666667369)<DT/4);
 assert.ok(Math.abs(finish[0].hp-99.00224635352566)<1e-8,'a compatibility plan cannot silently adopt the new aggressive encounter inputs');
});
