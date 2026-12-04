import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCity,cameraObstructed} from '../game/renderer.mjs';
import {captureTunnelRace,traceTunnelCamera,tunnelTriangles,tunnelRayHit,TUNNEL_MODES} from './tunnel-camera-fixture.mjs';

const fixture=captureTunnelRace(),world=buildCity(fixture.track,'low');
const counters=[];
function clear(result){
 assert.ok(result.tunnelFrames>20,JSON.stringify({mode:result.mode,ids:result.ids,frames:result.frames}));
 assert.deepEqual(result.failures,[],JSON.stringify({mode:result.mode,ids:result.ids,pattern:result.pattern,first:result.failures[0]}));
 assert.equal(result.blocked+result.fixtureBlocked+result.outside+result.unframed,0);
 assert.ok(result.maxContinuousVerticalSpeed<14,`${result.mode} ${result.ids}: vertical tracking speed ${result.maxContinuousVerticalSpeed}m/s`);
 counters.push(result);
}
function held(result){
 const cuts=result.cuts.filter(c=>c.station>=2120&&c.station<=2335);
 for(let i=1;i<cuts.length;i++)assert.ok(cuts[i].time-cuts[i-1].time>=.4,`${result.mode} ${result.ids} repeats a tunnel cut after ${cuts[i].time-cuts[i-1].time}s`);
 assert.ok(cuts.length<=3,`${result.mode} ${result.ids} made ${cuts.length} cuts inside the tunnel`);
}

test('Metro walls, roof, portals and beams participate in actual camera visibility at every quality',()=>{
 const selected=mesh=>mesh.cameraOccluders.filter(o=>o.kind?.startsWith('tunnel-'));
 const surfaces=selected(world);assert.equal(surfaces.filter(o=>o.kind==='tunnel-wall').length,216);assert.equal(surfaces.filter(o=>o.kind==='tunnel-roof').length,108);assert.equal(surfaces.filter(o=>o.kind==='tunnel-portal').length,2);assert.equal(surfaces.filter(o=>o.kind==='tunnel-beam').length,22);
 for(const quality of ['medium','high'])assert.deepEqual(selected(buildCity(fixture.track,quality)),surfaces,'visibility geometry must not disappear on Low');
 const triangles=tunnelTriangles(fixture.track);assert.equal(triangles.length,648);
 const rendered=new Set(surfaces.filter(o=>o.triangles).flatMap(o=>o.vertices.map(p=>p.join(','))));
 for(let i=0;i<world.a.length&&rendered.size;i+=11)rendered.delete(world.a.slice(i,i+3).join(','));
 assert.equal(rendered.size,0,'every camera surface vertex must exist in the rendered mesh');
 for(const shape of surfaces.filter(o=>o.triangles)){
  const [a,b,c]=shape.vertices,center=a.map((v,i)=>(v+b[i]+c[i])/3),u=b.map((v,i)=>v-a[i]),v=c.map((x,i)=>x-a[i]);
  const raw=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],normal=raw.map(x=>x/Math.hypot(...raw)),from=center.map((v,i)=>v+normal[i]),to=center.map((v,i)=>v-normal[i]);
  assert.equal(cameraObstructed(from,to,[shape]),true);assert.ok(tunnelRayHit(from,to,triangles));
 }
});

test('actual close MINT/PHANTOM battle stays framed in moving modes; fixed finish honestly reports racers still in Metro',()=>{
 for(const mode of TUNNEL_MODES){const result=traceTunnelCamera(fixture,{mode,ids:[7,3],world});clear(result);held(result);if(mode==='finish')assert.ok(result.declaredOffscreen>20,'the fixed finish camera must not teleport to Metro to rescue a badge');else assert.equal(result.declaredOffscreen,0,'a close pair that fits must not be reduced to one car');}
});

test('all eight actual racers clear both Metro portals in every selectable mode at 15Hz rendering',()=>{
 for(let id=0;id<8;id++)for(const mode of TUNNEL_MODES){const result=traceTunnelCamera(fixture,{mode,ids:[id],pattern:[8],world});clear(result);held(result);}
});

test('distant locked rivals get a stable legal primary composition without changing selected identities',()=>{
 for(const ids of [[7,4],[0,5]])for(const mode of TUNNEL_MODES){const result=traceTunnelCamera(fixture,{mode,ids,pattern:[2,5,1,16,3,7,30],world});clear(result);held(result);if(mode!=='hood')assert.ok(result.declaredOffscreen>10,'the genuinely separated rival needs an explicit off-screen indication');}
});

test('uneven render frames and real event-driven director choices preserve camera safety and race state',()=>{
 for(const mode of [...TUNNEL_MODES,'director']){const result=traceTunnelCamera(fixture,{mode,ids:[7,3],pattern:[2,5,1,16,3,7,30],world});clear(result);if(mode!=='director')held(result);}
 assert.equal(JSON.stringify(fixture.race.save()),fixture.finalState,'camera evaluation cannot alter the completed physics state');
});
