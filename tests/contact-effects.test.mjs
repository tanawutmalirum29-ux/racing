import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,Driver,DT,seeded} from '../game/physics.mjs';
import {carContact} from '../game/collision.mjs';
import {Race} from '../game/race.mjs';
import {saveVehicle} from '../game/snapshot.mjs';
import {makePairSurfaceContact,chassisRoadContacts,bodyLandingCompression,groundBodyPose,emitContactSparks} from '../game/contact-effects.mjs';

function at(track,s,offset=0){
 const c=new Vehicle(track),p=track.at(s);Object.assign(c,{x:p.x+p.rx*offset,y:p.height,z:p.z+p.rz*offset,
  yaw:p.yaw,s:p.s,roadS:p.s,index:Math.round(p.s/track.step),speed:40,vx:Math.sin(p.yaw)*40,vz:Math.cos(p.yaw)*40});return c;
}

test('barrier sparks originate on the real contacted wall, with a road-facing normal',()=>{
 const track=new Track(),p=track.at(50),c=at(track,50,p.width/2+.16),samples=[];
 c.vx+=p.rx*5;c.vz+=p.rz*5;
 const q=track.nearest(c.x,c.z,c.index);assert.equal(c.collide(q,samples),true);
 const event=c.contactSamples.find(e=>e.surface==='barrier');assert.ok(event);
 const wall=[q.x+q.rx*q.width/2,q.height+.36,q.z+q.rz*q.width/2];
 assert.ok(Math.hypot(...wall.map((v,i)=>v-event.point[i]))<1e-6);
 assert.deepEqual(event.normal,[-q.rx,0,-q.rz]);assert.ok(event.normalSpeed>4.9);assert.ok(event.slipSpeed>39.9);
 assert.ok(Math.hypot(event.point[0]-c.x,event.point[2]-c.z)>.9,'contact is on metal beside the car, not its centre or exhaust');
 assert.equal('contactSamples' in saveVehicle(c),false);assert.equal('contactLanding' in saveVehicle(c),false);
 c.reset();assert.deepEqual(c.contactSamples,[]);assert.equal(c.contactLanding,null);
});

test('car impact sample retains the SAT contact patch rather than averaging car centres',()=>{
 const a={id:1,car:{x:0,y:4,z:0,yaw:0,vx:0,vz:28,yawRate:0}},b={id:3,car:{x:1.3,y:4.2,z:3.5,yaw:.45,vx:-2,vz:20,yawRate:0}};
 const contact=carContact(a.car,b.car);assert.ok(contact);
 const event=makePairSurfaceContact(a,b,contact,7,4,2.5);
 assert.equal(event.point[0],contact.point[0]);assert.equal(event.point[2],contact.point[1]);assert.ok(event.point[1]>=4.62&&event.point[1]<=5.02);assert.equal(event.a,1);assert.equal(event.b,3);
 assert.ok(Math.hypot(event.point[0]-.65,event.point[2]-1.75)>.1);
 assert.equal(makePairSurfaceContact(a,b,contact,.1,.2,2.5),null);
 assert.ok(makePairSurfaceContact(a,b,contact,.1,4,2.5),'sliding metal emits even when normal impact is small');
});

test('rubber on flat road emits nothing; only the low metal splitter/floor can scrape',()=>{
 const track=new Track(),c=at(track,60);
 assert.deepEqual(chassisRoadContacts(c,track),[]);
 c.pitch=-.09;c.roll=.13;const events=chassisRoadContacts(c,track);assert.ok(events.length>0&&events.length<=2);
 for(const event of events){
  assert.equal(event.surface,'ground');assert.ok(event.clearance<=0);assert.ok(event.depth>=0);
  assert.ok(Math.abs(event.point[1]-event.floor-.006)<1e-9);
  assert.ok(Math.hypot(event.point[0]-c.x,event.point[2]-c.z)>1.5);
 }
 c.airborne=true;assert.deepEqual(chassisRoadContacts(c,track),[]);
 c.airborne=false;c.speed=0;assert.deepEqual(chassisRoadContacts(c,track),[]);
});

test('an actual bridge landing generates a ground contact from measured downward speed',()=>{
 const track=new Track(),c=new Vehicle(track),driver=new Driver(track);let landing=null,contact=null;
 for(let tick=0;tick<120*40&&!contact;tick++){
  const airborne=c.airborne;c.step(driver.update(c,DT),DT);
  if(airborne&&!c.airborne)landing={...c.contactLanding};
  if(landing)contact=c.contactSamples.find(e=>e.surface==='ground'&&e.normalSpeed>3)??null;
 }
 assert.ok(landing&&contact);assert.ok(landing.speed>9);assert.equal(contact.normalSpeed,landing.speed);
 assert.ok(bodyLandingCompression(c)>.2);assert.ok(contact.clearance<=0);
 const saved=saveVehicle(c);assert.equal(saved.contactLanding,undefined);assert.equal(saved.contactSamples,undefined);
});

test('localized streak particles preserve origins, respond to impact and stay within the quality budget',()=>{
 const origin=[18,3,-42],event={type:'surface-contact',surface:'ground',id:4,contactKey:2,time:1,point:origin,
  normal:[0,1,0],velocity:[40,0,0],normalSpeed:9,slipSpeed:40,floor:2.994};
 const particles=Array.from({length:12},()=>({spark:false})),emitters=new Map();
 emitContactSparks(particles,emitters,[event],DT,12,seeded(4));assert.equal(particles.length,12);
 const sparks=particles.filter(p=>p.spark);assert.ok(sparks.length>=9);
 for(const spark of sparks){assert.deepEqual(spark.origin,origin);assert.ok(Math.hypot(spark.x-origin[0],spark.y-origin[1],spark.z-origin[2])<.013);assert.ok(spark.vy>0);assert.ok(spark.life>=.34&&spark.life<=.68);assert.ok(spark.size>=.09&&spark.size<=.16);assert.equal(spark.contactSurface,'ground');}
 for(let tick=1;tick<300;tick++)emitContactSparks(particles,emitters,[{...event,time:1+tick*DT}],DT,12,seeded(tick));
 assert.equal(particles.length,12);assert.equal(emitters.size,1);
 const still=[];emitContactSparks(still,new Map(),[{...event,normalSpeed:0,slipSpeed:0}],DT,12,seeded(4));assert.deepEqual(still,[]);
});

test('การแข่ง1 sends real localized contact events through the ordinary race event path',()=>{
 const race=new Race(new Track()).resetScenario();race.start();let pair=null,ground=null;
 for(let tick=0;tick<120*40&&(!pair||!ground);tick++)for(const event of race.step(DT)){
  if(event.type!=='surface-contact')continue;
  if(event.surface==='car'&&event.normalSpeed>.8)pair??=event;
  if(event.surface==='ground'&&event.normalSpeed>3)ground??=event;
 }
 assert.ok(pair&&ground);assert.ok(pair.a!==pair.b);assert.ok(Number.isInteger(ground.id));
 for(const event of [pair,ground]){assert.equal(event.point.length,3);assert.ok(event.point.every(Number.isFinite));assert.ok(event.normal.every(Number.isFinite));assert.ok(event.time>0);}
 assert.ok(ground.clearance<=0);assert.ok(Math.abs(ground.point[1]-ground.floor-.006)<1e-9);
});


test('Race One heavy bridge landing strikes the front splitter, rebounds and emits a readable outward fan',()=>{
 const track=new Track(),race=new Race(track).resetScenario();race.start();let landed=null,first=[],rebound=false,sparks=[],emitters=new Map();
 for(let tick=1;tick<=120*90&&!race.done;tick++){
  const airborne=race.entries.map(e=>e.car.airborne),events=race.step(DT);
  for(const e of race.entries)if(airborne[e.id]&&!e.car.airborne&&e.car.contactLanding?.speed>4){
   landed??={id:e.id,tick};if(e.id!==landed.id)continue;
   first=events.filter(ev=>ev.id===e.id&&ev.landingNose===true&&ev.normalSpeed>4);
   assert.ok(first.length>0&&first.length<=2,'hard landing must contact actual front metal in the landing tick');
   const pose=groundBodyPose(e.car,track,true);assert.ok(pose.dive>.055);
   for(const ev of first){assert.ok(ev.contactKey>=4);assert.ok(ev.clearance<=0&&ev.depth<=.03200001);assert.ok(Math.abs(ev.point[1]-ev.floor-.006)<1e-9);}
   emitContactSparks(sparks,emitters,first,DT,160,seeded(9));assert.ok(sparks.filter(p=>p.spark).length>=20);
   assert.ok(sparks.some(p=>p.spark&&p.size>=.135&&p.life>=.48));assert.ok(e.car.bodyDamage.patches.some(p=>p.panel===6&&p.wear>.2));
  }
  if(landed&&tick-landed.tick<96){const car=race.entries[landed.id].car,p=groundBodyPose(car,track);rebound||=p.dive<-.005;}
 }
 assert.ok(landed&&rebound);assert.equal(race.done,true);
 assert.deepEqual(race.rank().map(e=>[e.name,Math.round(e.finishTime/DT)]),[['VENOM',8806],['PHANTOM',8812],['CRIMSON',8895],['COBALT',8932],['GOLDEN',8969],['EMBER',9032],['MINT',9035],['FROST',9065]]);
});
