import {GAME_VERSION} from '../game/version.mjs';
// Reproducible CPU acceptance matrix. This does not measure browser/GPU or recording FPS.
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus,platform,arch} from 'node:os';
import {Track,DT} from '../game/physics.mjs';
import {Race,AI_POLICY_VERSION} from '../game/race.mjs';
import {TRACKS} from '../game/tracks.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';

const VERSION=GAME_VERSION;
const rounded=(n,p=6)=>Number(n.toFixed(p));
const files=['tracks','neon-rush','road-network','physics','boost','race','snapshot','collision','damage','launch'].map(n=>'game/'+n+'.mjs');
const sourceHash=createHash('sha256');for(const file of files)sourceHash.update(file+'\n').update(readFileSync(new URL('../'+file,import.meta.url)));
const git=(...args)=>{try{return execFileSync('git',args,{encoding:'utf8',cwd:new URL('..',import.meta.url)}).trim();}catch{return null;}};
const source={commit:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain'),physicsFiles:files,physicsContentSha256:sourceHash.digest('hex')};
const report={schema:'nitro-fury.race-sweep.v1',gameVersion:VERSION,aiPolicyVersion:AI_POLICY_VERSION,source,createdAt:new Date().toISOString(),machine:{platform:platform(),arch:arch(),cpu:cpus()[0]?.model,logicalCPUs:cpus().length,node:process.version},rules:{laps:1,drift:true,boost:true,technique:'auto',physicsDt:DT},matrix:[],references:[],problemSnapshots:[]};
const started=performance.now();
const seeds=[3,307,11,42,73,101,211,509,911,2026,4201,65535,78291,9001];

function simulate(trackId,count,seed,intensity,gridMode='seeded',full=false){
 const track=new Track(trackId),config=gridMode==='reverse'?{grid:Array.from({length:count},(_,i)=>count-i-1)}:gridMode==='forward'?{grid:Array.from({length:count},(_,i)=>i)}:{};
 // Vary the solo identity, while all six/eight car comparisons keep a fixed roster.
 if(count===1)config.roster=[seed%8];
 const race=new Race(track).reset(count,seed,intensity,config);race.start();
 const states=new Map(race.entries.map(e=>[e.id,{lastGate:0,lastLap:0,crossings:0,stall:null,stalls:[],captured:false}]));
 const incidents=[];
 while(!race.done){
  const events=race.step(DT,{...report.rules,intensity});
  for(const event of events)if(['wreck','respawn','pass-abort'].includes(event.type))incidents.push({...event,time:rounded(race.time),sector:track.sectorAt(race.entries[event.id].car.s).id});
  for(const e of race.entries){
   const c=e.car,state=states.get(e.id);
   if(c.nextGate>state.lastGate||c.lap>state.lastLap)state.crossings++;
   state.lastGate=c.nextGate;state.lastLap=c.lap;
   const stalled=race.time>5&&e.status==='active'&&c.speed<2;
   if(stalled&&!state.stall)state.stall={start:race.time,station:c.s,sector:track.sectorAt(c.s).id,roadId:c.roadId};
   if(!stalled&&state.stall){if(race.time-state.stall.start>.8)state.stalls.push({...state.stall,end:race.time,seconds:race.time-state.stall.start});state.stall=null;}
   if(e.stuck>2&&!state.captured&&report.problemSnapshots.length<8){
    state.captured=true;report.problemSnapshots.push({trackId,seed,count,intensity,gridMode,time:race.time,id:e.id,vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),race:race.save()});
   }
  }
 }
 const rank=race.rank();
 const result={trackId,trackVersion:track.version,count,seed,intensity,gridMode,grid:race.entries.map(e=>({id:e.id,name:e.name,grid:e.grid})),seconds:rounded(race.time),finished:rank.filter(e=>e.finishTime!==null).length,winner:rank[0].finishTime!==null?rank[0].name:null,incidents,drivers:rank.map((e,i)=>{
  const t=e.telemetry,state=states.get(e.id),bySector={};
  for(const d of t.drifts){const s=bySector[d.sector]??={seconds:0,metres:0,episodes:0};s.seconds+=d.end-d.start+DT;s.metres+=d.distance??0;s.episodes++;}
  for(const s of Object.values(bySector)){s.seconds=rounded(s.seconds);s.metres=rounded(s.metres);}
  return {id:e.id,racerId:e.racerId,name:e.name,number:e.number,style:e.style,rank:i+1,status:e.status,finishTime:e.finishTime===null?null:rounded(e.finishTime),finishTick:e.finishTime===null?null:Math.round(e.finishTime/DT),gapAhead:i&&e.finishTime!==null&&rank[i-1].finishTime!==null?rounded(e.finishTime-rank[i-1].finishTime):null,deaths:e.deaths,recoveries:t.recoveries,contacts:e.contacts,hp:rounded(e.hp),minimumHP:rounded(t.minimumHP),wallHits:e.car.wallHits,maxKmh:rounded(e.car.maxSpeed*3.6),gateCrossings:state.crossings,expectedGateCrossings:track.gates.length,stalls:state.stalls,driftSeconds:rounded(e.car.driftTime),driftMetres:rounded(t.drifts.reduce((sum,d)=>sum+(d.distance??0),0)),driftBySector:bySector,abortedPasses:t.abortedPasses,decisions:t.decisions,routes:t.routes,nitro:t.nitro,earnedStock:e.car.earnedStock,...(full?{drifts:t.drifts}:{})};
 })};
 result.signature=createHash('sha256').update(JSON.stringify(result.drivers.map(d=>({name:d.name,tick:d.finishTick,routes:d.routes,nitro:d.nitro})))).digest('hex');
 return result;
}

for(const descriptor of TRACKS)for(const count of [1,6,8])for(let i=0;i<seeds.length;i++){
 const result=simulate(descriptor.id,count,seeds[i],[.7,.86,1][i%3],['seeded','reverse','forward'][Math.floor(i/3)%3]);report.matrix.push(result);
 if(report.matrix.length%14===0)console.log('Completed',report.matrix.length,'/',TRACKS.length*3*seeds.length,descriptor.id,count,'cars');
}
for(const [seed,intensity]of [[3,.70],[307,.86]])report.references.push(simulate('neon-rush',6,seed,intensity,'seeded',true));
const all=report.matrix,drivers=all.flatMap(r=>r.drivers),competitive=all.filter(r=>r.count>1),wins={},routes={},stuck={},styles={};
for(const race of competitive){const key=race.trackId;wins[key]??={};wins[key][race.winner]=(wins[key][race.winner]??0)+1;}
for(const race of all)for(const d of race.drivers){
 const key=race.trackId+':'+d.name,style=styles[key]??={races:0,driftSeconds:0,driftMetres:0,nitro:0,nitroExitDistance:0,abortedPasses:0};style.races++;style.driftSeconds+=d.driftSeconds;style.driftMetres+=d.driftMetres;style.nitro+=d.nitro.length;style.nitroExitDistance+=d.nitro.reduce((s,n)=>s+n.exitDistance,0);style.abortedPasses+=d.abortedPasses;
 for(const decision of d.decisions){const route=routes[race.trackId+':'+decision.roadId]??={cut:0,main:0};route[decision.choice]++;}
 for(const stall of d.stalls){const group=stuck[race.trackId+':'+stall.sector]??={episodes:0,seconds:0,seeds:[]};group.episodes++;group.seconds+=stall.seconds;group.seeds.push(race.seed);}
}
const closePairs=competitive.flatMap(r=>r.drivers.slice(1).filter(d=>d.gapAhead!==null).map(d=>({trackId:r.trackId,seed:r.seed,intensity:r.intensity,count:r.count,gridMode:r.gridMode,ranks:[d.rank-1,d.rank],cars:[r.drivers[d.rank-2].name,d.name],gap:d.gapAhead}))).sort((a,b)=>a.gap-b.gap);
report.summary={raceCount:all.length,referenceRaceCount:report.references.length,finishedRaces:all.filter(r=>r.finished===r.count).length,raceCompletionRate:all.filter(r=>r.finished===r.count).length/all.length,totalCars:drivers.length,finishedCars:drivers.filter(d=>d.status==='finished').length,carCompletionRate:drivers.filter(d=>d.status==='finished').length/drivers.length,gateErrors:drivers.filter(d=>d.gateCrossings!==d.expectedGateCrossings).length,deaths:drivers.reduce((n,d)=>n+d.deaths,0),recoveries:drivers.reduce((n,d)=>n+d.recoveries,0),wallImpacts:drivers.reduce((n,d)=>n+d.wallHits,0),winnerCountsByTrack:wins,routeDecisions:routes,stuckBySector:stuck,styleTotals:styles,closePairsUnderHalfSecond:closePairs.filter(p=>p.gap<=.5).length,closestPairs:closePairs.slice(0,60),elapsedWallSeconds:rounded((performance.now()-started)/1000,3),limitations:['CPU fixed-step simulation only; no claim about real-device FPS, visual quality, perceived audio, or recorded media.','Six-car roster is the original first six identities; eight-car races include every identity. Solo identities vary with seed.','Repeated route decisions may include an aborted pre-entry choice; route visits separately record actual physical travel.']};
const output=process.argv[2]??`docs/verification/race-sweep-${GAME_VERSION}.json`;mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({output,...report.summary},null,2));
if(report.summary.carCompletionRate<1||report.summary.gateErrors)process.exitCode=1;
