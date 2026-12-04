// Presentation samples from real rigid-body / road contacts. No force or score
// is applied here; points are in world metres and normals leave the surface.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const unit=v=>{const m=Math.hypot(...v)||1;return v.map(x=>x/m);};
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);

export function makePairSurfaceContact(a,b,contact,impact,slide,time){
 if(!contact || impact<=.35&&slide<=1.5)return null;
 const ac=a.car??a,bc=b.car??b;
 return {type:'surface-contact',surface:'car',a:a.id,b:b.id,time,
  point:[contact.point[0],Math.max(ac.y,bc.y)+.42,contact.point[1]],
  normal:[contact.normal[0],0,contact.normal[1]],
  velocity:[(ac.vx+bc.vx)/2,0,(ac.vz+bc.vz)/2],
  normalSpeed:Math.max(0,impact),slipSpeed:Math.max(0,slide),depth:contact.depth};
}

export function landingAmplitude(speed){return clamp((Math.abs(speed)-2)*.032,.035,.26);}
export function bodyLandingCompression(car){
 const landing=car.contactLanding;if(!landing)return 0;
 const age=Math.max(0,car.time-landing.time);
 return landingAmplitude(landing.speed)*Math.exp(-age*8)*Math.cos(age*24);
}

// These are the actual metal floor/splitter heights of the rendered GT body,
// not tire patches (rubber touching a normal road must never produce sparks).
export const CHASSIS_CONTACT_POINTS=Object.freeze([
 [-.64,.204,-1.72],[.64,.204,-1.72],[-.64,.204,1.72],[.64,.204,1.72],
 [-.78,.229,2.22],[.78,.229,2.22]
].map(Object.freeze));

export function chassisRoadContacts(car,track){
 if(car.airborne||car.speed<3)return [];
 const compression=bodyLandingCompression(car);
 if(Math.abs(car.pitch)*2.3+Math.abs(car.roll)+compression<.19)return [];
 const road=track.road(car.roadId),p=road.at(car.roadS),relative=p.yaw-car.yaw;
 let pitch=-Math.atan(p.grade*Math.cos(relative))-car.pitch;
 const roll=Math.atan(p.grade*Math.sin(relative))-car.roll;
 if(road===track&&track.jump&&car.s>=track.jump.start&&car.s<=track.jump.end){
  const q=road.nearest(car.x,car.z,car.index);
  pitch-=Math.atan2(track.rampProfile(car.s,q.offset)-track.rampProfile(car.s-.1,q.offset),.1);
 }
 const sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll),samples=[];
 for(let i=0;i<CHASSIS_CONTACT_POINTS.length;i++){
  const [x,y,z]=CHASSIS_CONTACT_POINTS[i],rx=x*cr-y*sr,ry=x*sr+y*cr;
  const py=ry*cp-z*sp,pz=ry*sp+z*cp;
  const X=car.x+rx*cy+pz*sy,Z=car.z-rx*sy+pz*cy,Y=car.y+.035+py-compression;
  const q=road.nearest(X,Z,car.index,false,4);if(Math.abs(q.offset)>q.width/2)continue;
  const ramp=(s,o)=>road===track?track.rampProfile(s,o):0;
  const floor=q.height+ramp(q.s,q.offset),clearance=Y-floor;if(clearance>0)continue;
  const along=q.grade+(ramp(q.s+.15,q.offset)-ramp(q.s-.15,q.offset))/.3;
  const across=(ramp(q.s,q.offset+.15)-ramp(q.s,q.offset-.15))/.3;
  const normal=unit([-Math.sin(q.yaw)*along-q.rx*across,1,-Math.cos(q.yaw)*along-q.rz*across]);
  samples.push({type:'surface-contact',surface:'ground',contactKey:i,point:[X,floor+.006,Z],normal,
   velocity:[car.vx,0,car.vz],normalSpeed:car.contactLanding&&car.time-car.contactLanding.time<1/60?car.contactLanding.speed:0,
   slipSpeed:car.speed,depth:Math.max(0,-clearance),clearance,floor});
 }
 // Two lowest actual metal contacts make the origin legible and bound work.
 return samples.sort((a,b)=>a.clearance-b.clearance||a.contactKey-b.contactKey).slice(0,2);
}

export function emitContactSparks(particles,emitters,events,dt,limit,random){
 for(const event of events){
  if(event.type!=='surface-contact'||!['car','barrier','ground'].includes(event.surface))continue;
  const {point,normal,velocity}=event;
  if(![point,normal,velocity].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))continue;
  const impact=clamp(event.normalSpeed||0,0,30),slide=clamp(event.slipSpeed||0,0,110);
  if(impact<=.35&&slide<=1.5)continue;
  const pair=event.surface==='car'?[Math.min(event.a,event.b),Math.max(event.a,event.b)]:[event.id,event.contactKey??0];
  const key=event.surface+':'+pair.join(':'),time=event.time??0;
  let state=emitters.get(key);if(!state||time<state.time)state={carry:0,lastBurst:-Infinity,time};
  const n=unit(normal),vn=dot(velocity,n),tangent=velocity.map((v,i)=>v-n[i]*vn),speed=Math.hypot(...tangent),direction=unit(tangent);
  state.carry+=clamp((slide-1.5)*2.2,0,event.surface==='ground'?90:65)*Math.max(0,dt);
  let count=Math.floor(state.carry);state.carry-=count;
  if(impact>.8&&time-state.lastBurst>.065){count+=clamp(Math.ceil(Math.sqrt(impact)*3),3,18);state.lastBurst=time;}
  state.time=time;emitters.set(key,state);
  for(let i=0;i<count;i++){
   if(particles.length>=limit){const smoke=particles.findIndex(p=>!p.spark);if(smoke<0)break;particles.splice(smoke,1);}
   const force=.8+random()*(1.3+Math.sqrt(impact)*.9),kick=event.surface==='car'?(random()-.5)*2:1;
   const drag=1.4+random()*Math.min(7,1+speed*.12),jitter=.55+impact*.05;
   const v=velocity.map((value,j)=>value*.16-direction[j]*drag+n[j]*force*kick+(random()-.5)*jitter);
   v[1]+=event.surface==='ground'?.15+random()*.55:.7+random()*1.7;
   particles.push({x:point[0]+n[0]*.012,y:point[1]+n[1]*.012,z:point[2]+n[2]*.012,
    vx:v[0],vy:v[1],vz:v[2],age:0,life:.16+random()*.24,size:.035+random()*.025,
    spark:true,boost:false,boostTint:0,contactSurface:event.surface,origin:point.slice(),
    floor:event.surface==='ground'?event.floor??point[1]-.025:undefined});
  }
 }
 // Contact keys are bounded by the roster, but old seek-time entries must not
 // leak into a later recording or retain an ever-growing manual contact list.
 const now=Math.max(0,...events.map(e=>e.time??0));
 if(emitters.size>96)for(const [key,state] of emitters)if(now-state.time>1)emitters.delete(key);
}
