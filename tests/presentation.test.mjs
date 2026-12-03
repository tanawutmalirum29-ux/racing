import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle} from '../game/physics.mjs';
import {TRACKS} from '../game/tracks.mjs';
import {buildCity,buildCar,buildLivery,broadcastCamera,carPose,tunnelExposure,QUALITY} from '../game/renderer.mjs';

function place(track,s,offset=0,road=track){const c=new Vehicle(track),p=road.at(s);Object.assign(c,{x:p.x+p.rx*offset,y:p.height,z:p.z+p.rz*offset,yaw:p.yaw,s:track.station(road,s),roadS:s,roadId:road.id,index:Math.round(s/road.step)});return c;}
function framed(view,c){
 const vp=view.vp;
 for(const x of [-1.2,1.2])for(const z of [-2.4,2.4])for(const y of [0,1.5]){
  const X=c.x+x*Math.cos(c.yaw)+z*Math.sin(c.yaw),Y=c.y+y,Z=c.z-x*Math.sin(c.yaw)+z*Math.cos(c.yaw),w=vp[3]*X+vp[7]*Y+vp[11]*Z+vp[15];
  assert.ok(w>0);assert.ok(Math.abs((vp[0]*X+vp[4]*Y+vp[8]*Z+vp[12])/w)<.95);assert.ok(Math.abs((vp[1]*X+vp[5]*Y+vp[9]*Z+vp[13])/w)<.95);
 }
}
test('each course has finite road, landmark and junction geometry on Low',()=>{
 for(const def of TRACKS){const t=new Track(def.id),mesh=buildCity(t,'low');assert.ok(mesh.a.length>10000,def.id);assert.ok(mesh.a.every(Number.isFinite),def.id);assert.equal(mesh.a.length%33,0);}
});
test('quality tiers reduce rendering work while retaining the same driver meshes',()=>{
 const t=new Track(),low=buildCity(t,'low').a.length,high=buildCity(t,'high').a.length;
 assert.ok(low<high*.85);assert.ok(QUALITY.low.particles<QUALITY.medium.particles&&QUALITY.medium.particles<QUALITY.high.particles);
 assert.equal(QUALITY.low.bloom,false);assert.equal(QUALITY.high.bloom,true);
 const car=buildCar();assert.ok(car.body.a.some((v,i)=>i%11===9&&v>2),'glass has its own material response');
 for(const style of ['balanced','technical','aggressive','drifter','strategist']){const m=buildLivery(44,style);assert.ok(m.a.length>1000&&m.a.every(Number.isFinite));}
});
test('broadcast pair, fork and finish shots fit both cars on all three courses and both aspect ratios',()=>{
 for(const def of TRACKS){const t=new Track(def.id),cut=t.branches[0];
  const scenes=[{mode:'pair',cars:[place(t,310,-3),place(t,335,3)]},{mode:'junction',cars:[place(t,cut.entry+35,2),place(t,Math.min(35,cut.length*.4),0,cut)]},{mode:'finish',cars:[place(t,t.length-20,-3),place(t,t.length-18,3)]}];
  for(const scene of scenes)for(const aspect of [16/9,9/16]){
   const entries=scene.cars.map((car,id)=>({id,car})),view=broadcastCamera(t,entries,{mode:scene.mode,ids:[0,1]},aspect);
   assert.ok(view.vp.every(Number.isFinite));assert.ok(view.eye[1]>t.nearestRoad(view.eye[0],view.eye[2]).height+.8);
   for(const car of scene.cars)framed(view,car);
  }
 }
});
test('body dives toward the nose under braking and tunnel exposure changes continuously',()=>{
 const base={yaw:0,pitch:-.09,roll:-.12},p={yaw:0,grade:0};
 assert.ok(carPose(base,p).pitch>0);assert.ok(carPose(base,p).roll>0);
 assert.ok(Math.abs(carPose(base,p,false).pitch)+Math.abs(carPose(base,p,false).roll)===0);
 const t=new Track();for(let s=2070;s<2370;s+=.1)assert.ok(Math.abs(tunnelExposure(t,s+.1)-tunnelExposure(t,s))<.003);
 assert.equal(tunnelExposure(new Track('saltline-speedway'),2200),0);
});
