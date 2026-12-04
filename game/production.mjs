import {GAME_VERSION,compatibleGameVersion,compatibleScenarioVersion} from './version.mjs';
import {DT,Vehicle,Driver} from './physics.mjs';
import {Race,RACERS} from './race.mjs';
import {saveVehicle,saveDriver} from './snapshot.mjs';
import {raceRules} from './replay.mjs';
import {validateTrackReference} from './tracks.mjs';
import {getScenario} from './scenarios.mjs';

export const EPISODE_SCHEMA='nitro-fury.episode.v1';
export const CHAMPIONSHIP_TRACKS=Object.freeze(['neon-rush','saltline-speedway','terrace-switchback']);
export const POINTS=Object.freeze([12,10,8,6,4,3,2,1]);
const clone=value=>JSON.parse(JSON.stringify(value));
const formats=new Set(['scenario','race','duel','shortcut','championship']);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const rounded=n=>Math.round(n*1000)/1000;
const episodeVersionsMatch=(source,target,scenarioId)=>compatibleGameVersion(source,target)||!scenarioId&&compatibleGameVersion(target,source);

export function createEpisode(config={}){
 if(config.format==='scenario'||config.scenarioId){
  const scenario=getScenario(config.scenarioId??'race-one',config.scenarioVersion);
  if(!scenario||config.scenarioVersion!==undefined&&config.scenarioVersion!==scenario.version)throw Error('Invalid episode scenario version');
  const number=String(config.number??config.raceNumber??1),gameVersion=config.gameVersion??GAME_VERSION;
  if(number.length>80||!compatibleScenarioVersion(gameVersion,scenario.version))throw Error('Invalid scenario episode version');
  return {schema:EPISODE_SCHEMA,id:'NF-'+number+'-'+scenario.id+'-v'+scenario.version,number,format:'scenario',seed:0,scenarioId:scenario.id,scenarioVersion:scenario.version,title:scenario.title,trackId:scenario.trackId,roster:[...scenario.roster],rules:{...raceRules(scenario.rules)},gameVersion,results:[],createdAt:config.createdAt??null};
 }
 if(config.seed!==undefined&&(!Number.isInteger(Number(config.seed))||!finite(Number(config.seed),0,2**32-1)))throw Error('Invalid episode seed');
 const format=config.format??'race',seed=Number(config.seed??1)>>>0,number=String(config.number??config.raceNumber??1),track=config.trackId??'neon-rush';
 let roster=[...new Set(config.roster??config.racers??[0,1,2,3,4,5])];
 if(!formats.has(format)||!CHAMPIONSHIP_TRACKS.includes(track)||!roster.length||roster.length>8||!roster.every(id=>Number.isInteger(id)&&RACERS[id]))throw Error('Invalid episode settings');
 if(format==='duel'){if(roster.length!==2)throw Error('Duel requires exactly two racers');}
 if(number.length>80)throw Error('Episode number is too long');
 return {schema:EPISODE_SCHEMA,id:'NF-'+number+'-'+seed+'-'+format,number,format,seed,trackId:track,roster,rules:{...raceRules(config.rules??config)},gameVersion:config.gameVersion??GAME_VERSION,results:[],createdAt:config.createdAt??null};
}

export function nextEpisodeRace(episode){
 return episodeRace(episode,episode.results.length);
}

export function episodeRace(episode,index){
 const count=episode.format==='duel'?2:episode.format==='championship'?3:1;if(!Number.isInteger(index)||index<0||index>=count)return null;
 const trackId=episode.format==='championship'?CHAMPIONSHIP_TRACKS[index]:episode.trackId;
 if(episode.scenarioId){const scenario=getScenario(episode.scenarioId,episode.scenarioVersion);if(!scenario||scenario.version!==episode.scenarioVersion)throw Error('Invalid episode scenario version');return {key:episode.id+':'+index,index,heat:1,totalHeats:1,raceNumber:episode.number,trackId:scenario.trackId,seed:0,scenarioId:scenario.id,scenarioVersion:scenario.version,title:scenario.title,roster:[...scenario.roster],grid:[...scenario.grid],rules:{...episode.rules},gameVersion:episode.gameVersion};}
 const grid=Array.from({length:episode.roster.length},(_,i)=>i);if(episode.format==='duel'&&index===1)grid.reverse();
 const seed=episode.format==='championship'?(episode.seed+Math.imul(index,0x9e3779b9))>>>0:episode.seed;
 return {key:episode.id+':'+index,index,heat:index+1,totalHeats:count,raceNumber:episode.number+'.'+(index+1),trackId,seed,roster:[...episode.roster],grid:episode.format==='duel'?grid:undefined,rules:{...episode.rules},gameVersion:episode.gameVersion};
}

export function recordEpisodeResult(episode,race,{key,metadata,events=[]}={}){
 const next=nextEpisodeRace(episode),raceKey=key??next?.key;
 if(episode.results.some(result=>result.key===raceKey))return false;
 if(!next||raceKey!==next.key||!race.done)throw Error('Result does not belong to the next completed episode race');
 const id=race.track.trackId??'neon-rush';
 if(id!==next.trackId||race.seed!==next.seed||race.entries.length!==episode.roster.length)throw Error('Episode race configuration mismatch');
 if((race.scenarioId??null)!==(next.scenarioId??null)||(race.scenarioVersion??null)!==(next.scenarioVersion??null))throw Error('Episode scenario mismatch');
 if(metadata&&(!episodeVersionsMatch(metadata.gameVersion,episode.gameVersion,episode.scenarioId)||JSON.stringify(raceRules(metadata.rules))!==JSON.stringify(raceRules(episode.rules))||(metadata.scenarioId??null)!==(race.scenarioId??null)||(metadata.scenarioVersion??null)!==(race.scenarioVersion??null)))throw Error('Episode rules or version mismatch');
 const ranked=race.rank();
 if(race.entries.some((e,i)=>(e.racerId??e.id)!==episode.roster[i]))throw Error('Episode roster mismatch');
 const results=ranked.map((e,index)=>({racerId:e.racerId??e.id,name:e.name,number:e.number??e.id+1,symbol:e.symbol??'◆',color:e.color,position:index+1,seconds:e.finishTime,points:e.finishTime===null?0:POINTS[index],crashes:e.deaths,grid:e.grid+1,telemetry:clone(e.telemetry??{}),sectors:events.filter(event=>event.type==='sector_split'&&event.cars?.includes(e.id)).map(event=>({...event.details}))}));
 episode.results.push({key:raceKey,heat:next.heat,trackId:id,trackVersion:race.track.version??1,seed:race.seed,...(race.scenarioId?{scenarioId:race.scenarioId,scenarioVersion:race.scenarioVersion}:{}),gameVersion:metadata?.gameVersion??episode.gameVersion,rules:{...episode.rules},results});return true;
}

export function episodeStandings(episode){
 const rows=episode.roster.map(racerId=>{const r=RACERS[racerId];return {racerId,name:r.name,number:r.number??racerId+1,symbol:r.symbol??'◆',color:r.color,points:0,totalSeconds:0,finished:0,wins:0,heats:[],advantages:[]};});
 for(const heat of episode.results)for(const result of heat.results){const row=rows.find(r=>r.racerId===result.racerId);if(!row)continue;
  row.points+=result.points;row.finished+=Number(result.seconds!==null);row.totalSeconds=result.seconds===null?null:row.totalSeconds===null?null:row.totalSeconds+result.seconds;row.wins+=Number(result.position===1&&result.seconds!==null);row.heats.push({heat:heat.heat,trackId:heat.trackId,...result});
  if(episode.format==='duel'){const other=heat.results.find(r=>r.racerId!==result.racerId);for(const split of result.sectors??[]){const rival=(other?.sectors??[]).find(s=>s.sector===split.sector&&(s.lap??1)===(split.lap??1));if(rival&&split.seconds<rival.seconds)row.advantages.push({heat:heat.heat,lap:split.lap??1,sector:split.sector,seconds:rounded(rival.seconds-split.seconds),exitKmh:split.exitKmh});}}
 }
 rows.sort(episode.format==='duel'?(a,b)=>b.finished-a.finished||(a.totalSeconds??Infinity)-(b.totalSeconds??Infinity)||a.racerId-b.racerId:(a,b)=>b.points-a.points||b.wins-a.wins||b.finished-a.finished||(a.totalSeconds??Infinity)-(b.totalSeconds??Infinity)||a.racerId-b.racerId);
 return rows.map((r,i)=>({...r,position:i+1,totalSeconds:r.totalSeconds===null?null:rounded(r.totalSeconds)}));
}

export function saveEpisode(episode){return clone(episode);}
export function restoreEpisode(data,{gameVersion=GAME_VERSION}={}){
 if(!data||data.schema!==EPISODE_SCHEMA||!compatibleGameVersion(data.gameVersion,gameVersion)||!Number.isInteger(data.seed)||!finite(data.seed,0,2**32-1)||!Array.isArray(data.results)||data.results.length>3)throw Error('Invalid episode save');
 const episode=createEpisode(data);if(episode.id!==data.id)throw Error('Invalid episode identity');
 if(episode.scenarioId&&(data.scenarioVersion!==episode.scenarioVersion||data.seed!==0||data.trackId!==episode.trackId||JSON.stringify(data.roster)!==JSON.stringify(episode.roster)||JSON.stringify(raceRules(data.rules))!==JSON.stringify(episode.rules)))throw Error('Invalid saved episode scenario');
 const seen=new Set();
 for(const heat of data.results){const expected=nextEpisodeRace(episode);if(!expected||heat.key!==expected.key||seen.has(heat.key)||heat.trackId!==expected.trackId||heat.seed!==expected.seed||(heat.scenarioId??null)!==(expected.scenarioId??null)||(heat.scenarioVersion??null)!==(expected.scenarioVersion??null)||!episodeVersionsMatch(heat.gameVersion,episode.gameVersion,episode.scenarioId)||!Array.isArray(heat.results)||heat.results.length!==episode.roster.length)throw Error('Invalid or duplicate episode result');
  validateTrackReference(heat);if(JSON.stringify(raceRules(heat.rules))!==JSON.stringify(raceRules(episode.rules)))throw Error('Invalid episode result rules');
  const roster=new Set(),positions=new Set();for(const r of heat.results){if(!episode.roster.includes(r.racerId)||roster.has(r.racerId)||!Number.isInteger(r.position)||!finite(r.position,1,episode.roster.length)||positions.has(r.position)||!(r.seconds===null||finite(r.seconds,0,1800))||r.points!==(r.seconds===null?0:POINTS[r.position-1]))throw Error('Invalid episode standings');roster.add(r.racerId);positions.add(r.position);}
  seen.add(heat.key);episode.results.push(clone(heat));
 }
 return episode;
}

function placeTrialCar(track,car,road,s,speed){
 const p=road.at(s),station=track.station(road,p.s);car.reset();
 Object.assign(car,{x:p.x,z:p.z,y:p.height,yaw:p.yaw,vx:Math.sin(p.yaw)*speed,vz:Math.cos(p.yaw)*speed,speed,roadId:road.id,roadS:p.s,s:station,index:Math.min(road.count-1,Math.round(p.s/road.step)),nextGate:Math.max(0,track.gates.findIndex(g=>g>station)),progress:station});
}

// The paired trial copies the entire moving vehicle, not just its speed. Both runs
// receive the same traffic state; only the selected route differs.
export function compareShortcut(track,branchId,settings={}){
 const branch=track.branches.find(b=>b.id===branchId);if(!branch)throw Error('Unknown shortcut');
 const options={...raceRules(settings.rules??settings),laps:5},seed=Number(settings.seed??1)>>>0,racerId=settings.racerId??0;
 if(!RACERS[racerId])throw Error('Unknown racer');
 const approach=new Race(track).reset(1,seed,options.intensity,{roster:[racerId]});approach.start();approach.driver.chooseCut=()=>false;
 const startS=Math.max(10,branch.entry-100);
 while(approach.car.s<startS&&approach.time<100)approach.step(DT,options);
 if(approach.car.s<startS)throw Error('Unable to reach shortcut trial start');
 const initial=clone(saveVehicle(approach.car)),initialDriver=clone(saveDriver(approach.driver)),initialEntry=clone(approach.save().entries[0]);
 // Optional stocked trial is explicit; the default keeps legitimately earned stock.
 if(settings.nitroStock!==undefined){if(!Number.isInteger(settings.nitroStock)||!finite(settings.nitroStock,0,2))throw Error('Invalid trial nitro stock');initial.nitroStock=settings.nitroStock;}
 const results=[];let blockerInitial=null;
 for(const blocked of settings.congestion===false?[false]:[false,true])for(const cut of [false,true]){
  const race=new Race(track).reset(blocked?2:1,seed,options.intensity,{roster:blocked?[racerId,(racerId+1)%RACERS.length]:[racerId]});
  Object.assign(race.player,clone(initialEntry));Object.assign(race.car,clone(initial));Object.assign(race.driver,clone(initialDriver));race.driver.fork='';race.driver.takeCut=false;race.driver.chooseCut=()=>cut;race.time=approach.time;
  race.player.launchAt=approach.player.launchAt;race.player.launchRemaining=0;race.player.launchPower=0;
  if(blocked){const blocker=race.entries[1];placeTrialCar(track,blocker.car,branch,Math.min(22,branch.length*.22),8);blocker.lane=0;blocker.laneHold=0;blocker.passCooldown=0;blocker.driver.chooseCut=()=>true;
   blockerInitial={racerId:blocker.racerId,vehicle:clone(saveVehicle(blocker.car)),driver:clone(saveDriver(blocker.driver)),lane:0,laneHold:0,policy:{takeCut:true,maxSpeed:9,drift:false,boost:false}};
   const update=blocker.driver.update.bind(blocker.driver);blocker.driver.update=(car,dt,opts)=>update(car,dt,{...opts,drift:false,boost:false,traffic:{...(opts.traffic??{}),maxSpeed:9}});
  }
  const start=race.time,startHits=race.car.wallHits;let usedCut=false,closestTraffic=Infinity,followingSeconds=0;
  while(race.car.s<branch.exit+35&&race.time-start<65){race.step(DT,options);usedCut||=race.car.roadId===branch.id;
   if(blocked&&race.car.roadId===race.entries[1].car.roadId){const other=race.entries[1].car,gap=other.roadS-race.car.roadS,distance=Math.hypot(other.x-race.car.x,other.z-race.car.z);closestTraffic=Math.min(closestTraffic,distance);if(gap>0&&gap<18&&distance<18)followingSeconds+=DT;}
  }
  const completed=race.car.s>=branch.exit+35,elapsed=race.time-start;
  results.push({route:cut?'shortcut':'main',blocked,completed,usedCut,seconds:elapsed,exitKmh:race.car.speed*3.6,wallHits:race.car.wallHits-startHits,contacts:race.player.contacts,crashes:race.player.deaths,hp:race.player.hp,closestTrafficMetres:Number.isFinite(closestTraffic)?closestTraffic:null,followingSeconds,valid:completed&&usedCut===cut});
 }
 const comparisons=[false,true].flatMap(blocked=>{const main=results.find(r=>r.blocked===blocked&&r.route==='main'),cut=results.find(r=>r.blocked===blocked&&r.route==='shortcut');if(!main||!cut)return [];return [{blocked,timeSaved:main.seconds-cut.seconds,exitKmhDifference:cut.exitKmh-main.exitKmh,valid:main.valid&&cut.valid,summary:(blocked?'มีรถขวาง: ':'ทางโล่ง: ')+(main.seconds>cut.seconds?'ทางลัดเร็วกว่า ':'ทางหลักเร็วกว่า ')+Math.abs(main.seconds-cut.seconds).toFixed(3)+' วินาที; ความเร็วออกทางลัด '+cut.exitKmh.toFixed(1)+' เทียบทางหลัก '+main.exitKmh.toFixed(1)+' กม./ชม.'}];});
 return {schema:'nitro-fury.shortcut-trial.v1',gameVersion:GAME_VERSION,trackId:track.trackId??'neon-rush',trackVersion:track.version??1,branchId,seed,racerId,rules:options,measurement:{startS:initial.s,endS:branch.exit+35,initialVehicle:initial,initialDriver,initialEntry,blocker:blockerInitial,blockerTargetKmh:32.4},results,comparisons};
}
