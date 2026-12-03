import {Driver, Vehicle} from './physics.mjs';
import {clamp, wrap} from './neon-rush.mjs';
import {validateBoostSnapshot, boostInitial} from './boost.mjs';

const legacyLength=2374.216909554419; // v0.1.9 closed centreline, measured in metres
const roadKeys=['roadId','roadS','nextGate','y','vy','airborne','airUsed','airRemaining',
  'landingRemaining','jumps','cleanLandings','airBoosts','padMask','padHits','padRemaining'];

export function saveVehicle(car) {
  const {track,...state}=car;
  return state;
}
export function saveDriver(driver) {
  return {clock:driver.clock,command:{exitDistance:0,...driver.command},fork:driver.fork,takeCut:driver.takeCut};
}
function readFields(data,template) {
  const state={};
  for(const [key,value] of Object.entries(template)){
    const x=data?.[key];
    if(typeof x!==typeof value || (typeof x==='number' && (!Number.isFinite(x) || Math.abs(x)>1e9))) throw Error('Invalid snapshot field '+key);
    state[key]=x;
  }
  return state;
}
function inRange(x,min,max){return Number.isFinite(x) && x>=min && x<=max;}
function migratePosition(old,track) {
  if(!inRange(old.s,0,legacyLength) || !Number.isInteger(old.index) || !inRange(old.index,0,Math.ceil(legacyLength/1.8)-1)) throw Error('Invalid legacy road position');
  const fraction=clamp((old.progress-old.lap*legacyLength)/legacyLength,0,1-1e-8);
  const s=old.progress===0 ? 5 : fraction*track.length, p=track.at(s);
  // A fast straight in the old layout can map into a hairpin in the new one.
  const speed=Math.min(Math.hypot(old.vx,old.vz),p.speed*.93);
  return {...old,x:p.x,z:p.z,y:p.height,speed,yaw:wrap(p.yaw-old.slip),yawRate:p.curve*speed,vx:speed*Math.sin(p.yaw),vz:speed*Math.cos(p.yaw),
    s,roadS:s,index:Math.round(s/track.step)%track.count,nextGate:track.gates.findIndex(gate=>s<gate),progress:old.lap*track.length+s};
}
export function readVehicle(data,version,track) {
  const initial=saveVehicle(new Vehicle(track));
  if(version===1) data={...data,...boostInitial()};
  // Read every legacy field before projecting its pose onto the redesigned main road.
  let defaults=initial;
  if(version<3) defaults=Object.fromEntries(Object.entries(initial).filter(([k])=>!roadKeys.includes(k)));
  let v=readFields(data,defaults);
  if(!inRange(v.x,-1000,1000)||!inRange(v.z,-1000,1000)||!inRange(v.speed,0,130)||
     !Number.isInteger(v.lap)||v.lap<0||v.time<0||!Number.isInteger(v.gear)||!inRange(v.gear,1,6)) throw Error('Vehicle outside bounds');
  validateBoostSnapshot(v);
  if(version<3) v=migratePosition({...initial,...v},track);
  const road=track.road(v.roadId);
  if(!road || !inRange(v.roadS,0,road.length) || !Number.isInteger(v.index) || !inRange(v.index,0,road.count-1) ||
     !Number.isInteger(v.nextGate) || !inRange(v.nextGate,0,track.gates.length-1) ||
     (!inRange(v.s,0,track.length) || v.s===track.length) || !inRange(v.progress,0,(v.lap+1)*track.length+.1) || Math.abs(track.station(road,v.roadS)-v.s)>.02) throw Error('Invalid route or checkpoint');
  const p=road.at(v.roadS),near=road.nearest(v.x,v.z,v.index);
  const delta=Math.abs(near.s-v.roadS), alongError=road.closed?Math.min(delta,road.length-delta):delta;
  const ground=p.height+(road===track ? track.rampProfile(v.roadS,near.offset) : 0);
  if((v.airborne ? v.y<ground-.05 : Math.abs(v.y-ground)>.22) || (v.airRemaining>0 && !v.airUsed)) throw Error('Invalid flight height');
  if(alongError>2 || near.distance>p.width/2+.5 || Math.abs(v.y-p.height)>15 ||
     !inRange(v.vy,-25,25) || !inRange(v.padRemaining,0,.88) || !inRange(v.landingRemaining,0,.65) ||
     !inRange(v.airRemaining,0,.38) || (!v.airborne && (v.vy!==0 || v.airRemaining>0))) throw Error('Invalid road pose or timer');
  for(const k of ['padMask','padHits','jumps','cleanLandings','airBoosts']){
    if(!Number.isInteger(v[k]) || v[k]<0) throw Error('Invalid '+k);
  }
  if(v.padMask>=2**track.pads.length || v.cleanLandings>v.jumps || v.airBoosts>v.jumps) throw Error('Invalid track rewards');
  return v;
}
export function readDriver(data,version,track,allowBoost) {
  if(!inRange(data?.clock,0,.1)) throw Error('Invalid driver clock');
  const base=new Driver(track);
  const command=readFields(version===1 ? {mini:false,allowBoost,targetSpeed:0,exitDistance:0,...data.command} : {exitDistance:0,...data.command},base.command);
  for(const [k,x] of Object.entries(command)){
    if(typeof x==='number' && Math.abs(x)>(k==='exitDistance'?500:k==='targetSpeed'?100:2)) throw Error('Invalid driver command');
  }
  const fork=version<3?'':data.fork,takeCut=version<3?false:data.takeCut;
  if(typeof takeCut!=='boolean' || (fork==='' ? takeCut : !track.branches.some(r=>r.id===fork))) throw Error('Invalid driver route');
  return {clock:data.clock,command,fork,takeCut};
}
