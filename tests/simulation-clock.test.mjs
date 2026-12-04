import test from 'node:test';
import assert from 'node:assert/strict';
import {DT,Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {framePhysicsBudget} from '../game/simulation-clock.mjs';

function simulate(framePattern,seconds,timeScale=1){
 const race=new Race(new Track()).reset(6,3,.7),rules={intensity:.7,laps:1,drift:true,boost:true,technique:'auto'};
 race.start();let wall=0,remainder=0,frame=0;
 while(wall<seconds-1e-9){
  const elapsed=Math.min(framePattern[frame++%framePattern.length],seconds-wall);
  const budget=framePhysicsBudget(remainder,elapsed,timeScale);remainder=budget.remainder;wall+=elapsed;
  for(let i=0;i<budget.steps&&!race.done;i++)race.step(DT,rules);
 }
 return {race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),done:race.done};
}

test('60 fps, 2.5 fps and irregular render frames produce the same race after equal wall time',()=>{
 const reference=simulate([1/60],30);
 assert.ok(Math.abs(reference.race.time-30)<DT/2);
 assert.deepEqual(simulate([.4],30),reference);
 assert.deepEqual(simulate([.13,.82,.05,1],30),reference);
});

test('render stalls preserve every finish tick and deliberate playback speed remains deterministic',()=>{
 const reference=simulate([1/60],90);assert.equal(reference.done,true);
 assert.deepEqual(simulate([.4,1.5,.1],90),reference);
 assert.deepEqual(simulate([.4],45,2),reference);
 assert.deepEqual(simulate([.5],180,.5),reference);
});

test('a suspended tab reports discarded wall time instead of pretending it was simulated',()=>{
 const budget=framePhysicsBudget(DT/2,8,2,{active:false});
 assert.equal(budget.acceptedWallSeconds,2);assert.equal(budget.droppedWallSeconds,6);
 assert.equal(budget.steps,480);assert.ok(Math.abs(budget.remainder-DT/2)<1e-10);
 const resumed=framePhysicsBudget(budget.remainder,.4,2);
 assert.equal(resumed.steps,96);assert.equal(resumed.droppedWallSeconds,0);
});

test('a visible GPU stall longer than two seconds preserves active race time and every physics tick',()=>{
 const budget=framePhysicsBudget(DT/2,8,1);
 assert.equal(budget.acceptedWallSeconds,8);assert.equal(budget.droppedWallSeconds,0);
 assert.equal(budget.steps,960);assert.ok(Math.abs(budget.remainder-DT/2)<1e-10);
 assert.deepEqual(simulate([3.7,4.3,6],30),simulate([1/60],30));
 assert.deepEqual(simulate([8],90),simulate([1/60],90));
});
