import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, Vehicle, Driver, DT } from '../game/physics.mjs';
import { Camera } from '../game/renderer.mjs';

// Measure movement relative to the car, not world-space travel at racing speed.
// A route-id change must not teleport the rendered chase eye off the old ribbon.
for(const intensity of [.70,.86,1]) test('continuous chase view across shortcut junctions at intensity '+intensity,()=>{
 const track=new Track(),car=new Vehicle(track),driver=new Driver(track);
 // Deliberately traverse every legal branch; policy changes must not silently stop
 // exercising the camera handoff at a slower optional route. Physics stays unchanged.
 driver.chooseCut=()=>true;
 const cameras=[1,2,4].map(skip=>({skip,camera:new Camera(),last:null,exits:new Set()}));
 for(let i=0;i<120*180 && car.lap<2;i++){
  car.step(driver.update(car,DT,{intensity}),DT);
  const pos=[car.x,car.y,car.z];
  for(const c of cameras){
   if(i%c.skip)continue;
   const view=c.camera.update(car,track,DT*c.skip,'chase',16/9);
   assert.ok(view.eye.every(Number.isFinite)&&view.vp.every(Number.isFinite));
   if(c.last){
    const jump=Math.hypot(...view.eye.map((v,j)=>v-c.last.eye[j]-(pos[j]-c.last.pos[j])));
    assert.ok(jump<=.15*c.skip,'camera snapped '+jump.toFixed(3)+'m at '+car.time.toFixed(3)+'s, '+c.last.road+' -> '+car.roadId+', '+120/c.skip+'fps');
    assert.equal(c.camera.cut,false,'route transition must not reset the camera');
    if(c.last.road!=='main'&&car.roadId==='main')c.exits.add(c.last.road);
   }
   c.last={eye:view.eye,pos,road:car.roadId};
  }
 }
 assert.equal(car.lap,2);
 assert.equal(car.wallHits,0);
 for(const c of cameras){
  assert.ok(c.exits.has('sky-link')&&c.exits.has('inside-cut'));
  if(intensity>=.86)assert.ok(c.exits.has('cargo-alley'));
 }
});
