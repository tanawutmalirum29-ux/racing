import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,Driver,DT,wrap,clamp} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {impactDamage,wallDamage,rubbingRate,MAX_HP} from '../game/damage.mjs';
const scrapeSample={nx:1,nz:0,normalSpeed:.15,tangentSpeed:18};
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
test('sustained wall pinning wrecks, respawn preserves road, gate and pad credits',()=>{
 const r=new Race(track).reset(1,7),e=r.player,c=e.car,road=track.road('inside-cut'),p=road.at(45);
 Object.assign(c,{x:p.x,y:p.height,z:p.z,roadId:road.id,roadS:p.s,index:Math.round(p.s/road.step),s:track.station(road,p.s),nextGate:5,lap:1,padMask:7,speed:18,vx:10,vz:12});
 for(let i=0;i<600&&e.status==='active';i++)r.damage(e,[scrapeSample],DT,true,{impact:0,rub:0,presses:[{x:1,z:0,strength:1}]});
 assert.equal(e.hp,0);
 assert.equal(e.status,'wrecked');assert.equal(e.deaths,1);assert.equal(r.respawn(e),true);assert.equal(e.status,'ghost');assert.equal(c.roadId,'inside-cut');assert.ok(c.roadS<=37.00001);assert.equal(c.nextGate,5);assert.equal(c.lap,1);assert.equal(c.padMask,7);assert.equal(c.speed,0);assert.equal(e.hp,MAX_HP);
});
test('short scrape recovers and does not wreck',()=>{
 const r=new Race(track).reset(1,7),e=r.player;e.car.speed=18;
 for(let i=0;i<100;i++)r.damage(e,[scrapeSample],DT,false);
 const hp=e.hp;assert.ok(hp<100&&hp>0);
 for(let i=0;i<100;i++)r.damage(e,[],DT,false);
 assert.equal(e.status,'active');assert.equal(e.scrape,0);assert.equal(e.hp,hp);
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

test('real wall sliding depletes damaged HP, backward respawn and 1.5 seconds of immunity',()=>{
 const r=new Race(track).reset(1,27),e=r.player,c=e.car,p=track.at(140),o=p.width/2-1.08;
 Object.assign(c,{x:p.x+p.rx*o,z:p.z+p.rz*o,y:p.height,s:p.s,roadS:p.s,index:Math.round(p.s/track.step),yaw:p.yaw+.20,vx:Math.sin(p.yaw)*26,vz:Math.cos(p.yaw)*26,speed:26,nextGate:track.gates.findIndex(g=>g>140)});
 e.hp=18;r.start(false);let crash=null,recovery=null;
 for(let i=0;i<120*8&&!recovery;i++){
  const q=track.road(c.roadId).nearest(c.x,c.z,c.index),err=wrap(q.yaw+.25-c.yaw);
  const cmd={steer:clamp(c.slip+err*.8,-.55,.55),throttle:1,brake:0,drift:false,yawRate:clamp(err*4,-1.4,1.4),boost:false,mini:false,allowBoost:true,targetSpeed:88};
  for(const event of r.step(DT,{laps:1},cmd)){
   if(event.type==='wreck')crash={t:r.time,s:c.roadS,gate:c.nextGate,pads:c.padMask};
   if(event.type==='respawn')recovery={t:r.time,s:c.roadS,gate:c.nextGate,pads:c.padMask};
  }
 }
 assert.ok(crash&&recovery);
 assert.ok(crash.t>=1&&crash.t<6);assert.equal(e.hp,MAX_HP);
 assert.ok(recovery.t-crash.t>=.99&&recovery.t-crash.t<1.03);
 assert.ok(Math.abs(crash.s-recovery.s-8)<1e-7);
 assert.equal(recovery.gate,crash.gate);assert.equal(recovery.pads,crash.pads);
 assert.equal(e.status,'ghost');assert.equal(e.timer,1.5);
 // Keep the car still during immunity; the clock is fixed-step rather than frame-dependent.
 const coast={steer:0,throttle:0,brake:0,drift:false,yawRate:0,boost:false,mini:false,allowBoost:true,targetSpeed:0};
 for(let i=0;i<120*1.4;i++)r.step(DT,{laps:1},coast);
 assert.equal(e.status,'ghost');
 for(let i=0;i<20;i++)r.step(DT,{laps:1},coast);
 assert.equal(e.status,'active');
});

test('normal impact severity, friction and pinning are proportional; no solver-pass duplication',()=>{
 assert.equal(impactDamage(.5),0);assert.ok(impactDamage(12)>impactDamage(6));assert.ok(impactDamage(12,true)>impactDamage(12));
 const w={nx:1,nz:0,normalSpeed:.1,tangentSpeed:20};
 const rub=wallDamage([w],[],1),pin=wallDamage([w],[{x:1,z:0,strength:1}],1);
 assert.ok(pin.amount-rub.amount>=41.99);assert.equal(wallDamage([w,w],[],1).amount,rub.amount);
 assert.equal(wallDamage([w],[{x:-1,z:0,strength:1}],1).amount,rub.amount);
 const stopped={...w,tangentSpeed:0};assert.equal(wallDamage([stopped],[],1).amount,0);assert.ok(wallDamage([stopped],[{x:1,z:0,strength:1}],1).amount>20);
 assert.ok(rubbingRate(8,.1)>rubbingRate(2,.1));assert.equal(rubbingRate(0,.1),0);
});
test('HP belongs to every racer; zero HP alone wrecks; ghost is immune; HP never heals passively',()=>{
 const r=new Race(track).reset(6,5);for(const e of r.entries)assert.equal(e.hp,100);
 const e=r.entries[3];r.damage(e,[],DT,false,{impact:40,rub:0,presses:[]});assert.equal(e.hp,60);assert.equal(r.player.hp,100);
 r.wreck(e);assert.equal(e.status,'active');
 r.damage(e,[],DT,false,{impact:60,rub:0,presses:[]});assert.equal(e.hp,0);assert.equal(e.status,'wrecked');assert.equal(e.deaths,1);
 assert.equal(r.respawn(e),true);assert.equal(e.hp,100);
 r.damage(e,[{...scrapeSample,normalSpeed:50}],DT,true,{impact:100,rub:10,presses:[]});assert.equal(e.hp,100);assert.equal(e.status,'ghost');
});
test('v5 health state round trips; v4 migrates; jam recovery does not heal',()=>{
 const r=new Race(track).reset(3,7);r.player.hp=42;r.entries[1].hp=13;r.entries[2].hp=0;r.wreck(r.entries[2]);
 const data=r.save();const back=Race.restore(track,data,saveVehicle(r.car),saveDriver(r.driver));
 assert.deepEqual(back.save(),data);
 const legacy={...data,entries:data.entries.map(({hp,...m})=>m)};
 const old=Race.restore(track,legacy,saveVehicle(r.car),saveDriver(r.driver),true,4);
 assert.deepEqual(old.entries.map(e=>e.hp),[100,100,0]);
 const solo=new Race(track).reset(1,1);solo.player.hp=34;solo.time=10;solo.player.stuck=6;solo.damage(solo.player,[],DT,true);assert.equal(solo.player.status,'ghost');assert.equal(solo.player.hp,34);assert.equal(solo.player.deaths,0);
});
test('real car contact damages both cars in the race step; high relative speed hurts more',()=>{
 function rear(speed){const r=new Race(track).reset(2,23),q=track.at(160),p=track.at(164.4);
  for(const [e,f,v] of [[r.player,q,speed],[r.entries[1],p,10]])Object.assign(e.car,{x:f.x,y:f.height,z:f.z,yaw:f.yaw,vx:Math.sin(f.yaw)*v,vz:Math.cos(f.yaw)*v,speed:v,roadId:'main',s:f.s,roadS:f.s,index:Math.round(f.s/track.step),nextGate:track.gates.findIndex(g=>g>f.s)});
  const cmd={steer:0,throttle:0,brake:0,drift:false,yawRate:0,boost:false,mini:false,allowBoost:true,targetSpeed:90};
  r.entries[1].driver.update=()=>cmd;r.step(DT,{laps:1},cmd);return r.entries.map(e=>e.hp);}
 const low=rear(13),high=rear(30);assert.ok(low.every(h=>h<100));assert.ok(high.every((h,i)=>h<low[i]));
});

test('a real rival pressing the player into a wall increases damage beyond solo scraping',()=>{
 function run(pinned){
  const r=new Race(track).reset(pinned?2:1,27),p=track.at(140),edge=p.width/2-.96;
  for(const [e,offset,angle] of [[r.player,edge,.18],...(pinned?[[r.entries[1],edge-2.12,.42]]:[])]){
   const c=e.car;Object.assign(c,{x:p.x+p.rx*offset,z:p.z+p.rz*offset,y:p.height,s:p.s,roadS:p.s,index:Math.round(p.s/track.step),yaw:p.yaw+angle,vx:Math.sin(p.yaw)*20,vz:Math.cos(p.yaw)*20,speed:20,nextGate:track.gates.findIndex(g=>g>140)});
  }
  r.start(false);let peakPin=0;
  const damage=r.damage.bind(r);
  r.damage=(e,w,dt,auto,d)=>{if(e.id===0)peakPin=Math.max(peakPin,wallDamage(w,d.presses,dt).pin);return damage(e,w,dt,auto,d);};
  const cmd=(c,angle)=>{const q=track.road(c.roadId).nearest(c.x,c.z,c.index),err=wrap(q.yaw+angle-c.yaw);return {steer:clamp(c.slip+err*.8,-.55,.55),throttle:1,brake:0,drift:false,yawRate:clamp(err*4,-1.4,1.4),boost:false,mini:false,allowBoost:true,targetSpeed:88};};
  if(pinned)r.entries[1].driver.update=c=>cmd(c,.42);
  for(let i=0;i<60;i++)r.step(DT,{laps:1},cmd(r.car,.18));
  return {hp:r.player.hp,peakPin};
 }
 const solo=run(false),pinned=run(true);
 assert.equal(solo.peakPin,0);assert.ok(pinned.peakPin>.8);
 assert.ok(pinned.hp<solo.hp-1,'pinned car should take more damage');
});

test('arcade balance: low ordinary collision and scrape damage; pinned scrape is dangerous',()=>{
 const w={nx:1,nz:0,normalSpeed:.1,tangentSpeed:20};
 const solo=wallDamage([w],[],1).amount,pin=wallDamage([w],[{x:1,z:0,strength:1}],1).amount;
 assert.ok(impactDamage(12)<7&&impactDamage(12,true)<11);
 assert.ok(impactDamage(100)<=28&&impactDamage(100,true)<=38);
 assert.ok(solo>=4&&solo<=6&&pin>=50&&pin>solo*8);
 assert.ok(rubbingRate(8,.1)<1);
 const r=new Race(track).reset(1,7);r.player.car.speed=20;
 for(let i=0;i<120*4;i++)r.damage(r.player,[w],DT,false);
 assert.ok(r.player.hp>=75&&r.player.hp<=85&&r.player.deaths===0);
});

test('light tangential wall rub preserves speed and boost; real wall impact costs momentum',()=>{
 const c=new Vehicle(track);
 c.vx=.6;c.vz=30;c.yawRate=.2;c.nitroRemaining=1;
 c.hitWall(1,0,.01);
 assert.ok(c.vz>29.8&&Math.abs(c.vx)<.1);
 assert.equal(c.nitroRemaining,1);assert.equal(c.wallHits,0);
 c.vx=12;c.vz=30;c.yawRate=.4;c.nitroRemaining=1;
 c.hitWall(1,0,.01);
 assert.ok(c.vz<20&&Math.abs(c.vx)<1);
 assert.ok(c.yawRate>.2&&c.yawRate<.4);
 assert.equal(c.nitroRemaining,0);assert.equal(c.wallHits,1);
 assert.ok(impactDamage(12,true)<10);
});
