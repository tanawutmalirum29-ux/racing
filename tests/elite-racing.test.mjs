import test from 'node:test';
import assert from 'node:assert/strict';
import {Race,RACERS,racerSkill,AI_POLICY_VERSION} from '../game/race.mjs';
import {Track,DT} from '../game/physics.mjs';
import {TRACKS} from '../game/tracks.mjs';

test('S+ applies the same maximum skill to every identity while preserving its driving style',()=>{
 assert.equal(AI_POLICY_VERSION,'elite-4');
 assert.deepEqual(RACERS.map(r=>racerSkill(1,r.skill)),Array(8).fill(1));
 assert.ok(new Set(RACERS.map(r=>r.style)).size>=5);
 for(const r of RACERS){assert.ok(racerSkill(.7,r.skill)<1);assert.ok(racerSkill(.35,r.skill)>=.35);}
 // Changing only the roster's identities must not change the legal launch
 // distribution at maximum skill. They draw from the same seeded sequence.
 const a=new Race(new Track()).reset(8,73,1,{roster:[0,1,2,3,4,5,6,7]});
 const b=new Race(new Track()).reset(8,73,1,{roster:[7,6,5,4,3,2,1,0]});
 assert.deepEqual(a.entries.map(e=>e.plannedLaunch),b.entries.map(e=>e.plannedLaunch));
});

test('all eight S+ cars sustain 200 km/h unassisted on every course and still brake for corners',()=>{
 for(const {id} of TRACKS){
  const track=new Track(id);track.pads=[];
  const race=new Race(track).reset(8,3,1);race.start();
  for(const e of race.entries)e.launchRemaining=e.launchPower=0;
  const measurements=race.entries.map(()=>({current:0,best:0,brakingSeconds:0}));
  while(!race.done&&race.time<120){
   race.step(DT,{laps:1,intensity:1,drift:true,boost:false,technique:'auto'});
   for(const e of race.entries){
    const c=e.car,q=track.road(c.roadId).at(c.roadS),m=measurements[e.id];
    const straight=e.status==='active'&&c.roadId==='main'&&!c.airborne&&Math.abs(q.curve)<.003;
    m.current=straight&&c.speed*3.6>=200?m.current+DT:0;m.best=Math.max(m.best,m.current);
    if(e.status==='active'&&Math.abs(q.curve)>.014&&c.brake>.1&&c.speed*3.6<180)m.brakingSeconds+=DT;
   }
  }
  assert.equal(race.done,true,id);
  for(const e of race.entries){const m=measurements[e.id];
   assert.equal(e.status,'finished',id+' '+e.name);
   assert.ok(m.best>=2,id+' '+e.name+' sustained only '+m.best+'s');
   assert.equal(e.car.nitroCount+e.car.miniCount+e.car.padHits+e.car.airBoosts,0);
   assert.ok(m.brakingSeconds>.1,id+' '+e.name+' must brake below straight pace');
  }
 }
});

test('renovated boulevard and cut geometry expose genuine separate roads with passing room',()=>{
 const track=new Track();
 for(let s=20;s<=360;s+=10){const p=track.at(s);assert.ok(Math.abs(p.curve)<.0001);assert.ok(p.width>=19);}
 const cargo=track.road('cargo-alley');
 assert.ok(cargo.length<102&&cargo.length<cargo.exit-cargo.entry);
 const clear=cargo.nodes.filter(p=>{
  const main=track.nearest(p.x,p.z,Math.round((cargo.entry+(cargo.exit-cargo.entry)*p.s/cargo.length)/track.step),false,35);
  return main.distance>main.width/2+p.width/2+1;
 });
 assert.ok(clear.length*cargo.step>12,'the alley needs a separate interior, not an engulfed lane');
 assert.ok(Math.min(...track.nodes.map(p=>p.width))>=18);
});

test('a committed shortcut releases main-road pass offsets and clears the repeated Terrace entry jam',()=>{
 // Before the fix, these three real race setups steered through the main wall
 // at s824 while applying a main-road lane offset in the rotated branch frame.
 for(const [count,seed] of [[6,2026],[8,3],[8,2026]]){
  const race=new Race(new Track('terrace-switchback')).reset(count,seed,1);race.start();
  const stalled=Array(count).fill(0);
  while(!race.done&&race.time<120){race.step(DT,{laps:1,intensity:1,drift:true,boost:true});
   for(const e of race.entries){stalled[e.id]=race.time>5&&e.status==='active'&&e.car.speed<2?stalled[e.id]+DT:0;assert.ok(stalled[e.id]<2,e.name+' trapped at '+e.car.s);}
  }
  assert.equal(race.done,true);
  for(const e of race.entries){assert.equal(e.status,'finished');assert.equal(e.telemetry.recoveries,0);}
  if(seed===3)assert.ok(race.entries.find(e=>e.name==='EMBER').telemetry.routes.some(r=>r.roadId==='terrace-inside'&&r.exit!==null));
 }
});
