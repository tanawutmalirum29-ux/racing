import {boostInitial,updateBoost,interruptBoost,planBoost} from './boost.mjs';
// NITRO FURY / Phase 01. SI units, Y up, forward +Z, right +X.
import {clamp, lerp, wrap, TAU} from './neon-rush.mjs';
export {ROAD_WIDTH, SECTORS, sectorAt, roadHeight, clamp, lerp, wrap, TAU} from './neon-rush.mjs';
export {Track} from './road-network.mjs';
export const DT=1/120;
export const smooth=(a,b,k,dt)=>lerp(a,b,1-Math.exp(-k*dt));
export function seeded(seed){let s=seed>>>0;return ()=>{s=(s+0x6d2b79f5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export const CAR={mass:1320,inertia:2300,lf:1.18,lr:1.38,maxForce:24500,brakeForce:24500,maxSteer:.55,drag:.45,rolling:160,grip:1.86,cf:105000,cr:110000};
export const airPulseReady=car=>car.airborne && !car.airUsed && Math.abs(car.vy)<3;
export class Vehicle {
 constructor(track){this.track=track;this.reset();}
 reset() {
  const p=this.track.at(5);
  Object.assign(this,{
   x:p.x,z:p.z,y:p.height,yaw:p.yaw,vx:0,vz:0,vy:0,yawRate:0,
   steer:0,throttle:0,brake:0,drift:0,slip:0,speed:0,roll:0,pitch:0,ax:0,ay:0,rpm:1000,gear:1,wheelSpin:0,
   s:p.s,roadS:p.s,roadId:'main',index:Math.floor(p.s/this.track.step),nextGate:0,progress:0,lap:0,lapTime:0,time:0,
   airborne:false,airUsed:false,airRemaining:0,landingRemaining:0,jumps:0,cleanLandings:0,airBoosts:0,
   padMask:0,padHits:0,padRemaining:0,driftTime:0,maxSlip:0,maxSpeed:0,wallHits:0,wallCooldown:0,
   wallImpact:0,offroad:false,smoke:0,driftScore:0,...boostInitial()
  });
 }
 hitWall(nx,nz,penetration,wallSamples=null) {
  this.x-=nx*penetration;
  this.z-=nz*penetration;
  const vn=this.vx*nx+this.vz*nz;
  if(wallSamples)wallSamples.push({nx,nz,normalSpeed:Math.max(0,vn),tangentSpeed:Math.abs(this.vx*nz-this.vz*nx)});
  if(vn<=0) return;
  // Gentle tangential rubbing is cheap. A real impact still costs momentum,
  // so deliberately hitting a barrier cannot be faster than a clean line.
  const retain=vn>1.8 ? clamp(.84-vn*.036,.40,.82) : Math.exp(-.004*vn);
  this.vx=(this.vx-nx*vn*1.06)*retain;
  this.vz=(this.vz-nz*vn*1.06)*retain;
  if(vn>1.8) this.yawRate*=.70;
  if(vn>1.8 && this.wallCooldown===0){
   this.wallHits++;
   this.wallCooldown=.7;
   this.wallImpact=clamp(vn/16,0,.8);
   this.padRemaining=this.landingRemaining=this.airRemaining=0;
   interruptBoost(this);
  }
 }
 collide(q,wallSamples=null) {
  const side=Math.sign(q.offset), wall=q.width/2-.92;
  const edgeContact=Math.abs(q.offset)>wall;
  if(edgeContact) this.hitWall(q.rx*side,q.rz*side,Math.abs(q.offset)-wall,wallSamples);
  const ISLAND=this.track.island;
  if(!ISLAND || q.roadId!=='main' || q.s<=ISLAND.start || q.s>=ISLAND.end) return edgeContact;
  const inner=this.track.islandWidth(q.s)+.92, penetration=inner-Math.abs(q.offset);
  if(penetration<=0) return edgeContact;
  // The sloped nose redirects a car into the adjacent lane and costs entry speed.
  const slope=q.s<ISLAND.start+ISLAND.taper ? ISLAND.halfWidth/ISLAND.taper :
              q.s>ISLAND.end-ISLAND.taper ? -ISLAND.halfWidth/ISLAND.taper : 0;
  const sign=side||1, scale=Math.hypot(1,slope);
  this.hitWall((slope*Math.sin(q.yaw)-sign*q.rx)/scale,(slope*Math.cos(q.yaw)-sign*q.rz)/scale,penetration/scale,wallSamples);
  return true;
 }
 updateRoadFeatures(previous,q,dt,cmd) {
  const JUMP=this.track.jump;
  const forward=this.vx*Math.sin(q.yaw)+this.vz*Math.cos(q.yaw);
  const onMain=q.roadId==='main', ground=q.height+(onMain ? this.track.rampProfile(q.s,q.offset) : 0);
  if(this.airborne) {
   this.y+=this.vy*dt-.5*9.81*dt*dt;
   this.vy-=9.81*dt;
   if(this.y>ground) return;
   this.airborne=false;
   this.airRemaining=0;
   const aligned=Math.abs(wrap(this.yaw-q.yaw))<.18 && Math.abs(this.slip)<.16 &&
                 Math.abs(q.offset)<q.width/2-1.3 && this.wallCooldown<=0 && forward>15;
   if(aligned){
    this.cleanLandings++;
    if(cmd.allowBoost!==false) this.landingRemaining=.65;
   } else { this.vx*=.87; this.vz*=.87; }
  } else if(onMain && previous.roadId==='main' && q.s>previous.s && forward>0) {
   const crossingOffset=at=>lerp(previous.offset,q.offset,(at-previous.s)/(q.s-previous.s));
   for(const pad of this.track.pads){
    if(previous.s>=pad.start+pad.length || q.s<pad.start || (this.padMask & (1<<pad.id))) continue;
    const lo=pad.offset-pad.width/2,hi=pad.offset+pad.width/2;
    const start=crossingOffset(Math.max(previous.s,pad.start)),end=crossingOffset(Math.min(q.s,pad.start+pad.length));
    if(Math.max(start,end)<lo || Math.min(start,end)>hi) continue;
    if(previous.s>=pad.start && previous.offset>=lo && previous.offset<=hi) continue;
    this.padMask|=1<<pad.id;
    this.padHits++;
    this.padRemaining=.88;
   }
   if(JUMP && previous.s<=JUMP.end && q.s>JUMP.end){
    const height=this.track.rampProfile(JUMP.end,crossingOffset(JUMP.end));
    if(height>.08){
     this.y=q.height+height;
     this.vy=forward*(q.grade+2*height/(JUMP.end-JUMP.start));
     this.airborne=true;
     this.airUsed=false;
     this.jumps++;
     return;
    }
   }
  }
  this.y=ground;
  this.vy=0;
 }
 step(cmd,dt=DT,wallSamples=null){const c=CAR;this.time+=dt;this.lapTime+=dt;this.wallCooldown=Math.max(0,this.wallCooldown-dt);this.wallImpact*=Math.exp(-8*dt);
  const sx=Math.sin(this.yaw),cz=Math.cos(this.yaw),fx=sx,fz=cz,rx=cz,rz=-sx;
  const u=this.vx*fx+this.vz*fz,v=this.vx*rx+this.vz*rz;
  this.speed=Math.hypot(this.vx,this.vz);this.slip=Math.atan2(v,Math.max(2,u));
  this.steer=smooth(this.steer,clamp(cmd.steer,-c.maxSteer,c.maxSteer),9,dt);
  this.throttle=smooth(this.throttle,clamp(cmd.throttle,0,1),7,dt);this.brake=smooth(this.brake,clamp(cmd.brake,0,1),11,dt);
  this.drift=smooth(this.drift,cmd.drift?1:0,cmd.drift?5:3.5,dt);
  const near=this.track.road(this.roadId).nearest(this.x,this.z,this.index,false,7);
  this.offroad=!this.airborne && Math.abs(near.offset)>near.width/2-1.2;
  for(const timer of ['padRemaining','airRemaining','landingRemaining']) this[timer]=Math.max(0,this[timer]-dt);
  if(cmd.allowBoost===false) this.airRemaining=this.landingRemaining=0;
  if(airPulseReady(this) && cmd.mini && !this.lastMiniInput && cmd.allowBoost!==false){
   this.airUsed=true; this.airRemaining=.38; this.airBoosts++;
  }
  const alphaF=Math.atan2(v+c.lf*this.yawRate,Math.max(5,u))-this.steer;
  const alphaR=Math.atan2(v-c.lr*this.yawRate,Math.max(5,u));
  const g=9.81,down=2.1*this.speed*this.speed,transfer=clamp(this.ax*c.mass*.48/(c.lf+c.lr),-2000,2000);
  const frontLoad=c.mass*g*c.lr/(c.lf+c.lr)+down*.48-transfer,rearLoad=c.mass*g*c.lf/(c.lf+c.lr)+down*.52+transfer;
  const surface=near.grip*(this.offroad?.63:1);
  const frontLimit=c.grip*surface*frontLoad,rearLimit=c.grip*surface*rearLoad*(1-.29*this.drift);
  const fFront=-frontLimit*Math.tanh(c.cf*alphaF/frontLimit);
  let drive=this.throttle*c.maxForce*Math.max(.16,1-(Math.max(0,u)/90)**2)*(1+clamp(cmd.launchPower??0,0,.20));
  updateBoost(this,cmd,dt,{speed:this.speed,slip:this.slip,safe:!this.airborne&&!this.offroad&&this.wallCooldown<=0,headingError:Math.abs(wrap(near.yaw-this.yaw))});
  // Arcade boost thrust is applied separately from the rear-tire friction budget.
  let boostDrive=0;if(this.boosting){boostDrive=this.boostForce*clamp(1-this.brake*2,0,1)*clamp(((cmd.targetSpeed??90)-this.speed+1.0)/3.2,0,1)*(cmd.drift?.15:1);}
  const trackThrust=(this.padRemaining>0 ? 13200 : 0)+(this.landingRemaining>0 ? 7000 : 0);
  boostDrive+=trackThrust*clamp((86-this.speed)/15,0,1)*(1-this.brake);
  const brake=this.brake*c.brakeForce*Math.min(1,Math.abs(u)/2);
  const fLong=drive+boostDrive-brake*Math.sign(u||1)-c.drag*u*Math.abs(u)-c.rolling*Math.tanh(u);
  const rearLateralLimit=rearLimit*Math.sqrt(Math.max(.15,1-(clamp(drive/rearLimit,0,.94))**2));
  const fRear=-rearLateralLimit*Math.tanh(c.cr*alphaR/rearLateralLimit);
  let ax=(fLong-fFront*Math.sin(this.steer))/c.mass,ay=(fRear+fFront*Math.cos(this.steer))/c.mass;
  // Gravity along the road surface, projected into the car frame (horizontal velocity model).
  const JUMP=this.track.jump;
  const kickerGrade=JUMP && !this.airborne && this.roadId==='main' && near.s>JUMP.start && near.s<=JUMP.end
   ? 2*this.track.rampProfile(near.s,near.offset)/(near.s-JUMP.start) : 0;
  const slope=Math.atan(near.grade+kickerGrade),fall=g*Math.sin(slope),relative=wrap(near.yaw-this.yaw);ax-=fall*Math.cos(relative);ay-=fall*Math.sin(relative);
  let yawAcc=(c.lf*fFront*Math.cos(this.steer)-c.lr*fRear)/c.inertia;
  // Arcade stability torque, limited; never changes position or heading directly.
  const intended=clamp(cmd.yawRate??0,-1.7,1.7);
  yawAcc+=clamp((intended-this.yawRate)*(this.drift>0.3?15:12),-11,11);
  if(this.speed<5){yawAcc+=clamp((u*Math.tan(this.steer)/(c.lf+c.lr)-this.yawRate)*8,-9,9);}
  if(this.airborne){
   ax=((this.airRemaining>0 ? 6000 : 0)-c.drag*u*Math.abs(u))/c.mass;
   ay=0;
   yawAcc=clamp(intended*.7-this.yawRate*2,-1.8,1.8);
  }
  if(this.offroad){ax-=u*.65;ay-=v*.5;}
  this.ax=smooth(this.ax,ax,10,dt);this.ay=smooth(this.ay,ay,10,dt);
  this.vx+=(fx*ax+rx*ay)*dt;this.vz+=(fz*ax+rz*ay)*dt;this.yawRate=clamp((this.yawRate+yawAcc*dt)*Math.exp(-.35*dt),-2.1,2.1);
  const oldX=this.x,oldZ=this.z;
  this.yaw=wrap(this.yaw+this.yawRate*dt);this.x+=this.vx*dt;this.z+=this.vz*dt;
  const oldLap=this.lap,q=this.track.locate(this,this.x,this.z);
  this.roadId=q.roadId; this.roadS=q.s; this.index=q.index;
  this.s=this.track.station(this.track.road(this.roadId),q.s);
  const wallContact=this.collide(q,wallSamples);
  this.updateRoadFeatures(near,q,dt,cmd);
  this.track.updateProgress(this,oldX,oldZ,Math.max(this.speed,Math.hypot(this.vx,this.vz))*dt+.15);
  if(this.lap>oldLap) this.padMask=0;
  this.speed=Math.hypot(this.vx,this.vz);this.slip=wrap(Math.atan2(this.vx,this.vz)-this.yaw);if(this.speed<3)this.slip=0;
  this.smoke=smooth(this.smoke,Number(!this.airborne)*clamp((Math.abs(this.slip)-.055)*4.2,0,1)*clamp(this.speed/22,0,1),8,dt);
  if(!this.airborne&&cmd.drift&&Math.abs(this.slip)>.075&&this.speed>13&&!this.offroad){this.driftTime+=dt;this.driftScore+=Math.abs(this.slip)*this.speed*dt;}
  this.maxSlip=Math.max(this.maxSlip,Math.abs(this.slip));this.maxSpeed=Math.max(this.maxSpeed,this.speed);
  this.roll=smooth(this.roll,clamp(-this.ay*.012,-.13,.13),7,dt);this.pitch=smooth(this.pitch,clamp(this.ax*.009,-.09,.09),7,dt);
  this.wheelSpin=(this.wheelSpin+u/.355*dt)%TAU;const gSpeeds=[0,15,27,39,52,65,82],gIndex=gSpeeds.findIndex((x,i)=>i>0&&this.speed<x);this.gear=gIndex<0?6:clamp(gIndex,1,6);const lo=gSpeeds[this.gear-1],hi=gSpeeds[this.gear];this.rpm=smooth(this.rpm,clamp(3300+5200*(this.speed-lo)/(hi-lo),1000,8500),12,dt);
  return wallContact;
 }
}
export class Driver {
 constructor(track){this.track=track;this.reset();}
 reset(){this.clock=0;this.fork='';this.takeCut=false;this.command={steer:0,throttle:1,brake:0,drift:false,yawRate:0,boost:false,mini:false,allowBoost:true,targetSpeed:0,exitDistance:0};}
 chooseCut(car,road,options) {
  const skill=options.intensity??.86;
  const offset=Math.abs(this.track.nearest(car.x,car.z,car.index).offset);
  const alignment=Math.abs(wrap(car.yaw-this.track.at(car.s).yaw));
  const style=options.style??'legacy';
  const risk=((1-skill)**2 * (22/road.width+7) + (offset*.09+alignment*.8) + car.wallImpact)*(style==='technical'?1.24:style==='aggressive'?.84:1);
  const nitroOnMain=options.boost!==false && (car.nitroStock>0 || car.nitroRemaining>.5) ? .22 : 0;
  const exitPreference=style==='strategist'&&car.nitroStock>0?.36:style==='drifter'?.18:0;
  return road.cutTime+risk+nitroOnMain+exitPreference+(options.traffic?.cutPenalty??0) < road.mainTime;
 }
 routeFor(car,options) {
  const current=this.track.road(car.roadId);
  const fork=this.track.branches.find(r=>car.s>=r.entry-95 && car.s<=r.exit+3);
  if((fork?.id??'')!==this.fork){
   this.fork=fork?.id??'';
   this.takeCut=!!fork && (current===fork || (car.s<fork.entry && this.chooseCut(car,fork,options)));
  }
  if(!fork) return distance=>this.track.sample(current,car.roadS+distance);
  // Traffic can close an approach before commitment. Once in the branch, finish
  // its physical path and yield at the merge; never jump back to the main road.
  if(options.style&&this.takeCut&&current!==fork&&car.s<fork.entry-18&&options.traffic?.cutPenalty>.5&&!this.chooseCut(car,fork,options))this.takeCut=false;
  // Plan across both ends before the tyres reach the fork. Commitment lasts to the merge.
  if(car.s>fork.entry && car.s<fork.exit && !current.links[car.index]){
   this.takeCut=current===fork;
  }
  if(!this.takeCut) return distance=>this.track.at(car.s+distance);
  let local=car.roadS;
  if(current!==fork){
   if(car.s<fork.entry) local=car.s-fork.entry;
   else if(car.s>fork.exit) local=fork.length+car.s-fork.exit;
   else local=fork.nearest(car.x,car.z,Math.round((car.s-fork.entry)/(fork.exit-fork.entry)*(fork.count-1))).s;
  }
  return distance=>this.track.sample(fork,local+distance);
 }
 lineOffset(car,ahead,later,look,intensity,style='legacy') {
  const room=Math.min(2.5,ahead.width/2-2);
  // Set up outside a tightening turn, clip the apex, then unwind the steering.
  let offset=clamp(ahead.curve*32-(later.curve-ahead.curve)*35,-room,room);
  if(style==='technical')offset*=.65;
  if(style==='aggressive'&&Math.abs(ahead.curve)>.004)offset=clamp(offset+Math.sign(ahead.curve)*.65,-room,room);
  if(ahead.width<8) return offset*.22;
  const station=car.s+look,ISLAND=this.track.island,JUMP=this.track.jump;
  for(const pad of this.track.pads){
   const lead=pad.start-station;
   if(lead< -pad.length-6 || lead>45) continue;
   offset=lerp(offset,pad.offset,clamp(1-lead/45,0,1)*clamp((lead+pad.length+6)/8,0,1));
  }
  if(ISLAND && station>ISLAND.start-45 && station<ISLAND.end+16){
   // Either lane remains open. The right lane includes the precision pad.
   const lane=intensity>=.65 ? 4.2 : -3.9;
   offset=lerp(offset,lane,clamp((station-ISLAND.start+45)/30,0,1)*clamp((ISLAND.end+16-station)/16,0,1));
  }
  if(JUMP && station>JUMP.start-25 && station<JUMP.end+65){
   offset=intensity>=.8 ? JUMP.offset : -2.5;
  }
  return offset;
 }
 update(car,dt=DT,options={}){
  // Solo tooling keeps its established drift strategy on Neon; the roster
  // always supplies an explicit style. Historical comparisons run old source.
  if(options.style===undefined&&this.track.trackId!=='neon-rush')options={...options,style:'balanced'};
  this.clock+=dt;if(this.clock<1/30)return this.command;this.clock-=1/30;
  const sample=this.routeFor(car,options),p=sample(0),speed=car.speed,look=p.width<10?clamp(5+speed*.39,8,23):clamp(7+speed*.47,9,40);
  const ahead=sample(look),pre=sample(Math.max(4,speed*.27)),later=sample(look+16);
  const intensity=options.intensity??.86,canDrift=options.drift!==false,curve=pre.curve,style=options.style??'legacy';
  const offset=(car.x-p.x)*p.rx+(car.z-p.z)*p.rz;
  const threshold=style==='drifter'?.0065:style==='technical'?.014:style==='strategist'?.0082:.008;
  const driftRoom=(style==='legacy'||(p.width>=10&&options.traffic?.sideClear!==false))&&options.traffic?.driftAllowed!==false;
  const drift=canDrift&&driftRoom&&!car.airborne&&speed>14&&Math.abs(curve)>threshold&&Math.abs(p.curve)>.0035&&Math.abs(car.slip)<.65&&Math.abs(offset)<p.width/2-1.6;
  const baseOffset=this.lineOffset(car,ahead,later,look,intensity,style);
  const targetOffset=options.traffic?.offset==null?baseOffset:clamp(options.traffic.offset,-ahead.width/2+1.7,ahead.width/2-1.7);
  const tx=ahead.x+ahead.rx*targetOffset,tz=ahead.z+ahead.rz*targetOffset;
  const desired=Math.atan2(tx-car.x,tz-car.z),velYaw=speed>4?Math.atan2(car.vx,car.vz):car.yaw,velError=wrap(desired-velYaw);
  const turnRate=2*speed*Math.sin(velError)/look;
  const targetSlip=drift ? -Math.sign(curve)*(style==='technical'?.12:style==='drifter'?.15+.07*intensity:.12+.075*intensity) : 0;
  const headingError=wrap(desired-targetSlip-car.yaw);
  const rate=clamp(speed<8 ? headingError*2.5 : turnRate+(car.slip-targetSlip)*3.2,-1.65,1.65);
  // Steer relative to the velocity at the front axle. Countersteer grows
  // naturally with measured sideslip instead of winding on lock during a slide.
  const axleSlip=Math.atan2(speed*Math.sin(car.slip)+CAR.lf*car.yawRate,Math.max(4,speed*Math.cos(car.slip)));
  const steer=clamp(speed<8 ? headingError*.85 : axleSlip+clamp(turnRate*speed*.0088,-.24,.24)+(rate-car.yawRate)*.09,-.55,.55);
  // Estimate safe exit distance and a braking envelope independent of the old forward speed cap.
  let straight=0,limit=91;
  for(let ds=0;ds<=Math.max(190,speed*3.0);ds+=7){const q=sample(ds),turn=Math.abs(q.curve),safe=Math.sqrt((q.width<10?16.8:19.2)*q.grip/Math.max(.0004,turn))*.96;limit=Math.min(limit,Math.sqrt(safe*safe+2*10.8*ds));if(ds===straight&&turn<.0065)straight+=7;}
  const room=straight>=Math.max(35,speed*.8)&&limit>=speed-1&&Math.abs(p.curve)<.0069,shortRoom=straight>=Math.max(12,speed*.34)&&limit>=speed-3&&Math.abs(p.curve)<.0074;
  const press=planBoost(car,{enabled:options.boost!==false,canDrift,drift,room,shortRoom,straight,headingError:Math.abs(headingError),offset},options.technique??'auto');
  if(style==='strategist'&&straight<Math.max(car.nitroStock>=2?65:105,speed*1.4))press.boost=false;
  if(options.traffic?.mergeRisk>.45)press.boost=false;
  const finalStraight=car.lap+1===(options.laps??1) && car.s>this.track.length-110 && shortRoom;
  if(finalStraight && options.boost!==false && options.technique!=='ww' && !drift && !car.offroad &&
     car.wallCooldown<=0 && car.nitroStock>0 && car.nitroRemaining<=0 && Math.abs(headingError)<.35) press.boost=true;
  // Narrow-road styles deliberately choose grip instead of drift. Use the same
  // existing grip-only corner margin for that choice; canDrift is permission,
  // not evidence that the car is currently generating drift rotation.
  const cornerPace=drift ? .90 : (!canDrift||style!=='legacy') && ahead.width<8 ? .88 : .98;
  // Spend corner-entry speed to recover an off-line narrow-road approach.
  // This acts before the edge constraint and costs real time for a bad line.
  const trackingPace=p.width<10?clamp(1-.32*(Math.abs(offset)/Math.max(1,p.width/2-1.2))**2,.58,1):1;
  const baseTarget=Math.min(p.speed,sample(6).speed)*cornerPace*(.95+.08*intensity)*trackingPace;
  const extra=!drift&&options.boost!==false?(car.nitroRemaining>0||press.boost?(car.comboSequence==='CWW'?19:car.comboSequence==='WCW'?14:16):car.miniRemaining>0||press.mini?7:0):0;
  const target=Math.min(baseTarget+extra*clamp((.42-Math.abs(car.slip))/.19,0,1)*clamp((5.7-Math.abs(offset))/2.8,0,1),limit,options.traffic?.maxSpeed??Infinity);
  const error=target-speed,throttle=clamp(.14+error*.22,0,1),brake=clamp(-error*.17,0,.94);
  this.command={steer,throttle,brake,drift,yawRate:rate,boost:press.boost&&!this.command.boost,mini:(press.mini || (options.boost!==false && car.airborne && !car.airUsed && Math.abs(car.vy)<2.5))&&!this.command.mini,allowBoost:options.boost!==false,targetSpeed:target,exitDistance:straight};
  return this.command;
 }
}
