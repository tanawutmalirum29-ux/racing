import {Vehicle,Driver,DT,clamp} from './physics.mjs';
import {saveVehicle,saveDriver} from './snapshot.mjs';
import {finishParkingBay,finishParkingPoint} from './finish-parking.mjs';

export const FINISH_RUNOUT_VERSION='classified-parking-3';
export const FINISH_HOLD_SECONDS=15.5;
const CROSSING_COAST_SECONDS=.75;

// Classification keeps the exact crossing state. This view alone integrates
// a short physical coast, then a bounded service-lane manoeuvre, without entering racing
// traffic, contacts, telemetry, checkpoints, points or replay event detection.
// Use ONE returned view for the camera, renderer, HUD, map and continuous audio.
// Never use it as the input to Race.step(), RaceReplay.record() or episode APIs.
const cache=new WeakMap();
const CONTROL=Object.freeze({intensity:.7,style:'technical',drift:false,boost:false,technique:'auto'});

function coastCommand(state){
 const elapsed=state.tick*DT,planned=state.driver.command,p=state.track.at(state.car.s);
 state.options.traffic.offset=clamp(state.coastLane+(state.coastBias??0),-p.width/2+1.8,p.width/2-1.8);
 const clearLine=(state.coastBrake??0)===0?.8*(1-ease((elapsed-.25)/.25)):0;
 state.driver.command={...planned,throttle:clearLine,brake:Math.max(.12+.58*clamp((elapsed-.3)/1.5,0,1),state.coastBrake??0),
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
  finishTime:entry.finishTime,entryId:entry.id,history:[],parkingTime:0,renderTick:0,coastLane:lane,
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
 return extra&&(p.vx||p.vz)?{...p,x:p.x+p.vx*extra,z:p.z+p.vz*extra}:p;
}
function bodiesOverlap(a,b,padding=.16){
 const dx=b.x-a.x,dz=b.z-a.z;
 if(dx*dx+dz*dz>(5.82+padding)**2)return false;
 for(const yaw of [a.yaw,b.yaw])for(const lateral of [false,true]){
  const x=lateral?Math.cos(yaw):Math.sin(yaw),z=lateral?-Math.sin(yaw):Math.cos(yaw);
  const extent=p=>2.6*Math.abs(x*Math.sin(p.yaw)+z*Math.cos(p.yaw))+1.3*Math.abs(x*Math.cos(p.yaw)-z*Math.sin(p.yaw));
  if(Math.abs(dx*x+dz*z)>=extent(a)+extent(b)+padding)return false;
 }
 return true;
}
function clearParkingPlan(state,leaders,step=DT){
 const {car,parking}=state,until=Math.max(parking.duration,...leaders.map(leader=>leader.finishTime+(leader.history.length-1)*DT-state.finishTime-CROSSING_COAST_SECONDS));
 const samples=step===DT?[parkingKinematics(state,0)]:null;
 let previous={x:car.x,z:car.z,vx:car.vx,vz:car.vz},maximumAcceleration=0;
 for(let tick=1;tick<=Math.ceil(until/step);tick++){
  const elapsed=tick*step,pose=parkingKinematics(state,elapsed),time=state.finishTime+CROSSING_COAST_SECONDS+elapsed;
  if(leaders.some(leader=>bodiesOverlap(pose,leaderPose(leader,time),.2*ease(elapsed/.3)))){parking.rejection={kind:'body',elapsed};return false;}
  if(step===DT){
   samples.push(pose);
   const vx=(pose.x-previous.x)/DT,vz=(pose.z-previous.z)/DT,acceleration=Math.hypot(vx-previous.vx,vz-previous.vz)/DT;
   maximumAcceleration=Math.max(maximumAcceleration,acceleration);previous={x:pose.x,z:pose.z,vx,vz};
   if(acceleration>40||Math.hypot(vx,vz)>Math.max(28,car.speed*1.05)){parking.rejection={kind:'motion',elapsed,acceleration,speed:Math.hypot(vx,vz),initial:car.speed};return false;}
  }
 }
 parking.maximumAcceleration=maximumAcceleration;if(samples)parking.samples=samples;return true;
}
function bodyPenetration(a,b){
 const dx=b.x-a.x,dz=b.z-a.z;let depth=Infinity;
 for(const yaw of [a.yaw,b.yaw])for(const lateral of [false,true]){
  const x=lateral?Math.cos(yaw):Math.sin(yaw),z=lateral?-Math.sin(yaw):Math.cos(yaw);
  const extent=p=>2.6*Math.abs(x*Math.sin(p.yaw)+z*Math.cos(p.yaw))+1.3*Math.abs(x*Math.cos(p.yaw)-z*Math.sin(p.yaw));
  const overlap=extent(a)+extent(b)-Math.abs(dx*x+dz*z);if(overlap<=0)return 0;depth=Math.min(depth,overlap);
 }
 return depth;
}

function startParking(state,leaders){
 const {car,track}=state,near=track.nearest(car.x,car.z,car.index),speed=Math.max(0,car.speed),occupied=new Set(leaders.map(leader=>leader.parking?.bay.index));
 // Reserve the furthest remaining bay. A later forward pull-in then never
 // has to thread between already parked cars. This is only a geometric
 // reservation; competitive classification remains the original race result.
 const free=Array.from({length:8},(_,index)=>finishParkingBay(track,index)).filter(bay=>!occupied.has(bay.index)).sort((a,b)=>a.index-b.index).slice(0,1);
 const origin=finishParkingPoint(track,car.s,near.offset),ahead=finishParkingPoint(track,car.s+.02,near.offset);
 let fallback=null;
 const accept=candidate=>{
  state.parking=candidate;
  const early=parkingKinematics(state,2.4-CROSSING_COAST_SECONDS),crossingSpeed=state.history[0].car.speed;
  if(crossingSpeed>=20&&Math.hypot(early.vx,early.vz)>=crossingSpeed*.8)return false;
  // A cheap 30 Hz clearance pass rejects crossed lanes before the exact
  // 120 Hz body and motion check. Only the exact pass authorizes movement.
  if(!clearParkingPlan(state,leaders,4*DT)||!clearParkingPlan(state,leaders))return false;
  candidate.planned=true;return true;
 };
 for(const bay of free){
  const distance=Math.max(1,bay.station-car.s),duration=Math.min(14.5,Math.max(2.2,2*distance/Math.max(10,speed)),speed>0?3*distance/speed:14.5);
  const original={bay,start:saveVehicle(car),station:car.s,lane:near.offset,distance,duration,slope:speed*duration/distance,
   residual:{x:car.x-origin.x,z:car.z-origin.z},velocityResidual:{x:car.vx-(ahead.x-origin.x)/.02*speed,z:car.vz-(ahead.z-origin.z)/.02*speed},mergeStart:0,planned:false};
  fallback??=original;
  const maximum=Math.min(14.5,speed>0?3*distance/speed:14.5);
  for(const factor of [1.3,1.15,1,.84,.72])for(const mergeStart of [0,.35,.6]){
   const candidateDuration=Math.min(maximum,duration*factor);
   if(accept({...original,duration:candidateDuration,slope:speed*candidateDuration/distance,mergeStart}))return;
  }
  // Crowded arrivals first brake along their arrival lane, then make a slow
  // forward pull-in. The stop has zero velocity on both sides, and any wait
  // is at that stop; the body never slides sideways while stationary.
  for(const gap of [42,70,100,56,30])for(const factor of [1,.85,1.15]){
   const approachDistance=distance-gap;if(approachDistance<24)continue;
   const approachDuration=Math.max(1.2,2*approachDistance/Math.max(12,speed))*factor,pullDuration=Math.max(4.8,gap*1.5/20);
   for(const wait of [0,.6,1.2,2.4]){
    const total=approachDuration+wait+pullDuration;if(total>14.5)continue;
    if(accept({...original,duration:total,approach:{distance:approachDistance,duration:approachDuration,slope:speed*approachDuration/approachDistance,wait,pullDuration,gap}}))return;
   }
  }
 }
 // This is an explicit invalid-input state, never an unvalidated parking
 // trajectory. Legitimate production arrival fixtures must all acquire a
 // cleared path; coincident synthetic crossings cannot do so geometrically.
 state.parking={...fallback,blockedReason:'no-clear-parking-trajectory'};
}

function parkingPose(state,elapsed){
 const p=state.parking,u=clamp(elapsed/p.duration,0,1);
 let along,merge;
 if(p.approach){
  const a=p.approach,t=clamp(elapsed/a.duration,0,1),r=a.slope;
  along=a.distance*((r-2)*t*t*t+(3-2*r)*t*t+r*t);
  const pull=clamp((elapsed-a.duration-a.wait)/a.pullDuration,0,1);
  along+=a.gap*pull*pull*(3-2*pull);merge=ease(pull);
 }else{
  const r=p.slope;along=p.distance*((r-2)*u*u*u+(3-2*r)*u*u+r*u);
  const mergeStart=p.distance*p.mergeStart;
  merge=ease((along-mergeStart)/Math.max(1,p.distance*.96-mergeStart));
 }
 const station=p.station+along,offset=p.lane+(p.bay.offset-p.lane)*merge;
 const point=finishParkingPoint(state.track,station,offset),residual=1-ease(elapsed/.6),blend=clamp(elapsed/.6,0,1);
 // Carry the complete physical velocity into the service lane, including a
 // small sideways tyre slip. A C2 Hermite correction removes it gradually;
 // snapping directly to the road tangent caused a lateral jerk at.75s.
 const carry=elapsed*(1-6*blend*blend+8*blend**3-3*blend**4);
 point.x+=p.residual.x*residual+p.velocityResidual.x*carry;point.z+=p.residual.z*residual+p.velocityResidual.z*carry;
 return {...point,u,along};
}

function parkingKinematics(state,elapsed){
 const parking=state.parking;
  const point=parkingPose(state,elapsed),nextTime=Math.min(parking.duration,elapsed+DT),previousTime=Math.max(0,elapsed-DT),next=parkingPose(state,nextTime),previous=parkingPose(state,previousTime),span=Math.max(DT,nextTime-previousTime);
  // A truncated first difference spans elapsed+DT, not DT. Dividing the
  // two-sample displacement by one tick falsely doubled speed on entry.
  const vx=(next.x-previous.x)/span,vz=(next.z-previous.z)/span,pathYaw=point.u>=1||Math.hypot(vx,vz)<1e-5?parking.bay.yaw:Math.atan2(vx,vz);
  const yaw=angle(parking.start.yaw+angle(pathYaw-parking.start.yaw)*ease(elapsed/.35));
  // This exact oriented pose is used for both collision checks and rendering;
  // checking the future tangent while drawing a blended heading hid overlaps.
  return {...point,yaw,vx,vz};
}

function parkStep(state,leaders){
 if(!state.parking)startParking(state,leaders);
 const {car,driver,parking}=state;
 if(!parking.planned){
  // Explicitly blocked inputs never execute an unvalidated parking path.
  // Keep the tyre model and brake in the arrival lane; the facade reports
  // finishParkingBlocked and never claims that this car reached a clear bay.
  state.options.traffic.offset=state.coastLane+(state.coastBias??0);
  driver.update(car,DT,state.options);
  driver.command={...coastCommand(state),throttle:0,brake:1};car.step(driver.command,DT);
  return;
 }
 const proposedPose=elapsed=>parkingKinematics(state,elapsed),advance=DT;
 state.parkingTime+=advance;
 const elapsed=state.parkingTime;
 const point=parking.samples?.[Math.round(elapsed/DT)]??proposedPose(elapsed),speed=point.u>=1?0:Math.hypot(point.vx,point.vz)*advance/DT;
 const yaw=point.yaw,oldYaw=car.yaw,oldSpeed=car.speed;
 const moved=Math.hypot(point.x-car.x,point.z-car.z);
 Object.assign(car,{x:point.x,y:point.y,z:point.z,yaw:angle(yaw),vx:speed?point.vx*advance/DT:0,vz:speed?point.vz*advance/DT:0,
  vy:0,speed,roadId:'main',s:point.station,roadS:point.station,index:Math.round(point.station/state.track.step)%state.track.count,
  progress:parking.start.lap*state.track.length+point.station,time:parking.start.time+elapsed,
  yawRate:angle(yaw-oldYaw)/DT,steer:clamp(angle(yaw-state.track.at(point.station).yaw)*.6,-.36,.36),
  throttle:0,brake:1,boosting:false,nitroRemaining:0,airborne:false,drift:0,slip:0,
  ax:(speed-oldSpeed)/DT,ay:0,roll:0,pitch:point.u<1?.025*(1-ease(point.u)) :0,
  wheelSpin:(car.wheelSpin+moved/.355)%(2*Math.PI),gear:speed>39?4:speed>27?3:speed>15?2:1,rpm:900+Math.min(4200,speed*65)});
 driver.command={...driver.command,steer:car.steer,throttle:0,brake:1,boost:false,mini:false,drift:false,allowBoost:false,targetSpeed:speed};
 state.parked=point.u>=1;
}

function prepareRunout(state,leaders){
 const first=state.history[0],initial=first.car,near=state.track.at(initial.s);
 const nearest=leaders.map(leader=>leaderPose(leader,state.finishTime)).sort((a,b)=>Math.hypot(a.x-initial.x,a.z-initial.z)-Math.hypot(b.x-initial.x,b.z-initial.z))[0];
 const side=nearest?Math.sign((initial.x-nearest.x)*near.rx+(initial.z-nearest.z)*near.rz)||1:1;
 const inherited=leaders.map(leader=>({leader,depth:bodyPenetration(initial,leaderPose(leader,state.finishTime))})).filter(x=>x.depth>0);
 const coincident=inherited.some(x=>Math.hypot(initial.x-leaderPose(x.leader,state.finishTime).x,initial.z-leaderPose(x.leader,state.finishTime).z)<.5);
 // Each choice is a real tyre/driver integration from the immutable crossing,
 // not an edited pose. Validate the entire coast before planning the pull-in.
 // Trials happen before the first presentation frame, so no shown motion is
 // replaced later and the result is independent of rendering cadence.
 const policies=[{bias:0,brake:0},{bias:0,brake:.5},{bias:0,brake:.85},{bias:0,brake:1},
  {bias:side*1.8,brake:1},{bias:side*3.2,brake:1},{bias:-side*1.8,brake:1},{bias:side*1.8,brake:.4},{bias:-side*3.2,brake:1}];
 let selected=null;
 for(const policy of policies){
  Object.assign(state.car,first.car);Object.assign(state.driver,first.driver);state.history=[first];state.tick=0;state.parking=null;state.parked=false;
  state.parkingTime=0;state.coastBias=policy.bias;state.coastBrake=policy.brake;
  let clear=!coincident;const recovery=new Map(inherited.map(x=>[x.leader,{depth:x.depth,cleared:false,clearanceTime:null}]));
  for(let tick=0;tick<Math.round(CROSSING_COAST_SECONDS/DT);tick++){
   coastCommand(state);state.driver.update(state.car,DT,state.options);state.car.step(coastCommand(state),DT);state.tick++;
   state.history.push({car:saveVehicle(state.car),driver:saveDriver(state.driver),parked:false});
   for(const leader of leaders){
    const depth=bodyPenetration(state.car,leaderPose(leader,state.finishTime+state.tick*DT)),origin=recovery.get(leader);
    if(origin&&!origin.cleared){
     if(depth>origin.depth+.035)clear=false;
     if(!depth){origin.cleared=true;origin.clearanceTime=state.tick*DT;}
    }else if(depth>0)clear=false;
   }
  }
  if([...recovery.values()].some(x=>!x.cleared))clear=false;
  if(clear){startParking(state,leaders);if(state.parking.planned){state.crossingRecovery=[...recovery].map(([leader,x])=>({id:leader.entryId,depth:x.depth,clearanceTime:x.clearanceTime}));state.prepared=true;return;}}
  selected??={car:saveVehicle(state.car),driver:saveDriver(state.driver),history:state.history,policy,parking:state.parking};
  if(coincident)break;
 }
 Object.assign(state.car,selected.car);Object.assign(state.driver,selected.driver);state.history=selected.history;state.tick=state.history.length-1;
 state.coastBias=selected.policy.bias;state.coastBrake=selected.policy.brake;state.parking=selected.parking;state.prepared=true;
 if(!state.parking)startParking(state,leaders);
 state.parking.planned=false;state.parking.blockedReason=coincident?'intersecting-classified-arrival':'no-clear-parking-trajectory';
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
 if(!state.prepared)prepareRunout(state,leaders);
 const simulationTarget=Math.max(target,Math.ceil((CROSSING_COAST_SECONDS+FINISH_HOLD_SECONDS)/DT));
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
  finishParked:frame.parked,finishCrossingRecovery:state.crossingRecovery??[],finishParkingPlanned:!!state.parking?.planned,finishParkingBlocked:state.parking?.blockedReason??null,parkingBay:state.parking?.bay??finishParkingBay(race.track,place)};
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
