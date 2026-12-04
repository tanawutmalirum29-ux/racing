import {clamp,lerp} from './physics.mjs';

// Authored driving instructions, not a random-number recipe. Every car has an
// explicit grid slot, launch press, route, road-relative line and pace for the
// entire lap. The controller only supplies normal steering/pedal/boost inputs;
// positions, collisions, damage, checkpoints and finishing times remain physical.
export const RACE_ONE_ID='race-one';
export const RACE_ONE_VERSION=1;
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const stations=[0,55,110,175,270,410,550,760,970,1190,1350,1610,1780,1950,2135,2340,2537];
const lane=(values)=>stations.map((s,i)=>[s,values[i]]);
const pace=(values)=>stations.map((s,i)=>[s,values[i]]);
const driver=(id,launch,lanes,speeds,cuts,drift=true)=>({id,launch,line:lane(lanes),pace:pace(speeds),cuts,drift});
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
  {id:'sky-split',title:'แยกไลน์บนทางยกระดับ',ids:[2,3],camera:'trackside',start:560,end:760,referenceId:2},
  {id:'bridge-attack',title:'ชิงจังหวะบนสะพาน',ids:[4,7],camera:'pair',start:960,end:1200,referenceId:4},
  {id:'descent-fight',title:'ดวลโค้งลงเมือง',ids:[0,1],camera:'pair',start:1300,end:1620,referenceId:0},
  {id:'cargo-gamble',title:'แย่งทางออกท่าเรือ',ids:[6,5],camera:'side',start:1900,end:2130,referenceId:6},
  {id:'final-sprint',title:'สปรินต์เข้าเส้นชัย',ids:[2,3],camera:'chase',start:2340,end:2537,referenceId:2}
 ]
});
export const SCENARIOS=Object.freeze([RACE_ONE]);
export function getScenario(id=RACE_ONE_ID){const scenario=SCENARIOS.find(s=>s.id===id);if(!scenario)throw Error('Unknown race scenario '+id);return scenario;}
export function validateScenario(id,version,track){const scenario=getScenario(id);if(version!==scenario.version)throw Error('Unsupported race scenario version');if(track.trackId!==scenario.trackId)throw Error('Scenario track mismatch');return scenario;}
function keyAt(keys,station){let i=keys.findIndex(([s])=>s>=station);if(i<=0)return keys[i<0?keys.length-1:0][1];const [a,x]=keys[i-1],[b,y]=keys[i],u=clamp((station-a)/(b-a),0,1),t=u*u*(3-2*u);return lerp(x,y,t);}
export function scenarioBeat(race){if(!race.scenario)return null;for(const beat of race.scenario.beats){const e=race.entries.find(e=>e.racerId===beat.referenceId);if(e&&e.finishTime===null&&e.car.s>=beat.start&&e.car.s<beat.end)return {...beat,station:e.car.s};}return null;}
function authoredLane(race,e){
 const c=e.car,plan=race.scenario.drivers[e.racerId],track=race.track;
 const fork=track.branches.find(r=>plan.cuts[r.id]&&c.s>=r.entry-70&&c.s<=r.exit+20);
 if(fork)return e.racerId===3?.4:-.4;
 if(track.island&&c.s>track.island.start-90&&c.s<track.island.end+18)return e.racerId%2===0?-4.9:4.9;
 if(track.jump&&c.s>track.jump.start-65&&c.s<track.jump.end+65)return e.racerId===4?track.jump.offset+1.1:-2.5;
 return keyAt(plan.line,c.s);
}
export function bindScenarioDriver(race,e){
 // Bind again after restore. No closure state or hidden random state is needed;
 // all continuing control state is in the normal saved Driver/Vehicle fields.
 delete e.driver.chooseCut;delete e.driver.lineOffset;
 if(!race.scenario)return;
 const plan=race.scenario.drivers[e.racerId];
 e.driver.chooseCut=(car,road)=>plan.cuts[road.id]===true;
 e.driver.lineOffset=()=>authoredLane(race,e);
}
export function scenarioCommand(race,e,dt,options={}){
 const c=e.car,plan=race.scenario.drivers[e.racerId],road=race.track.road(c.roadId),q=road.at(c.roadS);
 const lane=authoredLane(race,e);let maxSpeed=q.speed*keyAt(plan.pace,c.s);
 // A planned squeeze may touch doors, but the rear car still yields enough to
 // avoid a high-speed stationary pileup. This is pedal control, never a nudge
 // to the car's position, velocity, damage or finishing order.
 for(const other of race.entries){if(other===e||!['active','ghost'].includes(other.status)||other.car.roadId!==c.roadId)continue;
  const o=other.car,dx=o.x-c.x,dz=o.z-c.z,front=dx*Math.sin(q.yaw)+dz*Math.cos(q.yaw),side=dx*q.rx+dz*q.rz;
  if(front>0&&front<7.2&&Math.abs(side)<1.9&&Math.abs(o.y-c.y)<1.4)maxSpeed=Math.min(maxSpeed,Math.max(2,o.speed+clamp((front-4.1)*1.4,.35,3.8)));
 }
 const approach=race.track.branches.some(fork=>fork.id==='cargo-alley'&&plan.cuts[fork.id]&&c.s>fork.entry-95&&c.s<fork.entry+30);
 const traffic={offset:lane,maxSpeed,sideClear:true,driftAllowed:!approach,cutPenalty:0,mergeRisk:0};
 return e.driver.update(c,dt,{...options,intensity:1,style:e.style,drift:plan.drift&&!approach,boost:true,technique:'auto',laps:race.scenario.laps,traffic});
}
