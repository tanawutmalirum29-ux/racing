import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,Vehicle,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {TRACKS} from '../game/tracks.mjs';
import {buildCity,buildCar,buildLivery,broadcastCamera,cameraObstructed,carPose,tunnelExposure,QUALITY} from '../game/renderer.mjs';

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
test('roof numbers sit above the curved canopy rather than disappearing inside it',()=>{
 const body=buildCar().body.a,livery=buildLivery(44,'drifter').a,letters=[];
 for(let i=0;i<livery.length;i+=11)if(livery[i+1]>1&&livery[i+4]>.9&&livery[i+6]>.9)letters.push(livery.slice(i,i+3));
 assert.ok(letters.length>80,'a full two-digit roof badge is present');
 for(const [x,y,z] of letters){
  let canopy=-Infinity;
  for(let i=0;i<body.length;i+=33){
   const [ax,ay,az]=body.slice(i,i+3),[bx,by,bz]=body.slice(i+11,i+14),[cx,cy,cz]=body.slice(i+22,i+25);
   const det=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(det)<1e-10)continue;
   const a=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/det,b=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/det,c=1-a-b;
   if(a>=-1e-6&&b>=-1e-6&&c>=-1e-6)canopy=Math.max(canopy,a*ay+b*by+c*cy);
  }
  assert.ok(Number.isFinite(canopy),'the number remains over the actual roof');
  assert.ok(y>canopy+.002,`letter at ${x},${z} is hidden by the canopy (${y} <= ${canopy})`);
  assert.ok(y<canopy+.022,'the badge follows the crown without floating above it');
 }
});
test('both exterior door badges read 55 rather than its mirrored 22 shape',()=>{
 const mesh=buildLivery(55,'strategist').a,scale=.049,width=11*scale;
 const expected=['11111','10000','10000','11110','00001','00001','11110'];
 for(const side of [-1,1]){
  const pixels=Array.from({length:7},()=>Array(11).fill('0'));
  for(let i=0;i<mesh.length;i+=66){
   if(Math.abs(mesh[i+3]-side)>.01||mesh[i+6]>.1||mesh[i+1]>1)continue;
   // Looking at the +X door, screen-right points +Z; at the -X door it points -Z.
   const y=(mesh[i+1]+mesh[i+23])/2,z=(mesh[i+2]+mesh[i+24])/2;
   const column=Math.floor((side*(z-.06)+width/2)/scale),row=6-Math.floor((y-.405)/scale);
   if(row>=0&&row<7&&column>=0&&column<11)pixels[row][column]='1';
  }
  assert.deepEqual(pixels.map(row=>row.slice(0,5).join('')),expected,`first digit on exterior side ${side}`);
  assert.deepEqual(pixels.map(row=>row.slice(6,11).join('')),expected,`second digit on exterior side ${side}`);
 }
});
test('recorded Sky Link approach is visible through city geometry and finish run-in keeps its pair legible',()=>{
 const track=new Track(),world=buildCity(track,'low'),race=new Race(track).reset(6,3,.7);race.start(true);
 const reference=new Race(track).reset(6,3,.7);reference.start(true);
 while(!reference.done&&reference.time<180)reference.step(DT,{intensity:.7,drift:true,boost:true,technique:'auto',laps:1});
 assert.equal(reference.done,true);const finish=reference.entries.filter(e=>[4,0].includes(e.id)).map(e=>e.finishTime),firstFinish=Math.min(...finish),lastFinish=Math.max(...finish);
 assert.ok(world.cameraOccluders.length>100,'real buildings provide visibility obstacles');
 assert.equal(cameraObstructed([0,2,-10],[0,2,10],[{center:[0,2,0],half:[2,2,2],yaw:Math.PI/4}]),true);
 assert.equal(cameraObstructed([8,2,-10],[8,2,10],[{center:[0,2,0],half:[2,2,2],yaw:Math.PI/4}]),false);
 const scenes=[{time:10.233333333333222,mode:'junction',ids:[2],cameraId:'sky-choice'},
  {time:16.05,mode:'junction',ids:[2],cameraId:'sky-choice'},
  {time:22.05,mode:'junction',ids:[2],cameraId:'sky-choice'},
  {time:32.508333333333,mode:'pair',ids:[5,1],cameraId:'bridge-jump'},
  {time:firstFinish-3,mode:'finish',ids:[4,0],cameraId:'finish-all'},
  {time:firstFinish-.6,mode:'finish',ids:[4,0],cameraId:'finish-all'},
  {time:lastFinish,mode:'finish',ids:[4,0],cameraId:'finish-all'}];
 for(const scene of scenes){
  while(!race.done&&race.time+DT/2<scene.time)race.step(DT,{intensity:.7,drift:true,boost:true,technique:'auto',laps:1});
  assert.ok(race.time+DT>=scene.time,'camera fixture must reach its actual race time');
  for(const aspect of [16/9,9/16]){
   const view=broadcastCamera(track,race.entries,scene,aspect,world.cameraOccluders);
   assert.equal(view.obstructed,false,`${scene.mode} at ${scene.time} must not look through a building`);
   if(scene.mode==='pair'){
    assert.ok(world.cameraOccluders.some(o=>o.segment),'the real cable segments participate in visibility checks');
    // The widened bridge no longer puts the old32.508s pose through a cable.
    // Intersect an actual generated cable, independently of changed race timing.
    const cable=world.cameraOccluders.find(o=>o.segment),mid=cable.segment[0].map((v,i)=>(v+cable.segment[1][i])/2);
    assert.equal(cameraObstructed([mid[0]-3,mid[1],mid[2]],[mid[0]+3,mid[1],mid[2]],[cable]),true,'real cable segments still obstruct the optical ray');
    const held=broadcastCamera(track,race.entries,{...scene,clearCorridor:view.obstructionAvoided,avoidancePreset:view.avoidancePreset},aspect,world.cameraOccluders);
    assert.deepEqual(held.eye,view.eye,'a held avoidance camera must not alternate sides on the next frame');
   }
   if(scene.mode==='finish'&&!view.obstructionAvoided){
    const nearest=track.nearestRoad(view.eye[0],view.eye[2]);
    assert.ok(Math.abs(nearest.offset)<nearest.width/2-1.1,'finish boom must be inside the lamp-pole line');
   }
   for(const id of view.visibleIds??scene.ids){const car=race.entries[id].car;framed(view,car);
    if(scene.mode==='finish'){
     const project=(x,y,z)=>{const m=view.vp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w,(m[1]*x+m[5]*y+m[9]*z+m[13])/w];};
     const points=[];for(const x of [-1.2,1.2])for(const z of [-2.4,2.4])for(const y of [0,1.45])points.push(project(car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),car.y+y,car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)));
     const width=(Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0])))/2;
     // A fixed line view lets a distant arrival grow into the foreground;
     // it cannot zoom back toward each tail badge after the winner crosses.
     if(car.s>track.length-25||race.entries[id].status==='finished')assert.ok(width>.027,`finish protagonist ${id} occupies less than 2.7% of the frame near the line at ${scene.time}: ${width}`);
     else assert.ok(width>.01,`the approaching car is too small to establish at ${scene.time}: ${width}`);
    }
   }
  }
 }
});
