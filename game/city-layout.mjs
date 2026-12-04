import {seeded} from './physics.mjs';
import {finishParkingBounds} from './finish-parking.mjs';

// The city is presentation scenery. Its streets never replace a driving road,
// checkpoint or simulation surface. Every detail tier shares these footprints.
const WATER={left:104,right:204,start:77};
const cache=new WeakMap();
const mix=(a,b,t)=>a+(b-a)*t;
export const CITY_DISTRICTS=Object.freeze(['civic','glass','waterfront','old-quarter','harbor']);
function districtAt(track,x,z){
 const p=track.nearestRoad(x,z),sector=track.sectorAt(track.station(track.road(p.roadId),p.s)).id;
 if(sector==='city')return 'harbor';
 if(z>77&&x>12&&x<310)return 'waterfront';
 if(x>185&&z<180)return 'glass';
 if(z< -160&&x> -245)return 'civic';
 return 'old-quarter';
}
export function footprintCorners({x,z,width,depth,yaw=0}){
 const c=Math.cos(yaw),s=Math.sin(yaw);
 return [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>[x+u*width*c+v*depth*s,z-u*width*s+v*depth*c]);
}
export function footprintsOverlap(a,b,margin=0){
 const A=footprintCorners(a),B=footprintCorners(b);
 for(const polygon of [A,B])for(let i=0;i<4;i++){
  const p=polygon[i],q=polygon[(i+1)%4],dx=q[0]-p[0],dz=q[1]-p[1],length=Math.hypot(dx,dz),nx=-dz/length,nz=dx/length;
  const pa=A.map(p=>p[0]*nx+p[1]*nz),pb=B.map(p=>p[0]*nx+p[1]*nz);
  if(Math.max(...pa)+margin<=Math.min(...pb)||Math.max(...pb)+margin<=Math.min(...pa))return false;
 }
 return true;
}
export function pointStreetDistance(x,z,street){
 const dx=street.b[0]-street.a[0],dz=street.b[1]-street.a[1],length2=dx*dx+dz*dz;
 const t=Math.max(0,Math.min(1,((x-street.a[0])*dx+(z-street.a[1])*dz)/length2));
 return Math.hypot(x-mix(street.a[0],street.b[0],t),z-mix(street.a[1],street.b[1],t));
}
function pointFootprintDistance([x,z],f){
 const dx=x-f.x,dz=z-f.z,c=Math.cos(f.yaw??0),s=Math.sin(f.yaw??0);
 return Math.hypot(Math.max(0,Math.abs(dx*c-dz*s)-f.width/2),Math.max(0,Math.abs(dx*s+dz*c)-f.depth/2));
}
function segmentFootprint(a,b,width){return {x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,width,depth:Math.hypot(b[0]-a[0],b[1]-a[1]),yaw:Math.atan2(b[0]-a[0],b[1]-a[1])};}
function waterOverlap(f,margin=0){
 const points=footprintCorners(f),xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
 return Math.max(...xs)>WATER.left-margin&&Math.min(...xs)<WATER.right+margin&&Math.max(...zs)>WATER.start-margin;
}
function courseFootprints(track){
 return track.roads.flatMap(road=>Array.from({length:road.closed?road.count:road.count-1},(_,i)=>{
  const a=road.node(i),b=road.node(i+1),f=segmentFootprint([a.x,a.z],[b.x,b.z],Math.max(a.width,b.width)+(road.id==='cargo-alley'?12:8));
  return {...f,radius:Math.hypot(f.width,f.depth)/2};
 }));
}
function courseClear(f,roads){
 const radius=Math.hypot(f.width,f.depth)/2;
 return !roads.some(r=>Math.hypot(f.x-r.x,f.z-r.z)<radius+r.radius&&footprintsOverlap(f,r));
}
function reservation(track,station,offset,width,depth,kind){
 const p=track.at(station);
 return {x:p.x+p.rx*offset,z:p.z+p.rz*offset,width,depth,yaw:p.yaw,kind};
}

export function cityLayout(track){
 if(cache.has(track))return cache.get(track);
 const rng=seeded(942077),roads=courseFootprints(track),streets=[],buildings=[],publicSpaces=[],trees=[],reservations=[finishParkingBounds(track)];
 // Leave the pits, the finish run-out and the whole grid apron open to cameras.
 for(const [s,side] of [[44,-1],[96,-1],[2478,1]]){const p=track.at(s);reservations.push(reservation(track,s,side*(p.width/2+10.5),15,40,'pit-venue'));}
 for(const s of [18,57,96])for(const side of [-1,1]){const p=track.at(s);reservations.push(reservation(track,s,side*(p.width/2+10),20,42,'finish-apron'));}
 for(const landmark of track.landmarks??[])if(landmark.kind==='crane'){
  const p=track.at(landmark.station);reservations.push({x:p.x+p.rx*landmark.offset,z:p.z+p.rz*landmark.offset,width:54,depth:18,yaw:0,kind:'harbor-crane'});
 }
 const columns=[-640,-531,-432,-346,-265,-188,-112,-39,35,116,209,303,414,529,646];
 const rows=[-638,-528,-429,-338,-254,-172,-91,-15,65,151,244,342,447,548,647];
 const nodes=columns.map((x,i)=>rows.map((z,j)=>[x+Math.sin(j*.83+i*.31)*9,z+Math.sin(i*.71-j*.24)*12]));
 const isClear=(x,z,width)=>{
  if(x>WATER.left-width/2-1.8&&x<WATER.right+width/2+1.8&&z>WATER.start-width/2-1.8)return false;
  const p=track.nearestRoad(x,z);
  if(p.height<5.5&&p.distance<p.width/2+width/2+3)return false;
  // The start/finish apron is continuous, without decorative traffic crossing it.
  const f={x,z,width:width+2,depth:width+2};
  return !reservations.some(r=>footprintsOverlap(f,r));
 };
 const addStreet=(a,b,width,id)=>{
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),steps=Math.ceil(length/2);let first=null;
  // Clip only where a real ground race road or quay needs space. Each remaining
  // run has a deliberate rounded end, never a missing rectangular road tile.
  for(let i=0;i<=steps;i++){
   const t=i/steps,x=mix(a[0],b[0],t),z=mix(a[1],b[1],t),clear=isClear(x,z,width);
   if(clear&&first===null)first=i;
   if((!clear||i===steps)&&first!==null){
    const last=clear?i:i-1;
    if((last-first)/steps*length>=26){
     const aa=[mix(a[0],b[0],first/steps),mix(a[1],b[1],first/steps)],bb=[mix(a[0],b[0],last/steps),mix(a[1],b[1],last/steps)];
     streets.push({id:id+':'+first,a:aa,b:bb,width,footprint:segmentFootprint(aa,bb,width+3.2),junctionA:first===0,junctionB:last===steps});
    }
    first=null;
   }
  }
 };
 for(let i=0;i<nodes.length;i++)for(let j=0;j<nodes[i].length;j++){
  if(i+1<nodes.length)addStreet(nodes[i][j],nodes[i+1][j],j%4===1?11:7.8,`east:${i}:${j}`);
  // A few local links end at a boulevard, creating larger parcels and actual
  // T junctions rather than repeating the same four-way block everywhere.
  if(j+1<nodes[i].length&&!(i%4===1&&j%3===2))addStreet(nodes[i][j],nodes[i][j+1],i%4===2?10.5:7.2,`north:${i}:${j}`);
 }
 // The old district's diagonal avenue cuts through the newer blocks. Because
 // its joins are the same shared nodes, its angled intersections remain sealed.
 for(let i=2;i<11;i++)addStreet(nodes[i][12-i],nodes[i+1][11-i],9.4,`old-town:${i}`);
 const reservedStreet=(f,margin=2.4)=>streets.some(s=>footprintsOverlap(f,s.footprint,margin)||pointFootprintDistance(s.a,f)<s.width/2+margin||pointFootprintDistance(s.b,f)<s.width/2+margin);
 const accept=(candidate)=>{
  const f={...candidate,width:candidate.width+2.2,depth:candidate.depth+2.2};
  if(waterOverlap(f,2)||!courseClear(f,roads)||reservedStreet(f)||reservations.some(r=>footprintsOverlap(f,r,1.5))||buildings.some(b=>footprintsOverlap(f,b.footprint,4.5)))return false;
  const p=track.nearestRoad(candidate.x,candidate.z),district=districtAt(track,candidate.x,candidate.z);
  const kind=district==='harbor'?'warehouse':district==='glass'&&candidate.kind!=='landmark'?'office':candidate.kind;
  const height=kind==='warehouse'?Math.min(candidate.height,20):district==='old-quarter'&&kind!=='landmark'?Math.min(candidate.height,44):candidate.height;
  buildings.push({...candidate,kind,height,footprint:f,district,roadDistance:p.distance,variant:Math.floor(rng()*6),windowSeed:Math.floor(rng()*2147483647)});return true;
 };
 // A few authored towers create a readable skyline, with smaller neighbouring
 // blocks growing around them instead of intersecting their podiums.
 for(const [x,z,width,depth,height] of [[-69,-122,31,26,152],[-18,-60,29,25,126],[51,-153,27,25,139],[-96,113,30,28,112]])accept({x,z,width,depth,height,yaw:.08,kind:'landmark'});
 for(let i=0;i<nodes.length-1;i++)for(let j=0;j<nodes[i].length-1;j++){
  const corners=[nodes[i][j],nodes[i+1][j],nodes[i+1][j+1],nodes[i][j+1]],cx=corners.reduce((n,p)=>n+p[0],0)/4,cz=corners.reduce((n,p)=>n+p[1],0)/4;
  if(Math.hypot(cx,cz)>690)continue;
  const cellW=columns[i+1]-columns[i],cellD=rows[j+1]-rows[j],split=rng()<.44&&cellW>78;
  for(let part=0;part<(split?2:1);part++){
   const x=cx+(split?(part-.5)*cellW*.43:(rng()-.5)*10),z=cz+(rng()-.5)*cellD*.16;
   const width=split?cellW*(.26+rng()*.08):cellW*(.38+rng()*.17),depth=cellD*(.31+rng()*.18),central=Math.hypot(x,z)<300;
   const kind=rng()<.23?'residential':rng()<.38?'courtyard':'office';
   const height=kind==='courtyard'?10+rng()*17:kind==='residential'?20+rng()*35:18+Math.pow(rng(),1.35)*(central?100:70);
   const edgeA=corners[0],edgeB=corners[1],yaw=-Math.atan2(edgeB[1]-edgeA[1],edgeB[0]-edgeA[0])+(rng()-.5)*.10;
   accept({x,z,width,depth,height,yaw,kind});
  }
 }
 // Fill selected leftover sites, not every vacant square. These smaller blocks
 // create alleys, forecourts and changing setbacks along the course.
 for(let i=0;i<155;i++){
  const x=(rng()-.5)*1060,z=(rng()-.5)*1060,width=15+rng()*14,depth=14+rng()*15;
  accept({x,z,width,depth,height:9+rng()*25,yaw:(rng()-.5)*.32,kind:rng()<.5?'residential':'courtyard'});
 }
 // Authored silhouettes occupy accepted parcels: a civic lantern, a slender
 // split-crown office, a curved glass tower, a low waterfront hall and a brick
 // clock tower. Their broad forms survive on mobile, not only their windows.
 for(const spec of [
  {id:'civic-lantern',x:135,z:-310,district:'civic',height:104},
  {id:'split-crown',x:355,z:-125,district:'glass',height:132},
  {id:'curved-tower',x:255,z:105,district:'glass',height:91},
  {id:'quay-hall',x:73,z:192,district:'waterfront',height:18},
  {id:'clock-tower',x:-225,z:-45,district:'old-quarter',height:68},
  {id:'brickworks',x:-320,z:200,district:'harbor',height:26}
 ]){
  const site=buildings.filter(b=>!b.landmark&&b.district===spec.district&&b.width>(spec.id==='brickworks'?20:24)&&b.depth>23&&b.roadDistance>28).sort((a,b)=>Math.hypot(a.x-spec.x,a.z-spec.z)-Math.hypot(b.x-spec.x,b.z-spec.z))[0];
  if(site){site.kind='landmark';site.landmark=spec.id;site.height=spec.height;}
 }
 // Fill the empty land deliberately. Every forecourt and garden is a checked
 // parcel, rather than a decorative rectangle painted over roads or buildings.
 const sceneryClear=(f,margin=.6)=>!waterOverlap(f)&&courseClear(f,roads)&&!reservedStreet(f,margin)&&!reservations.some(r=>footprintsOverlap(f,r,1))&&!buildings.some(b=>footprintsOverlap(f,b.footprint,margin))&&!publicSpaces.some(p=>footprintsOverlap(f,p.footprint,.5));
 const addSpace=(f,district,kind)=>{
  if(!sceneryClear(f))return false;
  publicSpaces.push({...f,footprint:{...f},district,kind,variant:publicSpaces.length%4});return true;
 };
 for(const b of buildings){
  if(b.roadDistance>175)continue;
  for(const side of [-1,1]){
   const forward=side*(b.depth/2+6.1),f={x:b.x+Math.sin(b.yaw)*forward,z:b.z+Math.cos(b.yaw)*forward,width:Math.min(34,b.width*.88),depth:7.6,yaw:b.yaw};
   addSpace(f,b.district,b.district==='harbor'?'loading-yard':b.district==='waterfront'?'quay-garden':b.district==='glass'?'reflecting-garden':b.district==='civic'?'civic-plaza':'neighbourhood-garden');
  }
 }
 // Long public lawns and terraces are visible from the elevated expressway.
 // Search only nearby clear sites for each authored district; do not scatter
 // identical props uniformly over the map.
 for(const [x,z,w,d,district,kind] of [
  [18,-204,42,22,'civic','civic-plaza'],[210,-170,30,24,'glass','reflecting-garden'],
  [248,58,34,18,'glass','reflecting-garden'],[76,118,24,30,'waterfront','quay-garden'],
  [76,350,28,54,'waterfront','quay-garden'],[234,380,28,50,'waterfront','quay-garden'],
  [-125,318,42,26,'old-quarter','neighbourhood-garden'],[-355,59,38,28,'harbor','loading-yard']
 ]){
  for(const [dx,dz] of [[0,0],[-10,0],[10,0],[0,-12],[0,12],[-16,12],[16,-12]])if(addSpace({x:x+dx,z:z+dz,width:w,depth:d,yaw:0},district,kind))break;
 }
 const treeClear=(f)=>!waterOverlap(f)&&courseClear(f,roads)&&!reservedStreet(f,.5)&&!reservations.some(r=>footprintsOverlap(f,r,2))&&!buildings.some(b=>footprintsOverlap(f,b.footprint,.5))&&!trees.some(t=>footprintsOverlap(f,t.footprint,1));
 const treeCounts={},treeBudget={civic:38,glass:52,waterfront:32,'old-quarter':48,harbor:0};
 const addTree=(x,z,district,scale=1)=>{
  if((treeCounts[district]??0)>=treeBudget[district])return;
  const f={x,z,width:5.4*scale,depth:5.4*scale,yaw:0};
  if(!treeClear(f))return;
  const p=track.nearestRoad(x,z);
  // The whole crown stays beyond the racing camera corridor. Small planted
  // forecourts can be close to the road; a tall tree cannot consume that view.
  if(p.distance<p.width/2+13)return;
  trees.push({x,z,scale,district,footprint:f,variant:trees.length%5});treeCounts[district]=(treeCounts[district]??0)+1;
 };
 for(const p of publicSpaces)if(p.kind!=='loading-yard'){
  const along=Math.max(p.width,p.depth),count=Math.max(1,Math.min(4,Math.floor(along/9))),axis=p.width>=p.depth?0:1;
  for(let k=0;k<count;k++){
   const offset=(k-(count-1)/2)*Math.min(9,along/(count+.5)),u=axis?0:offset,v=axis?offset:0;
   if(p.kind==='reflecting-garden'&&p.width>22&&Math.abs(u)<p.width*.16+2.7&&Math.abs(v)<p.depth*.25+2.7)continue;
   addTree(p.x+u*Math.cos(p.yaw)+v*Math.sin(p.yaw),p.z-u*Math.sin(p.yaw)+v*Math.cos(p.yaw),p.district,.86+(k%2)*.13);
  }
 }
 // Street trees grow only in the sidewalk verge left between checked parcels.
 for(const street of streets){
  const length=Math.hypot(street.b[0]-street.a[0],street.b[1]-street.a[1]);
  if(length<40)continue;
  for(let d=17;d<length-14;d+=25)for(const side of [-1,1]){
   const f=d/length,rx=(street.b[1]-street.a[1])/length,rz=-(street.b[0]-street.a[0])/length,offset=side*(street.width/2+5.5),x=mix(street.a[0],street.b[0],f)+rx*offset,z=mix(street.a[1],street.b[1],f)+rz*offset,p=track.nearestRoad(x,z),district=districtAt(track,x,z);
   if(p.distance>115||district==='harbor'||trees.length>=185)continue;
   addTree(x,z,district,.82);
  }
 }
 // This separate low-polygon ring is a skyline, not additional racing space.
 // Its footprint is outside the city parcels, river and every driven road.
 const background=[],backRandom=seeded(47539);
 for(let i=0;i<48;i++){
  const angle=i/48*Math.PI*2,radius=760+(i%3)*43,x=Math.cos(angle)*radius,z=Math.sin(angle)*radius,width=22+backRandom()*25,depth=19+backRandom()*19,f={x,z,width:width+.12,depth:depth+.12,yaw:-angle};
  if(waterOverlap(f,6)||!courseClear(f,roads)||reservedStreet(f,2.4)||reservations.some(r=>footprintsOverlap(f,r,8))||buildings.some(b=>footprintsOverlap(f,b.footprint,12))||background.some(b=>footprintsOverlap(f,b.footprint,8)))continue;
  background.push({x,z,width,depth,yaw:-angle,footprint:f,height:48+Math.pow(backRandom(),.7)*110,variant:i%5});
 }
 const quays=[];
 for(const side of [-1,1])for(let z=98;z<700;z+=14){
  const x=side<0?WATER.left-4.9:WATER.right+4.9,f={x,z,width:7.8,depth:14,yaw:0};
  if(sceneryClear(f,.2))quays.push({...f,footprint:f,walkWidth:7.2,side});
 }
 const result={streets,buildings,reservations,nodes,water:WATER,publicSpaces,trees,background,quays,districts:CITY_DISTRICTS};cache.set(track,result);return result;
}
