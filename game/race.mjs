import {Vehicle,Driver,DT,clamp,wrap,seeded} from './physics.mjs';
import {ISLAND,JUMP,rampProfile,islandWidth} from './neon-rush.mjs';
import {interruptBoost} from './boost.mjs';
import {carContact,solveContact} from './collision.mjs';
import {MAX_HP,impactDamage,wallDamage,rubbingRate} from './damage.mjs';
import {LAUNCH,launchRating,botLaunchTime} from './launch.mjs';
import {saveVehicle,saveDriver,readVehicle,readDriver} from './snapshot.mjs';

export const RACERS=Object.freeze([
 {name:'CRIMSON',color:'#ef5361',tint:[0,0,0],skill:0,style:'balanced'},
 {name:'COBALT',color:'#4d9cf8',tint:[.15,.42,.90],skill:.025,style:'technical'},
 {name:'VENOM',color:'#82df58',tint:[.23,.78,.17],skill:-.04,style:'aggressive'},
 {name:'PHANTOM',color:'#bf8af7',tint:[.57,.26,.86],skill:.035,style:'drifter'},
 {name:'GOLDEN',color:'#ffc652',tint:[.95,.59,.12],skill:-.07,style:'strategist'},
 {name:'FROST',color:'#c4e6f3',tint:[.67,.85,.91],skill:.01,style:'opportunist'},
 {name:'EMBER',color:'#ff9161',tint:[.96,.33,.10],skill:-.025,style:'aggressive'},
 {name:'MINT',color:'#46e3c6',tint:[.08,.75,.64],skill:-.015,style:'technical'}
]);
const active=e=>e.status==='active'||e.status==='ghost';
const range=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const pairKey=(a,b)=>a.id<b.id?a.id+':'+b.id:b.id+':'+a.id;
function entry(id,car,driver){return {id,...RACERS[id],car,driver,status:'active',hp:MAX_HP,scrape:0,stuck:0,timer:0,deaths:0,contacts:0,finishTime:null,grid:id,lane:0,laneHold:0,launchAt:null,plannedLaunch:.78,launchRemaining:0,launchPower:0};}
function place(track,c,road,s,offset=0){
 const q=road.at(s);c.x=q.x+q.rx*offset;c.z=q.z+q.rz*offset;c.y=q.height+(road===track?rampProfile(q.s,offset):0);
 c.yaw=q.yaw;c.vx=c.vz=c.vy=c.yawRate=c.speed=c.steer=c.slip=c.throttle=c.brake=c.drift=c.ax=c.ay=c.roll=c.pitch=c.smoke=0;
 c.airborne=false;c.airRemaining=c.landingRemaining=c.padRemaining=0;c.airUsed=false;c.rpm=1000;c.gear=1;
 c.roadId=road.id;c.roadS=q.s;c.s=track.station(road,q.s);c.index=Math.min(road.count-1,Math.round(q.s/road.step));
 c.progress=c.lap*track.length+Math.min(c.s,track.gates[c.nextGate]);
}
export class Race {
 constructor(track,car=new Vehicle(track),driver=new Driver(track)){this.track=track;this.car=car;this.driver=driver;this.reset(1,1);}
 reset(count=6,seed=1,intensity=.86){
  count=clamp(Math.round(count)||1,1,8);this.seed=seed>>>0;this.time=0;this.done=false;this.events=[];this.pairs=new Set();
  const random=seeded(this.seed),order=Array.from({length:count},(_,i)=>i);
  for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  this.entries=Array.from({length:count},(_,id)=>{
   const c=id===0?this.car:new Vehicle(this.track),d=id===0?this.driver:new Driver(this.track);c.reset();d.reset();const e=entry(id,c,d);
   e.grid=order.indexOf(id);e.plannedLaunch=botLaunchTime(random,clamp(intensity+e.skill,.35,1));
   if(count>1){const row=Math.floor(e.grid/2),rows=Math.ceil(count/2),s=5+6.8*(rows-1-row),lane=e.grid%2===0?-2.15:2.15;place(this.track,c,this.track,s,lane);e.lane=lane;e.laneHold=1.5;}
   return e;
  });return this;
 }
 get player(){return this.entries[0];}
 rank(){return [...this.entries].sort((a,b)=>a.finishTime!==null&&b.finishTime!==null?a.finishTime-b.finishTime||a.id-b.id:a.finishTime!==null?-1:b.finishTime!==null?1:b.car.progress-a.car.progress||a.grid-b.grid);}
 pressLaunch(id,seconds){const e=this.entries[id];if(!e||e.launchAt!==null||!range(seconds,0,LAUNCH.window))return false;e.launchAt=seconds;return true;}
 start(auto=true){
  for(const e of this.entries){if(e.id!==0||auto){if(e.launchAt===null)e.launchAt=e.plannedLaunch;}const r=launchRating(e.launchAt);e.launchPower=r.power;e.launchRemaining=r.power?LAUNCH.boostTime:0;}
 }
 trafficFor(e,dt){
  const c=e.car,road=this.track.road(c.roadId),q=road.nearest(c.x,c.z,c.index,false,7),fw=[Math.sin(q.yaw),Math.cos(q.yaw)],right=[q.rx,q.rz];
  e.laneHold=Math.max(0,e.laneHold-dt);
  const nearby=[];
  for(const other of this.entries){
   if(other===e||!active(other)||Math.abs(other.car.y-c.y)>1.4)continue;
   const o=other.car,dx=o.x-c.x,dz=o.z-c.z;if(dx*dx+dz*dz>65**2)continue;
   if(o.roadId!==c.roadId&&road.links[c.index]?.road.id!==o.roadId)continue;
   nearby.push({front:dx*fw[0]+dz*fw[1],offset:q.offset+dx*right[0]+dz*right[1],speed:o.vx*fw[0]+o.vz*fw[1]});
  }
  const lead=nearby.filter(o=>o.front>0&&o.front<32&&Math.abs(o.offset-q.offset)<2.45).sort((a,b)=>a.front-b.front)[0];
  let offset=e.laneHold>0?e.lane:null,maxSpeed=Infinity;
  const wide=q.width>=10 && Math.abs(q.curve)<.055;
  if(lead&&wide&&e.laneHold<=0){
   const lim=Math.min(q.width/2-2.0,3.45);
   const candidates=[-lim,lim,0].filter(x=>Math.abs(x-q.offset)>1.9&&Math.abs(x-lead.offset)>2.35);
   const free=candidates.filter(x=>nearby.every(o=>Math.abs(o.offset-x)>2.35||o.front< -7||o.front>Math.max(15,c.speed*.55)&&o.front+(o.speed-c.speed)*.65>12));
   if(free.length){free.sort((a,b)=>Math.abs(a-q.offset)-Math.abs(b-q.offset)||(e.id%2?b-a:a-b));e.lane=free[0];e.laneHold=1.25;offset=e.lane;}
  }
  if(lead){const crossing=offset!==null&&Math.abs(offset-lead.offset)>2.35;
   if(!crossing||lead.front<5.6)maxSpeed=Math.max(1.7,lead.speed+(lead.front-5.1)*(e.style==='aggressive'?.9:.65));
  }
  if(!wide){offset=null;e.laneHold=0;}
  const fork=this.track.branches.find(r=>c.s>=r.entry-95&&c.s<r.entry);
  let cutPenalty=0;if(fork)cutPenalty=this.entries.filter(o=>o!==e&&active(o)&&(o.car.roadId===fork.id||o.driver.fork===fork.id&&o.driver.takeCut&&o.car.s>c.s&&o.car.s<fork.entry+15)).length*.37;
  return {offset,maxSpeed,cutPenalty};
 }
 damage(e,walls,dt,auto,interaction={impact:0,rub:0,presses:[]}){
  const c=e.car;
  if(e.status!=='active'){e.scrape=0;e.stuck=0;return false;}
  // Contact can alternate by a few centimetres at the constraint boundary.
  // Count close, actively compressed wall contact only when a rival pushes into it.
  if(interaction.presses.length){
   const q=this.track.road(c.roadId).nearest(c.x,c.z,c.index,false,7),side=Math.sign(q.offset)||1;
   const candidates=[];
   if(Math.abs(q.offset)>=q.width/2-.92-.10)candidates.push([q.rx*side,q.rz*side]);
   if(q.roadId==='main'&&q.s>ISLAND.start&&q.s<ISLAND.end&&Math.abs(q.offset)<=islandWidth(q.s)+1.02)candidates.push([-q.rx*side,-q.rz*side]);
   for(const [nx,nz] of candidates)if(interaction.presses.some(p=>(p.x*nx+p.z*nz)*p.strength>.12))walls.push({nx,nz,normalSpeed:0,tangentSpeed:Math.abs(c.vx*nz-c.vz*nx)});
  }
  const wall=wallDamage(walls,interaction.presses,dt);
  const contact=walls.length>0&&(c.speed>3.5||wall.pin>.05);
  if(contact){e.scrape=Math.min(2.5,e.scrape+dt);c.wallImpact=Math.max(c.wallImpact,.08+wall.pin*.42);c.vx*=Math.exp(-(.055+wall.pin*.42)*dt);c.vz*=Math.exp(-(.055+wall.pin*.42)*dt);}
  else e.scrape=Math.max(0,e.scrape-dt*1.5);
  const lost=wall.amount+interaction.impact+interaction.rub*dt;
  if(lost>0)e.hp=Math.max(0,e.hp-lost);
  if(e.hp<=1e-8){e.hp=0;this.wreck(e);return true;}
  e.stuck=auto&&this.time>3&&c.speed<1.8?Math.min(6,e.stuck+dt):Math.max(0,e.stuck-dt*2);
  // A traffic jam is not a lethal crash. Recover without healing or counting a death.
  if(e.stuck>=6&&this.respawn(e,false))return true;
  return false;
 }
 wreck(e){
  if(e.status!=='active'||e.hp>0)return;
  e.status='wrecked';e.timer=1;e.deaths++;e.scrape=0;e.stuck=0;e.launchPower=e.launchRemaining=0;
  const c=e.car;c.vx=c.vz=c.vy=c.speed=c.yawRate=0;c.airborne=false;c.airRemaining=c.landingRemaining=c.padRemaining=0;interruptBoost(c);
  this.events.push({type:'wreck',id:e.id,x:c.x,y:c.y,z:c.z});
 }
 respawn(e,repair=true){
  if(repair?e.status!=='wrecked':e.status!=='active')return false;
  const c=e.car,road=this.track.road(c.roadId);let chosen=null;
  for(const back of [8,12,16,22,28]){
   const s=Math.max(.5,c.roadS-back),p=road.at(s);
   const lanes=road===this.track&&s>ISLAND.start&&s<ISLAND.end?[-3.65,3.65]:[0,-Math.min(2.7,p.width/2-1.7),Math.min(2.7,p.width/2-1.7)];
   for(const offset of lanes){
    const x=p.x+p.rx*offset,z=p.z+p.rz*offset;
    if(this.entries.every(o=>o===e||!active(o)||Math.abs(o.car.y-p.height)>1.4||Math.hypot(o.car.x-x,o.car.z-z)>5.2)){chosen={s,offset};break;}
   }if(chosen)break;
  }
  if(!chosen)return false;
  const lap=c.lap,gate=c.nextGate,pads=c.padMask;
  place(this.track,c,road,chosen.s,chosen.offset);
  c.lap=lap;c.nextGate=gate;c.padMask=pads;interruptBoost(c);c.wallCooldown=0;c.wallImpact=0;
  e.driver.reset();e.status='ghost';e.timer=1.5;if(repair)e.hp=MAX_HP;e.scrape=e.stuck=0;e.laneHold=0;
  this.events.push({type:'respawn',id:e.id});return true;
 }
 reproject(c,oldX,oldZ,wallSamples){
  const q=this.track.locate(c,c.x,c.z);c.roadId=q.roadId;c.roadS=q.s;c.index=q.index;c.s=this.track.station(this.track.road(c.roadId),q.s);
  const contact=c.collide(q,wallSamples);
  if(!c.airborne){c.y=q.height+(q.roadId==='main'?rampProfile(q.s,q.offset):0);c.vy=0;}
  c.speed=Math.hypot(c.vx,c.vz);c.slip=c.speed<3?0:wrap(Math.atan2(c.vx,c.vz)-c.yaw);
  const lap=c.lap;this.track.updateProgress(c,oldX,oldZ,Math.hypot(c.x-oldX,c.z-oldZ)+.15);if(c.lap>lap)c.padMask=0;
  return contact;
 }
 step(dt=DT,options={},manualCommand=null){
  this.events=[];if(this.done)return this.events;this.time+=dt;
  const walls=new Map(),commands=new Map(),interactions=new Map();
  const interaction=e=>{if(!interactions.has(e))interactions.set(e,{impact:0,rub:0,presses:[]});return interactions.get(e);};
  for(const e of this.entries){
   if(e.status==='wrecked'){e.car.time+=dt;e.car.lapTime+=dt;e.timer=Math.max(0,e.timer-dt);if(e.timer<=0)this.respawn(e);continue;}
   if(e.status==='finished'||e.status==='dnf')continue;
   if(e.status==='ghost'){e.timer=Math.max(0,e.timer-dt);if(e.timer<=0){
    const blocked=this.entries.some(o=>o!==e&&active(o)&&carContact(e.car,o.car));
    if(blocked)e.timer=.10;else e.status='active';
   }}
   const opts={...options,intensity:clamp((options.intensity??.86)+e.skill,.35,1),traffic:this.entries.length>1?this.trafficFor(e,dt):null};
   const cmd=e.id===0&&manualCommand?manualCommand:e.driver.update(e.car,dt,opts);
   if(e.id===0&&manualCommand)e.driver.command=cmd;
   commands.set(e,{...cmd,launchPower:e.launchRemaining>0?e.launchPower:0});
   e.launchRemaining=Math.max(0,e.launchRemaining-dt);
  }
  for(const [e,cmd] of commands){const samples=[];walls.set(e,samples);e.car.step(cmd,dt,samples);}
  const pairs=new Set(),moved=new Map(),pairDamage=new Map();
  // Alternate pair ordering to avoid always favoring the first grid entry.
  for(let pass=0;pass<3;pass++){
   const list=this.entries.filter(e=>e.status==='active');if(pass===1)list.reverse();
   for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
    const a=list[i],b=list[j],contact=carContact(a.car,b.car);if(!contact)continue;
    for(const e of [a,b])if(!moved.has(e))moved.set(e,[e.car.x,e.car.z]);
    const slide=Math.abs((b.car.vx-a.car.vx)*contact.tangent[0]+(b.car.vz-a.car.vz)*contact.tangent[1]);
    const impact=solveContact(a.car,b.car,contact),key=pairKey(a,b);pairs.add(key);
    // Aggregate once per physical pair per tick, not once per solver pass.
    let hit=pairDamage.get(key);
    if(!hit){hit={a,b,impact:0,rub:0,strength:0,n:contact.normal};pairDamage.set(key,hit);}
    hit.impact=Math.max(hit.impact,impactDamage(impact));
    hit.rub=Math.max(hit.rub,rubbingRate(slide,contact.depth));
    const strength=clamp((contact.depth-.003)*8+impact*.3,0,1);
    if(strength>hit.strength){hit.strength=strength;hit.n=hit.a===a?contact.normal:contact.normal.map(v=>-v);}
    if(!this.pairs.has(key)&&pass===0&&impact>.35){a.contacts++;b.contacts++;this.events.push({type:'contact',a:a.id,b:b.id,impact});}
    if(impact>1){a.car.wallImpact=Math.max(a.car.wallImpact,Math.min(.30,impact*.018));b.car.wallImpact=Math.max(b.car.wallImpact,Math.min(.30,impact*.018));}
   }
  }
  this.pairs=pairs;
  for(const hit of pairDamage.values()){for(const [e,sign] of [[hit.a,-1],[hit.b,1]]){const d=interaction(e);d.impact+=hit.impact;d.rub+=hit.rub;d.presses.push({x:hit.n[0]*sign,z:hit.n[1]*sign,strength:hit.strength});}}
  for(const [e,[x,z]] of moved){const samples=walls.get(e)??[];this.reproject(e.car,x,z,samples);walls.set(e,samples);}
  for(const e of commands.keys()){
   if(e.car.lap>=(options.laps??1)){e.finishTime=this.time;e.status='finished';this.events.push({type:'finish',id:e.id});continue;}
   this.damage(e,walls.get(e)??[],dt,e.id!==0||manualCommand===null,interaction(e));
  }
  const player=this.player;
  if(this.entries.every(e=>e.status==='finished')||player.finishTime!==null&&this.time-player.finishTime>=25||this.time>=360*(options.laps??1)){
   for(const e of this.entries)if(e.status!=='finished')e.status='dnf';this.done=true;
  }
  return this.events;
 }
 save(){
  return {seed:this.seed,time:this.time,done:this.done,pairs:[...this.pairs],entries:this.entries.map(e=>{
   const {car,driver,name,color,tint,skill,style,...meta}=e;
   return e.id===0?meta:{...meta,vehicle:saveVehicle(car),driver:saveDriver(driver)};
  })};
 }
 static restore(track,data,primary,primaryDriver,allowBoost=true,version=5){
  if(!data||!Number.isInteger(data.seed)||!range(data.seed,0,2**32-1)||!range(data.time,0,1e6)||typeof data.done!=='boolean'||!Array.isArray(data.entries)||data.entries.length<1||data.entries.length>8||!Array.isArray(data.pairs))throw Error('Invalid race snapshot');
  const result=Object.create(Race.prototype);result.track=track;result.seed=data.seed;result.time=data.time;result.done=data.done;result.events=[];result.pairs=new Set();
  for(const k of data.pairs){if(typeof k!=='string'||!/^([0-7]):([0-7])$/.test(k)||Number(k[0])>=Number(k[2])||Number(k[2])>=data.entries.length)throw Error('Invalid contact pair');result.pairs.add(k);}
  result.entries=data.entries.map((raw,id)=>{
   const m=version<5?{...raw,hp:raw?.status==='wrecked'?0:MAX_HP}:raw;
   if(!m||!range(m.hp,0,MAX_HP)||m.status==='wrecked'&&m.hp!==0||['active','ghost','finished'].includes(m.status)&&m.hp<=0||m.id!==id||!['active','ghost','wrecked','finished','dnf'].includes(m.status)||!range(m.scrape,0,2.5)||!range(m.stuck,0,6.01)||!range(m.timer,0,1.5)||!Number.isInteger(m.deaths)||m.deaths<0||!Number.isInteger(m.contacts)||m.contacts<0||!Number.isInteger(m.grid)||!range(m.grid,0,data.entries.length-1)||!range(m.lane,-5,5)||!range(m.laneHold,0,1.5)||!(m.launchAt===null||range(m.launchAt,0,LAUNCH.window))||!range(m.plannedLaunch,0,LAUNCH.window)||!range(m.launchRemaining,0,LAUNCH.boostTime)||!range(m.launchPower,0,.2)||!(m.finishTime===null||range(m.finishTime,0,data.time))||m.status==='finished'&&m.finishTime===null)throw Error('Invalid racer '+id);
   const c=new Vehicle(track),d=new Driver(track);Object.assign(c,id===0?primary:readVehicle(m.vehicle,4,track));Object.assign(d,id===0?primaryDriver:readDriver(m.driver,4,track,allowBoost));
   const e=entry(id,c,d);for(const k of Object.keys(e))if(!['car','driver','name','color','tint','skill','style'].includes(k))e[k]=m[k];return e;
  });
  if(new Set(result.entries.map(e=>e.grid)).size!==result.entries.length)throw Error('Invalid starting grid');
  result.car=result.player.car;result.driver=result.player.driver;return result;
 }
}
