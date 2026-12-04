import {GAME_VERSION,compatibleGameVersion} from './version.mjs';
import {DT} from './physics.mjs';
import {Race,AI_POLICY_VERSION,racerSkill} from './race.mjs';
import {saveVehicle,saveDriver,readVehicle,readDriver} from './snapshot.mjs';
import {validateScenario} from './scenarios.mjs';

// Presentation is deliberately absent. Every saved frame is a real 120 Hz race state.
export const REPLAY_SCHEMA='nitro-fury.replay.v1';
export const SNAPSHOT_VERSION=6;
const clone=value=>JSON.parse(JSON.stringify(value));
const bounded=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const round=n=>{const value=Math.round(n*1000)/1000;return Object.is(value,-0)?0:value;};
const alive=e=>e.status==='active'||e.status==='ghost';
const key=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
const trackId=track=>track.trackId??'neon-rush';
const trackVersion=track=>track.version??1;
const scenarioGameVersion=(scenario,archived,current=GAME_VERSION)=>archived===current||scenario.version===1&&archived==='0.6.0';

export function raceRules(settings={}){
 for(const flag of ['drift','boost'])if(settings[flag]!==undefined&&typeof settings[flag]!=='boolean')throw Error('Invalid replay '+flag+' rule');
 const rules={laps:settings.laps??1,intensity:settings.intensity??.86,drift:settings.drift!==false,boost:settings.boost!==false,technique:settings.technique??'auto'};
 if(!Number.isInteger(rules.laps)||!bounded(rules.laps,1,5)||!bounded(rules.intensity,.35,1)||!['auto','ww','cww','wcw'].includes(rules.technique))throw Error('Invalid replay rules');
 return Object.freeze(rules);
}

export function raceMetadata(race,settings={}){
 const rules=raceRules(race.scenario?.rules??settings.rules??settings),gameVersion=settings.gameVersion??GAME_VERSION;
 if(race.scenarioId&&!scenarioGameVersion(race.scenario,gameVersion))throw Error('Authored replay requires its scenario-capable game version');
 return Object.freeze({gameVersion,snapshotVersion:SNAPSHOT_VERSION,aiPolicyVersion:AI_POLICY_VERSION,seed:race.seed,...(race.scenarioId?{scenarioId:race.scenarioId,scenarioVersion:race.scenarioVersion,title:race.scenario.title}:{}),trackId:trackId(race.track),trackVersion:trackVersion(race.track),raceNumber:String(settings.raceNumber??'1'),rules,
  racers:race.entries.map(e=>({id:e.id,racerId:e.racerId??e.id,name:e.name,number:e.number??e.id+1,symbol:e.symbol??'◆',color:e.color,style:e.style,skill:racerSkill(rules.intensity,e.skill),skillOffset:e.skill,grid:e.grid,plannedLaunch:e.plannedLaunch}))});
}

const TELEMETRY_LISTS=['decisions','routes','drifts','nitro'];
function checkpoint(race,encode){
 const saved=clone(race.save());
 if(encode)for(const entry of saved.entries)if(entry.telemetry)for(const field of TELEMETRY_LISTS)entry.telemetry[field]=entry.telemetry[field].map(encode);
 return {tick:Math.round(race.time/DT),version:SNAPSHOT_VERSION,telemetryEncoded:!!encode,race:saved,vehicle:clone(saveVehicle(race.car)),driver:clone(saveDriver(race.driver))};
}
function restoreFrame(track,frame,rules,records=[]){
 const vehicle=readVehicle(frame.vehicle,frame.version,track),driver=readDriver(frame.driver,frame.version,track,rules.boost);
 const saved=frame.telemetryEncoded?{...frame.race,entries:frame.race.entries.map(entry=>{
  if(!entry.telemetry)return entry;const telemetry={...entry.telemetry};
  for(const field of TELEMETRY_LISTS){if(!Array.isArray(telemetry[field]))throw Error('Invalid replay telemetry');telemetry[field]=telemetry[field].map(index=>{if(!Number.isInteger(index)||index<0||index>=records.length)throw Error('Invalid replay telemetry reference');return records[index];});}
  return {...entry,telemetry};
 })}:frame.race;
 return Race.restore(track,saved,vehicle,driver,rules.boost,frame.version);
}
function sector(track,car){const q=track.sectorAt?.(car.s);return q?.id??q?.name??car.roadId;}
function stateOf(race){const rank=race.rank();return new Map(race.entries.map(e=>[e.id,{id:e.id,road:e.car.roadId,sector:sector(race.track,e.car),sectorSince:race.time,lap:e.car.lap,s:e.car.s,progress:e.car.progress,x:e.car.x,y:e.car.y,z:e.car.z,speed:e.car.speed,rank:rank.findIndex(x=>x.id===e.id)+1,status:e.status,finish:e.finishTime,nitro:e.car.nitroCount,airborne:e.car.airborne,drift:e.car.driftActive,slip:e.car.slip,wallHits:e.car.wallHits,hp:e.hp}]));}

const TITLES={launch:'ออกตัวดี',alongside:'ตีคู่',overtake:'แซงบนถนน',shortcut_enter:'เข้าทางลัด',shortcut_exit:'กลับเข้าทางหลัก',jump:'กระโดด',landing:'ลงพื้น',nitro:'ใช้ไนโตร',drift:'ดริฟต์',loss_control:'เสียหลัก',contact:'รถแตะกัน',wall_pin:'ถูกเบียดติดกำแพง',finish:'เข้าเส้นชัย',close_finish:'เข้าเส้นชัยสูสี',sector_split:'ผ่านช่วงสนาม','route-decision':'เลือกเส้นทาง','pass-abort':'ยกเลิกการแซง',wreck:'รถเสียหาย',respawn:'กลับเข้าสนาม'};
const WEIGHTS={launch:3,alongside:5,overtake:9,shortcut_enter:7,shortcut_exit:8,jump:7,landing:5,nitro:4,drift:3,loss_control:7,contact:4,wall_pin:8,finish:7,close_finish:14,'route-decision':5,'pass-abort':6,wreck:8,respawn:3};
export const eventTitle=type=>TITLES[type]??type;

export class RaceReplay {
 constructor(track,metadata={},options={}){
  this.track=track;this.metadata={...metadata,rules:raceRules(metadata.rules??metadata)};this.interval=Math.max(1,Math.round((options.checkpointSeconds??2)/DT));
  this.frames=[];this.events=[];this.duration=0;this.lastTick=-1;this.previous=new Map();this.pairHistory=new Map();this.cooldowns=new Map();this.pending=[];this.lastRace=null;this.telemetryRecords=[];this.telemetryIndex=new Map();
 }
 capture(race){return checkpoint(race,item=>{const serialized=JSON.stringify(item);let index=this.telemetryIndex.get(serialized);if(index===undefined){index=this.telemetryRecords.length;this.telemetryRecords.push(item);this.telemetryIndex.set(serialized,index);}return index;});}
 get startTime(){return (this.frames[0]?.tick??0)*DT;}
 begin(race){
  if(race.track!==this.track)throw Error('Replay track mismatch');
  this.metadata=raceMetadata(race,this.metadata);this.telemetryRecords=[];this.telemetryIndex.clear();this.frames=[this.capture(race)];this.events=[];this.duration=race.time;this.lastTick=Math.round(race.time/DT);
  this.previous=stateOf(race);this.pairHistory.clear();this.cooldowns.clear();this.pending=[];this.lastRace=race;return this;
 }
 add(race,type,ids,details={},cooldown=0){
  ids=[...new Set(ids)].filter(id=>race.entries.some(e=>e.id===id));if(!ids.length)return null;
  const cooldownKey=type+':'+ids.join(':');if((this.cooldowns.get(cooldownKey)??-100)>race.time)return null;
  if(cooldown)this.cooldowns.set(cooldownKey,race.time+cooldown);
  if(this.events.length>=20000)return null;
  const atFinish=type==='finish'||type==='close_finish';
  const ordered=race.rank(),cars=ids.map(id=>{const e=race.entries.find(e=>e.id===id);return {id,name:e.name,number:e.number??e.id+1,rank:ordered.indexOf(e)+1,road:e.car.roadId,sector:sector(this.track,atFinish?{s:this.track.length-.01,roadId:'main'}:e.car),speedKmh:round(e.car.speed*3.6),progress:round(e.car.progress),nitro:e.car.nitroStock,hp:round(e.hp)};});
  const event={id:'e'+this.events.length,tick:Math.round(race.time/DT),time:race.time,type,title:eventTitle(type),cars:ids,sector:cars[0].sector,road:cars[0].road,before:cars,details:clone(details),after:null,weight:WEIGHTS[type]??3};
  this.events.push(event);this.pending.push(event);return event;
 }
 record(race,stepEvents=race.events??[]){
  if(!this.frames.length)this.begin(race);
  const tick=Math.round(race.time/DT);if(tick<=this.lastTick)return;
  if(tick!==this.lastTick+1)throw Error('Replay must observe every physics step');
  this.lastTick=tick;this.duration=race.time;this.lastRace=race;
  const current=stateOf(race);
  for(const e of race.entries){const c=e.car,p=this.previous.get(e.id);if(!p)continue;
   const observed=current.get(e.id);if(observed.sector===p.sector)observed.sectorSince=p.sectorSince;
   else this.add(race,'sector_split',[e.id],{sector:p.sector,lap:p.lap+1,seconds:race.time-p.sectorSince,exitKmh:round(c.speed*3.6)});
   if(race.time<=DT*1.5&&e.launchPower>=.12)this.add(race,'launch',[e.id],{power:e.launchPower,grid:e.grid+1});
   if(c.roadId!==p.road){const entering=c.roadId!=='main';this.add(race,entering?'shortcut_enter':'shortcut_exit',[e.id],{from:p.road,to:c.roadId,exitKmh:round(c.speed*3.6)});}
   if(c.airborne&&!p.airborne)this.add(race,'jump',[e.id],{speedKmh:round(c.speed*3.6)});
   if(!c.airborne&&p.airborne)this.add(race,'landing',[e.id],{clean:c.landingRemaining>0,exitKmh:round(c.speed*3.6)});
   if(c.nitroCount>p.nitro)this.add(race,'nitro',[e.id],{spent:c.nitroCount-p.nitro,stock:c.nitroStock});
   if(c.driftActive&&!p.drift&&c.speed>14)this.add(race,'drift',[e.id],{slipDegrees:round(Math.abs(c.slip)*180/Math.PI)},2);
   if((Math.abs(c.slip)>.55&&Math.abs(p.slip)<=.55&&c.speed>10)||c.wallHits>p.wallHits)this.add(race,'loss_control',[e.id],{wall:c.wallHits>p.wallHits,slipDegrees:round(Math.abs(c.slip)*180/Math.PI)},2);
   if(e.scrape>.7&&p.hp-e.hp>.05&&c.speed<12)this.add(race,'wall_pin',[e.id],{hp:round(e.hp)},4);
   if(e.finishTime!==null&&p.finish===null){this.add(race,'finish',[e.id],{finishTime:e.finishTime,position:race.rank().indexOf(e)+1});
    for(const other of race.entries){if(other===e||other.finishTime===null)continue;const gap=Math.abs(e.finishTime-other.finishTime);if(gap<=.75)this.add(race,'close_finish',[other.id,e.id],{gapSeconds:gap,positions:[race.rank().indexOf(other)+1,race.rank().indexOf(e)+1]},10);}
   }
  }
  for(let i=0;i<race.entries.length;i++)for(let j=i+1;j<race.entries.length;j++){
   const a=race.entries[i],b=race.entries[j],pa=this.previous.get(a.id),pb=this.previous.get(b.id),ca=a.car,cb=b.car,k=key(a.id,b.id);
   const shared=alive(a)&&alive(b)&&ca.roadId===cb.roadId&&pa?.road===pb?.road&&pa?.road===ca.roadId&&Math.abs(ca.y-cb.y)<1.4&&ca.lap===cb.lap;
   if(!shared){this.pairHistory.delete(k);continue;}
   const road=this.track.road(ca.roadId),q=road.at(ca.roadS),dx=cb.x-ca.x,dz=cb.z-ca.z,along=dx*Math.sin(q.yaw)+dz*Math.cos(q.yaw),lateral=Math.abs(dx*q.rx+dz*q.rz),distance=Math.hypot(dx,dz);
   let roadGap=cb.roadS-ca.roadS;if(road.closed&&Math.abs(roadGap)>road.length/2)roadGap-=Math.sign(roadGap)*road.length;
   if(distance>45||Math.abs(roadGap)>45){this.pairHistory.delete(k);continue;}
   if(Math.abs(roadGap)<7&&Math.abs(along)<5.2&&lateral>1.45&&lateral<q.width&&ca.speed>8&&cb.speed>8)this.add(race,'alongside',[a.id,b.id],{distance:round(distance)},4);
   let h=this.pairHistory.get(k);
   // Ordering comes from arc length on this exact road, not the tangent at a
   // curved corner. Close opposing hairpin arms cannot masquerade as a pass.
   const sign=Math.abs(roadGap)>2.5?Math.sign(roadGap):0;
   if(!h){h={sign,since:race.time,road:ca.roadId};this.pairHistory.set(k,h);}
   else if(sign&&h.sign&&sign!==h.sign){
    if(race.time-h.since<=8&&ca.speed>5&&cb.speed>5){const overtaker=sign<0?a:b,passed=sign<0?b:a;this.add(race,'overtake',[overtaker.id,passed.id],{sameRoad:true,distance:round(distance),distanceAlongRoad:round(Math.abs(roadGap))},2);}
    h.sign=sign;h.since=race.time;
   }else if(sign&&!h.sign){h.sign=sign;h.since=race.time;}
   // Keep the same-road encounter fresh while trailing. Fork rank changes are never passes.
   if(sign&&sign===h.sign&&Math.abs(roadGap)>8)h.since=race.time;
  }
  // Continuous surface samples drive contact particles at physics rate. They
  // regenerate on replay and are not editorial events or scored history.
  for(const e of stepEvents){if(['finish','surface-contact'].includes(e.type))continue;const ids=e.cars??(Number.isInteger(e.a)?[e.a,e.b]:[e.id]);this.add(race,e.type,ids,{...e},e.type==='contact'?1:0);}
  this.settleOutcomes(race,race.done);
  if(tick-this.frames.at(-1).tick>=this.interval||race.done)this.frames.push(this.capture(race));
  this.previous=current;
 }
 settleOutcomes(race,all=false){
  const rank=race.rank();this.pending=this.pending.filter(event=>{
   if(!all&&race.time-event.time<3)return true;
   event.after={time:race.time,cars:event.cars.map(id=>{const e=race.entries.find(x=>x.id===id),before=event.before.find(x=>x.id===id);return {id,rank:rank.indexOf(e)+1,rankChange:before.rank-rank.indexOf(e)-1,speedKmh:round(e.car.speed*3.6),progressGain:round(e.car.progress-before.progress),road:e.car.roadId,status:e.status,finishTime:e.finishTime};})};return false;
  });
 }
 seek(seconds){
  if(!this.frames.length)throw Error('Replay has not started');
  const target=Math.max(this.frames[0].tick,Math.min(this.lastTick,Math.round(Number(seconds)/DT)));
  if(!Number.isFinite(target))throw Error('Invalid replay time');
  const frame=this.frames.findLast(f=>f.tick<=target),race=restoreFrame(this.track,frame,this.metadata.rules,this.telemetryRecords);
  for(let step=frame.tick;step<target&&!race.done;step++)race.step(DT,this.metadata.rules);
  return race;
 }
 highlights(){return buildHighlights(this.events,this.duration,this.startTime);}
 timeline(){return {schema:'nitro-fury.timeline.v1',metadata:clone(this.metadata),startTime:this.startTime,duration:this.duration,events:clone(this.events),shots:this.highlights()};}
 save(){return {schema:REPLAY_SCHEMA,metadata:clone(this.metadata),interval:this.interval,duration:this.duration,lastTick:this.lastTick,telemetryRecords:clone(this.telemetryRecords),frames:clone(this.frames),events:clone(this.events),observer:{previous:clone([...this.previous]),pairHistory:clone([...this.pairHistory]),cooldowns:clone([...this.cooldowns])}};}
 exportJSON({timelineOnly=false}={}){return JSON.stringify(timelineOnly?this.timeline():this.save(),null,2);}
 static restore(track,data,{gameVersion=GAME_VERSION}={}){
  if(!data||data.schema!==REPLAY_SCHEMA||!compatibleGameVersion(data.metadata?.gameVersion,gameVersion)||data.metadata?.aiPolicyVersion!==AI_POLICY_VERSION)throw Error('Replay game or AI policy version mismatch');
  if(data.metadata.trackId!==trackId(track)||data.metadata.trackVersion!==trackVersion(track))throw Error('Replay track version mismatch');
  if(data.metadata.scenarioId){const scenario=validateScenario(data.metadata.scenarioId,data.metadata.scenarioVersion,track);if(!scenarioGameVersion(scenario,data.metadata.gameVersion,gameVersion)||data.metadata.seed!==0||JSON.stringify(raceRules(data.metadata.rules))!==JSON.stringify(raceRules(scenario.rules)))throw Error('Replay scenario rules or version mismatch');}
  else if(data.metadata.scenarioVersion!==undefined)throw Error('Invalid replay scenario reference');
  if(!Number.isInteger(data.metadata.seed)||!bounded(data.metadata.seed,0,2**32-1)||!Number.isInteger(data.interval)||!bounded(data.interval,120,1200)||!Number.isInteger(data.lastTick)||!bounded(data.lastTick,0,216000)||!bounded(data.duration,0,1800.1)||Math.abs(data.duration/DT-data.lastTick)>.01||!Array.isArray(data.frames)||!data.frames.length||data.frames.length>1802||!Array.isArray(data.events)||data.events.length>20000)throw Error('Invalid replay archive');
  const replay=new RaceReplay(track,data.metadata,{checkpointSeconds:data.interval*DT});let last=-1;
  if(!Array.isArray(data.telemetryRecords)||data.telemetryRecords.length>200000||data.telemetryRecords.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid replay telemetry records');
  replay.telemetryRecords=clone(data.telemetryRecords);replay.telemetryIndex=new Map(replay.telemetryRecords.map((item,index)=>[JSON.stringify(item),index]));
  for(const frame of data.frames){if(!Number.isInteger(frame.tick)||frame.tick<=last||frame.tick>data.lastTick||frame.version!==SNAPSHOT_VERSION||Math.abs(frame.race?.time/DT-frame.tick)>.01||frame.race?.seed!==data.metadata.seed||(frame.race?.scenarioId??null)!==(data.metadata.scenarioId??null)||(frame.race?.scenarioVersion??null)!==(data.metadata.scenarioVersion??null))throw Error('Invalid replay checkpoint');restoreFrame(track,frame,replay.metadata.rules,replay.telemetryRecords);last=frame.tick;}
  const first=data.frames[0].race;
  if(!Array.isArray(data.metadata.racers)||data.metadata.racers.length!==first.entries.length||data.metadata.racers.some((e,i)=>!e||e.id!==i||e.racerId!==(first.entries[i].racerId??i)||e.grid!==first.entries[i].grid||e.plannedLaunch!==first.entries[i].plannedLaunch))throw Error('Invalid replay roster');
  const ids=new Set(data.frames[0].race.entries.map(e=>e.id));
  for(const event of data.events)if(!event||!bounded(event.time,0,data.duration)||!Number.isInteger(event.tick)||Math.abs(event.time/DT-event.tick)>.01||typeof event.type!=='string'||!Array.isArray(event.cars)||!event.cars.every(id=>ids.has(id))||!Array.isArray(event.before)||!bounded(event.weight,0,100))throw Error('Invalid replay event');
  replay.frames=clone(data.frames);replay.events=clone(data.events);replay.duration=data.duration;replay.lastTick=data.lastTick;
  const end=replay.seek(data.duration);replay.previous=stateOf(end);replay.lastRace=end;replay.pending=replay.events.filter(e=>!e.after);
  if(data.observer){
   const observer=data.observer;
   if(!Array.isArray(observer.previous)||observer.previous.length!==ids.size||!Array.isArray(observer.pairHistory)||observer.pairHistory.length>28||!Array.isArray(observer.cooldowns)||observer.cooldowns.length>1000)throw Error('Invalid replay observer');
   const previous=new Map();for(const row of observer.previous){if(!Array.isArray(row)||row.length!==2||!ids.has(row[0])||previous.has(row[0])||!row[1]||row[1].id!==row[0])throw Error('Invalid replay observer car');const state=row[1],actual=replay.previous.get(row[0]);for(const field of Object.keys(actual))if(field!=='sectorSince'&&state[field]!==actual[field])throw Error('Replay observer pose mismatch');if(!bounded(state.sectorSince,0,data.duration))throw Error('Invalid replay sector timer');previous.set(row[0],clone(state));}
   for(const [pair,state] of observer.pairHistory){if(typeof pair!=='string'||!/^([0-7]):([0-7])$/.test(pair)||!ids.has(Number(pair[0]))||!ids.has(Number(pair[2]))||!state||![-1,0,1].includes(state.sign)||!bounded(state.since,0,data.duration)||!track.road(state.road))throw Error('Invalid replay pass observer');}
   for(const [name,until] of observer.cooldowns)if(typeof name!=='string'||name.length>100||!bounded(until,0,data.duration+15))throw Error('Invalid replay event cooldown');
   replay.previous=previous;replay.pairHistory=new Map(clone(observer.pairHistory));replay.cooldowns=new Map(clone(observer.cooldowns));
  }
  return replay;
 }
 static importJSON(track,text,options){if(typeof text!=='string'||text.length>32*1024*1024)throw Error('Replay file is too large');return RaceReplay.restore(track,JSON.parse(text),options);}
}

function shortcutStories(events,duration,startTime){
 const decisions=new Map(),open=new Map(),byCar=new Map(),journeys=[],consumed=new Set();
 for(const event of events){
  for(const id of event.cars){const list=byCar.get(id)??[];list.push(event);byCar.set(id,list);}
  // A route visit is a physical transition of one car. Pair that car and road,
  // not two nearby timestamps or two cars choosing the same junction.
  if(event.cars.length!==1)continue;
  const id=event.cars[0],details=event.details??{};
  if(event.type==='route-decision'&&typeof details.roadId==='string')decisions.set(id+':'+details.roadId,event);
  if(event.type==='shortcut_enter'){
   const road=details.to??event.road;if(typeof road!=='string'||road==='main')continue;
   const decision=decisions.get(id+':'+road);decisions.delete(id+':'+road);
   open.set(id,{id,road,entry:event,decision:decision?.details?.choice==='cut'?decision:null});
  }else if(event.type==='shortcut_exit'){
   const visit=open.get(id);if(!visit||details.from!==visit.road||details.to!=='main'||event.time<visit.entry.time)continue;
   open.delete(id);journeys.push({...visit,exit:event});
  }
 }
 const shots=journeys.map(({id,road,entry,exit,decision})=>{
  const first=decision??entry,start=Math.max(startTime,first.time-3),end=Math.min(duration,Math.max(exit.time+4,exit.after?.time??0));
  const related=(byCar.get(id)??[]).filter(e=>e.time>=first.time&&e.time<=end);
  for(const event of [decision,entry,exit])if(event)consumed.add(event.id);
  return {id:'shot-route-'+entry.id,start,end,time:entry.time,title:'เข้าทางลัด → กลับเข้าทางหลัก',cars:[id],relatedCars:[...new Set(related.flatMap(e=>e.cars))],events:related.map(e=>e.id),types:[...new Set(related.map(e=>e.type))],sector:entry.sector,
   score:round(Math.max(entry.weight,exit.weight)+.5+Number(!!decision)*.25),outcome:exit.after,
   details:{roadId:road,entryTime:entry.time,exitTime:exit.time,seconds:round(exit.time-entry.time),entryKmh:entry.details?.exitKmh??entry.before?.[0]?.speedKmh,exitKmh:exit.details?.exitKmh??exit.before?.[0]?.speedKmh},
   story:{kind:'shortcut',car:id,roadId:road,decisionEvent:decision?.id??null,entryEvent:entry.id,exitEvent:exit.id}};
 });
 return {shots,consumed};
}

export function buildHighlights(events,duration,startTime=0){
 // A quiet shortcut may take longer than the generic 2.5 s event window. Its
 // decision, physical entry and matching exit are one story regardless of that
 // silence. The outro and outcome belong to the exit, not the entry's midpoint.
 const routes=shortcutStories(events,duration,startTime);
 const groups=[];
 for(const event of events){
  if(routes.consumed.has(event.id))continue;
  const matching=groups.findLast(s=>event.time-s.last<=2.5&&event.time-s.first<=14&&event.cars.some(id=>s.cars.includes(id)));
  if(matching){matching.events.push(event.id);matching.types.push(event.type);matching.cars=[...new Set([...matching.cars,...event.cars])];matching.last=event.time;matching.weight=Math.max(matching.weight,event.weight)+.25;matching.keyEvent=event.weight>=matching.keyWeight?event:matching.keyEvent;matching.keyWeight=Math.max(matching.keyWeight,event.weight);}
  else groups.push({first:event.time,last:event.time,events:[event.id],types:[event.type],cars:[...event.cars],weight:event.weight,keyWeight:event.weight,keyEvent:event});
 }
 return [...groups.map((s,i)=>({id:'shot-'+i,start:Math.max(startTime,s.first-3),end:Math.min(duration,s.last+4),time:s.keyEvent.time,title:s.keyEvent.title,cars:s.keyEvent.cars,relatedCars:s.cars,events:s.events,types:[...new Set(s.types)],sector:s.keyEvent.sector,score:round(s.weight),outcome:s.keyEvent.after,details:s.keyEvent.details})),...routes.shots].sort((a,b)=>b.score-a.score||a.start-b.start);
}
