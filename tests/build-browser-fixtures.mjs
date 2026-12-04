import {GAME_VERSION} from '../game/version.mjs';
import {INTRO_END} from '../game/launch.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
mkdirSync('artifacts/fixtures',{recursive:true});
const fixtures=[];
for(const [trackId,seed,count,intensity] of [['neon-rush',3,6,.70],['neon-rush',307,6,.86],['neon-rush',91,8,.86],['saltline-speedway',37,8,.86],['terrace-switchback',29,8,.86]]){
 const track=new Track(trackId),race=new Race(track).reset(count,seed,intensity),rules={laps:1,intensity,drift:true,boost:true,technique:'auto'};race.start();
 const replay=new RaceReplay(track,{gameVersion:GAME_VERSION,rules,raceNumber:1}).begin(race);
 while(!race.done&&race.time<240){const events=race.step(DT,rules);replay.record(race,events);}
 if(!race.done||race.entries.some(e=>e.finishTime===null))throw Error('Fixture race did not finish: '+trackId);
 const snapshot={version:6,gameVersion:GAME_VERSION,trackId,trackVersion:track.version,vehicle:saveVehicle(race.car),driver:saveDriver(race.driver),race:race.save(),phase:'finished',paused:true,introTime:INTRO_END,finishedTime:race.time,settings:{...rules,racers:count,seed,quality:'low',camera:'director',autoDrive:true,hud:true,inputHud:false,effects:true,timeScale:1,volume:.8,musicVolume:0,engineVolume:1,fieldVolume:.8,audioPreset:'race',format:'race',raceNumber:1},producer:{roster:race.entries.map(e=>e.racerId),episode:null,activeRace:null,replaying:false,replaySelection:null,live:null},replay:replay.save()};
 const file=`${trackId}-${seed}.json`;writeFileSync('artifacts/fixtures/'+file,JSON.stringify(snapshot));fixtures.push({file,trackId,seed,rank:race.rank().map(e=>({name:e.name,time:e.finishTime})),highlights:replay.highlights()});
 console.log(trackId,seed,count,replay.events.length,'events',replay.frames.length,'checkpoints');
}
writeFileSync('artifacts/fixtures/index.json',JSON.stringify(fixtures,null,2));
