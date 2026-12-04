import {clamp,lerp} from './physics.mjs';
import {RACE_ONE as RACE_ONE_V1,bindScenarioDriver as bindV1,scenarioCommand as commandV1} from './scenarios-v1.mjs';

// Authored driving instructions, not a random-number recipe. Every car has an
// explicit grid slot, launch press, route, road-relative line and pace for the
// entire lap. The controller only supplies normal steering/pedal/boost inputs;
// positions, collisions, damage, checkpoints and finishing times remain physical.
export const RACE_ONE_ID='race-one';
export const RACE_ONE_VERSION=2;
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const stations=[0,55,110,175,270,410,550,760,970,1190,1350,1610,1780,1950,2135,2340,2537];
const lane=(values)=>stations.map((s,i)=>[s,values[i]]);
const pace=(values)=>stations.map((s,i)=>[s,values[i]]);
// Each encounter is a complete, single intention with a build-up and release.
// Drivers react to their named rival's real position. No random steering noise,
// hidden catch-up force or scripted pose is involved.
const move=(id,start,end,rival,kind,side,push=0)=>({id,start,end,rival,kind,side,push});
const driving=[
 {character:'ยืนไลน์ ไม่ยอมถอย',moves:[move('brake-counter',285,480,2,'defend',-1,.8),move('sky-merge',765,940,3,'switchback',-1,2.4),move('descent-fight',1260,1640,1,'defend',-1,1),move('harbor-pressure',1740,1900,6,'defend',-1,.9)]},
 {character:'หลอกเบรกแล้วสวนกลับ',moves:[move('brake-counter',295,485,0,'switchback',1,1.9),move('descent-fight',1250,1640,0,'late-brake',1,3.4),move('harbor-pressure',1740,1890,7,'switchback',1,2.2)]},
 {character:'ไล่จี้ เบรกลึก แทรกด้านใน',moves:[move('brake-counter',280,485,0,'late-brake',-1,3.5),move('sky-merge',765,955,3,'defend',-1,2.2),move('final-sprint',2300,2537,3,'pressure',-1,5.1)]},
 {character:'ท้ายปัด ขวางไลน์แล้วกดหนี',moves:[move('brake-counter',285,480,1,'pressure',1,2.7),move('sky-merge',765,955,2,'pressure',1,4),move('descent-fight',1570,1710,2,'defend',1,.8),move('final-sprint',2300,2537,2,'defend',1,.7)]},
 {character:'เสี่ยงกระโดดแล้วเร่งออก',moves:[move('brake-counter',285,485,6,'switchback',-1,1.5),move('bridge-attack',995,1200,7,'jump',1,3),move('harbor-pressure',1735,1900,6,'pressure',-1,2.7)]},
 {character:'ซุ่มท้าย รอช่องสวน',moves:[move('brake-counter',285,480,7,'pressure',1,2.5),move('sky-merge',765,955,6,'switchback',1,2.1),move('cargo-gamble',1800,1888,6,'pressure',1,3.2),move('final-sprint',2340,2537,7,'pressure',1,3.3)]},
 {character:'บุกเบียด ดันคู่แข่งออกนอกไลน์',moves:[move('brake-counter',280,480,4,'pressure',-1,2.8),move('sky-merge',765,955,7,'pressure',-1,3),move('harbor-pressure',1740,1900,0,'late-brake',-1,3.2),move('cargo-gamble',1900,2120,5,'defend',-1,1.6)]},
 {character:'โยกหลอกแล้วเร่งสวน',moves:[move('brake-counter',285,480,5,'defend',1,1),move('sky-merge',765,955,6,'switchback',1,2.4),move('bridge-attack',995,1200,4,'pressure',-1,2.6),move('harbor-pressure',1740,1900,1,'pressure',1,3)]}
];
const driver=(id,launch,lanes,speeds,cuts,drift=true)=>({id,launch,line:lane(lanes),pace:pace(speeds),cuts,drift,...driving[id]});
export const RACE_ONE=freeze({
 id:RACE_ONE_ID,version:RACE_ONE_VERSION,title:'การแข่ง1',trackId:'neon-rush',laps:1,
 rules:{laps:1,intensity:1,drift:true,boost:true,technique:'auto'},
 roster:[0,1,2,3,4,5,6,7],grid:[0,1,2,3,4,7,6,5],
 drivers:[
  driver(0,.78,[-2.15,-2.0,-.86,-.86,-3.2,-2.4,-2.2,-2.0,-2.5,-2.5,-1.0,-2.5,-3.1,-1.6,-4.9,-3.2,-2.0],[1,.98,.92,.93,1,.96,.96,1,1,.95,1.02,.94,1,.98,1.02,1.08,1.08],{'sky-link':false,'inside-cut':false,'cargo-alley':false}),
  driver(1,.80,[2.15,2.0,.86,.86,3.2,2.2,1.8,1.7,-2.5,-1.7,.8,2.5,3.2,1.8,4.9,2.3,2.0],[1,.98,.92,.93,.99,1,.94,.94,.88,1.02,.98,.96,.96,1.04,1,.98,1.02],{'sky-link':false,'inside-cut':false,'cargo-alley':false},false),
  driver(2,.765,[-2.15,-3.6,-4.4,-4.4,-3.9,-2.8,0,0,-2.5,-2.8,-3.5,-2.0,-3.8,-2.3,-4.9,-1.8,-1.0],[1.05,1.04,1.06,1.03,1.03,.96,1.02,.91,.93,.98,.91,.98,1.04,.92,.97,1.05,1.07],{'sky-link':true,'inside-cut':false,'cargo-alley':false}),
  driver(3,.795,[2.15,3.6,4.4,4.4,3.9,2.4,0,0,-2.5,1.8,0,0,2.9,2.2,4.9,1.8,1.0],[1.04,1.02,1.03,1.05,.98,1.03,.99,.94,.94,1,.98,1.02,.92,1.04,.96,.83,.96],{'sky-link':true,'inside-cut':true,'cargo-alley':false}),
  driver(4,.775,[-2.15,-3.2,-3.0,-3.0,-2.7,-1.7,-2.0,-1.6,3.8,3.8,-1.5,-2.5,-1.9,-1.6,-4.9,-3.5,-2.7],[1.03,.97,.98,.99,.96,.97,1.04,1.07,1.08,1.04,.94,1.02,.96,1.01,1.03,1.07,1.09],{'sky-link':false,'inside-cut':false,'cargo-alley':false}),
  driver(5,.81,[2.15,3.1,3.1,3.1,2.8,1.8,2.0,1.8,-2.5,-2.0,2.5,2.4,3.4,0,0,3.0,2.8],[1,.98,.98,1,.96,.97,.98,1.02,1.02,.98,.99,1.04,.82,.82,1.02,1.06,1.07],{'sky-link':false,'inside-cut':false,'cargo-alley':true},false),
  driver(6,.77,[-2.15,-1.3,-2.1,-2.3,-2.9,-2.1,-2.7,-2.1,-2.5,-1.9,-2.6,-2.4,-2.3,-2.6,-4.9,-2.5,-1.5],[1.02,1.02,1.01,1.04,1.01,.97,.99,.98,.95,.96,1.03,.99,1.05,1.07,1.03,1.04,1.06],{'sky-link':false,'inside-cut':false,'cargo-alley':false}),
  driver(7,.785,[2.15,1.3,2.1,2.3,2.9,2.1,2.7,2.1,-2.5,-2.2,2.6,2.4,2.3,2.1,4.9,2.5,1.5],[1.02,1.02,1.02,1.04,1.01,.98,1.03,1.04,1.06,1.04,1,.98,1.03,1.02,.99,1.08,1.08],{'sky-link':false,'inside-cut':false,'cargo-alley':false},false)
 ],
 beats:[
  {id:'launch-duel',title:'ออกตัวเบียดคู่',ids:[0,1],camera:'side',start:40,end:240,referenceId:0},
  {id:'brake-counter',title:'เบียดเข้าโค้ง • เสียอาการ',ids:[0,6],camera:'pair',start:285,end:485,referenceId:0},
  {id:'sky-split',title:'แยกไลน์บนทางยกระดับ',ids:[2,3],camera:'trackside',start:560,end:760,referenceId:2},
  {id:'sky-merge',title:'ตีคู่ • ปิดทางหนี',ids:[2,3],camera:'side',start:765,end:955,referenceId:3},
  {id:'bridge-attack',title:'ชิงจังหวะบนสะพาน',ids:[4,7],camera:'pair',start:960,end:1200,referenceId:4},
  {id:'descent-fight',title:'เบรกสวน • ดวลโค้งลงเมือง',ids:[1,2],camera:'pair',start:1465,end:1660,referenceId:1},
  {id:'harbor-pressure',title:'ไล่จี้ • ชิงด้านใน',ids:[0,6],camera:'pair',start:1740,end:1900,referenceId:6},
  {id:'cargo-gamble',title:'แย่งทางออกท่าเรือ',ids:[6,5],camera:'side',start:1900,end:2130,referenceId:6},
  {id:'final-sprint',title:'สปรินต์เข้าเส้นชัย',ids:[2,3],camera:'chase',start:2340,end:2537,referenceId:2}
 ]
});
export const SCENARIOS=Object.freeze([RACE_ONE]);
// Existing v1 recordings keep their exact driving script; new races use v2.
export function getScenario(id=RACE_ONE_ID,version){
 const current=SCENARIOS.find(s=>s.id===id);if(!current)throw Error('Unknown race scenario '+id);
 const scenario=version===undefined||version===current.version?current:version===1&&id===RACE_ONE_ID?RACE_ONE_V1:null;
 if(!scenario)throw Error('Unsupported race scenario version');return scenario;
}
export function validateScenario(id,version,track){const scenario=getScenario(id,version);if(track.trackId!==scenario.trackId)throw Error('Scenario track mismatch');return scenario;}
function keyAt(keys,station){let i=keys.findIndex(([s])=>s>=station);if(i<=0)return keys[i<0?keys.length-1:0][1];const [a,x]=keys[i-1],[b,y]=keys[i],u=clamp((station-a)/(b-a),0,1),t=u*u*(3-2*u);return lerp(x,y,t);}
export function scenarioBeat(race){if(!race.scenario)return null;for(const beat of race.scenario.beats){const e=race.entries.find(e=>e.racerId===beat.referenceId);if(e&&e.finishTime===null&&e.car.s>=beat.start&&e.car.s<beat.end)return {...beat,station:e.car.s};}return null;}
function baseLane(race,e){
 const c=e.car,plan=race.scenario.drivers[e.racerId],track=race.track;
 const fork=track.branches.find(r=>plan.cuts[r.id]&&c.s>=r.entry-70&&c.s<=r.exit+20);
 if(fork)return e.racerId===3?.4:-.4;
 if(track.island&&c.s>track.island.start-90&&c.s<track.island.end+18)return e.racerId%2===0?-4.9:4.9;
 if(track.jump&&c.s>track.jump.start-65&&c.s<track.jump.end+65)return e.racerId===4?track.jump.offset+1.1:-2.5;
 return keyAt(plan.line,c.s);
}
export function bindScenarioDriver(race,e){
 if(race.scenario?.version===1)return bindV1(race,e);
 // Bind again after restore. No closure state or hidden random state is needed;
 // all continuing control state is in the normal saved Driver/Vehicle fields.
 delete e.driver.chooseCut;delete e.driver.lineOffset;
 if(!race.scenario)return;
 const plan=race.scenario.drivers[e.racerId];
 e.driver.chooseCut=(car,road)=>plan.cuts[road.id]===true;
 e.driver.lineOffset=()=>scenarioIntent(race,e).lane;
}
function envelope(u){return Math.min(1,u/.16,(1-u)/.18);}
function protectedLine(race,e){
 const {car:c}=e,track=race.track,plan=race.scenario.drivers[e.racerId];
 return c.roadId!=='main'||track.branches.some(r=>plan.cuts[r.id]&&c.s>=r.entry-90&&c.s<=r.exit+25)||
  !!track.island&&c.s>track.island.start-90&&c.s<track.island.end+22||
  !!track.jump&&c.s>track.jump.start-65&&c.s<track.jump.end+65;
}
export function scenarioIntent(race,e){
 const c=e.car,plan=race.scenario?.drivers[e.racerId];
 if(!plan||race.scenario.version===1)return null;
 const road=race.track.road(c.roadId),q=road.at(c.roadS),base=baseLane(race,e),move=plan.moves.find(m=>c.s>=m.start&&c.s<m.end);
 const result={lane:base,push:0,kind:'line',rivalId:null,beatId:null,phase:0,commitment:0};
 if(!move)return result;
 const u=clamp((c.s-move.start)/(move.end-move.start),0,1),weight=Math.max(0,envelope(u));
 Object.assign(result,{kind:move.kind,rivalId:move.rival,beatId:move.id,phase:u,commitment:weight});
 if(move.kind==='jump'){result.push=move.push*weight;return result;}
 if(protectedLine(race,e))return result;
 const rival=race.entries.find(o=>o.racerId===move.rival&&o.finishTime===null);
 if(!rival||rival.car.roadId!==c.roadId||Math.abs(rival.car.y-c.y)>3)return result;
 const o=rival.car,dx=o.x-c.x,dz=o.z-c.z,front=dx*Math.sin(q.yaw)+dz*Math.cos(q.yaw),side=dx*q.rx+dz*q.rz;
 if(Math.abs(front)>65||Math.abs(side)>14)return result;
 const own=(c.x-q.x)*q.rx+(c.z-q.z)*q.rz,rivalLane=own+side;
 const reach=clamp(1-(Math.abs(front)-18)/47,0,1),engaged=weight*reach;
 let aim=base,push=move.push;
 if(move.kind==='defend'){
  // One deliberate block, then leave a car-width for the counterattack.
  const block=u<.58?.72:2.7;
  if(front<6&&front>-30)aim=rivalLane+move.side*block;
  push=front>5?move.push*1.4:move.push*.4;
 }else if(move.kind==='switchback'){
  const feint=u<.32?move.side*3.5:u<.66?-move.side*2.5:move.side*.85;
  aim=rivalLane+feint;
  push*=u<.32?.25:u<.68?1.25:.7;
 }else if(move.kind==='late-brake'){
  // Carry speed on entry, show a real overstep, then brake and cut back.
  const reachInside=u<.47?move.side*2.0:u<.72?-move.side*2.7:move.side*1.1;
  aim=rivalLane+reachInside;
  push*=u<.48?1.2:u<.68?-.8:.6;
 }else{
  // Draft, pull alongside, lean on the door, then separate cleanly.
  const gap=u<.25?.18:u<.58?2.45:u<.80?1.55:3.15;
  aim=rivalLane+move.side*gap;
  push*=front>3?1.2:front< -6?.25:.6;
 }
 // Tactics are road-relative, with a continuous join back to the authored line.
 result.lane=lerp(base,clamp(aim,-q.width/2+1.5,q.width/2-1.5),engaged);
 result.push=push*weight*(front> -12?1:.25);
 result.front=front;result.side=side;
 return result;
}
export function scenarioCommand(race,e,dt,options={}){
 if(race.scenario?.version===1)return commandV1(race,e,dt,options);
 const c=e.car,plan=race.scenario.drivers[e.racerId],road=race.track.road(c.roadId),q=road.at(c.roadS),intent=scenarioIntent(race,e);
 let maxSpeed=q.speed*keyAt(plan.pace,c.s),contactCap=Infinity;
 for(const other of race.entries){if(other===e||!['active','ghost'].includes(other.status)||other.car.roadId!==c.roadId)continue;
  const o=other.car,dx=o.x-c.x,dz=o.z-c.z,front=dx*Math.sin(q.yaw)+dz*Math.cos(q.yaw),side=dx*q.rx+dz*q.rz;
  if(front>0&&front<7.2&&Math.abs(side)<1.9&&Math.abs(o.y-c.y)<1.4){
   const pressing=other.racerId===intent.rivalId&&intent.commitment>.3&&intent.kind!=='defend';
   const closing=pressing?clamp((front-3.6)*1.7,1.1,5.2):clamp((front-4.1)*1.4,.35,3.8);
   contactCap=Math.min(contactCap,Math.max(2,o.speed+closing));
  }
 }
 const approach=race.track.branches.some(fork=>fork.id==='cargo-alley'&&plan.cuts[fork.id]&&c.s>fork.entry-95&&c.s<fork.entry+30);
 const traffic={offset:intent.lane,maxSpeed:Math.min(maxSpeed,contactCap),sideClear:true,driftAllowed:!approach,cutPenalty:0,mergeRisk:0};
 const base=e.driver.update(c,dt,{...options,intensity:1,style:e.style,drift:plan.drift&&!approach,boost:true,technique:'auto',laps:race.scenario.laps,traffic});
 if(!intent.push)return base;
 const target=clamp(Math.min(base.targetSpeed+intent.push,contactCap,maxSpeed+Math.max(0,intent.push)),5,88),error=target-c.speed;
 const command={...base,targetSpeed:target,throttle:clamp(.14+error*.22,0,1),brake:clamp(-error*.17,0,.94)};
 // Contact visibly upsets the car; the driver gathers it before reattacking.
 // This is countersteer/throttle control, with no direct pose or velocity edit.
 if(c.wallImpact>.1||Math.abs(c.slip)>.36){command.drift=false;command.throttle=Math.min(command.throttle,.58);command.brake=Math.min(command.brake,.18);}
 return command;
}
