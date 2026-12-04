import {Vehicle,Driver,DT,clamp,wrap,seeded} from './physics.mjs';
import {validateTrackReference} from './tracks.mjs';
import {interruptBoost} from './boost.mjs';
import {carContact,solveContact} from './collision.mjs';
import {MAX_HP,impactDamage,wallDamage,rubbingRate} from './damage.mjs';
import {LAUNCH,launchRating,botLaunchTime} from './launch.mjs';
import {saveVehicle,saveDriver,readVehicle,readDriver} from './snapshot.mjs';
import {getScenario,validateScenario,bindScenarioDriver,scenarioCommand,RACE_ONE_ID} from './scenarios.mjs';
import {makePairSurfaceContact} from './contact-effects.mjs';
import {applyBodyContact} from './body-damage.mjs';

export const RACERS=Object.freeze([
 {name:'CRIMSON',number:11,symbol:'◆',color:'#ef5361',tint:[0,0,0],skill:0,style:'balanced'},
 {name:'COBALT',number:22,symbol:'■',color:'#4d9cf8',tint:[.15,.42,.90],skill:.025,style:'technical'},
 {name:'VENOM',number:33,symbol:'▲',color:'#82df58',tint:[.23,.78,.17],skill:-.04,style:'aggressive'},
 {name:'PHANTOM',number:44,symbol:'◇',color:'#bf8af7',tint:[.57,.26,.86],skill:.035,style:'drifter'},
 {name:'GOLDEN',number:55,symbol:'●',color:'#ffc652',tint:[.95,.59,.12],skill:-.07,style:'strategist'},
 {name:'FROST',number:66,symbol:'✦',color:'#c4e6f3',tint:[.67,.85,.91],skill:.01,style:'opportunist'},
 {name:'EMBER',number:77,symbol:'▼',color:'#ff9161',tint:[.96,.33,.10],skill:-.025,style:'aggressive'},
 {name:'MINT',number:88,symbol:'✚',color:'#46e3c6',tint:[.08,.75,.64],skill:-.015,style:'technical'}
]);
export const AI_POLICY_VERSION='elite-4';
// Skill offsets express lower-rank consistency, never a ceiling on a rival.
// At the S+ setting every identity uses the same maximum driving/launch skill.
export const racerSkill=(intensity=.86,identityOffset=0)=>clamp(intensity+identityOffset*(1-intensity),.35,1);
const active=e=>e.status==='active'||e.status==='ghost';
const range=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const pairKey=(a,b)=>a.id<b.id?a.id+':'+b.id:b.id+':'+a.id;
const newTelemetry=()=>({decisions:[],routes:[],drifts:[],nitro:[],abortedPasses:0,recoveries:0,minimumHP:MAX_HP});
function entry(id,car,driver,racerId=id){return {id,racerId,...RACERS[racerId],car,driver,status:'active',hp:MAX_HP,scrape:0,stuck:0,timer:0,deaths:0,contacts:0,finishTime:null,grid:id,lane:0,laneHold:0,passCooldown:0,launchAt:null,plannedLaunch:.78,launchRemaining:0,launchPower:0,telemetry:newTelemetry()};}
function place(track,c,road,s,offset=0){
 const q=road.at(s);c.x=q.x+q.rx*offset;c.z=q.z+q.rz*offset;c.y=q.height+(road===track?track.rampProfile(q.s,offset):0);
 c.yaw=q.yaw;c.vx=c.vz=c.vy=c.yawRate=c.speed=c.steer=c.slip=c.throttle=c.brake=c.drift=c.ax=c.ay=c.roll=c.pitch=c.smoke=0;
 c.airborne=false;c.airRemaining=c.landingRemaining=c.padRemaining=0;c.airUsed=false;c.rpm=1000;c.gear=1;
 c.roadId=road.id;c.roadS=q.s;c.s=track.station(road,q.s);c.index=Math.min(road.count-1,Math.round(q.s/road.step));
 c.progress=c.lap*track.length+Math.min(c.s,track.gates[c.nextGate]);
}
export class Race {
 constructor(track,car=new Vehicle(track),driver=new Driver(track)){this.track=track;this.car=car;this.driver=driver;this.reset(1,1);}
 resetScenario(id=RACE_ONE_ID){const scenario=getScenario(id);return this.reset(scenario.roster.length,0,1,{scenarioId:id,scenarioVersion:scenario.version});}
 reset(count=6,seed=1,intensity=.86,config={}){
  const scenario=config.scenarioId!=null?validateScenario(config.scenarioId,config.scenarioVersion??getScenario(config.scenarioId).version,this.track):null;
  if(!scenario&&config.scenarioVersion!==undefined)throw Error('Scenario ID missing');
  if(scenario){config={...config,roster:scenario.roster,grid:scenario.grid};count=scenario.roster.length;seed=0;intensity=1;}
  this.scenario=scenario;this.scenarioId=scenario?.id??null;this.scenarioVersion=scenario?.version??null;
  const supplied=config.roster??config.racers;
  if(supplied!==undefined&&(!Array.isArray(supplied)||supplied.length<1||supplied.length>8||new Set(supplied).size!==supplied.length||supplied.some(id=>!Number.isInteger(id)||!RACERS[id])))throw Error('Invalid racer roster');
  if(supplied)count=supplied.length;
  count=clamp(Math.round(count)||1,1,8);this.seed=seed>>>0;this.time=0;this.done=false;this.events=[];this.pairs=new Set();
  const random=scenario?null:seeded(this.seed),order=Array.from({length:count},(_,i)=>i);
  if(!scenario)for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  if(config.grid!==undefined){if(!Array.isArray(config.grid)||config.grid.length!==count||new Set(config.grid).size!==count||config.grid.some(id=>!Number.isInteger(id)||id<0||id>=count))throw Error('Invalid grid');order.splice(0,count,...config.grid);}
  this.entries=Array.from({length:count},(_,id)=>{
   const c=id===0?this.car:new Vehicle(this.track),d=id===0?this.driver:new Driver(this.track);c.reset();d.reset();const e=entry(id,c,d,supplied?.[id]??id);
   e.grid=order.indexOf(id);e.plannedLaunch=scenario?scenario.drivers[e.racerId].launch:botLaunchTime(random,racerSkill(intensity,e.skill));bindScenarioDriver(this,e);
   if(count>1){const row=Math.floor(e.grid/2),rows=Math.ceil(count/2),s=5+6.8*(rows-1-row),lane=e.grid%2===0?-2.15:2.15;place(this.track,c,this.track,s,lane);e.lane=lane;e.laneHold=1.5;}
   return e;
  });return this;
 }
 get player(){return this.entries[0];}
 rank(){return [...this.entries].sort((a,b)=>a.finishTime!==null&&b.finishTime!==null?a.finishTime-b.finishTime||a.id-b.id:a.finishTime!==null?-1:b.finishTime!==null?1:b.car.progress-a.car.progress||a.grid-b.grid);}
 pressLaunch(id,seconds){const e=this.entries[id];if(this.scenario||!e||e.launchAt!==null||!range(seconds,0,LAUNCH.window))return false;e.launchAt=seconds;return true;}
 start(auto=true){
  for(const e of this.entries){if(this.scenario)e.launchAt=e.plannedLaunch;else if(e.id!==0||auto){if(e.launchAt===null)e.launchAt=e.plannedLaunch;}const r=launchRating(e.launchAt);e.launchPower=r.power;e.launchRemaining=r.power?LAUNCH.boostTime:0;}
 }
 trafficFor(e,dt){
  const c=e.car,road=this.track.road(c.roadId),q=road.nearest(c.x,c.z,c.index,false,7),fw=[Math.sin(q.yaw),Math.cos(q.yaw)],right=[q.rx,q.rz];
  e.laneHold=Math.max(0,e.laneHold-dt);
  e.passCooldown=Math.max(0,e.passCooldown-dt);
  const nearby=[];
  for(const other of this.entries){
   if(other===e||!active(other)||Math.abs(other.car.y-c.y)>1.4)continue;
   const o=other.car,dx=o.x-c.x,dz=o.z-c.z;if(dx*dx+dz*dz>65**2)continue;
   if(o.roadId!==c.roadId&&road.links[c.index]?.road.id!==o.roadId)continue;
   nearby.push({id:other.id,front:dx*fw[0]+dz*fw[1],offset:q.offset+dx*right[0]+dz*right[1],speed:o.vx*fw[0]+o.vz*fw[1]});
  }
  const lead=nearby.filter(o=>o.front>0&&o.front<32&&Math.abs(o.offset-q.offset)<2.45).sort((a,b)=>a.front-b.front)[0];
  let offset=e.laneHold>0?e.lane:null,maxSpeed=Infinity;
  const island=this.track.island;
  const islandCorridor=!!island&&c.roadId==='main'&&c.s>=island.start-90&&c.s<=island.end+12;
  const islandLane=islandCorridor?clamp(Math.sign(q.offset||e.lane||1)*4.9,-q.width/2+1.7,q.width/2-1.7):null;
  // Width includes the raised centre island: it is not a free overtaking gap.
  // Commit early to the current side and keep both flanking lanes available.
  // Crossing the separator is forbidden until its physical end is behind us.
  if(islandCorridor){
   if(offset!==null&&offset*islandLane<0){e.telemetry.abortedPasses++;this.events.push({type:'pass-abort',id:e.id,time:this.time,roadId:c.roadId,station:c.s,reason:'island-corridor'});}
   offset=islandLane;e.lane=islandLane;e.laneHold=0;
  }
  // A passing offset is measured in the current road frame. Once committed
  // to a fork, follow the branch centreline instead of applying that main-road
  // lane in the rotated branch frame (which can steer straight into its nose).
  const committedFork=e.driver.takeCut&&this.track.branches.find(r=>r.id===e.driver.fork&&c.s>=r.entry-65&&c.s<=r.exit+5);
  const wide=q.width>=10 && Math.abs(q.curve)<.055&&!islandCorridor&&!committedFork;
  // A committed lane is not an entitlement: reevaluate the future footprint,
  // including cars coming from behind, before keeping an overtaking move.
  const closed=!islandCorridor&&offset!==null&&nearby.some(o=>Math.abs(o.offset-offset)<2.35&&o.front>-6&&o.front<Math.max(10,c.speed*.35)&&o.front+(o.speed-c.speed)*.6<8);
  if(closed&&Math.abs(offset-q.offset)>1.1){
   e.laneHold=0;e.passCooldown=.8;offset=null;e.telemetry.abortedPasses++;
   this.events.push({type:'pass-abort',id:e.id,time:this.time,roadId:c.roadId,station:c.s,reason:'gap-closed'});
   maxSpeed=Math.max(2,c.speed-3);
  }
  if(lead&&wide&&e.laneHold<=0&&e.passCooldown<=0&&!closed){
   const lim=Math.min(q.width/2-2.2,4.8);
   const candidates=[-lim,lim,-2.5,2.5,0].filter(x=>Math.abs(x-q.offset)>1.9&&Math.abs(x-lead.offset)>2.35);
   const free=candidates.filter(x=>nearby.every(o=>Math.abs(o.offset-x)>2.35||o.front< -7||o.front>Math.max(15,c.speed*.55)&&o.front+(o.speed-c.speed)*.65>12));
   if(free.length){
    const upcoming=this.track.ahead(c,clamp(c.speed*.75,20,42));
    const inside=Math.sign(upcoming.curve);
    free.sort((a,b)=>{
     const style=e.style==='aggressive'&&Math.abs(upcoming.curve)>.002?(b-a)*inside*.7:0;
     return Math.abs(a-q.offset)-Math.abs(b-q.offset)+style||(e.id%2?b-a:a-b);
    });e.lane=free[0];e.laneHold=1.25;offset=e.lane;
   }
  }
  if(lead){const crossing=offset!==null&&Math.abs(offset-lead.offset)>2.35;
   if(!crossing||lead.front<5.6)maxSpeed=Math.min(maxSpeed,Math.max(1.7,lead.speed+(lead.front-5.1)*(e.style==='aggressive'?.9:.65)));
  }
  if(!wide){offset=islandLane;e.laneHold=0;}
  const fork=this.track.branches.find(r=>c.s>=r.entry-95&&c.s<r.entry);
  let cutPenalty=0;if(fork)cutPenalty=this.entries.filter(o=>o!==e&&active(o)&&(o.car.roadId===fork.id||o.driver.fork===fork.id&&o.driver.takeCut&&o.car.s>c.s&&o.car.s<fork.entry+15)).length*(e.style==='technical'?.65:.42);
  let mergeRisk=0;
  if(road!==this.track&&road.length-c.roadS<70){
   const until=(road.length-c.roadS)/Math.max(c.speed,8),exit=this.track.at(road.exit);
   for(const other of this.entries){
    if(other===e||!active(other)||other.car.roadId!=='main')continue;
    const o=other.car;if(Math.abs(o.y-exit.height)>8)continue;
    const delta=road.exit-o.s,arrive=delta/Math.max(o.speed,8);
    if(delta>-12&&delta<140&&Math.abs(arrive-until)<.85){
     mergeRisk=Math.max(mergeRisk,1-Math.abs(arrive-until)/.85);
     if(road.length-c.roadS<25&&arrive<=until+.25)maxSpeed=Math.min(maxSpeed,Math.max(10,o.speed-5));
    }
   }
  }
  const sideClear=nearby.every(o=>Math.abs(o.front)>8||Math.abs(o.offset-q.offset)>3.2);
  return {offset,maxSpeed,cutPenalty,mergeRisk,sideClear,driftAllowed:!islandCorridor};
 }
 damage(e,walls,dt,auto,interaction={impact:0,rub:0,presses:[]}){
  const c=e.car,ISLAND=this.track.island;
  if(e.status!=='active'){e.scrape=0;e.stuck=0;return false;}
  // Contact can alternate by a few centimetres at the constraint boundary.
  // Count close, actively compressed wall contact only when a rival pushes into it.
  if(interaction.presses.length){
   const q=this.track.road(c.roadId).nearest(c.x,c.z,c.index,false,7),side=Math.sign(q.offset)||1;
   const candidates=[];
   if(Math.abs(q.offset)>=q.width/2-.92-.10)candidates.push([q.rx*side,q.rz*side]);
   if(ISLAND&&q.roadId==='main'&&q.s>ISLAND.start&&q.s<ISLAND.end&&Math.abs(q.offset)<=this.track.islandWidth(q.s)+1.02)candidates.push([-q.rx*side,-q.rz*side]);
   for(const [nx,nz] of candidates)if(interaction.presses.some(p=>(p.x*nx+p.z*nz)*p.strength>.12))walls.push({nx,nz,normalSpeed:0,tangentSpeed:Math.abs(c.vx*nz-c.vz*nx)});
  }
  const wall=wallDamage(walls,interaction.presses,dt);
  const contact=walls.length>0&&(c.speed>3.5||wall.pin>.05);
  if(contact){e.scrape=Math.min(2.5,e.scrape+dt);c.wallImpact=Math.max(c.wallImpact,.08+wall.pin*.42);c.vx*=Math.exp(-(.055+wall.pin*.42)*dt);c.vz*=Math.exp(-(.055+wall.pin*.42)*dt);}
  else e.scrape=Math.max(0,e.scrape-dt*1.5);
  const lost=wall.amount+interaction.impact+interaction.rub*dt;
  if(lost>0)e.hp=Math.max(0,e.hp-lost);
  e.telemetry.minimumHP=Math.min(e.telemetry.minimumHP,e.hp);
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
  const c=e.car,road=this.track.road(c.roadId),ISLAND=this.track.island;let chosen=null;
  for(const back of [8,12,16,22,28]){
   const s=Math.max(.5,c.roadS-back),p=road.at(s);
   const lanes=ISLAND&&road===this.track&&s>ISLAND.start&&s<ISLAND.end?[-3.65,3.65]:[0,-Math.min(2.7,p.width/2-1.7),Math.min(2.7,p.width/2-1.7)];
   for(const offset of lanes){
    const x=p.x+p.rx*offset,z=p.z+p.rz*offset;
    if(this.entries.every(o=>o===e||!active(o)||Math.abs(o.car.y-p.height)>1.4||Math.hypot(o.car.x-x,o.car.z-z)>5.2)){chosen={s,offset};break;}
   }if(chosen)break;
  }
  if(!chosen)return false;
  const lap=c.lap,gate=c.nextGate,pads=c.padMask;
  place(this.track,c,road,chosen.s,chosen.offset);
  c.lap=lap;c.nextGate=gate;c.padMask=pads;interruptBoost(c);c.wallCooldown=0;c.wallImpact=0;
  e.driver.reset();e.status='ghost';e.timer=1.5;if(repair)e.hp=MAX_HP;e.scrape=e.stuck=0;e.laneHold=0;e.telemetry.recoveries++;
  this.events.push({type:'respawn',id:e.id});return true;
 }
 reproject(c,oldX,oldZ,wallSamples){
  const q=this.track.locate(c,c.x,c.z);c.roadId=q.roadId;c.roadS=q.s;c.index=q.index;c.s=this.track.station(this.track.road(c.roadId),q.s);
  const contact=c.collide(q,wallSamples);
  if(!c.airborne){c.y=q.height+(q.roadId==='main'?this.track.rampProfile(q.s,q.offset):0);c.vy=0;}
  c.speed=Math.hypot(c.vx,c.vz);c.slip=c.speed<3?0:wrap(Math.atan2(c.vx,c.vz)-c.yaw);
  const lap=c.lap;this.track.updateProgress(c,oldX,oldZ,Math.hypot(c.x-oldX,c.z-oldZ)+.15);if(c.lap>lap)c.padMask=0;
  return contact;
 }
 step(dt=DT,options={},manualCommand=null){
  if(this.scenario)options=this.scenario.rules;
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
   const opts={...options,style:e.style,intensity:racerSkill(options.intensity??.86,e.skill),traffic:!this.scenario&&this.entries.length>1?this.trafficFor(e,dt):null};
   const oldFork=e.driver.fork,oldCut=e.driver.takeCut;
   const cmd=this.scenario?scenarioCommand(this,e,dt,opts):e.id===0&&manualCommand?manualCommand:e.driver.update(e.car,dt,opts);
   if(e.driver.fork&&(oldFork!==e.driver.fork||oldCut!==e.driver.takeCut)){
    const decision={time:this.time,roadId:e.driver.fork,choice:e.driver.takeCut?'cut':'main',station:e.car.s,speed:e.car.speed,trafficPenalty:opts.traffic?.cutPenalty??0};
    e.telemetry.decisions.push(decision);this.events.push({type:'route-decision',id:e.id,...decision});
   }
   if(!this.scenario&&e.id===0&&manualCommand)e.driver.command=cmd;
   commands.set(e,{...cmd,launchPower:e.launchRemaining>0?e.launchPower:0});
   e.launchRemaining=Math.max(0,e.launchRemaining-dt);
  }
  for(const [e,cmd] of commands){
   const samples=[],oldRoad=e.car.roadId,oldNitro=e.car.nitroCount,oldDrift=e.car.driftTime;walls.set(e,samples);e.car.step(cmd,dt,samples);
   this.observe(e,{oldRoad,oldNitro,oldDrift},cmd);
  }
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
    if(!hit){hit={a,b,impact:0,rub:0,strength:0,n:contact.normal,fx:null,fxPower:-1};pairDamage.set(key,hit);}
    const fx=makePairSurfaceContact(a,b,contact,impact,slide,this.time),fxPower=impact*3+slide;
    if(fx&&fxPower>hit.fxPower){hit.fx=fx;hit.fxPower=fxPower;}
    hit.impact=Math.max(hit.impact,impactDamage(impact));
    hit.rub=Math.max(hit.rub,rubbingRate(slide,contact.depth));
    const strength=clamp((contact.depth-.003)*8+impact*.3,0,1);
    if(strength>hit.strength){hit.strength=strength;hit.n=hit.a===a?contact.normal:contact.normal.map(v=>-v);}
    if(!this.pairs.has(key)&&pass===0&&impact>.35){a.contacts++;b.contacts++;this.events.push({type:'contact',a:a.id,b:b.id,impact});}
    if(impact>1){a.car.wallImpact=Math.max(a.car.wallImpact,Math.min(.30,impact*.018));b.car.wallImpact=Math.max(b.car.wallImpact,Math.min(.30,impact*.018));}
   }
  }
  this.pairs=pairs;
  for(const hit of pairDamage.values()){if(hit.fx)this.events.push(hit.fx);for(const [e,sign] of [[hit.a,-1],[hit.b,1]]){const d=interaction(e);d.impact+=hit.impact;d.rub+=hit.rub;d.presses.push({x:hit.n[0]*sign,z:hit.n[1]*sign,strength:hit.strength});}}
  for(const [e,[x,z]] of moved){const samples=walls.get(e)??[];this.reproject(e.car,x,z,samples);walls.set(e,samples);}
  for(const e of commands.keys()){
   const samples=new Map();for(const sample of e.car.contactSamples??[]){const key=sample.surface+':'+(sample.contactKey??0),previous=samples.get(key);if(!previous||(sample.normalSpeed??0)+(sample.slipSpeed??0)>(previous.normalSpeed??0)+(previous.slipSpeed??0))samples.set(key,sample);}
   for(const sample of samples.values())this.events.push({...sample,id:e.id,time:this.time});
  }
  for(const event of this.events)if(event.type==='surface-contact'){
   for(const id of event.surface==='car'?[event.a,event.b]:[event.id])if(this.entries[id])applyBodyContact(this.entries[id].car,event,dt);
  }
  for(const e of commands.keys()){
   if(e.car.lap>=(this.scenario?.laps??options.laps??1)){e.finishTime=this.time;e.status='finished';this.events.push({type:'finish',id:e.id});continue;}
   this.damage(e,walls.get(e)??[],dt,!!this.scenario||e.id!==0||manualCommand===null,interaction(e));
  }
  if(this.entries.every(e=>e.status==='finished')||this.time>=360*(this.scenario?.laps??options.laps??1)){
   for(const e of this.entries)if(e.status!=='finished')e.status='dnf';this.done=true;
  }
  return this.events;
 }
 observe(e,previous,command){
  const c=e.car,t=e.telemetry;
  if(c.roadId!==previous.oldRoad){
   if(previous.oldRoad!=='main'){
    const run=t.routes.findLast(r=>r.roadId===previous.oldRoad&&r.exit===null);
    if(run){run.exit=this.time;run.exitSpeed=c.speed;}
   }
   if(c.roadId!=='main')t.routes.push({roadId:c.roadId,enter:this.time,exit:null,entrySpeed:c.speed,exitSpeed:null});
  }
  if(c.driftTime>previous.oldDrift){
   let drift=t.drifts.at(-1);
   if(!drift||this.time-drift.end>.09||drift.roadId!==c.roadId){drift={start:this.time,end:this.time,station:c.s,roadId:c.roadId,sector:this.track.sectorAt(c.s).id,maxSlip:0,entrySpeed:c.speed,exitSpeed:c.speed,distance:0};t.drifts.push(drift);}
   drift.end=this.time;drift.maxSlip=Math.max(drift.maxSlip,Math.abs(c.slip));drift.exitSpeed=c.speed;drift.distance+=(c.driftTime-previous.oldDrift)*c.speed;
  }
  if(c.nitroCount>previous.oldNitro)t.nitro.push({time:this.time,station:c.s,roadId:c.roadId,sector:this.track.sectorAt(c.s).id,speed:c.speed,stock:c.nitroStock,targetSpeed:command.targetSpeed,exitDistance:command.exitDistance??0});
  t.minimumHP=Math.min(t.minimumHP,e.hp);
 }
 save(){
  return {trackId:this.track.trackId,trackVersion:this.track.version,aiPolicyVersion:AI_POLICY_VERSION,...(this.scenario?{scenarioId:this.scenarioId,scenarioVersion:this.scenarioVersion}:{}),seed:this.seed,time:this.time,done:this.done,pairs:[...this.pairs],entries:this.entries.map(e=>{
   const {car,driver,name,number,symbol,color,tint,skill,style,...meta}=e;
   const saved={...meta,telemetry:structuredClone(meta.telemetry)};
   return e.id===0?saved:{...saved,vehicle:saveVehicle(car),driver:saveDriver(driver)};
  })};
 }
 static restore(track,data,primary,primaryDriver,allowBoost=true,version=6){
  if(!data||!Number.isInteger(data.seed)||!range(data.seed,0,2**32-1)||!range(data.time,0,1e6)||typeof data.done!=='boolean'||!Array.isArray(data.entries)||data.entries.length<1||data.entries.length>8||!Array.isArray(data.pairs))throw Error('Invalid race snapshot');
  const reference=validateTrackReference({trackId:data.trackId??'neon-rush',trackVersion:data.trackVersion});
  if(reference.trackId!==track.trackId||reference.trackVersion!==track.version)throw Error('Snapshot track mismatch');
  if(data.aiPolicyVersion!==undefined&&data.aiPolicyVersion!==AI_POLICY_VERSION)throw Error('Snapshot AI policy mismatch');
  const scenario=data.scenarioId!==undefined?validateScenario(data.scenarioId,data.scenarioVersion,track):null;
  if(data.scenarioVersion!==undefined&&!scenario)throw Error('Scenario ID missing');
  if(scenario&&(data.seed!==0||data.entries.length!==scenario.roster.length))throw Error('Invalid scenario roster');
  const result=Object.create(Race.prototype);result.track=track;result.scenario=scenario;result.scenarioId=scenario?.id??null;result.scenarioVersion=scenario?.version??null;result.seed=data.seed;result.time=data.time;result.done=data.done;result.events=[];result.pairs=new Set();
  for(const k of data.pairs){if(typeof k!=='string'||!/^([0-7]):([0-7])$/.test(k)||Number(k[0])>=Number(k[2])||Number(k[2])>=data.entries.length)throw Error('Invalid contact pair');result.pairs.add(k);}
  result.entries=data.entries.map((raw,id)=>{
   const m=version<5?{...raw,hp:raw?.status==='wrecked'?0:MAX_HP}:raw;
   if(!m||!range(m.hp,0,MAX_HP)||m.status==='wrecked'&&m.hp!==0||['active','ghost','finished'].includes(m.status)&&m.hp<=0||m.id!==id||!['active','ghost','wrecked','finished','dnf'].includes(m.status)||!range(m.scrape,0,2.5)||!range(m.stuck,0,6.01)||!range(m.timer,0,1.5)||!Number.isInteger(m.deaths)||m.deaths<0||!Number.isInteger(m.contacts)||m.contacts<0||!Number.isInteger(m.grid)||!range(m.grid,0,data.entries.length-1)||!range(m.lane,-5,5)||!range(m.laneHold,0,1.5)||!(m.launchAt===null||range(m.launchAt,0,LAUNCH.window))||!range(m.plannedLaunch,0,LAUNCH.window)||!range(m.launchRemaining,0,LAUNCH.boostTime)||!range(m.launchPower,0,.2)||!(m.finishTime===null||range(m.finishTime,0,data.time))||m.status==='finished'&&m.finishTime===null)throw Error('Invalid racer '+id);
   const c=new Vehicle(track),d=new Driver(track);Object.assign(c,id===0?primary:readVehicle(m.vehicle,version,track));Object.assign(d,id===0?primaryDriver:readDriver(m.driver,version,track,allowBoost));
   const racerId=m.racerId??id;if(!Number.isInteger(racerId)||!RACERS[racerId])throw Error('Invalid racer identity');
   if(m.passCooldown!==undefined&&!range(m.passCooldown,0,.8))throw Error('Invalid pass cooldown');
   const e=entry(id,c,d,racerId);for(const k of Object.keys(e))if(!['car','driver','name','number','symbol','color','tint','skill','style','telemetry'].includes(k)&&m[k]!==undefined)e[k]=m[k];
   if(m.telemetry){
    for(const key of ['decisions','routes','drifts','nitro'])if(!Array.isArray(m.telemetry[key])||m.telemetry[key].length>20000)throw Error('Invalid racer telemetry');
    for(const key of ['abortedPasses','recoveries','minimumHP'])if(!range(m.telemetry[key],0,key==='minimumHP'?MAX_HP:1e6))throw Error('Invalid racer telemetry');
    e.telemetry=structuredClone(m.telemetry);
   }
   if(scenario&&(e.racerId!==scenario.roster[id]||e.grid!==scenario.grid.indexOf(id)||e.plannedLaunch!==scenario.drivers[e.racerId].launch||e.launchAt!==null&&e.launchAt!==e.plannedLaunch))throw Error('Scenario driver mismatch');
   bindScenarioDriver(result,e);return e;
  });
  if(new Set(result.entries.map(e=>e.racerId)).size!==result.entries.length)throw Error('Duplicate racer identity');
  if(new Set(result.entries.map(e=>e.grid)).size!==result.entries.length)throw Error('Invalid starting grid');
  result.car=result.player.car;result.driver=result.player.driver;return result;
 }
}
