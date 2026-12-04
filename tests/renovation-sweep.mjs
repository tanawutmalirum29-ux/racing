// Reproduce the S+ field and the completely unassisted straight-speed check.
// NITRO_SOURCE_DIR can point at the untouched 0.4.0 worktree for comparison.
import {writeFileSync,mkdirSync,readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {cpus,platform} from 'node:os';
const source=resolve(process.env.NITRO_SOURCE_DIR??new URL('..',import.meta.url).pathname);
const moduleAt=file=>import(pathToFileURL(resolve(source,'game',file+'.mjs')));
const {Track,DT}=await moduleAt('physics'),{Race,AI_POLICY_VERSION}=await moduleAt('race'),{TRACKS}=await moduleAt('tracks');
const {saveVehicle,saveDriver}=await moduleAt('snapshot');
const gameVersion=(await moduleAt('version').catch(()=>({GAME_VERSION:readFileSync(resolve(source,'game/app.mjs'),'utf8').match(/GAME_VERSION=['"]([^'"]+)/)?.[1]??'0.4.0'}))).GAME_VERSION;
const hash=createHash('sha256');
for(const file of ['physics','race','tracks','neon-rush','road-network','boost','collision','damage','launch','snapshot'])hash.update(file+'\n').update(readFileSync(resolve(source,'game',file+'.mjs')));
const legacySource=resolve(source,'game/legacy-neon-rush.mjs');
if(existsSync(legacySource))hash.update('legacy-neon-rush\n').update(readFileSync(legacySource));
const round=x=>Math.round(x*1e6)/1e6;
const report={schema:'nitro-fury.renovation-sweep.v1',gameVersion,aiPolicyVersion:AI_POLICY_VERSION,physicsSha256:hash.digest('hex'),createdAt:new Date().toISOString(),machine:{cpu:cpus()[0]?.model,logicalCPUs:cpus().length,platform:platform(),node:process.version},rules:{laps:1,intensity:1,drift:true,boost:true,technique:'auto',physicsDt:DT},matrix:[],speedChecks:[],problemSnapshots:[]};
const started=performance.now(),seeds=[3,307,11,42,73,101,211,509,911,2026,4201,9001];
const short=process.env.NITRO_SWEEP_SHORT==='1';
for(const {id} of TRACKS)for(const count of [1,6,8])for(let n=0;n<(short?2:seeds.length);n++){
 const track=new Track(id),gridMode=['seeded','forward','reverse'][n%3],config=gridMode==='seeded'?{}:{grid:Array.from({length:count},(_,i)=>gridMode==='reverse'?count-i-1:i)};
 if(count===1)config.roster=[n%8];
 const race=new Race(track).reset(count,seeds[n],1,config);race.start();
 const observed=race.entries.map(()=>({gate:0,lap:0,gates:0,hits:0,stalled:0,maxStall:0,wallStations:[]}));
 let physicalPasses=0;const previousOrder=new Map();
 while(!race.done){
  race.step(DT,report.rules);
  for(const e of race.entries){const c=e.car,o=observed[e.id];
   if(c.nextGate>o.gate||c.lap>o.lap)o.gates++;o.gate=c.nextGate;o.lap=c.lap;
   o.stalled=e.status==='active'&&race.time>5&&c.speed<2?o.stalled+DT:0;o.maxStall=Math.max(o.maxStall,o.stalled);
   if(c.wallHits>o.hits){o.wallStations.push({time:round(race.time),station:round(c.s),roadId:c.roadId,sector:track.sectorAt(c.s).id,speedKmh:round(c.speed*3.6)});o.hits=c.wallHits;}
   if((o.stalled>2||o.wallStations.length>=3)&&!o.saved&&report.problemSnapshots.length<6){
    o.saved=true;report.problemSnapshots.push({trackId:id,count,seed:seeds[n],gridMode,race:race.save(),vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),focus:e.id});
   }
  }
  if(Math.round(race.time/DT)%12===0)for(let a=0;a<count;a++)for(let b=a+1;b<count;b++){
   const x=race.entries[a],y=race.entries[b],key=a+':'+b;
   if(x.status!=='active'||y.status!=='active'||x.car.roadId!==y.car.roadId||Math.abs(x.car.y-y.car.y)>1.4||Math.hypot(x.car.x-y.car.x,x.car.z-y.car.z)>18){previousOrder.delete(key);continue;}
   const gap=x.car.progress-y.car.progress;if(Math.abs(gap)<2.4)continue;
   const side=Math.sign(gap),old=previousOrder.get(key);if(old&&old!==side&&race.time>4)physicalPasses++;previousOrder.set(key,side);
  }
 }
 const rank=race.rank(),drivers=rank.map((e,i)=>({name:e.name,style:e.style,rank:i+1,grid:e.grid,status:e.status,finishTime:round(e.finishTime),finishTick:Math.round(e.finishTime/DT),gap:i?round(e.finishTime-rank[i-1].finishTime):null,hp:round(e.hp),recoveries:e.telemetry.recoveries,deaths:e.deaths,contacts:e.contacts,wallHits:e.car.wallHits,wallStations:observed[e.id].wallStations,gateCrossings:observed[e.id].gates,expectedGateCrossings:track.gates.length,maxStallSeconds:round(observed[e.id].maxStall),driftSeconds:round(e.car.driftTime),driftMetres:round(e.telemetry.drifts.reduce((s,x)=>s+x.distance,0)),maxSpeedKmh:round(e.car.maxSpeed*3.6),routes:e.telemetry.routes,routeDecisions:e.telemetry.decisions,nitro:e.telemetry.nitro,abortedPasses:e.telemetry.abortedPasses}));
 report.matrix.push({trackId:id,trackVersion:track.version,count,seed:seeds[n],gridMode,seconds:round(race.time),physicalPasses,drivers});
 if(report.matrix.length%12===0)console.log('Completed',report.matrix.length,'S+ races');
}
// Remove every power assist, not just the nitro button: no pads, launch bonus,
// air pulse or clean-landing reward. Same engine, road, AI and eight-car traffic.
for(const {id} of TRACKS){
 const track=new Track(id);track.pads=[];const race=new Race(track).reset(8,3,1);race.start();
 for(const e of race.entries)e.launchRemaining=e.launchPower=0;
 const data=race.entries.map(()=>({current:null,best:null,nitro:0,mini:0,pads:0}));
 while(!race.done){race.step(DT,{...report.rules,boost:false});for(const e of race.entries){
  const c=e.car,q=track.road(c.roadId).at(c.roadS),d=data[e.id],speed=c.speed*3.6;
  const qualifies=e.status==='active'&&c.roadId==='main'&&!c.airborne&&Math.abs(q.curve)<.003&&speed>=200;
  if(qualifies){const run=d.current??={start:race.time,startStation:c.s,seconds:0,kmhSum:0,samples:0,minKmh:Infinity,maxKmh:0};run.seconds+=DT;run.kmhSum+=speed;run.samples++;run.minKmh=Math.min(run.minKmh,speed);run.maxKmh=Math.max(run.maxKmh,speed);run.end= race.time;run.endStation=c.s;
   if(!d.best||run.seconds>d.best.seconds)d.best={...run};
  }else d.current=null;
  d.nitro=c.nitroCount;d.mini=c.miniCount;d.pads=c.padHits;
 }}
 report.speedChecks.push({trackId:id,trackVersion:track.version,seed:3,count:8,rules:{...report.rules,boost:false,physicalPads:false,launchBonus:false},drivers:data.map((d,i)=>({name:race.entries[i].name,nitro:d.nitro,mini:d.mini,pads:d.pads,sustained200:d.best?{seconds:round(d.best.seconds),start:round(d.best.start),end:round(d.best.end),startStation:round(d.best.startStation),endStation:round(d.best.endStation),meanKmh:round(d.best.kmhSum/d.best.samples),minKmh:round(d.best.minKmh),maxKmh:round(d.best.maxKmh)}:null}))});
}
const drivers=report.matrix.flatMap(r=>r.drivers),winners={},hotspots={},routes={};
for(const race of report.matrix){if(race.count>1){const counts=winners[race.trackId]??={};const name=race.drivers[0].name;counts[name]=(counts[name]??0)+1;}
 for(const d of race.drivers){for(const w of d.wallStations){const key=race.trackId+':'+w.roadId+':'+Math.floor(w.station/25)*25;hotspots[key]=(hotspots[key]??0)+1;}
  for(const choice of d.routeDecisions){const counts=routes[race.trackId+':'+choice.roadId]??={main:0,cut:0};counts[choice.choice]++;}
 }}
report.summary={races:report.matrix.length,finishedRaces:report.matrix.filter(r=>r.drivers.every(d=>d.status==='finished')).length,cars:drivers.length,finishedCars:drivers.filter(d=>d.status==='finished').length,gateErrors:drivers.filter(d=>d.gateCrossings!==d.expectedGateCrossings).length,stallsOverTwoSeconds:drivers.filter(d=>d.maxStallSeconds>2).length,recoveries:drivers.reduce((n,d)=>n+d.recoveries,0),deaths:drivers.reduce((n,d)=>n+d.deaths,0),wallImpacts:drivers.reduce((n,d)=>n+d.wallHits,0),contacts:drivers.reduce((n,d)=>n+d.contacts,0)/2,physicalPasses:report.matrix.reduce((n,r)=>n+r.physicalPasses,0),closeFinishPairs:report.matrix.reduce((n,r)=>n+r.drivers.filter(d=>d.gap!==null&&d.gap<=.5).length,0),winners,routeChoices:routes,wallHotspots:Object.entries(hotspots).sort((a,b)=>b[1]-a[1]),elapsedWallSeconds:round((performance.now()-started)/1000),limitations:['CPU 120 Hz simulation, not rendered frame-rate or subjective camera/audio quality.','200+ checks mean consecutive unassisted seconds on a straight, not a speed floor through braking zones or hairpins.','Physical passes count order reversals only for nearby active cars on the same road and deck, with 2.4m hysteresis; not projected shortcut standings.']};
const output=resolve(process.argv[2]??'docs/verification/renovation-sweep-0.5.0.json');mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({output,...report.summary},null,2));
if(report.summary.finishedCars!==report.summary.cars||report.summary.gateErrors||report.summary.stallsOverTwoSeconds||report.speedChecks.some(r=>r.drivers.some(d=>!d.sustained200||d.sustained200.seconds<2||d.nitro||d.mini||d.pads)))process.exitCode=1;
