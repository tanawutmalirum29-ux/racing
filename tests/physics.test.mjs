import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {Track,Vehicle,Driver,DT,sectorAt,SECTORS} from '../game/physics.mjs';
import {buildCar,buildCity,Camera,splitWorld,inverseMatrix,motionState} from '../game/renderer.mjs';
function simulate(seconds,opts={}){const track=new Track(),car=new Vehicle(track),driver=new Driver(track);let boostTime=0,maxOffset=0,minClearance=Infinity;for(let i=0;i<Math.round(seconds/DT);i++){car.step(driver.update(car,DT,opts),DT);boostTime+=car.boosting?DT:0;const q=track.road(car.roadId).nearest(car.x,car.z,car.index);maxOffset=Math.max(maxOffset,Math.abs(q.offset));minClearance=Math.min(minClearance,q.width/2-Math.abs(q.offset));}return {track,car,boostTime,maxOffset,minClearance};}
test('closed track is finite and arc-length sampled',()=>{const t=new Track();assert.ok(t.length>2000);for(const p of t.nodes){assert.ok(Object.values(p).every(Number.isFinite));assert.ok(p.speed>0&&p.speed<=78);}const a=t.at(-.01),b=t.at(t.length-.01);assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-6);assert.ok(Math.abs(t.node(0).height-t.node(-1).height)<.1);});
test('default driver completes multiple laps with drift and nitro without walls',()=>{const {car,boostTime,maxOffset,minClearance}=simulate(240);assert.ok(car.lap>=3);assert.equal(car.wallHits,0);assert.ok(car.maxSpeed*3.6>230);assert.ok(car.driftTime>30);assert.ok(boostTime>2);assert.ok(minClearance>=.90);assert.ok(Object.values(car).filter(v=>typeof v==='number').every(Number.isFinite));console.log({laps:car.lap,maxKmh:car.maxSpeed*3.6,driftSeconds:car.driftTime,boostTime,maxOffset});});
test('deterministic replay of input and fixed step',()=>{const a=simulate(65).car,b=simulate(65).car;for(const k of ['x','z','yaw','vx','vz','time','progress','boost','lap'])assert.equal(a[k],b[k]);});
test('grip-only driver completes a lap',()=>{const {car}=simulate(170,{drift:false,boost:false,intensity:1});assert.ok(car.lap>=2);assert.equal(car.wallHits,0);assert.equal(car.boosting,false);assert.equal(car.drift,0);});
test('all procedural meshes have finite vertices',()=>{const car=buildCar(),city=buildCity(new Track());for(const mesh of [...Object.values(car),city]){assert.ok(mesh.a.length>0);assert.equal(mesh.a.length%33,0);assert.ok(mesh.a.every(Number.isFinite));}assert.ok(city.a.length*4<40*1024*1024);assert.ok(car.body.a.length/33>1000);});
test('all camera modes have finite matrices at speed',()=>{const t=new Track(),car=new Vehicle(t),d=new Driver(t),c=new Camera();for(let i=0;i<120*80;i++){car.step(d.update(car,DT),DT);if(i%120===0)for(const mode of ['chase','hood','side','orbit'])for(const aspect of [16/9]){const r=c.update(car,t,1/60,mode,aspect);assert.ok(r.vp.every(Number.isFinite));assert.ok(r.eye.every(Number.isFinite));}}});
test('manifest and local runtime source',()=>{const manifest=JSON.parse(readFileSync(new URL('../simverse.game.json',import.meta.url),'utf8'));assert.equal(manifest.source.root,'game');assert.equal(manifest.source.entry,'index.html');const files=readdirSync(new URL('../game/',import.meta.url));assert.ok(files.includes('index.html'));for(const f of files.filter(f=>f.endsWith('.mjs'))){const src=readFileSync(new URL('../game/'+f,import.meta.url),'utf8');assert.ok(!/https?:\/\//.test(src),'runtime cannot depend on external URLs');}const html=readFileSync(new URL('../game/index.html',import.meta.url),'utf8');assert.ok(html.includes('id="game"'));assert.ok(html.includes('src="./app.mjs"'));});

test('landscape-only entry and SDK controls',()=>{const html=readFileSync(new URL('../game/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../game/app.mjs',import.meta.url),'utf8'),css=readFileSync(new URL('../game/style.css',import.meta.url),'utf8');assert.ok(html.includes('width="1920" height="1080"'));assert.ok(app.includes('OUTPUT_WIDTH=1920,OUTPUT_HEIGHT=1080'));assert.ok(!html.includes('id="ratio"'));assert.ok(!app.includes("control('ratio'"));assert.ok(css.includes('aspect-ratio:16/9'));});

test('continuous elevated road, bridge, downhill and tunnel sectors',()=>{
 const t=new Track(),height=s=>t.at(s).height;
 assert.ok(height(1200)>26);assert.ok(height(0)<1);assert.ok(height(280)>12&&height(280)<16);assert.ok(height(1380)>10&&height(1380)<15);assert.ok(height(1800)<1.2);
 assert.ok(Math.max(...t.nodes.map(p=>Math.abs(p.grade)))<.14);
 assert.equal(sectorAt(1200,t.length).id,'bridge');assert.equal(sectorAt(2200,t.length).id,'tunnel');
 assert.equal(sectorAt(t.length+1200,t.length).id,'bridge');assert.equal(SECTORS.length,8);
});
test('all intensity presets drive the elevated course without wall impacts',()=>{
 for(const intensity of [.35,.5,.65,.8,.86,.9,.95,1]){const {car}=simulate(6*85,{intensity});assert.ok(car.lap>=6,'intensity '+intensity);assert.equal(car.wallHits,0,'intensity '+intensity);}
});
test('spatial chunks retain every city vertex and bounded geometry',()=>{
 const city=buildCity(new Track()),chunks=splitWorld(city);assert.ok(chunks.length>40);assert.equal(chunks.reduce((sum,c)=>sum+c.a.length,0),city.a.length);for(const c of chunks){assert.ok(c.center.every(Number.isFinite));assert.ok(c.half.every(x=>Number.isFinite(x)&&x>=0));}
});
test('chase, side and orbit keep the whole car framed on ramps and drifts',()=>{
 const t=new Track(),car=new Vehicle(t),driver=new Driver(t),cams=Object.fromEntries(['chase','side','orbit'].map(m=>[m,new Camera()]));
 for(let i=0;i<120*155;i++){car.step(driver.update(car,DT),DT);if(i%2!==0)continue;const route=t.road(car.roadId),q=route.at(car.roadS),lift=car.y-q.height;for(const [mode,cam] of Object.entries(cams)){
  const {vp,eye}=cam.update(car,t,1/60,mode,16/9);const road=route.nearest(eye[0],eye[2],car.index);assert.ok(eye[1]-road.height>.8);assert.ok(eye[1]-road.height<5.0+lift);
  for(const x of [-1.2,1.2])for(const z of [-2.4,2.4])for(const y of [.04,1.52]){
   const X=car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),Z=car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw),Y=car.y+y+q.grade*(Math.sin(q.yaw)*(X-car.x)+Math.cos(q.yaw)*(Z-car.z));
   const w=vp[3]*X+vp[7]*Y+vp[11]*Z+vp[15],nx=(vp[0]*X+vp[4]*Y+vp[8]*Z+vp[12])/w,ny=(vp[1]*X+vp[5]*Y+vp[9]*Z+vp[13])/w;assert.ok(w>0&&Math.abs(nx)<=1&&Math.abs(ny)<=1,mode+' at '+car.s);
  }
 }}
});

test('perceptual speed curve is bounded and rises smoothly with speed and boost',()=>{
 let previous=-1;for(let v=0;v<=90;v++){const s=motionState(v,0,0,'chase');assert.ok(s.strength>=previous&&s.strength<=1.35);previous=s.strength;}
 assert.equal(motionState(0,0,0,'chase').strength,0);assert.ok(motionState(55,1,5,'chase').strength>motionState(55,0,5,'chase').strength);
 assert.ok(motionState(55,0,0,'hood').strength>motionState(55,0,0,'orbit').strength);
});
test('view-projection inverse remains accurate across the elevated track',()=>{
 const t=new Track(),car=new Vehicle(t),driver=new Driver(t),cam=new Camera();for(let i=0;i<120*80;i++){car.step(driver.update(car,DT),DT);if(i%120!==0)continue;const {vp}=cam.update(car,t,1/60,'chase',16/9),inv=inverseMatrix(vp);assert.ok(inv&&inv.every(Number.isFinite));for(let r=0;r<4;r++)for(let c=0;c<4;c++){let sum=0;for(let k=0;k<4;k++)sum+=vp[k*4+r]*inv[c*4+k];assert.ok(Math.abs(sum-Number(c===r))<.002);}}
 assert.equal(inverseMatrix(new Float32Array(16)),null);
});

test('AI learns legal WW, CWW and WCW and never gains stock from passive slip',()=>{
 for(const technique of ['auto','ww','cww','wcw']){const {car}=simulate(240,{technique});assert.ok(car.lap>=3);assert.equal(car.wallHits,0);assert.ok(car.miniCount>20);assert.ok(car.comboWW>0);
  if(technique==='ww'){assert.equal(car.nitroCount,0);assert.equal(car.comboCWW,0);assert.equal(car.comboWCW,0);}else{assert.ok(car.nitroCount>5);if(technique==='cww')assert.ok(car.comboBest>0);else if(technique==='wcw')assert.ok(car.comboWCW>0);else{assert.ok(car.comboBest>0);assert.ok(car.comboWCW>0);}}
 }
 const grip=simulate(240,{drift:false,boost:true}).car;assert.equal(grip.boost,0);assert.equal(grip.earnedStock,0);assert.equal(grip.nitroCount,0);assert.equal(grip.miniCount,0);
 const off=simulate(240,{drift:true,boost:false}).car;assert.equal(off.nitroCount,0);assert.equal(off.miniCount,0);assert.equal(off.boosting,false);
});
test('boost combos improve lap progress relative to drift without boost',()=>{
 const a=simulate(240,{drift:true,boost:true}).car,b=simulate(240,{drift:true,boost:false}).car;assert.ok(a.progress>b.progress+50);assert.ok(a.nitroCount>0&&b.nitroCount===0);assert.equal(a.wallHits,0);assert.equal(b.wallHits,0);
});
