import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {saveVehicle,readVehicle,saveDriver} from '../game/snapshot.mjs';
import {applyBodyContact,readBodyDamage,bodyDamageUniforms,BODY_DAMAGE_LIMIT} from '../game/body-damage.mjs';
import {emitContactSparks} from '../game/contact-effects.mjs';

const contact=(car,side=1)=>({type:'surface-contact',surface:'car',a:0,b:1,time:car.time,
 point:[car.x+Math.cos(car.yaw)*side,car.y+.48,car.z-Math.sin(car.yaw)*side],normal:[1,0,0],velocity:[0,0,32],normalSpeed:3,slipSpeed:18,depth:.025});

test('a mild real contact leaves local exposed metal and a dent on only the struck body panel',()=>{
 const car=new Vehicle(new Track()),before=saveVehicle(car);
 applyBodyContact(car,contact(car),DT);const patches=car.bodyDamage.patches;
 assert.equal(patches.length,1);assert.equal(patches[0].panel,4);assert.ok(patches[0].wear>.2);assert.ok(patches[0].dent>.1);
 assert.deepEqual(Object.fromEntries(Object.entries(saveVehicle(car)).filter(([key])=>key!=='bodyDamage')),before,'cosmetic damage must not change force, pose or progression');
 applyBodyContact(car,contact(car,-1),DT);assert.deepEqual(car.bodyDamage.patches.map(p=>p.panel),[1,4]);
 const uniforms=bodyDamageUniforms(car);assert.equal(uniforms.count,2);assert.equal(uniforms.points.length,BODY_DAMAGE_LIMIT*4);
 assert.deepEqual([...uniforms.normals.slice(0,3)],[-1,0,0]);assert.deepEqual([...uniforms.normals.slice(4,7)],[1,0,0]);
});

test('body wear is bounded, persists after contact and remains attached when a car moves',()=>{
 const car=new Vehicle(new Track());
 for(let tick=0;tick<3000;tick++)applyBodyContact(car,contact(car),DT);
 const saved=structuredClone(car.bodyDamage);assert.equal(saved.patches.length,1);assert.equal(saved.patches[0].wear,1);
 assert.ok(saved.patches[0].dent<=1);car.x+=200;car.z-=80;car.yaw+=1;car.time+=30;
 assert.deepEqual(car.bodyDamage,saved,'scars use body-local coordinates and do not evaporate with particles');
 const under={...contact(car),surface:'ground',point:[car.x+Math.sin(car.yaw)*2.2,car.y+.02,car.z+Math.cos(car.yaw)*2.2],normalSpeed:10,slipSpeed:50};
 applyBodyContact(car,under,DT);assert.equal(car.bodyDamage.patches.at(-1).panel,8);
 car.reset();assert.deepEqual(car.bodyDamage.patches,[]);assert.equal(saveVehicle(car).bodyDamage,undefined);
});

test('snapshot damage is deeply copied, validated and optional for historical clean vehicles',()=>{
 const track=new Track(),car=new Vehicle(track);applyBodyContact(car,contact(car),DT);
 const saved=saveVehicle(car),read=readVehicle(saved,6,track),copy=Object.assign(new Vehicle(track),read);
 assert.deepEqual(saveVehicle(copy),saved);applyBodyContact(car,contact(car),DT);
 assert.notDeepEqual(car.bodyDamage,saved.bodyDamage);assert.deepEqual(copy.bodyDamage,saved.bodyDamage);
 const old={...saved};delete old.bodyDamage;assert.equal(readVehicle(old,6,track).bodyDamage,undefined);
 for(const value of [null,{version:2,patches:[]},{version:1,patches:[...saved.bodyDamage.patches,...saved.bodyDamage.patches]},
  {version:1,patches:[{...saved.bodyDamage.patches[0],x:100}]},{version:1,patches:[{...saved.bodyDamage.patches[0],wear:Infinity}]}])assert.throws(()=>readBodyDamage(value));
});

test('actual racing damage survives checkpoint restore and replay seek without changing the competitive trajectory',()=>{
 const track=new Track(),race=new Race(track).resetScenario(),control=new Race(track).resetScenario();race.start();control.start();
 const replay=new RaceReplay(track).begin(race);let saved=null;
 for(let tick=1;tick<=120*12;tick++){
  const events=race.step(DT);replay.record(race,events);control.step(DT);
  // Removing paint history must not alter the next physical step.
  for(const e of control.entries)e.car.bodyDamage={version:1,patches:[]};
  if(tick===120*6)saved={race:structuredClone(race.save()),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver)};
 }
 const damaged=race.entries.filter(e=>e.car.bodyDamage.patches.length);assert.ok(damaged.length>=2);
 assert.deepEqual(race.entries.map(e=>[e.car.x,e.car.y,e.car.z,e.car.speed,e.hp]),control.entries.map(e=>[e.car.x,e.car.y,e.car.z,e.car.speed,e.hp]));
 const restored=Race.restore(track,saved.race,readVehicle(saved.vehicle,6,track),saved.driver);
 for(let tick=0;tick<120*6;tick++)restored.step(DT);
 assert.deepEqual(restored.entries.map(e=>e.car.bodyDamage),race.entries.map(e=>e.car.bodyDamage));
 const sought=replay.seek(12);assert.deepEqual(sought.entries.map(e=>e.car.bodyDamage),race.entries.map(e=>e.car.bodyDamage));
});

test('hard contacts add a bounded flash, metal chips and dust at the measured patch',()=>{
 const car=new Vehicle(new Track()),event={...contact(car),normalSpeed:8},particles=[];
 emitContactSparks(particles,new Map(),[event],DT,160,()=>.5);
 assert.ok(particles.filter(p=>p.spark).length>=20);assert.ok(particles.some(p=>p.flash));assert.ok(particles.some(p=>p.debris));assert.ok(particles.some(p=>p.dust));
 for(const p of particles){assert.deepEqual(p.origin,event.point);assert.ok(p.life<=.93);assert.ok([p.x,p.y,p.z,p.vx,p.vy,p.vz,p.life].every(Number.isFinite));}
 assert.ok(particles.length<=160);
});
