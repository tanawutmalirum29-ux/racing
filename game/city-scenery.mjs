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

export function renderCityStreets(mesh,layout,quality='high'){
 const pavement=M(0x303a44,-1),walk=M(0x5a656b,.04),curb=M(0x899398,.08),ink=M(0xa7ada9,.05,.08),crossing=M(0xc2c5bd,.04,.10);
 const polygon=(street,pad,y,material)=>{
  const dx=street.b[0]-street.a[0],dz=street.b[1]-street.a[1],length=Math.hypot(dx,dz),rx=dz/length,rz=-dx/length,half=street.width/2+pad;
  const p=(q,s)=>[q[0]+rx*s,y,q[1]+rz*s];
  mesh.quad(p(street.a,-half),p(street.b,-half),p(street.b,half),p(street.a,half),material,[0,1,0]);
 };
 const ends=new Map(),segments=quality==='low'?8:quality==='medium'?12:16;
 for(const street of layout.streets)for(const q of [street.a,street.b]){const key=q.join(','),old=ends.get(key);if(!old||old.width<street.width)ends.set(key,{q,width:street.width});}
 const caps=(pad,y,material)=>{for(const {q,width} of ends.values())for(let n=0;n<segments;n++){
  const a=n*TAU/segments,b=(n+1)*TAU/segments,r=width/2+pad;mesh.tri([q[0],y,q[1]],[q[0]+Math.cos(a)*r,y,q[1]+Math.sin(a)*r],[q[0]+Math.cos(b)*r,y,q[1]+Math.sin(b)*r],material,[0,1,0]);
 }};
 // Shared heights and shared endpoints form continuous street intersections.
 // Draw the sidewalk union before the asphalt union, then only exposed curbs.
 for(const street of layout.streets)polygon(street,1.35,-.155,walk);
 caps(1.35,-.155,walk);
 for(const street of layout.streets)polygon(street,0,-.142,pavement);
 caps(0,-.142,pavement);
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
 const level=quality==='low'?0:quality==='medium'?1:2,rim=M(0xa9b3b1,.34),dark=M(0x142b36,.35),warm=M(0xf7ca82,.05,.72),cool=M(0x7fbfcf,.05,.44);
 const palettes={
  civic:{stone:[0xb2a186,0x9b998c,0xc2b393,0x8e9a9c],glass:[0x476675,0x4c6970],roof:0x66717a,trim:0xc8bfa5,accent:0xf0ba61},
  glass:{stone:[0x798c97,0x819ba1,0x86909c,0x708898],glass:[0x235a69,0x31577b,0x426d75,0x2b5269],roof:0x647b87,trim:0xb5c7cc,accent:0x68d5e8},
  waterfront:{stone:[0xb9b9a3,0xc2b8a0,0x9dacaa,0xaca491],glass:[0x3e686c,0x4d7476],roof:0x936c52,trim:0xd4c8ab,accent:0xf5c891},
  'old-quarter':{stone:[0x9c6655,0xa27a65,0x927263,0xad8a6b,0x827c69,0x8a5e54],glass:[0x314c52,0x3d5756],roof:0x535d61,trim:0xc1ac8e,accent:0xe9b67b},
  harbor:{stone:[0x886551,0x8d7b65,0x6d8183,0x9b7055],glass:[0x304e56,0x4f6769],roof:0x526a71,trim:0xa4aaa4,accent:0xe8ab53}
 };
 const stats={buildings:0,landmarks:0,offices:0,residential:0,courtyards:0,warehouses:0,facadePanels:0,districts:{},landmarkIds:[],publicSpaces:layout.publicSpaces.length,trees:layout.trees.length,backgroundBuildings:layout.background.length};
 mesh.cityGeometryRanges??=[];
 for(const building of layout.buildings){
  const geometryStart=mesh.a?.length??0;
  const {x,z,width:w,depth:d,height:h,yaw,variant,district,kind}=building,random=seeded(building.windowSeed),palette=palettes[district];
  const detailed=level>0&&building.roadDistance<(level===2?115:74),facade=M(palette.stone[variant%palette.stone.length],.16,.035),glazing=M(palette.glass[variant%palette.glass.length],2.25,.035),roof=M(palette.roof,.22),frame=M(palette.trim,.26,.045),cornice=M(palette.trim,.23,.03),accent=M(palette.accent,.1,.75);
  stats.districts[district]=(stats.districts[district]??0)+1;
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
   const step=detailed||nearbyLow?3.8:7.6,bay=detailed?3.2:nearbyLow?4.6:level===0?10.8:6.8;
   if(windows)for(let y=base+2.2;y<top-1.3;y+=step)for(const side of [-1,1]){
    const wy=Math.min(detailed||level===0?2.0:3.7,top-y-.4),hh=level===0?.17:.13;
    for(const axis of [0,1]){
     const extent=axis?bd:bw,plane=side*((axis?bw:bd)/2+.08),usable=extent-2*cut-.7,columns=Math.max(1,Math.floor(usable/bay)),spacing=usable/columns;
     const Q=(along,yy,layer=0)=>axis?[u+plane+side*layer,yy,v+along]:[u+along,yy,v+plane+side*layer],start=-usable/2,normal=axis?[side,0,0]:[0,0,side];
     if(detailed||nearbyLow||y===base+2.2)face(Q(start,y+wy/2+.16,.22),Q(start+usable,y+wy/2+.16,.22),Q(start+usable,y+wy/2+.16+hh,.22),Q(start,y+wy/2+.16+hh,.22),frame,normal);
     const rowLit=random()>.20;
     // An unlit glazing ribbon is one quad. Lit rooms can then keep a human
     // scale without hundreds of redundant dark rectangles on mobile.
     if(level===0)face(Q(start,y-wy/2),Q(start+usable,y-wy/2),Q(start+usable,y+wy/2),Q(start,y+wy/2),glazing,normal);
     for(let k=0;k<columns;k++){
      const at=start+(k+.5)*spacing,ww=spacing*(kind==='residential'||district==='old-quarter'?.55:.77),r=random(),mat=rowLit&&r>.48?(district==='old-quarter'||district==='civic'||r>.79?warm:cool):glazing;
      // Unlit office bays already share the glass wall's exact material. Their
      // redundant overlay is traded for visible floor bands at the low tier.
      if(level===0&&mat===glazing)continue;
      // Separate opaque layers by enough depth to survive the distant 24-bit
      // depth buffer. Coincident lit panes/ribbons produced comb-like holes in
      // the native wide shots, especially at the Low tier.
      face(Q(at-ww/2,y-wy/2,.12),Q(at+ww/2,y-wy/2,.12),Q(at+ww/2,y+wy/2,.12),Q(at-ww/2,y+wy/2,.12),mat,normal);stats.facadePanels++;
      if(detailed&&kind==='office'&&k%2===0)face(Q(at-.035,y-wy/2,.22),Q(at+.035,y-wy/2,.22),Q(at+.035,y+wy/2,.22),Q(at-.035,y+wy/2,.22),frame,normal);
     }
    }
   }
   for(const side of [-1,1])for(const axis of [0,1]){
    const length=(axis?bd:bw)-cut,along=side*((axis?bw:bd)/2-cut*.5),Q=(a,y,o)=>axis?[u+along+o,y,v+a]:[u+a,y,v+along+o];
    if(level===0){
     // Keep the roof edge silhouette, but remove its invisible underside and
     // capped ends on mobile. The saved faces pay for streetside planting.
     face(Q(-length/2,top+.24,-.14),Q(length/2,top+.24,-.14),Q(length/2,top+.24,.14),Q(-length/2,top+.24,.14),cornice,[0,1,0]);
     for(const offset of [-.14,.14])face(Q(-length/2,top,offset),Q(length/2,top,offset),Q(length/2,top+.24,offset),Q(-length/2,top+.24,offset),cornice,axis?[Math.sign(offset),0,0]:[0,0,Math.sign(offset)]);
    }else if(axis)box(u+along,top+.12,v,.28,.24,length,cornice);else box(u,top+.12,v+along,length,.24,.28,cornice);
   }
  };
  const pyramid=(u,v,bw,bd,base,top,mat=roof)=>{
   const corners=[P(u-bw/2,base,v-bd/2),P(u+bw/2,base,v-bd/2),P(u+bw/2,base,v+bd/2),P(u-bw/2,base,v+bd/2)],tip=P(u,top,v);
   for(let i=0;i<4;i++){mesh.tri(corners[i],corners[(i+1)%4],tip,mat);roofOccluder(mesh,[corners[i],corners[(i+1)%4],tip]);}
  };
  const roofRidge=(u,v,bw,bd,base,rise,mat=roof)=>{
   const p=[P(u-bw/2,base,v-bd/2),P(u,base+rise,v-bd/2),P(u+bw/2,base,v-bd/2)],q=[P(u-bw/2,base,v+bd/2),P(u,base+rise,v+bd/2),P(u+bw/2,base,v+bd/2)];
   mesh.quad(p[0],q[0],q[1],p[1],mat);mesh.quad(p[1],q[1],q[2],p[2],mat);mesh.tri(...p,facade);mesh.tri(...q,facade);
   for(const points of [[p[0],q[0],q[1],p[1]],[p[1],q[1],q[2],p[2]],p,q])roofOccluder(mesh,points);
  };
  const fins=(bw,bd,base,top,count=5)=>{
   for(const side of [-1,1])for(let i=0;i<count;i++){
    const u=(i/(count-1)-.5)*bw*.9;box(u,(base+top)/2,side*bd/2,.26,top-base,.27,cornice);
   }
  };
  mesh.roadsideFixtures.push({...building.footprint,kind:kind==='warehouse'?'harbor-warehouse':'city-'+kind,clearance:track.nearestRoad(x,z).distance-Math.hypot(w,d)/2,building:true});
  box(0,-.08,0,w+.9,.21,d+.9,M(0x5c6569,.04));
  if(building.landmark==='civic-lantern'){
   volume(0,0,w,d,0,7,{bevel:.08});volume(0,0,w*.66,d*.75,7,h*.68,{bevel:.12,material:facade});
   volume(0,0,w*.51,d*.60,h*.68,h*.83,{bevel:.16,material:facade});fins(w*.65,d*.75,7,h*.68,6);
   volume(0,0,w*.37,d*.45,h*.83,h*.94,{bevel:.08,material:M(0x71604b,.35,.20)});
   for(const side of [-1,1]){box(0,h*.885,side*d*.228,w*.27,h*.075,.07,warm);box(side*w*.188,h*.885,0,.07,h*.075,d*.32,warm);}
   pyramid(0,0,w*.43,d*.51,h*.94,h,frame);box(0,h+2,0,.25,4,.25,accent);
  }else if(building.landmark==='split-crown'){
   volume(0,0,w,d,0,7,{bevel:.11});
   for(const side of [-1,1]){
    const bw=w*.36,bd=d*.77,top=h*(side>0?1:.88),u=side*w*.23;
    volume(u,0,bw,bd,7,top,{bevel:.12,material:glazing});
    box(u-bw*.46,(top+8)/2,0,.22,top-8,bd*.92,frame);
    face([u-bw/2,top,-bd/2],[u+bw/2,top,-bd/2],[u+bw/2,top+5,bd/2],[u-bw/2,top+5,bd/2],frame);
    roofOccluder(mesh,[P(u-bw/2,top,-bd/2),P(u+bw/2,top,-bd/2),P(u+bw/2,top+5,bd/2),P(u-bw/2,top+5,bd/2)]);
    const a=P(u-bw/2,top,-bd/2),b=P(u+bw/2,top,-bd/2),c=P(u+bw/2,top+5,bd/2),e=P(u-bw/2,top+5,bd/2),f=P(u-bw/2,top,bd/2),g=P(u+bw/2,top,bd/2);
    mesh.tri(a,e,f,glazing);mesh.tri(b,g,c,glazing);mesh.quad(f,e,c,g,glazing);
    for(const points of [[a,e,f],[b,g,c],[f,e,c,g]])roofOccluder(mesh,points);
    box(u,top+.11,-bd/2,bw,.15,.18,accent);
   }
   box(0,h*.57,0,w*.18,5,d*.55,glazing);box(0,h*.59,0,w*.19,.25,d*.57,frame);
  }else if(building.landmark==='curved-tower'){
   volume(0,0,w,d,0,6,{bevel:.16});
   const sides=16,ellipse=(a,y,scale=1)=>P(Math.cos(a)*w*.40*scale,y,Math.sin(a)*d*.40*scale);
   for(let i=0;i<sides;i++){
    const a=i*TAU/sides,b=(i+1)*TAU/sides;
    mesh.quad(ellipse(a,6),ellipse(b,6),ellipse(b,h,.77),ellipse(a,h,.77),i%4===0?frame:glazing);
    mesh.tri(P(0,h,0),ellipse(a,h,.77),ellipse(b,h,.77),roof,[0,1,0]);
    for(let y=10;y<h-4;y+=level===0?5.8:3.8){
     const scale=1-(y-6)/(h-6)*.23,ys=1-(y+1.9-6)/(h-6)*.23;
     if(i%4===0)continue;
     if(level===0&&(i+Math.floor(y/5.8))%3===0)continue;
     mesh.quad(ellipse(a+.025,y,scale+.012),ellipse(b-.025,y,scale+.012),ellipse(b-.025,y+1.9,ys+.012),ellipse(a+.025,y+1.9,ys+.012),(i+Math.floor(y/3.8))%4===0?warm:cool);stats.facadePanels++;
    }
    mesh.quad(ellipse(a,h,.78),ellipse(b,h,.78),ellipse(b,h+.25,.78),ellipse(a,h+.25,.78),accent);
   }
   mesh.cameraOccluders.push({center:P(0,(h+6)/2,0),half:[w*.4,(h-6)/2,d*.4],yaw,kind:'city-architecture'});
  }else if(building.landmark==='quay-hall'){
   volume(0,0,w*.96,d*.9,0,6,{bevel:.04,material:glazing});
   for(let i=0;i<3;i++)roofRidge((i-1)*w*.30,0,w*.32,d*.94,6,8+(i===1?4:0),M(0xd1cdb9,.38,.08));
   for(const side of [-1,1])box(0,5.9,side*d*.46,w*.93,.22,.30,accent);
  }else if(building.landmark==='clock-tower'){
   volume(0,0,w,d,0,8,{bevel:.03});volume(-w*.25,0,w*.40,d*.8,8,22,{bevel:.025});
   const u=w*.18,bw=w*.34,bd=d*.44;
   volume(u,0,bw,bd,8,h-12,{bevel:.025,material:facade});volume(u,0,bw*1.16,bd*1.12,h-12,h-5,{bevel:.025,windows:false});
   pyramid(u,0,bw*1.2,bd*1.16,h-5,h,M(0x4d7978,.40));
   for(const side of [-1,1]){
    const cy=h-8.4,cz=side*(bd*.56+.03),r=Math.min(bw,bd)*.18;
    for(let i=0;i<16;i++){const a=i*TAU/16,b=(i+1)*TAU/16;mesh.tri(P(u,cy,cz),P(u+Math.cos(a)*r,cy+Math.sin(a)*r,cz),P(u+Math.cos(b)*r,cy+Math.sin(b)*r,cz),warm,[Math.sin(yaw)*side,0,Math.cos(yaw)*side]);}
    face([u-.07,cy-.12,cz+side*.02],[u+.07,cy-.12,cz+side*.02],[u+.07,cy+r*.72,cz+side*.02],[u-.07,cy+r*.72,cz+side*.02],dark);
    face([u-.05,cy,cz+side*.025],[u+r*.57,cy+r*.32,cz+side*.025],[u+r*.62,cy+r*.22,cz+side*.025],[u+.05,cy-.1,cz+side*.025],dark);
   }
  }else if(kind==='courtyard'){
   const wing=w*.27,back=d*.29;volume(-w/2+wing/2,0,wing,d,0,h,{bevel:.04});volume(w/2-wing/2,0,wing,d,0,h*.86,{bevel:.04});volume(0,-d/2+back/2,w*.50,back,0,h*.78,{bevel:.04});
   box(0,.08,d*.15,w*.36,.15,d*.49,M(0x36524a,.04));box(0,.45,d*.08,w*.15,.72,d*.12,M(0x74828a,.08));stats.courtyards++;
  }else if(kind==='warehouse'||building.landmark==='brickworks'){
   const bodyH=building.landmark?16:h;
   volume(0,0,w,d,0,bodyH,{bevel:.025,material:facade,windows:false});
   for(let k=0;k<3;k++)roofRidge((k-1)*w/3,0,w/3,d,bodyH,Math.min(3.7,w*.14));
   for(const side of [-1,1]){
    for(let y=5.7;y<bodyH-1;y+=4.2)face([-w*.45,y,side*(d/2+.026)],[w*.45,y,side*(d/2+.026)],[w*.45,y+1.5,side*(d/2+.026)],[-w*.45,y+1.5,side*(d/2+.026)],side<0?cool:warm,[0,0,side]);
    for(let u=-w*.4;u<w*.45;u+=3.8)box(u,bodyH*.5,side*(d/2+.07),.18,bodyH,.18,frame);
    // Long side elevations need the same industrial scale as the loading
    // frontage. Shallow siding, structural piers and high windows stay within
    // the existing solid wall; they introduce no camera collision volume.
    const Q=(along,y,layer=0)=>[side*(w/2+.08+layer),y,along],normal=[side,0,0],edge=d*.46,bays=Math.max(3,Math.floor(d/5.6)),span=edge*2/bays,siding=M(variant%3===0?0x6e8585:variant%3===1?0x877963:0x716f68,.20,.035),sill=M(0x536268,.15,.025);
    face(Q(-edge,.18),Q(edge,.18),Q(edge,1.55),Q(-edge,1.55),sill,normal);
    for(let bay=0;bay<bays;bay++){
     const a=-edge+bay*span+.23,b=a+span-.46,windowY=Math.max(5.6,bodyH-3.1);
     face(Q(a,1.55),Q(b,1.55),Q(b,bodyH-.65),Q(a,bodyH-.65),siding,normal);
     face(Q(a,windowY,.08),Q(b,windowY,.08),Q(b,windowY+1.25,.08),Q(a,windowY+1.25,.08),(bay+variant)%3===0?warm:glazing,normal);
     face(Q(a-.17,.55,.16),Q(a-.02,.55,.16),Q(a-.02,bodyH-.5,.16),Q(a-.17,bodyH-.5,.16),frame,normal);
     if(bay%3===1){
      face(Q(a+.20,.2,.16),Q(b-.20,.2,.16),Q(b-.20,4.1,.16),Q(a+.20,4.1,.16),dark,normal);
      for(const y of [1.2,2.4,3.6])face(Q(a+.20,y,.22),Q(b-.20,y,.22),Q(b-.20,y+.06,.22),Q(a+.20,y+.06,.22),sill,normal);
     }
    }
    face(Q(-edge,bodyH-.51),Q(edge,bodyH-.51),Q(edge,bodyH-.35),Q(-edge,bodyH-.35),cornice,normal);
   }
   if(building.landmark==='brickworks'){
    box(-w*.29,15,-d*.25,3.1,30,3.1,M(0x995b45,.1));box(-w*.29,29,-d*.25,3.6,1,3.6,cornice);box(-w*.29,30.1,-d*.25,3.0,1.2,3.0,dark);
   }
   for(let k=-1;k<=1;k++){box(k*w*.27,2.1,d/2+.055,w*.20,3.8,.10,dark);box(k*w*.27,4.15,d/2+.2,w*.21,.18,.6,warm);}stats.warehouses++;
  }else{
   const podium=Math.min(6.2,h*.22),upperW=w*(kind==='residential'?.88:.79),upperD=d*(kind==='residential'?.83:.81),setback=kind==='landmark'||kind==='office';
   volume(0,0,w,d,0,podium,{bevel:.11,material:facade});
   volume(-w*.025,d*.015,upperW,upperD,podium,setback?h*.78:h,{bevel:kind==='landmark'?.18:.07,material:kind==='residential'?facade:glazing});
   if(setback)volume(w*.025,-d*.045,upperW*.79,upperD*.83,h*.78,h,{bevel:.14,material:glazing});
   if(kind==='residential')for(let y=podium+3.8;y<h-1;y+=3.8){box(-w*.025,y,d*.015+upperD/2+.21,upperW*.89,.16,.65,cornice);if(detailed)box(-w*.025,y+.5,d*.015+upperD/2+.50,upperW*.86,.07,.08,rim);}
   box(0,h+1.15,-d*.08,upperW*.33,2.2,upperD*.32,roof);box(upperW*.21,h+.55,upperD*.16,2.4,1.05,3.2,frame);
   if(kind==='landmark'){box(0,h+5,-d*.08,.25,6,.25,rim);box(0,h+8,-d*.08,.36,.30,.36,redLight);}
   else if(kind==='residential')stats.residential++;else stats.offices++;
  }
  if(building.landmark){stats.landmarks++;stats.landmarkIds.push(building.landmark);}
  // District identity is carried by broad material blocks and vertical forms,
  // with shopfront scale at street level instead of one repeated lit box skin.
  if(!building.landmark&&district==='civic')fins(w*.72,d*.79,6,Math.min(h*.76,h-1),5);
  if(!building.landmark&&district==='old-quarter'&&kind!=='courtyard')roofRidge(0,0,w*.72,d*.70,h,3.2);
  if(kind!=='warehouse'&&district!=='glass'&&kind!=='courtyard')for(let k=-1;k<=1;k++){
   const bw=Math.min(5.6,w*.19),u=k*w*.26;
   box(u,1.8,d/2+.045,bw,2.8,.08,glazing);box(u,3.27,d/2+.36,bw+.3,.15,.76,variant%2?accent:cornice);
  }
  if(kind!=='courtyard'&&kind!=='warehouse'){
   const entrance=d/2+.06;box(0,1.5,entrance,Math.min(5.5,w*.3),2.8,.12,dark);box(0,3.2,entrance+.38,Math.min(7,w*.4),.22,.95,rim);
   for(const side of [-1,1])box(side*1.1,1.45,entrance+.08,.07,2.8,.06,frame);
   box(0,3.08,entrance+.75,Math.min(5.2,w*.28),.055,.06,warm);
  }
  stats.buildings++;
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a?.length??0,footprint:building.footprint,kind:'architecture',id:building.landmark??building.kind});
 }
 mesh.cityLayout=layout;mesh.architectureStats=stats;
}

// Public space uses a small number of broad surfaces. Its paving, planting and
// light colour distinguish districts even when individual props are far away.
export function renderCityPublicRealm(mesh,track,layout){
 const paving={civic:0x9c9280,glass:0x667d83,waterfront:0xb0a18a,'old-quarter':0x9d7962,harbor:0x555e60},grass=M(0x3d6955,.02,.055),soil=M(0x3f4e3f),curb=M(0xb0b2a1,.10),warm=M(0xecca8e,.1,.68),dark=M(0x34454a,.13);
 const flat=(P,x0,x1,z0,z1,y,mat)=>mesh.quad(P(x0,y,z0),P(x1,y,z0),P(x1,y,z1),P(x0,y,z1),mat,[0,1,0]);
 for(let i=0;i<layout.publicSpaces.length;i++){
  const geometryStart=mesh.a.length;
  const p=layout.publicSpaces[i],w=p.width,d=p.depth,c=Math.cos(p.yaw),s=Math.sin(p.yaw),P=(u,y,v)=>[p.x+u*c+v*s,y,p.z-u*s+v*c],box=(u,y,v,bw,bh,bd,m)=>mesh.box(...P(u,y,v),bw,bh,bd,m,p.yaw),ground=M(paving[p.district],p.kind==='loading-yard'?-1:.08,.025);
  flat(P,-w/2,w/2,-d/2,d/2,-.12,ground);
  mesh.roadsideFixtures.push({...p.footprint,kind:p.kind,publicSpace:true});
  if(p.kind==='loading-yard'){
   for(let u=-w*.38;u<w*.40;u+=5){flat(P,u,u+.09,-d*.4,d*.4,-.10,curb);flat(P,u,u+3,-d*.4,-d*.4+.09,-.10,curb);}
   if(i%2===0&&w>18){box(-w*.25,1.15,0,5.8,2.3,2.45,M(i%4?0x86614c:0x3f6c72,.24));box(w*.25,.56,0,3.2,1.15,2.5,M(0x827b60,.12));}
   mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:p.footprint,kind:'public-space',id:p.kind});continue;
  }
  const gardenW=w*.77,gardenD=d*.45;
  flat(P,-gardenW/2,gardenW/2,-gardenD/2,gardenD/2,-.04,soil);
  flat(P,-gardenW/2+.14,gardenW/2-.14,-gardenD/2+.14,gardenD/2-.14,.01,grass);
  for(const side of [-1,1]){
   flat(P,-gardenW/2-.15,gardenW/2+.15,side*gardenD/2-.12,side*gardenD/2+.12,.09,curb);
   flat(P,side*gardenW/2-.12,side*gardenW/2+.12,-gardenD/2,gardenD/2,.09,curb);
  }
  // Broad paving joints and a warm edge are legible from a locked wide shot.
  for(let u=-w/2+4;u<w/2;u+=6)for(const side of [-1,1])flat(P,u,Math.min(w/2,u+.055),side<0?-d/2:-gardenD/2+d*.54,side<0?-gardenD/2:d/2,-.105,M(0x465653,.05));
  flat(P,-w*.42,w*.42,-d*.39,-d*.39+.07,-.10,warm);
  if(p.kind==='reflecting-garden'&&w>22){
   flat(P,-w*.16,w*.16,-d*.25,d*.25,.04,curb);flat(P,-w*.16+.2,w*.16-.2,-d*.25+.2,d*.25-.2,.05,M(0x386775,-2,.04));
  }
  if(i%3===0){
   const v=d*.35;box(0,.43,v,3.1,.16,.57,M(0x8b7356,.08));for(const side of [-1,1])box(side*1.14,.20,v,.16,.32,.43,dark);
  }
  if(i%4===0)for(const side of [-1,1]){box(side*w*.42,.38,-d*.34,.26,.88,.26,dark);box(side*w*.42,.78,-d*.34,.30,.11,.30,warm);}
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:p.footprint,kind:'public-space',id:p.kind});
 }
 for(const q of layout.quays){
  const geometryStart=mesh.a.length;
  const P=(u,y,v)=>[q.x+u,y,q.z+v],inner=-q.side*q.walkWidth/2;
  flat(P,-q.walkWidth/2,q.walkWidth/2,-7,7,-.10,M(0xa2937b,.08,.025));
  for(let z=-6;z<7;z+=3.5)flat(P,-q.walkWidth/2,q.walkWidth/2,z,z+.055,-.09,M(0x536865,.06));
  flat(P,inner-.22,inner+.22,-7,7,.04,curb);
  // A low stepped edge leaves the river visible; no fence wall hides the water.
  mesh.quad(P(inner,-.8,-7),P(inner,-.8,7),P(inner,.04,7),P(inner,.04,-7),M(0x778b89,.12));
  for(const z of [-4,4]){mesh.box(q.x+inner,.37,q.z+z,.20,.67,.20,dark);mesh.box(q.x+inner,.74,q.z+z,.26,.10,.26,warm);}
  mesh.roadsideFixtures.push({...q.footprint,kind:'quay-promenade',publicSpace:true});
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:q.footprint,kind:'quay',id:'quay-promenade'});
 }
 for(const tree of layout.trees){
  const geometryStart=mesh.a.length;
  const {x,z,scale:s,variant}=tree,h=(6.9+(variant%3)*.65)*s,r=2.7*s,trunk=M(0x665b48,.06),leaf=M([0x3f7259,0x527b58,0x356955,0x698158,0x447c66][variant],.035,.055),rings=[[h*.39,.49],[h*.69,1],[h*.93,.55]],sides=6,phase=variant*.43;
  mesh.box(x,h*.26,z,.29*s,h*.52,.29*s,trunk);
  mesh.cameraOccluders.push({segment:[[x,0,z],[x,h*.55,z]],radius:.15*s,kind:'city-tree-trunk'});
  const point=(ring,i)=>{const a=i*TAU/sides+phase,wobble=.94+.06*Math.sin(i*1.4+variant);return[x+Math.cos(a)*r*ring[1]*wobble,ring[0],z+Math.sin(a)*r*ring[1]*wobble];};
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++)mesh.quad(point(rings[j],i),point(rings[j],i+1),point(rings[j+1],i+1),point(rings[j+1],i),leaf);
  for(let i=0;i<sides;i++){
   mesh.tri([x,h,z],point(rings.at(-1),i),point(rings.at(-1),i+1),leaf);
   mesh.tri([x,h*.32,z],point(rings[0],i+1),point(rings[0],i),leaf);
  }
  mesh.cameraOccluders.push({center:[x,h*.66,z],half:[r,h*.34,r],yaw:0,kind:'city-tree'});
  mesh.roadsideFixtures.push({...tree.footprint,kind:'street-tree',tree:true});
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:tree.footprint,kind:'tree',id:'street-tree'});
 }
 // A pair of small moored ferries give the water scale. They stay well away
 // from Aurora's bridge and its shortcut, on water rather than a racing ribbon.
 for(const [x,z,yaw] of [[133,372,0],[179,487,Math.PI]]){
  const geometryStart=mesh.a.length;
  const c=Math.cos(yaw),s=Math.sin(yaw),P=(u,y,v)=>[x+u*c+v*s,y,z-u*s+v*c],hull=M(0x728f95,.24),white=M(0xd0c7af,.28),glass=M(0x365c69,2.2,.03);
  const lower=[[-3,-10],[3,-10],[3.8,7],[0,12],[-3.8,7]],upper=lower.map(([u,v])=>[u*1.04,v]);
  for(let i=0;i<lower.length;i++){const j=(i+1)%lower.length;mesh.quad(P(lower[i][0],-1.65,lower[i][1]),P(lower[j][0],-1.65,lower[j][1]),P(upper[j][0],-.45,upper[j][1]),P(upper[i][0],-.45,upper[i][1]),hull);mesh.tri(P(0,-.45,0),P(upper[i][0],-.45,upper[i][1]),P(upper[j][0],-.45,upper[j][1]),white,[0,1,0]);}
  mesh.box(...P(0,.9,-1),5.6,2.7,12,white,yaw);mesh.box(...P(0,1.7,-1),5.66,1.0,11.6,glass,yaw);mesh.box(...P(0,2.32,-1),5.9,.22,12.4,white,yaw);mesh.box(...P(0,3.2,-3),.16,1.5,.16,dark,yaw);
  mesh.roadsideFixtures.push({x,z,width:8,depth:24,yaw,kind:'moored-ferry'});
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:{x,z,width:8,depth:24,yaw},kind:'ferry',id:'moored-ferry'});
 }
 // Sparse elongated glints read as reflected quay lights without a second
 // render pass. They sit on the water and never paint over the bridge deck.
 for(let k=0;k<32;k++){
  const z=112+k*17.4;if(Math.abs(z-235)<25)continue;
  const x=k%2?111:197,w=.7+(k%3)*.42,length=3+(k%4)*2;
  mesh.quad([x-w,-1.495,z-length],[x+w,-1.495,z-length],[x+w,-1.495,z+length],[x-w,-1.495,z+length],M(k%2?0x537e7e:0x8b795e,.12,.10),[0,1,0]);
 }
 mesh.architectureStats.quaySegments=layout.quays.length;mesh.architectureStats.mooredFerries=2;
}

// Far geometry has its own tiny range in the existing world buffer. It does not
// add gameplay space or collision obstacles, and is independent of detail tier.
export function renderCityBackground(mesh,layout){
 const start=mesh.a.length,body=M(0x566b7b,.12,.07),cap=M(0x708494,.15,.08),light=M(0xb8c1ac,.04,.42);
 for(const b of layout.background){
  const geometryStart=mesh.a.length;
  const c=Math.cos(b.yaw),s=Math.sin(b.yaw),P=(u,y,v)=>[b.x+u*c+v*s,y,b.z-u*s+v*c];
  const volume=(w,d,base,top,mat)=>{
   const a=P(-w/2,base,-d/2),bb=P(w/2,base,-d/2),cc=P(w/2,base,d/2),dd=P(-w/2,base,d/2),e=P(-w/2,top,-d/2),f=P(w/2,top,-d/2),g=P(w/2,top,d/2),h=P(-w/2,top,d/2);
   mesh.quad(a,bb,f,e,mat);mesh.quad(bb,cc,g,f,mat);mesh.quad(cc,dd,h,g,mat);mesh.quad(dd,a,e,h,mat);mesh.quad(e,f,g,h,cap,[0,1,0]);
  };
  // At the 900 m skyline limit, a near=.1 depth buffer resolves roughly half
  // a metre per step. Recess the backing facade, keeping the light bands at
  // their existing outer positions and inside the checked footprint. This
  // gives them 1.515 m of separation without extra faces or wider parcels.
  volume(b.width,b.depth-3,-.2,b.height*.72,body);volume(b.width*.72,b.depth*.76,b.height*.72,b.height,body);
  for(const side of [-1,1]){
   const z=side*b.depth/2+.015*side;
   for(const fraction of [.24,.52])mesh.quad(P(-b.width*.36,b.height*fraction,z),P(b.width*.36,b.height*fraction,z),P(b.width*.36,b.height*fraction+1.2,z),P(-b.width*.36,b.height*fraction+1.2,z),light);
  }
  if(b.variant===0){const base=b.height,w=b.width*.72,d=b.depth*.76,tip=P(0,base+18,0),q=[P(-w/2,base,-d/2),P(w/2,base,-d/2),P(w/2,base,d/2),P(-w/2,base,d/2)];for(let i=0;i<4;i++)mesh.tri(q[i],q[(i+1)%4],tip,cap);}
  mesh.cityGeometryRanges.push({start:geometryStart,end:mesh.a.length,footprint:b.footprint,kind:'background',id:'distant-building'});
 }
 for(let layer=0;layer<2;layer++){
  const segments=40,baseRadius=865+layer*90,ridgeRadius=955+layer*85,material=M(layer?0x657b91:0x506876,.03,.055),ring=[];
  for(let i=0;i<=segments;i++){
   const angle=i/segments*TAU,height=Math.max(12,30+layer*31+20*Math.sin(angle*2+.6)+14*Math.sin(angle*5-layer*.8)+20*Math.pow(Math.max(0,Math.cos(angle*3-.8)),5));
   ring.push({a:[Math.cos(angle)*baseRadius,-4,Math.sin(angle)*baseRadius],b:[Math.cos(angle)*ridgeRadius,height,Math.sin(angle)*ridgeRadius]});
  }
  for(let i=0;i<segments;i++)mesh.quad(ring[i].a,ring[i+1].a,ring[i+1].b,ring[i].b,material);
 }
 mesh.backgroundRange={start,end:mesh.a.length,drawDistance:900};mesh.architectureStats.backgroundTriangles=(mesh.a.length-start)/33;
 mesh.backgroundTerrainInnerRadius=865*Math.cos(Math.PI/40);
}
