import {seeded,TAU} from './physics.mjs';
import {pointStreetDistance} from './city-layout.mjs';

const M=(hex,metal=0,em=0)=>({c:[((hex>>16)&255)/255,((hex>>8)&255)/255,(hex&255)/255],metal,em});
const redLight=M(0xff4a52,.15,1.3);
function roofOccluder(mesh,points){
 const triangles=[];
 for(let i=1;i<points.length-1;i++){
  const a=points[0],b=points[i],c=points[i+1];triangles.push({a,e1:b.map((v,k)=>v-a[k]),e2:c.map((v,k)=>v-a[k])});
 }
 mesh.cameraOccluders.push({kind:'city-architecture',vertices:points,min:[0,1,2].map(k=>Math.min(...points.map(p=>p[k]))),max:[0,1,2].map(k=>Math.max(...points.map(p=>p[k]))),triangles});
}

export function renderCityStreets(mesh,layout){
 const pavement=M(0x303a44,-1),walk=M(0x5a656b,.04),curb=M(0x899398,.08),ink=M(0xa7ada9,.05,.08),crossing=M(0xc2c5bd,.04,.10);
 const polygon=(street,pad,y,material)=>{
  const dx=street.b[0]-street.a[0],dz=street.b[1]-street.a[1],length=Math.hypot(dx,dz),rx=dz/length,rz=-dx/length,half=street.width/2+pad;
  const p=(q,s)=>[q[0]+rx*s,y,q[1]+rz*s];
  mesh.quad(p(street.a,-half),p(street.b,-half),p(street.b,half),p(street.a,half),material,[0,1,0]);
  for(const q of [street.a,street.b])for(let n=0;n<16;n++){
   const a=n*TAU/16,b=(n+1)*TAU/16;mesh.tri([q[0],y,q[1]],[q[0]+Math.cos(a)*half,y,q[1]+Math.sin(a)*half],[q[0]+Math.cos(b)*half,y,q[1]+Math.sin(b)*half],material,[0,1,0]);
  }
 };
 // Shared heights and shared endpoints form continuous street intersections.
 // Draw the sidewalk union before the asphalt union, then only exposed curbs.
 for(const street of layout.streets)polygon(street,1.35,-.155,walk);
 for(const street of layout.streets)polygon(street,0,-.142,pavement);
 for(const street of layout.streets){
  const dx=street.b[0]-street.a[0],dz=street.b[1]-street.a[1],length=Math.hypot(dx,dz),fx=dx/length,fz=dz/length,rx=fz,rz=-fx;
  const p=(distance,offset,y)=>[street.a[0]+fx*distance+rx*offset,y,street.a[1]+fz*distance+rz*offset];
  const others=layout.streets.filter(other=>other!==street&&Math.min(pointStreetDistance(street.a[0],street.a[1],other),pointStreetDistance(street.b[0],street.b[1],other))<18);
  const inJunction=(q,margin=0)=>others.some(other=>pointStreetDistance(q[0],q[2],other)<other.width/2+margin);
  for(let d=7;d<length-7;d+=12){
   const end=Math.min(d+4.5,length-5);if(inJunction(p((d+end)/2,0,0),5))continue;
   mesh.quad(p(d,-.055,-.128),p(end,-.055,-.128),p(end,.055,-.128),p(d,.055,-.128),ink,[0,1,0]);
  }
  for(const side of [-1,1]){
   const offset=side*(street.width/2+.08),steps=Math.ceil(length/1.2);let first=null;
   const emit=(start,end)=>{
    mesh.quad(p(start,offset,-.14),p(end,offset,-.14),p(end,offset,.035),p(start,offset,.035),curb,[rx*-side,0,rz*-side]);
    mesh.quad(p(start,offset,.035),p(end,offset,.035),p(end,offset+side*.18,.035),p(start,offset+side*.18,.035),walk,[0,1,0]);
   };
   for(let n=0;n<steps;n++){
    const start=n/steps*length,end=(n+1)/steps*length,visible=!inJunction(p((start+end)/2,offset,0),.65);
    if(visible&&first===null)first=start;
    if(!visible&&first!==null){emit(first,start);first=null;}
    if(n===steps-1&&first!==null)emit(first,end);
   }
  }
  for(const [q,sign] of [[street.a,-1],[street.b,1]])for(let n=0;n<8;n++){
   const t0=-Math.PI/2+n*Math.PI/8,t1=t0+Math.PI/8,r=street.width/2+.08;
   const arc=(t,y)=>[q[0]+(fx*Math.cos(t)*sign+rx*Math.sin(t))*r,y,q[1]+(fz*Math.cos(t)*sign+rz*Math.sin(t))*r];
   if(inJunction(arc((t0+t1)/2,0),.55))continue;
   mesh.quad(arc(t0,-.14),arc(t1,-.14),arc(t1,.035),arc(t0,.035),curb);
  }
  for(const [distance,joined] of [[8,street.junctionA],[length-8,street.junctionB]])if(joined&&others.length>1){
   if(inJunction(p(distance,0,0),1))continue;
   for(let o=-street.width/2+.8;o<street.width/2-.8;o+=1.25)mesh.quad(p(distance-.8,o,-.125),p(distance+.8,o,-.125),p(distance+.8,o+.55,-.125),p(distance-.8,o+.55,-.125),crossing,[0,1,0]);
  }
 }
 mesh.cityStreets=layout.streets;
}

export function renderCityArchitecture(mesh,track,quality,layout){
 const level=quality==='low'?0:quality==='medium'?1:2,stone=[0x53616d,0x66666c,0x6b6864,0x4b5e70,0x485765,0x59616f],glassWalls=[0x284958,0x2c4057,0x364b5c,0x314b57],rim=M(0x8c999e,.34),dark=M(0x172c39,.35),warm=M(0xf2cd99,.05,.58),cool=M(0x93b7c9,.05,.36);
 const stats={buildings:0,landmarks:0,offices:0,residential:0,courtyards:0,warehouses:0,facadePanels:0};
 for(const building of layout.buildings){
  const {x,z,width:w,depth:d,height,yaw,variant}=building,random=seeded(building.windowSeed),harbor=building.district==='city',kind=harbor&&building.kind!=='landmark'?'warehouse':building.kind,h=harbor&&kind==='warehouse'?Math.min(height,20):height;
  const detailed=level>0&&building.roadDistance<(level===2?115:74),facade=M(stone[variant%stone.length],.19),glazing=M(glassWalls[variant%glassWalls.length],2.25,.015),roof=M(0x4e5e68,.22),frame=M(0x71838b,.32),cornice=M(0x79858b,.23);
  const P=(u,y,v)=>[x+u*Math.cos(yaw)+v*Math.sin(yaw),y,z-u*Math.sin(yaw)+v*Math.cos(yaw)];
  const box=(u,y,v,bw,bh,bd,mat)=>mesh.box(...P(u,y,v),bw,bh,bd,mat,yaw);
  const face=(a,b,c,e,mat,n=null)=>mesh.quad(P(...a),P(...b),P(...c),P(...e),mat,n?[n[0]*Math.cos(yaw)+n[2]*Math.sin(yaw),n[1],-n[0]*Math.sin(yaw)+n[2]*Math.cos(yaw)]:null);
  const volume=(u,v,bw,bd,base,top,{bevel=.08,windows=true,material=facade}={})=>{
   const cut=Math.min(bw,bd)*bevel,outline=[[-bw/2+cut,-bd/2],[bw/2-cut,-bd/2],[bw/2,-bd/2+cut],[bw/2,bd/2-cut],[bw/2-cut,bd/2],[-bw/2+cut,bd/2],[-bw/2,bd/2-cut],[-bw/2,-bd/2+cut]];
   for(let i=0;i<outline.length;i++){
    const a=outline[i],b=outline[(i+1)%outline.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);face([u+a[0],base,v+a[1]],[u+b[0],base,v+b[1]],[u+b[0],top,v+b[1]],[u+a[0],top,v+a[1]],material,[(b[1]-a[1])/length,0,(a[0]-b[0])/length]);
    mesh.tri(P(u,top,v),P(u+a[0],top,v+a[1]),P(u+b[0],top,v+b[1]),roof,[0,1,0]);
   }
   mesh.cameraOccluders.push({center:P(u,(base+top)/2,v),half:[bw/2,(top-base)/2,bd/2],yaw,kind:'city-architecture'});
   // Continuous floor structure and coherent glazing bays give every facade a
   // scale. Large quality tiers add individual rooms, never different buildings.
   // Keep a believable floor rhythm on mobile. Coarse thirteen-metre rows
   // turned nearby towers into blank boxes in the actual opening frames.
   // Group adjacent rooms into wider glazing bays rather than deleting floors.
   const nearbyLow=level===0&&building.roadDistance<80;
   const step=detailed||nearbyLow?3.8:7.6,bay=detailed?3.6:level===0?10.8:6.8;
   if(windows)for(let y=base+2.2;y<top-1.3;y+=step)for(const side of [-1,1]){
    const wy=Math.min(detailed||level===0?2.0:3.7,top-y-.4),hh=level===0?.17:.13;
    for(const axis of [0,1]){
     const extent=axis?bd:bw,plane=side*((axis?bw:bd)/2+.026),usable=extent-2*cut-.7,columns=Math.max(1,Math.floor(usable/bay)),spacing=usable/columns;
     const Q=(along,yy)=>axis?[u+plane,yy,v+along]:[u+along,yy,v+plane],start=-usable/2,normal=axis?[side,0,0]:[0,0,side];
     if(detailed||nearbyLow||y===base+2.2)face(Q(start,y+wy/2+.16),Q(start+usable,y+wy/2+.16),Q(start+usable,y+wy/2+.16+hh),Q(start,y+wy/2+.16+hh),frame,normal);
     const rowLit=random()>.20;
     for(let k=0;k<columns;k++){
      const at=start+(k+.5)*spacing,ww=spacing*(kind==='residential'?.59:.83),r=random(),mat=rowLit&&r>.37?(variant%3===0||r>.79?warm:cool):glazing;
      // Unlit office bays already share the glass wall's exact material. Their
      // redundant overlay is traded for visible floor bands at the low tier.
      if(level===0&&material===glazing&&mat===glazing)continue;
      face(Q(at-ww/2,y-wy/2),Q(at+ww/2,y-wy/2),Q(at+ww/2,y+wy/2),Q(at-ww/2,y+wy/2),mat,normal);stats.facadePanels++;
      if(detailed&&kind==='office'&&k%2===0)face(Q(at-.035,y-wy/2),Q(at+.035,y-wy/2),Q(at+.035,y+wy/2),Q(at-.035,y+wy/2),frame,normal);
     }
    }
   }
   for(const side of [-1,1]){box(u,top+.12,v+side*(bd/2-cut*.5),bw-cut,.24,.28,cornice);box(u+side*(bw/2-cut*.5),top+.12,v,.28,.24,bd-cut,cornice);}
  };
  mesh.roadsideFixtures.push({...building.footprint,kind:kind==='warehouse'?'harbor-warehouse':'city-'+kind,clearance:track.nearestRoad(x,z).distance-Math.hypot(w,d)/2,building:true});
  box(0,-.08,0,w+.9,.21,d+.9,M(0x5c6569,.04));
  if(kind==='courtyard'){
   const wing=w*.27,back=d*.29;volume(-w/2+wing/2,0,wing,d,0,h,{bevel:.04});volume(w/2-wing/2,0,wing,d,0,h*.86,{bevel:.04});volume(0,-d/2+back/2,w*.50,back,0,h*.78,{bevel:.04});
   box(0,.08,d*.15,w*.36,.15,d*.49,M(0x36524a,.04));box(0,.45,d*.08,w*.15,.72,d*.12,M(0x74828a,.08));stats.courtyards++;
  }else if(kind==='warehouse'){
   volume(0,0,w,d,0,h,{bevel:.025,material:M(0x6c6661,.15)});
   const rise=Math.min(4.2,w*.12),p=[P(-w/2,h,-d/2),P(0,h+rise,-d/2),P(w/2,h,-d/2)],q=[P(-w/2,h,d/2),P(0,h+rise,d/2),P(w/2,h,d/2)];
   mesh.quad(p[0],q[0],q[1],p[1],roof);mesh.quad(p[1],q[1],q[2],p[2],roof);mesh.tri(...p,facade);mesh.tri(...q,facade);
   for(const points of [[p[0],q[0],q[1],p[1]],[p[1],q[1],q[2],p[2]],p,q])roofOccluder(mesh,points);
   for(let k=-1;k<=1;k++){box(k*w*.27,2.1,d/2+.055,w*.20,3.8,.10,dark);box(k*w*.27,4.15,d/2+.2,w*.21,.18,.6,warm);}stats.warehouses++;
  }else{
   const podium=Math.min(6.2,h*.22),upperW=w*(kind==='residential'?.88:.79),upperD=d*(kind==='residential'?.83:.81),setback=kind==='landmark'||kind==='office';
   volume(0,0,w,d,0,podium,{bevel:.11,material:facade});
   volume(-w*.025,d*.015,upperW,upperD,podium,setback?h*.78:h,{bevel:kind==='landmark'?.18:.07,material:kind==='residential'?facade:glazing});
   if(setback)volume(w*.025,-d*.045,upperW*.79,upperD*.83,h*.78,h,{bevel:.14,material:glazing});
   if(kind==='residential')for(let y=podium+3.8;y<h-1;y+=3.8){box(-w*.025,y,d*.015+upperD/2+.21,upperW*.89,.16,.65,cornice);if(detailed)box(-w*.025,y+.5,d*.015+upperD/2+.50,upperW*.86,.07,.08,rim);}
   box(0,h+1.15,-d*.08,upperW*.33,2.2,upperD*.32,roof);box(upperW*.21,h+.55,upperD*.16,2.4,1.05,3.2,frame);
   if(kind==='landmark'){box(0,h+5,-d*.08,.25,6,.25,rim);box(0,h+8,-d*.08,.36,.30,.36,redLight);stats.landmarks++;}
   else if(kind==='residential')stats.residential++;else stats.offices++;
  }
  if(kind!=='courtyard'&&kind!=='warehouse'){
   const entrance=d/2+.06;box(0,1.5,entrance,Math.min(5.5,w*.3),2.8,.12,dark);box(0,3.2,entrance+.38,Math.min(7,w*.4),.22,.95,rim);
   for(const side of [-1,1])box(side*1.1,1.45,entrance+.08,.07,2.8,.06,frame);
   box(0,3.08,entrance+.75,Math.min(5.2,w*.28),.055,.06,warm);
  }
  stats.buildings++;
 }
 mesh.cityLayout=layout;mesh.architectureStats=stats;
}
