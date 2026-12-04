// Presentation samples from real rigid-body / road contacts. No force or score
// is applied here; points are in world metres and normals leave the surface.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const unit=v=>{const m=Math.hypot(...v)||1;return v.map(x=>x/m);};
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
function bodyContactHeight(car,point){
 const x=(point[0]-car.x)*Math.cos(car.yaw)-(point[1]-car.z)*Math.sin(car.yaw),z=(point[0]-car.x)*Math.sin(car.yaw)+(point[1]-car.z)*Math.cos(car.yaw);
 let height=.42;
 if(Math.abs(x)>.72)for(const axle of [-1.30,1.27]){
  const distance=Math.abs(z-axle);
  // The side shell has real wheel openings. A metal body strike belongs on
  // the fender lip above that opening, never in the hollow wheel centre.
  if(distance<.415)height=Math.max(height,.40+Math.sqrt(.415**2-distance**2));
 }
 return (car.y??0)+height;
}

export function makePairSurfaceContact(a,b,contact,impact,slide,time){
 if(!contact || impact<=.35&&slide<=1.5)return null;
 const ac=a.car??a,bc=b.car??b;
 return {type:'surface-contact',surface:'car',a:a.id,b:b.id,time,
  point:[contact.point[0],Math.max(bodyContactHeight(ac,contact.point),bodyContactHeight(bc,contact.point)),contact.point[1]],
  normal:[contact.normal[0],0,contact.normal[1]],
  velocity:[(ac.vx+bc.vx)/2,0,(ac.vz+bc.vz)/2],
  normalSpeed:Math.max(0,impact),slipSpeed:Math.max(0,slide),depth:contact.depth,floor:Math.min(ac.y,bc.y)};
}

export function landingAmplitude(speed){return clamp((Math.abs(speed)-2)*.032,.035,.26);}
export function bodyLandingCompression(car){
 const landing=car.contactLanding;if(!landing)return 0;
 const age=Math.max(0,car.time-landing.time);
 return age<.8&&!car.airborne?landingAmplitude(landing.speed)*Math.exp(-age*5.6)*Math.cos(age*13):0;
}

// These are the actual metal floor/splitter heights of the rendered GT body,
// not tire patches (rubber touching a normal road must never produce sparks).
export const CHASSIS_CONTACT_POINTS=Object.freeze([
 [-.64,.204,-1.72],[.64,.204,-1.72],[-.64,.204,1.72],[.64,.204,1.72],
 [-.935,.223,2.18],[.935,.223,2.18],[-.66,.205,2.32],[.66,.205,2.32]
].map(Object.freeze));

// One road-relative sprung pose drives both the visible mesh and contact detection.
export function groundBodyPose(car,track,includeContacts=false){
 const age=car.contactLanding?Math.max(0,car.time-car.contactLanding.time):Infinity;
 const landing=!car.airborne&&age<.8&&car.contactLanding.speed>=3;
 let compression=bodyLandingCompression(car);
 const road=track.road(car.roadId),p=road.at(car.roadS),relative=p.yaw-car.yaw;
 let pitch=-Math.atan(p.grade*Math.cos(relative))-car.pitch;
 const roll=Math.atan(p.grade*Math.sin(relative))-car.roll;
 if(road===track&&track.jump&&car.s>=track.jump.start&&car.s<=track.jump.end){
  const q=road.nearest(car.x,car.z,car.index);
  pitch-=Math.atan2(track.rampProfile(car.s,q.offset)-track.rampProfile(car.s-.1,q.offset),.1);
 }
 const dive=landing?clamp(Math.atan2(car.contactLanding.speed,Math.max(10,car.speed))*.7,.025,.15)*Math.exp(-age*5.2)*Math.cos(age*13):0;
 pitch+=dive;
 const pose={pitch,roll,compression,dive,age,contacts:[]};
 if(!landing&&(!includeContacts||Math.abs(car.pitch)*2.3+Math.abs(car.roll)+compression<.19))return pose;
 const sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll),samples=[],patches=[];
 for(let i=0;i<CHASSIS_CONTACT_POINTS.length;i++){
  const [x,y,z]=CHASSIS_CONTACT_POINTS[i],rx=x*cr-y*sr,ry=x*sr+y*cr;
  const py=ry*cp-z*sp,pz=ry*sp+z*cp;
  const X=car.x+rx*cy+pz*sy,Z=car.z-rx*sy+pz*cy,Y=car.y+.035+py-compression;
  const q=road.nearest(X,Z,car.index,false,4);if(Math.abs(q.offset)>q.width/2)continue;
  const ramp=(s,o)=>road===track?track.rampProfile(s,o):0;
  const floor=q.height+ramp(q.s,q.offset),clearance=Y-floor;
  patches.push({i,x,X,Z,q,ramp,floor,clearance});
 }
 // The road stops the sprung body; use the identical corrected mesh pose.
 if(landing&&patches.length){
  const lift=Math.max(0,-.032-Math.min(...patches.map(p=>p.clearance)));
  compression-=lift;pose.compression=compression;
  for(const p of patches)p.clearance+=lift;
 }
 if(!includeContacts)return pose;
 for(const {i,x,X,Z,q,ramp,floor,clearance} of patches){
  if(clearance>0)continue;
  const along=q.grade+(ramp(q.s+.15,q.offset)-ramp(q.s-.15,q.offset))/.3;
  const across=(ramp(q.s,q.offset+.15)-ramp(q.s,q.offset-.15))/.3;
  const normal=unit([-Math.sin(q.yaw)*along-q.rx*across,1,-Math.cos(q.yaw)*along-q.rz*across]);
  const event={type:'surface-contact',surface:'ground',contactKey:i,point:[X,floor+.006,Z],normal,
   velocity:[car.vx,0,car.vz],normalSpeed:age<1/60?car.contactLanding.speed:0,
   slipSpeed:car.speed,depth:Math.max(0,-clearance),clearance,floor};
  if(landing&&i>=4&&car.contactLanding.speed>=4){event.landingNose=true;event.spray=[Math.sign(x)*cy,0,-Math.sign(x)*sy];}
  samples.push(event);
 }
 // Select real front contacts when present, rather than two hidden floor samples.
 samples.sort((a,b)=>Number(!!b.landingNose)-Number(!!a.landingNose)||a.clearance-b.clearance||a.contactKey-b.contactKey);
 const selected=[];
 for(const side of [0,1]){const hit=samples.find(e=>e.landingNose&&e.contactKey%2===side);if(hit)selected.push(hit);}
 for(const e of samples)if(selected.length<2&&!selected.includes(e))selected.push(e);
 pose.contacts=selected;return pose;
}
export function chassisRoadContacts(car,track){
 if(car.airborne||car.speed<3)return [];
 if(Math.abs(car.pitch)*2.3+Math.abs(car.roll)+bodyLandingCompression(car)<.19&&!(car.contactLanding&&car.time-car.contactLanding.time<.8&&car.contactLanding.speed>=3))return [];
 return groundBodyPose(car,track,true).contacts;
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
  state.carry+=clamp((slide-1.5)*4.3,0,event.surface==='ground'?145:112)*Math.max(0,dt);
  let count=Math.floor(state.carry);state.carry-=count;
  const nose=event.landingNose===true&&event.surface==='ground'&&Array.isArray(event.spray)&&event.spray.length===3&&event.spray.every(Number.isFinite);
  const burst=impact>.8&&time-state.lastBurst>.11;
  if(burst){count+=clamp(Math.ceil(Math.sqrt(impact)*(nose?11:8)),8,nose?50:42);state.lastBurst=time;}
  state.time=time;emitters.set(key,state);
  for(let i=0;i<count;i++){
   if(particles.length>=limit){const smoke=particles.findIndex(p=>!p.spark);if(smoke<0){if(!nose||!burst)break;particles.shift();}else particles.splice(smoke,1);}
   const force=1.5+random()*(2.2+Math.sqrt(impact)*1.25),kick=event.surface==='car'?(random()-.5)*2:1;
   const drag=2.2+random()*Math.min(9,1+speed*.18),jitter=.9+impact*.09;
   const v=velocity.map((value,j)=>value*.23-direction[j]*drag+n[j]*force*kick+(random()-.5)*jitter);
   v[1]+=event.surface==='ground'?.3+random()*1.2:.9+random()*2.5;
   // Fan out beyond the body silhouette without moving the true origin.
   if(nose){const fan=3.5+random()*6.5;for(let j=0;j<3;j++)v[j]+=event.spray[j]*fan;v[1]+=.7+random()*1.4;}
   particles.push({x:point[0]+n[0]*.012,y:point[1]+n[1]*.012,z:point[2]+n[2]*.012,
    vx:v[0],vy:v[1],vz:v[2],age:0,life:(nose?.48:.34)+random()*(nose?.39:.34),size:(nose?.135:.09)+random()*(nose?.085:.07),
    spark:true,boost:false,boostTint:0,contactSurface:event.surface,origin:point.slice(),
    floor:event.floor??(event.surface==='ground'?point[1]-.025:undefined)});
  }
  if(burst){
   const add=p=>{if(particles.length>=limit)return;particles.push({x:point[0]+n[0]*.012,y:point[1]+n[1]*.012,z:point[2]+n[2]*.012,age:0,
    spark:false,boost:false,boostTint:0,contactSurface:event.surface,origin:point.slice(),...p});};
   // A brief hot core and a few small metal chips clarify the exact strike.
   // These are depth-tested world particles, never a screen-space explosion.
   add({vx:velocity[0]*.18,vy:.25,vz:velocity[2]*.18,life:nose?.19:.14,size:(nose?.48:.32)+Math.sqrt(impact)*.13,flash:true});
   if(impact>2.2)for(let i=0;i<Math.min(5,Math.ceil(impact*.55));i++){
    const kick=event.surface==='car'?(random()-.5)*2:1;
    add({vx:velocity[0]*.27+n[0]*kick*(1+random()*4)+(random()-.5)*3,vy:1.5+random()*3.5,
     vz:velocity[2]*.27+n[2]*kick*(1+random()*4)+(random()-.5)*3,life:.55+random()*.38,size:.055+random()*.055,debris:true,
     floor:event.floor??point[1]-(event.surface==='car'?.42:.36)});
   }
   if(impact>3.5)add({vx:velocity[0]*.18,vy:.6,vz:velocity[2]*.18,life:.48,size:.22+Math.sqrt(impact)*.07,dust:true});
  }
 }
 // Contact keys are bounded by the roster, but old seek-time entries must not
 // leak into a later recording or retain an ever-growing manual contact list.
 const now=Math.max(0,...events.map(e=>e.time??0));
 if(emitters.size>96)for(const [key,state] of emitters)if(now-state.time>1)emitters.delete(key);
}
