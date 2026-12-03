import {boostInitial,updateBoost,interruptBoost,planBoost} from './boost.mjs';
// NITRO FURY / Phase 01. SI units, Y up, forward +Z, right +X.
export const DT=1/120, TAU=Math.PI*2, ROAD_WIDTH=16;
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const smooth=(a,b,k,dt)=>lerp(a,b,1-Math.exp(-k*dt));
export function seeded(seed){let s=seed>>>0;return ()=>{s=(s+0x6d2b79f5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
// Elevation is continuous and periodic. Distances refer to the horizontal centerline.
// The elevated bridge deck spans the river on the north side of the circuit.
export const SECTORS=[
 {id:'downtown',name:'DOWNTOWN',start:0,end:130},
 {id:'ramp-up',name:'SKYLINE RAMP',start:130,end:430},
 {id:'express',name:'SKYLINE EXPRESS',start:430,end:1040},
 {id:'bridge',name:'AURORA BRIDGE',start:1040,end:1320},
 {id:'ramp-down',name:'DESCENT',start:1320,end:1640},
 {id:'city',name:'HARBOR DISTRICT',start:1640,end:1740},
 {id:'tunnel',name:'METRO TUNNEL',start:1740,end:1900},
 {id:'city-return',name:'DOWNTOWN RETURN',start:1900,end:Infinity}
];
export function sectorAt(s,length){const u=((s%length+length)%length);return SECTORS.find(q=>u>=q.start&&u<q.end)||SECTORS[0];}
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
export function roadHeight(s,length){s=((s%length+length)%length);const up=ease((s-130)/300),down=1-ease((s-1320)/320);return .52+27*up*down+.20*Math.sin(TAU*4*s/length)+.15*Math.sin(TAU*9*s/length);}
const points=[[-155,-188],[-10,-188],[120,-188],[205,-151],[228,-77],[200,3],[232,73],[198,144],[95,174],[12,143],[-53,180],[-145,190],[-216,140],[-222,62],[-154,0],[-206,-61],[-227,-133],[-200,-176]];
function cat(a,b,c,d,t){return .5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);}
export class Track {
 constructor(){
  const raw=[]; const n=points.length;
  for(let i=0;i<n;i++){const a=points[(i+n-1)%n],b=points[i],c=points[(i+1)%n],d=points[(i+2)%n];for(let j=0;j<80;j++){const t=j/80;raw.push({x:1.5*cat(a[0],b[0],c[0],d[0],t),z:1.5*cat(a[1],b[1],c[1],d[1],t)});}}
  raw.push(raw[0]);let total=0;const lengths=[0];for(let i=1;i<raw.length;i++){total+=Math.hypot(raw[i].x-raw[i-1].x,raw[i].z-raw[i-1].z);lengths.push(total);}
  this.length=total;this.count=Math.ceil(total/1.8);this.step=total/this.count;this.nodes=[];let j=0;
  for(let i=0;i<this.count;i++){const s=i*this.step;while(j<raw.length-2&&lengths[j+1]<s)j++;const f=(s-lengths[j])/(lengths[j+1]-lengths[j]||1);this.nodes.push({s,x:lerp(raw[j].x,raw[j+1].x,f),z:lerp(raw[j].z,raw[j+1].z,f)});}
  for(let i=0;i<this.count;i++){const p=this.nodes[i],a=this.node(i-2),b=this.node(i+2);p.yaw=Math.atan2(b.x-a.x,b.z-a.z);p.rx=Math.cos(p.yaw);p.rz=-Math.sin(p.yaw);p.height=roadHeight(p.s,this.length);}
  for(let i=0;i<this.count;i++){const p=this.nodes[i];p.curve=wrap(this.node(i+5).yaw-this.node(i-5).yaw)/(10*this.step);p.grade=(this.node(i+2).height-this.node(i-2).height)/(4*this.step);p.speed=Math.min(78,Math.sqrt(14/Math.max(.0004,Math.abs(p.curve))));}
  // Backward braking / forward acceleration envelope on the closed circuit.
  for(let k=0;k<3;k++){for(let i=this.count-1;i>=0;i--){const p=this.node(i),q=this.node(i+1);p.speed=Math.min(p.speed,Math.sqrt(q.speed*q.speed+2*8.8*this.step));}for(let i=0;i<this.count;i++){const p=this.node(i),q=this.node(i-1);p.speed=Math.min(p.speed,Math.sqrt(q.speed*q.speed+2*8.3*this.step));}}
 }
 node(i){return this.nodes[(i%this.count+this.count)%this.count];}
 at(s){const f=((s%this.length+this.length)%this.length)/this.step,i=Math.floor(f),t=f-i,a=this.node(i),b=this.node(i+1),yaw=a.yaw+wrap(b.yaw-a.yaw)*t;return {s:((s%this.length+this.length)%this.length),x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t),height:lerp(a.height,b.height,t),grade:lerp(a.grade,b.grade,t),yaw,rx:Math.cos(yaw),rz:-Math.sin(yaw),curve:lerp(a.curve,b.curve,t),speed:lerp(a.speed,b.speed,t)};}
 nearest(x,z,hint=0,global=false){let best=Infinity,index=hint;const a=global?0:hint-40,b=global?this.count:hint+41;for(let i=a;i<b;i++){const p=this.node(i),d=(p.x-x)**2+(p.z-z)**2;if(d<best){best=d;index=i;}}index=(index%this.count+this.count)%this.count;const p=this.node(index),along=(x-p.x)*Math.sin(p.yaw)+(z-p.z)*Math.cos(p.yaw),q=this.at(p.s+clamp(along,-this.step,this.step));return {...q,index,offset:(x-q.x)*q.rx+(z-q.z)*q.rz,distance:Math.sqrt(best)};}
}
export const CAR={mass:1320,inertia:2300,lf:1.18,lr:1.38,maxForce:21000,brakeForce:22000,maxSteer:.55,drag:.45,rolling:160,grip:1.43,cf:81000,cr:85000};
export class Vehicle {
 constructor(track){this.track=track;this.reset();}
 reset(){const p=this.track.at(5);Object.assign(this,{x:p.x,z:p.z,yaw:p.yaw,vx:0,vz:0,yawRate:0,steer:0,throttle:0,brake:0,drift:0,slip:0,speed:0,roll:0,pitch:0,ax:0,ay:0,rpm:1000,gear:1,wheelSpin:0,s:p.s,index:Math.floor(p.s/this.track.step),progress:0,lap:0,lapTime:0,time:0,driftTime:0,maxSlip:0,maxSpeed:0,wallHits:0,wallCooldown:0,wallImpact:0,offroad:false,smoke:0,driftScore:0,...boostInitial()});}
 step(cmd,dt=DT){const c=CAR;this.time+=dt;this.lapTime+=dt;this.wallCooldown=Math.max(0,this.wallCooldown-dt);this.wallImpact*=Math.exp(-8*dt);
  const sx=Math.sin(this.yaw),cz=Math.cos(this.yaw),fx=sx,fz=cz,rx=cz,rz=-sx;
  const u=this.vx*fx+this.vz*fz,v=this.vx*rx+this.vz*rz;
  this.speed=Math.hypot(this.vx,this.vz);this.slip=Math.atan2(v,Math.max(2,u));
  this.steer=smooth(this.steer,clamp(cmd.steer,-c.maxSteer,c.maxSteer),9,dt);
  this.throttle=smooth(this.throttle,clamp(cmd.throttle,0,1),7,dt);this.brake=smooth(this.brake,clamp(cmd.brake,0,1),11,dt);
  this.drift=smooth(this.drift,cmd.drift?1:0,cmd.drift?5:3.5,dt);
  const near=this.track.nearest(this.x,this.z,this.index);this.index=near.index;this.offroad=Math.abs(near.offset)>ROAD_WIDTH/2-1.2;
  const alphaF=Math.atan2(v+c.lf*this.yawRate,Math.max(5,u))-this.steer;
  const alphaR=Math.atan2(v-c.lr*this.yawRate,Math.max(5,u));
  const g=9.81,down=1.2*this.speed*this.speed,transfer=clamp(this.ax*c.mass*.48/(c.lf+c.lr),-2000,2000);
  const frontLoad=c.mass*g*c.lr/(c.lf+c.lr)+down*.48-transfer,rearLoad=c.mass*g*c.lf/(c.lf+c.lr)+down*.52+transfer;
  const surface=this.offroad?.63:1;
  const frontLimit=c.grip*surface*frontLoad,rearLimit=c.grip*surface*rearLoad*(1-.44*this.drift);
  const fFront=-frontLimit*Math.tanh(c.cf*alphaF/frontLimit);
  let drive=this.throttle*c.maxForce*Math.max(.16,1-(Math.max(0,u)/83)**2);
  updateBoost(this,cmd,dt,{speed:this.speed,slip:this.slip,safe:!this.offroad&&this.wallCooldown<=0,headingError:Math.abs(wrap(near.yaw-this.yaw))});
  // Arcade boost thrust is applied separately from the rear-tire friction budget.
  let boostDrive=0;if(this.boosting){boostDrive=this.boostForce*clamp(1-this.brake*2,0,1)*clamp(((cmd.targetSpeed??90)-this.speed+1.0)/3.2,0,1)*(cmd.drift?.15:1);}
  const brake=this.brake*c.brakeForce*Math.min(1,Math.abs(u)/2);
  const fLong=drive+boostDrive-brake*Math.sign(u||1)-c.drag*u*Math.abs(u)-c.rolling*Math.tanh(u);
  const rearLateralLimit=rearLimit*Math.sqrt(Math.max(.15,1-(clamp(drive/rearLimit,0,.94))**2));
  const fRear=-rearLateralLimit*Math.tanh(c.cr*alphaR/rearLateralLimit);
  let ax=(fLong-fFront*Math.sin(this.steer))/c.mass,ay=(fRear+fFront*Math.cos(this.steer))/c.mass;
  // Gravity along the road surface, projected into the car frame (horizontal velocity model).
  const slope=Math.atan(near.grade),fall=g*Math.sin(slope),relative=wrap(near.yaw-this.yaw);ax-=fall*Math.cos(relative);ay-=fall*Math.sin(relative);
  let yawAcc=(c.lf*fFront*Math.cos(this.steer)-c.lr*fRear)/c.inertia;
  // Arcade stability torque, limited; never changes position or heading directly.
  const intended=clamp(cmd.yawRate??0,-1.7,1.7);
  yawAcc+=clamp((intended-this.yawRate)*(this.drift>0.3?7:5),-6.5,6.5);
  if(this.speed<5){yawAcc+=clamp((u*Math.tan(this.steer)/(c.lf+c.lr)-this.yawRate)*8,-9,9);}
  if(this.offroad){ax-=u*.65;ay-=v*.5;}
  this.ax=smooth(this.ax,ax,10,dt);this.ay=smooth(this.ay,ay,10,dt);
  this.vx+=(fx*ax+rx*ay)*dt;this.vz+=(fz*ax+rz*ay)*dt;this.yawRate=clamp((this.yawRate+yawAcc*dt)*Math.exp(-.35*dt),-2.1,2.1);
  this.yaw=wrap(this.yaw+this.yawRate*dt);this.x+=this.vx*dt;this.z+=this.vz*dt;
  const q=this.track.nearest(this.x,this.z,this.index);this.index=q.index;let ds=q.s-this.s;if(ds>this.track.length/2)ds-=this.track.length;if(ds<-this.track.length/2)ds+=this.track.length;this.progress+=clamp(ds,-3,3);this.s=q.s;
  if(Math.abs(q.offset)>ROAD_WIDTH/2-.92){const sign=Math.sign(q.offset),pen=Math.abs(q.offset)-(ROAD_WIDTH/2-.92);this.x-=q.rx*sign*pen;this.z-=q.rz*sign*pen;const vn=(this.vx*q.rx+this.vz*q.rz)*sign;if(vn>0){this.vx-=q.rx*sign*vn*1.22;this.vz-=q.rz*sign*vn*1.22;this.vx*=.91;this.vz*=.91;this.yawRate*=.55;if(vn>1.8&&this.wallCooldown===0){this.wallHits++;this.wallCooldown=.7;this.wallImpact=clamp(vn/10,0,1);interruptBoost(this);}}}
  this.speed=Math.hypot(this.vx,this.vz);this.slip=wrap(Math.atan2(this.vx,this.vz)-this.yaw);if(this.speed<3)this.slip=0;
  this.smoke=smooth(this.smoke,clamp((Math.abs(this.slip)-.055)*4.2,0,1)*clamp(this.speed/22,0,1),8,dt);
  if(cmd.drift&&Math.abs(this.slip)>.075&&this.speed>13&&!this.offroad){this.driftTime+=dt;this.driftScore+=Math.abs(this.slip)*this.speed*dt;}
  this.maxSlip=Math.max(this.maxSlip,Math.abs(this.slip));this.maxSpeed=Math.max(this.maxSpeed,this.speed);
  this.roll=smooth(this.roll,clamp(-this.ay*.012,-.13,.13),7,dt);this.pitch=smooth(this.pitch,clamp(this.ax*.009,-.09,.09),7,dt);
  this.wheelSpin=(this.wheelSpin+u/.355*dt)%TAU;const gSpeeds=[0,15,27,39,52,65,82],gIndex=gSpeeds.findIndex((x,i)=>i>0&&this.speed<x);this.gear=gIndex<0?6:clamp(gIndex,1,6);const lo=gSpeeds[this.gear-1],hi=gSpeeds[this.gear];this.rpm=smooth(this.rpm,clamp(3300+5200*(this.speed-lo)/(hi-lo),1000,8500),12,dt);
  const lap=Math.max(0,Math.floor(this.progress/this.track.length));if(lap>this.lap){this.lap=lap;this.lapTime=0;}
 }
}
export class Driver {
 constructor(track){this.track=track;this.reset();}
 reset(){this.clock=0;this.command={steer:0,throttle:1,brake:0,drift:false,yawRate:0,boost:false,mini:false,allowBoost:true,targetSpeed:0};}
 update(car,dt=DT,options={}){this.clock+=dt;if(this.clock<1/30)return this.command;this.clock-=1/30;
  const p=this.track.at(car.s),speed=car.speed,look=clamp(9+speed*0.43,10,45),ahead=this.track.at(car.s+look),pre=this.track.at(car.s+Math.max(6,speed*.38));
  const intensity=options.intensity??.86,canDrift=options.drift!==false,curve=pre.curve;
  const drift=canDrift&&speed>15&&Math.abs(curve)>.009&&Math.abs(p.curve)>.0045&&Math.abs(car.slip)<.65&&Math.abs((car.x-p.x)*p.rx+(car.z-p.z)*p.rz)<5.0;
  const targetOffset=clamp(-curve*125,-2.1,2.1);const tx=ahead.x+ahead.rx*targetOffset,tz=ahead.z+ahead.rz*targetOffset;
  const desired=Math.atan2(tx-car.x,tz-car.z),velYaw=speed>4?Math.atan2(car.vx,car.vz):car.yaw,velError=wrap(desired-velYaw);
  const targetSlip=drift?-Math.sign(curve)*(.13+.095*intensity):0;
  const desiredYaw=desired-targetSlip,headingError=wrap(desiredYaw-car.yaw);
  const rate=clamp(p.curve*speed+headingError*(drift?2.0:2.4),-1.65,1.65);
  const steer=clamp(Math.atan2(2.56*2*Math.sin(velError),look)+p.curve*2.56+velError*.5+(drift?(car.slip-targetSlip)*.42: -car.slip*.35)+headingError*.28-car.yawRate*.045,-.55,.55);
  // Estimate safe exit distance and a braking envelope independent of the old forward speed cap.
  let straight=0,limit=91;
  for(let ds=0;ds<=Math.max(190,speed*3.0);ds+=7){const q=this.track.at(car.s+ds),turn=Math.abs(q.curve),safe=Math.sqrt(12/Math.max(.0004,turn))*.96;limit=Math.min(limit,Math.sqrt(safe*safe+2*7.5*ds));if(ds===straight&&turn<.0065)straight+=7;}
  const offset=(car.x-p.x)*p.rx+(car.z-p.z)*p.rz,room=straight>=Math.max(35,speed*.8)&&limit>=speed-1&&Math.abs(p.curve)<.0069,shortRoom=straight>=Math.max(12,speed*.34)&&limit>=speed-3&&Math.abs(p.curve)<.0074;
  const press=planBoost(car,{enabled:options.boost!==false,canDrift,drift,room,shortRoom,straight,headingError:Math.abs(headingError),offset},options.technique??'auto');
  const baseTarget=Math.min(p.speed,this.track.at(car.s+6).speed)*(drift?0.87:.94)*(.88+.14*intensity);
  const extra=!drift&&options.boost!==false?(car.nitroRemaining>0||press.boost?(car.comboSequence==='CWW'?19:car.comboSequence==='WCW'?14:16):car.miniRemaining>0||press.mini?7:0):0;
  const target=Math.min(baseTarget+extra*clamp((.42-Math.abs(car.slip))/.19,0,1)*clamp((5.7-Math.abs(offset))/2.8,0,1),limit);
  const error=target-speed,throttle=clamp(.30+error*.13,0,1),brake=clamp(-error*.09,0,.94);
  this.command={steer,throttle,brake,drift,yawRate:rate,boost:press.boost&&!this.command.boost,mini:press.mini&&!this.command.mini,allowBoost:options.boost!==false,targetSpeed:target};
  return this.command;
 }
}
