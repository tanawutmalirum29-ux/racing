import test from 'node:test';
import assert from 'node:assert/strict';
import {Track} from '../game/physics.mjs';
import {buildCity,splitWorld,QUALITY} from '../game/renderer.mjs';
import {cityLayout,footprintCorners,CITY_DISTRICTS} from '../game/city-layout.mjs';
import {renderCityStreets} from '../game/city-scenery.mjs';
import {finishParkingBay,FINISH_PARKING} from '../game/finish-parking.mjs';

const track=new Track('neon-rush'),layout=cityLayout(track);
const side=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
// Independent convex clipping measures actual overlap area, including two thin
// crossed rectangles whose corners can all lie outside the other footprint.
function overlapArea(subject,clip){
 let out=subject;
 for(let k=0;k<clip.length;k++){
  const a=clip[k],b=clip[(k+1)%clip.length],input=out;out=[];
  for(let i=0;i<input.length;i++){
   const p=input[i],q=input[(i+1)%input.length],u=side(a,b,p),v=side(a,b,q);
   if(u>=0)out.push(p);
   if((u>=0)!==(v>=0)){const t=u/(u-v);out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);}
  }
 }
 return Math.abs(out.reduce((n,p,i)=>{const q=out[(i+1)%out.length];return n+p[0]*q[1]-q[0]*p[1];},0)/2);
}
function lineDistance(p,a,b){
 const d=[b[0]-a[0],b[1]-a[1]],t=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/(d[0]*d[0]+d[1]*d[1])));
 return Math.hypot(p[0]-a[0]-d[0]*t,p[1]-a[1]-d[1]*t);
}
function insideTriangle(p,triangle){
 const signs=triangle.map((a,i)=>side(a,triangle[(i+1)%3],p));
 return signs.every(s=>s>=-1e-6)||signs.every(s=>s<=1e-6);
}

test('city parcels vary in scale and orientation while every building clears roads, neighbours and the finish apron',()=>{
 assert.ok(layout.buildings.length>140);
 assert.ok(new Set(layout.buildings.map(b=>b.kind)).size>=4);
 assert.ok(new Set(layout.buildings.map(b=>Math.round(b.height/10))).size>=9);
 assert.ok(new Set(layout.buildings.map(b=>Math.round(b.yaw*100))).size>15);
 for(let i=0;i<layout.buildings.length;i++){
  const b=layout.buildings[i],corners=footprintCorners(b.footprint);
  for(const other of layout.buildings.slice(i+1))assert.ok(overlapArea(corners,footprintCorners(other.footprint))<1e-6,'building podiums must not overlap');
  for(const reserved of layout.reservations)assert.ok(overlapArea(corners,footprintCorners(reserved))<1e-6,'building must leave the full venue/apron clear');
  for(let j=0;j<corners.length;j++)for(let k=0;k<=16;k++){
   const a=corners[j],c=corners[(j+1)%corners.length],p=[a[0]+(c[0]-a[0])*k/16,a[1]+(c[1]-a[1])*k/16],road=track.nearestRoad(...p);
   assert.ok(road.distance-road.width/2>1.5,'every full facade clears every driving road');
   for(const street of layout.streets)assert.ok(lineDistance(p,street.a,street.b)>street.width/2+1.2,'building must clear rounded street ends as well as carriageways');
   assert.ok(!(p[0]>104&&p[0]<204&&p[1]>77),'buildings cannot grow in the river');
  }
 }
});

test('decorative city intersections have connected asphalt and no curbs or dashes through their centres',()=>{
 const triangles=[],mesh={tri(a,b,c,m){triangles.push({points:[a,b,c],m});},quad(a,b,c,d,m){this.tri(a,b,c,m);this.tri(a,c,d,m);}};
 renderCityStreets(mesh,layout);
 const asphalt=triangles.filter(t=>t.m.metal===-1),curbs=triangles.filter(t=>Math.abs(t.m.c[0]-137/255)<1e-8),dashes=triangles.filter(t=>Math.abs(t.m.c[0]-167/255)<1e-8),junctions=new Map();
 for(const street of layout.streets)for(const [point,joined] of [[street.a,street.junctionA],[street.b,street.junctionB]])if(joined){const key=point.join(','),list=junctions.get(key)??[];list.push(street);junctions.set(key,list);}
 let checked=0;
 for(const [key,roads] of junctions)if(roads.length>=3){
  const p=key.split(',').map(Number),near=asphalt.filter(t=>t.points.some(v=>Math.hypot(v[0]-p[0],v[2]-p[1])<16));
  for(const dx of [-1.8,0,1.8])for(const dz of [-1.8,0,1.8])assert.ok(near.some(t=>insideTriangle([p[0]+dx,p[1]+dz],t.points.map(v=>[v[0],v[2]]))),'junction pavement cannot contain holes');
  assert.ok(!curbs.some(t=>{const c=[t.points.reduce((n,v)=>n+v[0],0)/3,t.points.reduce((n,v)=>n+v[2],0)/3];return Math.hypot(c[0]-p[0],c[1]-p[1])<2.4;}),'curbs must stop around intersecting streets');
  assert.ok(!dashes.some(t=>{const c=[t.points.reduce((n,v)=>n+v[0],0)/3,t.points.reduce((n,v)=>n+v[2],0)/3];return Math.hypot(c[0]-p[0],c[1]-p[1])<2.4;}),'lane dashes must stop around intersecting streets');
  checked++;
 }
 assert.ok(checked>80,'the backdrop is a connected city rather than isolated road tiles');
 assert.ok(asphalt.every(t=>t.points.every(p=>p[1]===-.142)),'all joins use one exact surface level');
});

test('architecture silhouettes and parking positions are identical across quality tiers within the mobile world budget',()=>{
 const low=buildCity(track,'low'),high=buildCity(track,'high');
 assert.deepEqual(low.cityLayout,high.cityLayout);
 assert.deepEqual(low.cameraOccluders.filter(o=>o.kind==='city-architecture'),high.cameraOccluders.filter(o=>o.kind==='city-architecture'));
 assert.ok(high.architectureStats.facadePanels>low.architectureStats.facadePanels*2);
 assert.ok(low.a.length<high.a.length*.85);
 assert.ok(high.a.length*4<40*1024*1024,'the upgraded city stays inside the existing world allocation');
 for(const id of ['neon-rush','saltline-speedway','terrace-switchback']){
  const t=id==='neon-rush'?track:new Track(id),world=id==='neon-rush'?low:buildCity(t,'low'),bays=world.parkingApron.bays;
  assert.equal(bays.length,8);assert.equal(world.parkingApron.start,FINISH_PARKING.start);assert.equal(world.parkingApron.entryEnd,FINISH_PARKING.entryEnd);
  // Inspect the actual generated vertical barrier faces, not just the apron
  // metadata. The original 90 m mouth left a wall through the early finisher's
  // path while it was still pulling across to its downstream parking bay.
  const p0=t.at(FINISH_PARKING.start),forward=[Math.sin(p0.yaw),Math.cos(p0.yaw)];
  for(let n=0;n<world.a.length;n+=33){
   if(Math.abs(world.a[n+9]-.18)>1e-8||Math.abs(world.a[n+4])>.5)continue;
   const x=(world.a[n]+world.a[n+11]+world.a[n+22])/3,y=(world.a[n+1]+world.a[n+12]+world.a[n+23])/3,z=(world.a[n+2]+world.a[n+13]+world.a[n+24])/3;
   const station=FINISH_PARKING.start+(x-p0.x)*forward[0]+(z-p0.z)*forward[1];
   if(station<=FINISH_PARKING.start+1||station>=FINISH_PARKING.end-1)continue;
   const road=t.at(station),offset=(x-road.x)*road.rx+(z-road.z)*road.rz;
   assert.ok(Math.abs(offset-road.width/2)>.28||y<road.height+.08||y>road.height+1.1,`${id}: an inner barrier crosses the service apron at ${station.toFixed(2)} m`);
  }
  for(let i=0;i<bays.length;i++){
   assert.deepEqual(bays[i],finishParkingBay(t,i));
   const bay={x:bays[i].x,z:bays[i].z,width:bays[i].width,depth:bays[i].length,yaw:bays[i].yaw};
   for(const other of bays.slice(i+1))assert.ok(overlapArea(footprintCorners(bay),footprintCorners({x:other.x,z:other.z,width:other.width,depth:other.length,yaw:other.yaw}))<1e-6);
   for(const f of world.roadsideFixtures)assert.ok(overlapArea(footprintCorners(bay),footprintCorners(f))<1e-6,`${id}: a parking bay must stay clear of scenery`);
   assert.ok(bays[i].offset-bays[i].width/2>t.at(bays[i].station).width/2+2,'classified cars stop entirely beside the racing lanes');
  }
 }
});

test('authored districts, public spaces, trees and distant skyline leave every course and reserved parcel clear',()=>{
 assert.deepEqual([...new Set(layout.buildings.map(b=>b.district))].sort(),[...CITY_DISTRICTS].sort());
 assert.deepEqual(layout.buildings.filter(b=>b.landmark).map(b=>b.landmark).sort(),['brickworks','civic-lantern','clock-tower','curved-tower','quay-hall','split-crown']);
 assert.ok(layout.publicSpaces.length>100);assert.ok(layout.trees.length>=140);assert.ok(layout.quays.length>=30);
 assert.equal(new Set(layout.publicSpaces.map(p=>p.kind)).size,5);
 // Scenery tests use independent polygon clipping and dense boundary samples,
 // not the planner's SAT function. A canopy has the same obligation as a wall.
 for(const part of [...layout.publicSpaces,...layout.quays,...layout.trees,...layout.background]){
  const corners=footprintCorners(part.footprint);
  for(const b of layout.buildings)assert.ok(overlapArea(corners,footprintCorners(b.footprint))<1e-6,'public space/canopy/skyline cannot overlap a building');
  for(const reserved of layout.reservations)assert.ok(overlapArea(corners,footprintCorners(reserved))<1e-6,'full parking and camera venue stays clear');
  for(let i=0;i<corners.length;i++)for(let j=0;j<=8;j++){
   const a=corners[i],b=corners[(i+1)%corners.length],p=[a[0]+(b[0]-a[0])*j/8,a[1]+(b[1]-a[1])*j/8],road=track.nearestRoad(...p);
   assert.ok(road.distance-road.width/2>1.5,'all scenery footprint edges clear both main and shortcut ribbons');
   for(const street of layout.streets)assert.ok(lineDistance(p,street.a,street.b)>street.width/2+.4,'landscaping cannot cover a local street');
  }
 }
 for(let i=0;i<layout.trees.length;i++)for(const other of layout.trees.slice(i+1))assert.ok(overlapArea(footprintCorners(layout.trees[i].footprint),footprintCorners(other.footprint))<1e-6,'neighbouring crowns retain their spacing');
 for(const id of ['saltline-speedway','terrace-switchback']){
  const t=new Track(id),plan=cityLayout(t);
  for(const b of plan.background){
   const corners=footprintCorners(b.footprint);
   for(const reserved of plan.reservations)assert.ok(overlapArea(corners,footprintCorners(reserved))<1e-6);
   for(let i=0;i<corners.length;i++)for(let j=0;j<=8;j++){
    const a=corners[i],c=corners[(i+1)%corners.length],p=[a[0]+(c[0]-a[0])*j/8,a[1]+(c[1]-a[1])*j/8],road=t.nearestRoad(...p);
    assert.ok(road.distance-road.width/2>1.5,`${id}: the background generator also excludes its outer course`);
   }
  }
 }
});

test('rendered prop geometry fits its declared footprint and only the tiny horizon batch extends Low draw distance',()=>{
 const world=buildCity(track,'low'),ranges=world.cityGeometryRanges;
 assert.ok(ranges.some(r=>r.kind==='tree')&&ranges.some(r=>r.kind==='quay')&&ranges.some(r=>r.kind==='background'));
 for(const range of ranges){
  assert.ok(range.end>range.start,range.id+' has actual rendered geometry');
  const f=range.footprint,c=Math.cos(f.yaw??0),s=Math.sin(f.yaw??0);
  for(let i=range.start;i<range.end;i+=11){
   const dx=world.a[i]-f.x,dz=world.a[i+2]-f.z,u=dx*c-dz*s,v=dx*s+dz*c;
   assert.ok(Math.abs(u)<=f.width/2+.00001&&Math.abs(v)<=f.depth/2+.00001,`${range.kind}/${range.id}: visible geometry must fit its checked footprint`);
  }
 }
 const chunks=splitWorld(world),background=chunks.filter(c=>c.background),regular=chunks.filter(c=>!c.background),count=background.reduce((n,c)=>n+c.a.length/33,0);
 assert.equal(count,world.architectureStats.backgroundTriangles);assert.ok(count>1000&&count<=2000,'far silhouette detail has a deliberately tiny independent budget');
 assert.equal(QUALITY.low.drawDistance,360);assert.ok(regular.every(c=>c.drawDistance===undefined),'normal city chunks keep the mobile distance limit');
 assert.ok(background.every(c=>c.drawDistance===900));assert.ok(background.length<=28,'coarse batching bounds extra draw calls');
 assert.equal(chunks.reduce((n,c)=>n+c.a.length,0),world.a.length,'separating the skyline neither loses nor duplicates a triangle');
 for(const road of track.roads)for(let i=0;i<road.count;i++){
  const p=road.node(i);assert.ok(Math.hypot(p.x,p.z)+p.width/2+10<world.backgroundTerrainInnerRadius,'the hills remain entirely outside the driven city');
 }
 assert.ok(world.a.length/33<220000,'the complete Low city remains near the previous mobile world budget');
});

test('lit facade panes and their backing glazing retain a real depth separation in wide shots',()=>{
 const site=layout.buildings.find(b=>b.kind==='office'&&!b.landmark&&b.district==='glass'&&b.roadDistance<75),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
 assert.ok(site,'a nearby glass office exercises both Low ribbons and detailed facade walls');
 for(const quality of ['low','medium']){
  const world=buildCity(track,quality),range=world.cityGeometryRanges.find(r=>r.kind==='architecture'&&r.footprint===site.footprint),triangles=[];
  for(let i=range.start;i<range.end;i+=33)triangles.push({points:[0,11,22].map(o=>world.a.slice(i+o,i+o+3)),normal:world.a.slice(i+3,i+6),metal:world.a[i+9],em:world.a[i+10]});
  const glazing=triangles.filter(t=>t.metal===2.25&&Math.abs(t.normal[1])<.01),lit=triangles.filter(t=>(t.em===.72||t.em===.44)&&Math.abs(t.normal[1])<.01);let checked=0;
  for(const pane of lit){
   const centre=[0,1,2].map(k=>pane.points.reduce((n,p)=>n+p[k],0)/3),along=[-pane.normal[2],0,pane.normal[0]],point=[dot(along,centre),centre[1]],front=dot(pane.normal,centre);
   const backing=glazing.map(t=>({triangle:t,gap:front-dot(pane.normal,t.points[0])})).filter(({triangle:t,gap})=>dot(pane.normal,t.normal)>.999&&gap>=-.0001&&gap<.5&&insideTriangle(point,t.points.map(p=>[dot(along,p),p[1]])));
   if(!backing.length)continue;
   assert.ok(Math.min(...backing.map(t=>t.gap))>.075,`${quality}: lit panes must not be coplanar with the dark ribbon/wall beneath them`);checked++;
  }
  assert.ok(checked>25,quality+' checks actual overlapping rendered window/backing triangles');
 }
});

test('the Terrace rock grove stays inside the island without covering a driving lane',()=>{
 const world=buildCity(new Track('terrace-switchback'),'low'),stones=world.cameraOccluders.filter(o=>o.kind==='rural-stone');
 const key=points=>points.flat().map(v=>v.toFixed(7)).join(','),renderedTriangles=new Set();
 for(let i=0;i<world.a.length;i+=33)renderedTriangles.add(key([0,11,22].map(o=>world.a.slice(i+o,i+o+3))));
 const roads=world.cameraOccluders.filter(o=>o.kind==='road-surface').flatMap(o=>o.triangles).map(t=>[t.a,t.a.map((v,i)=>v+t.e1[i]),t.a.map((v,i)=>v+t.e2[i])].map(p=>[p[0],p[2]])).filter(t=>Math.abs(side(t[0],t[1],t[2]))>1e-8).map(t=>side(t[0],t[1],t[2])<0?t.reverse():t);
 assert.equal(stones.length,5,'retain the five authored peaks');
 for(const [index,stone] of stones.entries()){
  for(const t of stone.triangles)assert.ok(renderedTriangles.has(key([t.a,t.a.map((v,i)=>v+t.e1[i]),t.a.map((v,i)=>v+t.e2[i])])),'clearance must use the actual rendered rock triangles');
  const outline=stone.triangles.map(t=>[t.a[0],t.a[2]]);let margin=Infinity;
  for(const road of roads){
   assert.ok(overlapArea(outline,road)<1e-6,'the full rock footprint must clear main and branch pavement, including its below-road base');
   for(let i=0;i<outline.length;i++)for(let j=0;j<road.length;j++)margin=Math.min(margin,lineDistance(outline[i],road[j],road[(j+1)%road.length]),lineDistance(road[j],outline[i],outline[(i+1)%outline.length]));
  }
  assert.ok(margin>.2,'every rock base retains a visible separation from the road');
  if(index===4)assert.ok(margin>=1,'the intrusive tail peak has at least one metre of full-footprint clearance');
 }
});
