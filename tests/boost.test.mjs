import test from 'node:test';
import assert from 'node:assert/strict';
import {BOOST_RULES,boostInitial,updateBoost,interruptBoost,miniReady,nitroReady,validateBoostSnapshot} from '../game/boost.mjs';
const dt=1/120;
function state(){return {time:0,...boostInitial()};}
function step(c,seconds,cmd={},env={}){for(let i=0;i<Math.round(seconds/dt);i++){c.time+=dt;updateBoost(c,cmd,dt,{speed:45,slip:.23,safe:true,headingError:.08,...env});}return c;}
function press(c,kind){step(c,dt,{[kind]:true});step(c,dt);return c;}
function drift(c,seconds=.9){step(c,seconds,{drift:true});step(c,dt,{}, {slip:.15});return c;}
test('passive slip, tapping and unavailable presses cannot create boost',()=>{
 const c=state();step(c,5,{}, {slip:.45});assert.equal(c.boost,0);assert.equal(c.nitroStock,0);assert.equal(c.miniCharges,0);press(c,'mini');press(c,'boost');assert.equal(c.miniCount,0);assert.equal(c.nitroCount,0);
 for(let i=0;i<20;i++){step(c,.075,{drift:true});step(c,.075,{}, {slip:.12});}assert.equal(c.miniCharges,0);
});
test('valid controlled drift grants two W charges and stock earned only from drift',()=>{
 const c=state();drift(c);assert.equal(c.miniCharges,2);assert.ok(miniReady(c));assert.ok(c.boost>0&&c.boost<1);assert.equal(c.driftCount,1);
 step(c,2.1);assert.equal(c.miniCharges,0);assert.equal(c.wastedMini,2);
 for(let i=0;i<8;i++){drift(c,1.4);step(c,2.1);}assert.equal(c.nitroStock,2);assert.equal(c.earnedStock,2);assert.ok(c.boost>=0&&c.boost<=1);
});
test('nitro is a discrete stock and a held button never consumes the next tank',()=>{
 const c=state();c.nitroStock=2;assert.ok(nitroReady(c));step(c,dt,{boost:true});assert.equal(c.nitroStock,1);assert.ok(c.nitroRemaining>2.99);assert.equal(c.nitroCount,1);
 step(c,4,{boost:true});assert.equal(c.nitroStock,1);assert.equal(c.nitroRemaining,0);assert.equal(c.nitroCount,1);
 step(c,dt);press(c,'boost');assert.equal(c.nitroStock,0);assert.equal(c.nitroCount,2);
});
test('WW accepts two fresh presses without a cooldown and cannot exceed earned stock',()=>{
 const c=drift(state());press(c,'mini');assert.equal(c.miniCharges,1);assert.equal(c.combo,'MINI BOOST');
 step(c,.12);assert.ok(miniReady(c));press(c,'mini');assert.equal(c.miniCount,2);assert.equal(c.combo,'WW');assert.equal(c.comboDisplaySequence,'WW');assert.equal(c.miniCharges,0);press(c,'mini');assert.equal(c.miniCount,2);
});
function combo(order,wait=.62){const c=drift(state());c.nitroStock=1;const start=c.time;
 if(order==='CWW'){press(c,'boost');step(c,.12);press(c,'mini');step(c,wait-2*dt);press(c,'mini');}
 else{press(c,'mini');step(c,.23);press(c,'boost');step(c,wait-.23-4*dt);press(c,'mini');}
 const power=c.boostPower,force=c.boostForce,label=c.combo;while(c.boosting)step(c,dt);return {c,power,force,label,duration:c.time-start};}
test('CWW / Best CWW and WCW are earned by order and timing; different force and duration',()=>{
 const best=combo('CWW'),early=combo('CWW',.43),wcw=combo('WCW');
 assert.equal(best.label,'BEST CWW');assert.equal(best.c.comboBest,1);assert.equal(early.label,'CWW');assert.equal(early.c.comboBest,0);assert.equal(wcw.label,'WCW');
 assert.ok(best.force>wcw.force);assert.ok(best.power>wcw.power);assert.ok(wcw.duration>best.duration+.40);
 assert.equal(best.c.nitroStock,0);assert.equal(best.c.miniCount,2);assert.equal(wcw.c.nitroCount,1);
});
test('fresh C can spend the next tank during an active burst without stacking duration',()=>{const c=state();c.nitroStock=2;press(c,'boost');step(c,.12);assert.ok(nitroReady(c));press(c,'boost');assert.equal(c.nitroStock,0);assert.equal(c.nitroCount,2);assert.ok(c.nitroRemaining>2.9&&c.nitroRemaining<=BOOST_RULES.nitroDuration);press(c,'boost');assert.equal(c.nitroCount,2);});
test('early CWW remains legal but does not earn Best CWW',()=>{const early=combo('CWW',.12);assert.equal(early.label,'CWW');assert.equal(early.c.comboBest,0);assert.equal(early.c.miniCount,2);});
test('wall impact cancels active thrust and opportunities without refund',()=>{
 const c=drift(state());c.nitroStock=1;press(c,'boost');press(c,'mini');interruptBoost(c);assert.equal(c.nitroStock,0);assert.equal(c.miniCharges,0);assert.equal(c.nitroRemaining,0);assert.equal(c.boostForce,0);assert.equal(c.boosting,false);
});
test('disabled boost cannot fire and snapshot validation rejects invalid stock and timers',()=>{
 const c=drift(state());c.nitroStock=2;step(c,.2,{boost:true,mini:true,allowBoost:false});assert.equal(c.nitroCount,0);assert.equal(c.miniCount,0);assert.equal(c.nitroStock,2);assert.equal(c.boostPower,0);
 const data=Object.fromEntries(Object.keys(boostInitial()).map(k=>[k,c[k]]));assert.deepEqual(validateBoostSnapshot(data),data);assert.throws(()=>validateBoostSnapshot({...data,nitroStock:3}));assert.throws(()=>validateBoostSnapshot({...data,miniRemaining:5}));assert.throws(()=>validateBoostSnapshot({...data,comboDisplaySequence:'CHEAT'}));
});
