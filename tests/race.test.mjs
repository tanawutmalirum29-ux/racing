import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,Driver,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {carContact,solveContact} from '../game/collision.mjs';
import {launchRating,LAUNCH} from '../game/launch.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
const track=new Track();
test('OBB side/rear contact transfers momentum but separate decks never collide',()=>{
 const a={x:0,y:0,z:0,yaw:0,vx:0,vz:20,yawRate:0},b={...a,z:4.3,vz:10};
 const c=carContact(a,b);assert.ok(c);solveContact(a,b,c);assert.ok(a.vz<20&&b.vz>10);assert.ok(Math.abs(a.vz+b.vz-30)<1e-8);
 assert.equal(carContact(a,{...b,y:4}),null);assert.equal(carContact(a,{...b,x:8}),null);
 const side={...a,x:1.9,z:0,vx:-5};assert.ok(carContact(a,side));
});
test('launch is one legal press, bounded power with no free nitro',()=>{
 const r=new Race(track).reset(6,123);assert.equal(r.pressLaunch(0,.78),true);assert.equal(r.pressLaunch(0,.81),false);r.start(false);
 assert.equal(launchRating(.78).label,'PERFECT');assert.equal(r.player.launchPower,.2);assert.equal(r.player.car.nitroStock,0);assert.equal(launchRating(null).label,'MISS');
 assert.equal(launchRating(.4).label,'EARLY');assert.equal(launchRating(1.05).label,'LATE');
});
test('grid is deterministic and all cars begin clear of one another',()=>{
 for(const n of [2,4,6,8]){const a=new Race(track).reset(n,911),b=new Race(track).reset(n,911);
  assert.deepEqual(a.entries.map(e=>e.grid),b.entries.map(e=>e.grid));
  for(const e of a.entries)for(const f of a.entries)if(e!==f)assert.equal(carContact(e.car,f.car),null);
 }
});
test('sustained scraping wrecks, respawn preserves road, gate and pad credits',()=>{
 const r=new Race(track).reset(1,7),e=r.player,c=e.car,road=track.road('inside-cut'),p=road.at(45);
 Object.assign(c,{x:p.x,y:p.height,z:p.z,roadId:road.id,roadS:p.s,index:Math.round(p.s/road.step),s:track.station(road,p.s),nextGate:5,lap:1,padMask:7,speed:18,vx:10,vz:12});
 for(let i=0;i<300;i++)r.damage(e,true,DT,true);
 assert.equal(e.status,'wrecked');assert.equal(e.deaths,1);assert.equal(r.respawn(e),true);assert.equal(e.status,'ghost');assert.equal(c.roadId,'inside-cut');assert.ok(c.roadS<=37.00001);assert.equal(c.nextGate,5);assert.equal(c.lap,1);assert.equal(c.padMask,7);assert.equal(c.speed,0);
});
test('short scrape recovers and does not wreck',()=>{
 const r=new Race(track).reset(1,7),e=r.player;e.car.speed=18;
 for(let i=0;i<100;i++)r.damage(e,true,DT,false);
 for(let i=0;i<100;i++)r.damage(e,false,DT,false);
 assert.equal(e.status,'active');assert.equal(e.scrape,0);
});
test('race snapshot restores all drivers and positions deterministically',()=>{
 const r=new Race(track).reset(6,123);r.start();for(let i=0;i<120*8;i++)r.step(DT,{laps:2});
 const restored=Race.restore(track,r.save(),saveVehicle(r.car),saveDriver(r.driver));
 assert.deepEqual(restored.save(),r.save());
 for(let i=0;i<120*3;i++){r.step(DT,{laps:2});restored.step(DT,{laps:2});}
 assert.deepEqual(restored.save(),r.save());assert.deepEqual(saveVehicle(restored.car),saveVehicle(r.car));
});
test('multi-car races have real finish times, rank and finite motion',()=>{
 for(const count of [2,4,6,8]){
  const r=new Race(track).reset(count,101+count);r.start();
  for(let i=0;i<120*150&&!r.done;i++)r.step(DT,{laps:1,intensity:.86});
  assert.ok(r.done,'race did not finish '+count);assert.ok(r.rank().filter(e=>e.finishTime!==null).length>=count-1,'too many DNF '+count);
  for(const e of r.entries){assert.ok([e.car.x,e.car.y,e.car.z,e.car.speed].every(Number.isFinite));assert.ok(e.car.speed<100);assert.ok(e.deaths<8);}
 }
});
