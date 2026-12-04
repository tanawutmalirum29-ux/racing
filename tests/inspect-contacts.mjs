import {GAME_VERSION} from '../game/version.mjs';
// Inspect real wall contacts from the acceptance matrix without changing inputs or RNG.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Track,Vehicle,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';

const sweep=JSON.parse(readFileSync(process.argv[2]??`docs/verification/race-sweep-${GAME_VERSION}.json`,'utf8'));
const output=`docs/verification/contact-inspection-${GAME_VERSION}.json`;
const incidents=[];let observing=null;
const original=Vehicle.prototype.hitWall;
Vehicle.prototype.hitWall=function(nx,nz,penetration,samples){
 const before=this.wallHits,speed=this.speed,normalSpeed=Math.max(0,this.vx*nx+this.vz*nz),tangentSpeed=Math.abs(this.vx*nz-this.vz*nx);
 original.call(this,nx,nz,penetration,samples);
 if(observing&&this.wallHits>before){
  const {race,scenario}=observing,e=race.entries.find(e=>e.car===this),p=race.track.road(this.roadId).nearest(this.x,this.z,this.index);
  incidents.push({trackId:scenario.trackId,seed:scenario.seed,count:scenario.count,intensity:scenario.intensity,gridMode:scenario.gridMode,time:race.time,id:e.id,name:e.name,style:e.style,sector:race.track.sectorAt(this.s).id,roadId:this.roadId,station:this.s,x:this.x,y:this.y,z:this.z,offset:p.offset,width:p.width,normalSpeed,tangentSpeed,speedBefore:speed,hp:e.hp,command:{...e.driver.command},nearby:race.entries.filter(o=>o!==e&&Math.abs(o.car.y-this.y)<1.4&&Math.hypot(o.car.x-this.x,o.car.z-this.z)<10).map(o=>({id:o.id,name:o.name,distance:Math.hypot(o.car.x-this.x,o.car.z-this.z),roadId:o.car.roadId,speed:o.car.speed}))});
 }
};

function run(scenario,record=false){
 const track=new Track(scenario.trackId),grid=scenario.gridMode==='seeded'?undefined:scenario.gridMode==='reverse'?Array.from({length:scenario.count},(_,i)=>scenario.count-i-1):Array.from({length:scenario.count},(_,i)=>i);
 const roster=Array.from({length:scenario.count},(_,id)=>scenario.drivers.find(d=>d.id===id).racerId);
 const race=new Race(track).reset(scenario.count,scenario.seed,scenario.intensity,{grid,roster});race.start();
 const replay=record?new RaceReplay(track,{gameVersion:GAME_VERSION,raceNumber:'CONTACT-2026',...sweep.rules,intensity:scenario.intensity}).begin(race):null;
 observing={race,scenario};
 while(!race.done){const events=race.step(DT,{...sweep.rules,intensity:scenario.intensity});replay?.record(race,events);}
 observing=null;
 return {race,replay};
}
const cases=sweep.matrix.filter(r=>r.drivers.some(d=>d.wallHits>0));
for(let i=0;i<cases.length;i++){run(cases[i]);if((i+1)%15===0)console.log('Inspected',i+1,'/',cases.length);}
if(incidents.length!==sweep.summary.wallImpacts)throw Error('Inspection did not reproduce the sweep wall impacts: '+incidents.length+' / '+sweep.summary.wallImpacts);
const bySector={},byStyle={};
for(const e of incidents){
 const sector=bySector[e.trackId+':'+e.sector]??={impacts:0,normalSpeedTotal:0,maxNormalSpeed:0,withNearbyCars:0,cases:[]};
 sector.impacts++;sector.normalSpeedTotal+=e.normalSpeed;sector.maxNormalSpeed=Math.max(sector.maxNormalSpeed,e.normalSpeed);sector.withNearbyCars+=Number(e.nearby.length>0);
 if(sector.cases.length<5)sector.cases.push({seed:e.seed,count:e.count,intensity:e.intensity,gridMode:e.gridMode,name:e.name,time:e.time,normalSpeed:e.normalSpeed});
 const style=byStyle[e.style]??={impacts:0,normalSpeedTotal:0,withNearbyCars:0};style.impacts++;style.normalSpeedTotal+=e.normalSpeed;style.withNearbyCars+=Number(e.nearby.length>0);
}
const target=sweep.matrix.find(r=>r.trackId==='saltline-speedway'&&r.seed===2026&&r.count===8);
const countBefore=incidents.length,{race,replay}=run(target,true),reviewIncidents=incidents.splice(countBefore);
const candidate=replay.events.filter(e=>e.cars.includes(0)&&['wall_pin','loss_control','contact'].includes(e.type));
const worst=candidate.find(e=>e.type==='wall_pin')??candidate.find(e=>e.type==='loss_control')??candidate[0];
const before=Math.max(0,(worst?.time??reviewIncidents[0]?.time??0)-3),after=Math.min(race.time,(worst?.time??0)+4);
// Restoring and seeking tests the actual checkpoint path, not an approximate pose trace.
const restored=RaceReplay.restore(race.track,replay.save()),beforeRace=restored.seek(before),afterRace=restored.seek(after),finish=restored.seek(restored.duration);
const exact=finish.entries.every((e,i)=>e.finishTime===race.entries[i].finishTime);
if(!exact)throw Error('Contact replay changes finish times');
mkdirSync('artifacts/verification',{recursive:true});
const replayFile='artifacts/verification/contact-saltline-seed2026.replay.json';writeFileSync(replayFile,replay.exportJSON());
const review={scenario:target.trackId+' / seed '+target.seed+' / '+target.count+' cars / '+target.gridMode+' grid / '+target.intensity,focus:{id:0,name:race.player.name},start:before,end:after,event:worst,wallIncidents:reviewIncidents,finishTimesExact:exact,before:{time:beforeRace.time,car:{x:beforeRace.car.x,y:beforeRace.car.y,z:beforeRace.car.z,speed:beforeRace.car.speed,roadId:beforeRace.car.roadId},hp:beforeRace.player.hp},after:{time:afterRace.time,car:{x:afterRace.car.x,y:afterRace.car.y,z:afterRace.car.z,speed:afterRace.car.speed,roadId:afterRace.car.roadId},hp:afterRace.player.hp},results:race.rank().map(e=>({name:e.name,finishTime:e.finishTime,hp:e.hp,deaths:e.deaths})),replayFile,limitations:['Physics/state replay was inspected programmatically; this script does not claim a visual or audible browser review.']};
writeFileSync(output,JSON.stringify({gameVersion:GAME_VERSION,source:sweep.source,caseCount:cases.length,impactCount:incidents.length,bySector,byStyle,review,incidents},null,2)+'\n');
console.log(JSON.stringify({output,caseCount:cases.length,impactCount:incidents.length,bySector,review:{...review,event:worst?{type:worst.type,time:worst.time,sector:worst.sector}:null,wallIncidents:undefined}},null,2));
