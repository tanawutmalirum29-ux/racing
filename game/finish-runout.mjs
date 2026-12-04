import {Vehicle,Driver,DT,clamp} from './physics.mjs';
import {saveVehicle,saveDriver} from './snapshot.mjs';
import {finishParkingBay,finishParkingPoint} from './finish-parking.mjs';

export const FINISH_RUNOUT_VERSION='classified-parking-3';
export const FINISH_HOLD_SECONDS=8.2;
const CROSSING_COAST_SECONDS=.75;
const PARKING_LOOKAHEAD=1.65,LOOKAHEAD_TICKS=Math.ceil(PARKING_LOOKAHEAD/DT)+1;

// Classification keeps the exact crossing state. This view alone integrates
// a short physical coast, then a bounded service-lane manoeuvre, without entering racing
// traffic, contacts, telemetry, checkpoints, points or replay event detection.
// Use ONE returned view for the camera, renderer, HUD, map and continuous audio.
// Never use it as the input to Race.step(), RaceReplay.record() or episode APIs.
const cache=new WeakMap();
const CONTROL=Object.freeze({intensity:.7,style:'technical',drift:false,boost:false,technique:'auto'});

function coastCommand(state,leaders=[]){
 const elapsed=state.tick*DT;
 const planned=state.driver.command,time=state.finishTime+elapsed,car=state.car;
 // Real tyres still own the crossing coast. A faster finisher can catch the
 // car that crossed a fraction earlier, so predict that gap before braking;
 // classified vehicles no longer receive the race's contact solver.
 const following=leaders.filter(leader=>!bodiesOverlap(car,leaderPose(leader,time),0));
 const p=state.track.at(car.s);
 let clearanceOffset=0;
 for(const leader of following){
  const other=leaderPose(leader,time),dx=car.x-other.x,dz=car.z-other.z,lateral=dx*p.rx+dz*p.rz,ahead=-(dx*Math.sin(p.yaw)+dz*Math.cos(p.yaw));
  if(ahead>0&&ahead<20&&Math.abs(lateral)>.3&&Math.abs(lateral)<3.5)clearanceOffset+=Math.sign(lateral)*.9*clamp((20-ahead)/12,0,1);
 }
 state.options.traffic.offset=clamp(state.coastLane+clamp(clearanceOffset,-1.1,1.1),-p.width/2+1.8,p.width/2-1.8);
 const yielding=following.some(leader=>[.15,.3,.45,.6].some(ahead=>bodiesOverlap(
  {...car,x:car.x+car.vx*ahead,z:car.z+car.vz*ahead},leaderPose(leader,time+ahead),.3)));
 // A common gradual braking policy preserves momentum across the line. The
 // model still owns throttle smoothing, weight transfer, tyres and road contact.
 state.driver.command={...planned,throttle:0,brake:Math.max(.12+.58*clamp((elapsed-.3)/1.5,0,1),yielding?.88:0),
  drift:false,boost:false,mini:false,allowBoost:false,launchPower:0};
 return state.driver.command;
}

function makeRunout(entry,track,signature,place){
 const car=Object.assign(new Vehicle(track),saveVehicle(entry.car));
 const driver=new Driver(track);
 // Classified cars follow the main circuit, keeping their crossing lane. All
 // identities use this controller; no racing style or skill changes the coast.
 driver.routeFor=vehicle=>distance=>track.at(vehicle.s+distance);
 const lane=track.nearest(car.x,car.z,car.index).offset;
 const options={...CONTROL,traffic:{offset:lane}};
 driver.clock=1/30;
 driver.update(car,0,options);
 const state={track,sourceCar:entry.car,sourceDriver:entry.driver,signature,car,driver,options,tick:0,place,parking:null,parked:false,
  finishTime:entry.finishTime,history:[],parkingTime:0,parkingRate:1,renderTick:0,coastLane:lane,
  outputCar:Object.assign(new Vehicle(track),saveVehicle(car)),outputDriver:new Driver(track)};
 state.history.push({car:saveVehicle(car),driver:saveDriver(driver),parked:false});
 coastCommand(state);
 return state;
}

const ease=t=>{t=clamp(t,0,1);return t*t*t*(10+t*(-15+6*t));};
const angle=value=>Math.atan2(Math.sin(value),Math.cos(value));
function leaderPose(state,time){
 const index=Math.max(0,Math.round((time-state.finishTime)/DT)),p=state.history[Math.min(index,state.history.length-1)].car;
 const extra=Math.max(0,index-state.history.length+1)*DT;
 return {...p,x:p.x+p.vx*extra,z:p.z+p.vz*extra};
}
function bodiesOverlap(a,b,padding=.16){
 const dx=b.x-a.x,dz=b.z-a.z;
 for(const yaw of [a.yaw,b.yaw])for(const lateral of [false,true]){
  const x=lateral?Math.cos(yaw):Math.sin(yaw),z=lateral?-Math.sin(yaw):Math.cos(yaw);
  const extent=p=>2.6*Math.abs(x*Math.sin(p.yaw)+z*Math.cos(p.yaw))+1.3*Math.abs(x*Math.cos(p.yaw)-z*Math.sin(p.yaw));
  if(Math.abs(dx*x+dz*z)>=extent(a)+extent(b)+padding)return false;
 }
 return true;
}
function startParking(state){
 const {car,track}=state,bay=finishParkingBay(track,state.place),near=track.nearest(car.x,car.z,car.index);
 const distance=Math.max(1,bay.station-car.s),speed=Math.max(0,car.speed);
 // A cubic Hermite stop keeps the crossing velocity and reaches an exact,
 // unique bay at zero velocity. Low-speed arrivals can gently pull forward;
 // the monotone slope bound prevents reversing or overshooting the bay.
 const duration=Math.min(7,Math.max(2.2,2*distance/Math.max(10,speed)),speed>0?2.7*distance/speed:7);
 const origin=finishParkingPoint(track,car.s,near.offset),ahead=finishParkingPoint(track,car.s+.02,near.offset);
 state.parking={bay,start:saveVehicle(car),station:car.s,lane:near.offset,distance,duration,slope:speed*duration/distance,
  residual:{x:car.x-origin.x,z:car.z-origin.z},
  velocityResidual:{x:car.vx-(ahead.x-origin.x)/.02*speed,z:car.vz-(ahead.z-origin.z)/.02*speed}};
}

function parkingPose(state,elapsed){
 const p=state.parking,u=clamp(elapsed/p.duration,0,1),r=p.slope;
 const along=p.distance*((r-2)*u*u*u+(3-2*r)*u*u+r*u),station=p.station+along;
 // Fill the downstream bays first. Later arrivals stay in the access lane
 // longer, allowing an earlier finisher to pass before both occupy the same
 // parking lane; braking an already-ahead late car would invite a rear-end.
 const mergeStart=p.distance*Math.min(.66,state.place*.09),merge=ease((along-mergeStart)/Math.max(1,p.distance*.96-mergeStart)),offset=p.lane+(p.bay.offset-p.lane)*merge;
 const point=finishParkingPoint(state.track,station,offset),residual=1-ease(elapsed/.6),blend=clamp(elapsed/.6,0,1);
 // Carry the complete physical velocity into the service lane, including a
 // small sideways tyre slip. A C2 Hermite correction removes it gradually;
 // snapping directly to the road tangent caused a lateral jerk at.75s.
 const carry=elapsed*(1-6*blend*blend+8*blend**3-3*blend**4);
 point.x+=p.residual.x*residual+p.velocityResidual.x*carry;point.z+=p.residual.z*residual+p.velocityResidual.z*carry;
 return {...point,u,along};
}

function parkStep(state,leaders){
 if(!state.parking)startParking(state);
 const {car,driver,parking}=state,time=state.finishTime+(state.tick+1)*DT;
 const proposedPose=elapsed=>{
  const point=parkingPose(state,elapsed),nextTime=Math.min(parking.duration,elapsed+DT),previousTime=Math.max(0,elapsed-DT),next=parkingPose(state,nextTime),previous=parkingPose(state,previousTime),span=Math.max(DT,nextTime-previousTime);
  // A truncated first difference spans elapsed+DT, not DT. Dividing the
  // two-sample displacement by one tick falsely doubled speed on entry.
  const vx=(next.x-previous.x)/span,vz=(next.z-previous.z)/span,pathYaw=point.u>=1?parking.bay.yaw:Math.atan2(vx,vz);
  const yaw=angle(parking.start.yaw+angle(pathYaw-parking.start.yaw)*ease(elapsed/.35));
  // This exact oriented pose is used for both collision checks and rendering;
  // checking the future tangent while drawing a blended heading hid overlaps.
  return {...point,yaw,vx,vz};
 };
 // Earlier finishers have right of way into their downstream bays. Keep the
 // whole manoeuvre on its path when waiting; never slide a stationary car
 // sideways, teleport it behind another, or modify a racing vehicle.
 // Check the entire merge horizon: two paths can cross halfway through it
 // and be separated again at the final sample. Endpoint-only anticipation
 // caused repeated emergency freezes followed by full-speed restarts.
 const blocked=leaders.some(leader=>{
  for(let ahead=DT;ahead<=PARKING_LOOKAHEAD+1e-8;ahead+=.04){
   if(bodiesOverlap(proposedPose(state.parkingTime+ahead*state.parkingRate),leaderPose(leader,time+ahead),.7))return true;
  }
  return false;
 });
 state.parkingRate=clamp(state.parkingRate+(blocked?-.45:.28)*DT,0,1);
 let advance=state.parkingRate*DT;
 if(leaders.some(leader=>bodiesOverlap(proposedPose(state.parkingTime+advance),leaderPose(leader,time)))){advance=0;state.parkingRate=0;}
 state.parkingTime+=advance;
 const elapsed=state.parkingTime;
 const point=proposedPose(elapsed),speed=point.u>=1?0:Math.hypot(point.vx,point.vz)*advance/DT;
 const yaw=point.yaw,oldYaw=car.yaw,oldSpeed=car.speed;
 const moved=Math.hypot(point.x-car.x,point.z-car.z);
 Object.assign(car,{x:point.x,y:point.y,z:point.z,yaw:angle(yaw),vx:speed?Math.sin(yaw)*speed:0,vz:speed?Math.cos(yaw)*speed:0,
  vy:0,speed,roadId:'main',s:point.station,roadS:point.station,index:Math.round(point.station/state.track.step)%state.track.count,
  progress:parking.start.lap*state.track.length+point.station,time:parking.start.time+elapsed,
  yawRate:angle(yaw-oldYaw)/DT,steer:clamp(angle(yaw-state.track.at(point.station).yaw)*.6,-.36,.36),
  throttle:0,brake:1,boosting:false,nitroRemaining:0,airborne:false,drift:0,slip:0,
  ax:(speed-oldSpeed)/DT,ay:0,roll:0,pitch:point.u<1?.025*(1-ease(point.u)) :0,
  wheelSpin:(car.wheelSpin+moved/.355)%(2*Math.PI),gear:speed>39?4:speed>27?3:speed>15?2:1,rpm:900+Math.min(4200,speed*65)});
 driver.command={...driver.command,steer:car.steer,throttle:0,brake:1,boost:false,mini:false,drift:false,allowBoost:false,targetSpeed:speed};
 state.parked=point.u>=1;
}

function finishedEntry(entry,race,presentationTime,place,leaders){
 if(entry.status!=='finished'||!Number.isFinite(entry.finishTime))return entry;
 const target=Math.max(0,Math.round((presentationTime-entry.finishTime)/DT));
 // A restored state can replace fields without replacing its object. Checking
 // the immutable crossing source also invalidates that kind of stale cache.
 const signature=JSON.stringify([entry.finishTime,place,saveVehicle(entry.car),saveDriver(entry.driver)]);
 let state=cache.get(entry);
 if(!state||state.track!==race.track||state.sourceCar!==entry.car||state.sourceDriver!==entry.driver||
    state.signature!==signature||target<state.renderTick){
  state=makeRunout(entry,race.track,signature,place);cache.set(entry,state);
 }
 // Compute upstream trajectories far enough ahead to make right-of-way
 // decisions independent of how frequently the renderer asks for a frame.
 // Only immutable crossing states are extrapolated; no future race is read.
 const simulationTarget=target+LOOKAHEAD_TICKS*(race.entries.length-place);
 while(state.tick<simulationTarget&&!state.parked){
  if(state.tick*DT<CROSSING_COAST_SECONDS-DT/2){
   state.driver.update(state.car,DT,state.options);
   state.car.step(coastCommand(state,leaders),DT);
  }else parkStep(state,leaders);
  state.tick++;
  state.history.push({car:saveVehicle(state.car),driver:saveDriver(state.driver),parked:state.parked});
 }
 const frame=state.history[Math.min(target,state.history.length-1)];state.renderTick=target;
 Object.assign(state.outputCar,frame.car);Object.assign(state.outputDriver,frame.driver);
 return {...entry,car:state.outputCar,driver:state.outputDriver,finishRunout:true,finishRunoutElapsed:target*DT,
  finishParked:frame.parked,parkingBay:finishParkingBay(race.track,place)};
}

/**
 * Deterministic, render-rate-independent presentation facade for a Race.
 * Active entries keep identity. Finished entries expose a derived Vehicle and
 * Driver; finishTime/status/rank and the original objects remain untouched.
 * Seeking backwards resets the per-entry WeakMap cache. New/restored entries
 * naturally get new caches, and old races can be garbage collected.
 */
export function finishRunoutView(race,{postFinishSeconds=0}={}){
 if(!Number.isFinite(race.time))throw Error('Invalid finish runout race time');
 if(!Number.isFinite(postFinishSeconds)||postFinishSeconds<0||postFinishSeconds>FINISH_HOLD_SECONDS)throw Error('Invalid post-finish presentation time');
 if(!race.entries.some(entry=>entry.status==='finished'&&Number.isFinite(entry.finishTime)))return race;
 // The last arrival also needs time to cross visibly. Advance only the derived
 // coast after classification; the official clock, replay and points stay fixed.
 const presentationTime=race.time+(race.done?postFinishSeconds:0);
 const classified=race.rank().filter(entry=>entry.status==='finished'&&Number.isFinite(entry.finishTime));
 const leaders=[],classifiedViews=new Map();
 for(const [place,entry] of classified.entries()){
  classifiedViews.set(entry,finishedEntry(entry,race,presentationTime,place,leaders));leaders.push(cache.get(entry));
 }
 const entries=race.entries.map(entry=>classifiedViews.get(entry)??entry);
 const bySource=new Map(race.entries.map((entry,i)=>[entry,entries[i]]));
 const player=bySource.get(race.player)??entries[0];
 return {...race,entries,player,car:player.car,driver:player.driver,
  rank:()=>race.rank().map(entry=>bySource.get(entry)),presentationTime,finishRunoutVersion:FINISH_RUNOUT_VERSION};
}
