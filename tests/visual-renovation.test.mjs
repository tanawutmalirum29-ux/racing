import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,DT} from '../game/physics.mjs';
import {buildCity,exhaustVisual,headlightRig,cameraObstructed,lampAt} from '../game/renderer.mjs';

test('renovated pit buildings, towers and street furniture leave the physical roads clear',()=>{
 for(const trackId of ['neon-rush','saltline-speedway','terrace-switchback']){
  const track=new Track(trackId),world=buildCity(track,'low');
  assert.ok(world.roadsideFixtures.length>=5,trackId+' has checked placed architecture/fixtures');
  for(const f of world.roadsideFixtures){
   // Independent, denser perimeter sampling than the placement check. The centre,
   // all four sides and all corners must remain outside any main/cut road.
   const samples=[[0,0]];
   for(let t=-.5;t<=.50001;t+=.125)for(const side of [-.5,.5])samples.push([t,side],[side,t]);
   for(const [u,v] of samples){
    const x=f.x+u*f.width*Math.cos(f.yaw)+v*f.depth*Math.sin(f.yaw),z=f.z-u*f.width*Math.sin(f.yaw)+v*f.depth*Math.cos(f.yaw),p=track.nearestRoad(x,z);
    assert.ok(p.distance>=p.width/2+.72,`${trackId} ${f.kind} cuts into ${p.roadId??'road'} at ${x},${z}`);
   }
  }
  assert.ok(world.a.every(Number.isFinite));
 }
});

test('exhaust ignition follows a real shift and boost state, without changing the car',()=>{
 const track=new Track('saltline-speedway'),car=new Vehicle(track);
 car.reset(track);let prior=null,bursts=0,boosts=0;
 for(let i=0;i<120*7;i++){
  car.step({steer:0,throttle:1,brake:0,drift:false,allowBoost:false,targetSpeed:80},DT);
  const before=JSON.stringify({...car,track:null}),next=exhaustVisual(car,prior);
  assert.equal(JSON.stringify({...car,track:null}),before,'rendering does not supply power');
  if(next.kind==='combustion')bursts++;
  if(next.kind==='boost')boosts++;
  prior=next;
 }
 assert.ok(bursts>0,'natural upshifts produce a short warm exhaust flash');assert.equal(boosts,0);
 const cooldown=exhaustVisual({...car,time:car.time+1},prior);assert.equal(cooldown.kind,'off');
 const seek=exhaustVisual({...car,time:0,gear:1},prior);assert.equal(seek.kind,'off','seeking clears an old combustion flash');
 const nitro=exhaustVisual({...car,boosting:true,nitroRemaining:1,miniRemaining:0},null);
 assert.equal(nitro.kind,'boost');assert.ok(nitro.scale>.5&&nitro.scale<1);
 assert.ok(nitro.scale*1.63<1.5,'the boost plume stays shorter than a car');
});

test('night headlight pools follow the nearest actual racers at every quality budget',()=>{
 const entries=Array.from({length:8},(_,id)=>({id,status:'active',car:{x:id*5,y:0,z:0,yaw:Math.PI/2}}));
 const before=JSON.stringify(entries),view=[31,2,0];
 const low=headlightRig(entries,view,2),high=headlightRig(entries,view,4);
 assert.deepEqual(low.ids,[6,7]);assert.deepEqual(high.ids,[6,7,5,4]);assert.equal(low.positions.length,12);assert.equal(high.directions.length,12);
 assert.ok(low.positions[0]>entries[6].car.x+2,'source is at the front bumper');
 assert.ok(Math.abs(low.directions[0]-1)<1e-9&&Math.abs(low.directions[2])<1e-9);
 assert.equal(JSON.stringify(entries),before);
});

test('street lamp poles and arms obstruct camera rays at their rendered positions on every quality',()=>{
 const track=new Track('neon-rush');let reference;
 for(const quality of ['low','medium','high']){
  const world=buildCity(track,quality),poles=world.cameraOccluders.filter(o=>o.kind==='street-lamp-pole'),arms=world.cameraOccluders.filter(o=>o.kind==='street-lamp-arm');
  assert.ok(poles.length>100,'the city shoulders contain registered thin poles');assert.equal(arms.length,poles.length);
  const fixtures=poles.map(o=>({segment:o.segment,radius:o.radius,roadId:o.roadId,station:o.station,side:o.side}));
  if(reference)assert.deepEqual(fixtures,reference,'quality cannot hide an obstructing lamp from the director');else reference=fixtures;
  for(let i=0;i<poles.length;i++){
   const pole=poles[i],arm=arms[i],road=track.road(pole.roadId),p=road.at(pole.station),lamp=lampAt(track,Math.round(pole.station/road.step),pole.side,road),[a,b]=pole.segment;
   assert.ok(Math.abs(a[1]-(p.height+.2))<1e-7);assert.ok(Math.abs(b[1]-(lamp.position[1]+.15))<1e-7);
   assert.ok(Math.abs(a[0]-(p.x+p.rx*pole.side*(p.width/2+.55)))<1e-7);
   assert.ok(Math.abs(a[2]-(p.z+p.rz*pole.side*(p.width/2+.55)))<1e-7);
   assert.deepEqual(arm.segment[0],b);assert.ok(Math.abs(arm.segment[1][0]-lamp.position[0])<1e-7);assert.ok(Math.abs(arm.segment[1][2]-lamp.position[2])<1e-7);
   const y=a[1]+1.2;
   assert.equal(cameraObstructed([a[0]-5,y,a[2]],[a[0]+5,y,a[2]],[pole]),true,'a body-height ray through the actual pole is blocked');
   assert.equal(cameraObstructed([a[0]-5,y,a[2]+1],[a[0]+5,y,a[2]+1],[pole]),false,'clear rays beside the narrow pole remain usable');
  }
 }
});
