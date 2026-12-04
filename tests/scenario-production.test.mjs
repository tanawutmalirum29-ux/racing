import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {RACE_ONE,getScenario} from '../game/scenarios.mjs';
import {GAME_VERSION} from '../game/version.mjs';
import {createEpisode,nextEpisodeRace,recordEpisodeResult,restoreEpisode} from '../game/production.mjs';

let fixture;
function recordedScenario(){
 if(fixture)return fixture;
 const track=new Track(RACE_ONE.trackId),race=new Race(track).resetScenario();
 race.start(true);const replay=new RaceReplay(track).begin(race),samples=new Map();
 const ticks=new Set([1607,3811,8770]);
 while(!race.done&&race.time<120){const events=race.step(DT,{});replay.record(race,events);const tick=Math.round(race.time/DT);if(ticks.has(tick))samples.set(tick,race.save());}
 assert.equal(race.done,true);return fixture={track,race,replay,samples};
}

test('authored episode identity and rules come from the scenario, independent of seed or caller roster',()=>{
 const a=createEpisode({format:'scenario',scenarioId:RACE_ONE.id,seed:7,roster:[1],rules:{intensity:.4}});
 const b=createEpisode({format:'scenario',scenarioId:RACE_ONE.id,seed:999,roster:[4]});
 assert.deepEqual(a,b);assert.equal(a.title,'การแข่ง1');assert.deepEqual(a.rules,RACE_ONE.rules);assert.deepEqual(a.roster,RACE_ONE.roster);
 const heat=nextEpisodeRace(a);assert.equal(heat.scenarioId,RACE_ONE.id);assert.equal(heat.scenarioVersion,RACE_ONE.version);assert.deepEqual(heat.grid,RACE_ONE.grid);
});

test('scenario replay resumes each car and authored decision exactly across contacts, landing and final duel',()=>{
 const {track,race,replay,samples}=recordedScenario(),archive=replay.save(),restored=RaceReplay.restore(track,archive);
 assert.equal(restored.metadata.scenarioId,RACE_ONE.id);assert.equal(restored.metadata.scenarioVersion,RACE_ONE.version);assert.equal(restored.metadata.gameVersion,GAME_VERSION);assert.equal(restored.metadata.title,'การแข่ง1');
 for(const [tick,saved] of samples)assert.deepEqual(restored.seek(tick*DT).save(),saved,'resume tick '+tick);
 assert.deepEqual(restored.seek(restored.duration).save(),race.save());
 assert.ok(replay.events.some(e=>e.type==='contact'));assert.ok(replay.events.some(e=>e.type==='overtake'));
 assert.equal(replay.events.some(e=>e.type==='surface-contact'),false,'per-tick visual contacts must not inflate editorial history');
 assert.ok(Buffer.byteLength(JSON.stringify(archive))<32*1024*1024,'the entire authored race remains importable');
});

test('scenario replay rejects mismatched plan versions, checkpoint modes and older game provenance',()=>{
 const {track,replay}=recordedScenario(),source=replay.save();
 for(const mutate of [a=>a.metadata.scenarioVersion++,a=>{delete a.frames[0].race.scenarioId;},a=>a.metadata.gameVersion='0.5.3',a=>a.metadata.rules.boost=false,a=>a.frames[0].race.scenarioVersion++]){
  const archive=structuredClone(source);mutate(archive);assert.throws(()=>RaceReplay.restore(track,archive),/scenario|checkpoint|version/i);
 }
});

test('one authored result survives save/load without duplicate points or accepting a different scene',()=>{
 const {race,replay}=recordedScenario(),episode=createEpisode({format:'scenario',scenarioId:RACE_ONE.id}),heat=nextEpisodeRace(episode);
 assert.equal(recordEpisodeResult(episode,race,{key:heat.key,metadata:replay.metadata,events:replay.events}),true);
 assert.equal(recordEpisodeResult(episode,race,{key:heat.key,metadata:replay.metadata}),false);
 assert.equal(episode.results.length,1);assert.equal(episode.results[0].scenarioId,RACE_ONE.id);assert.deepEqual(restoreEpisode(episode),episode);
 for(const mutate of [x=>x.scenarioVersion++,x=>x.roster.reverse(),x=>x.rules.laps++,x=>x.results[0].scenarioVersion++]){
  const archive=structuredClone(episode);mutate(archive);assert.throws(()=>restoreEpisode(archive),/scenario|result|version|identity/i);
 }
});


test('0.6.0 authored v1 episodes and replays keep their old driving plan in the current producer',()=>{
 const old=getScenario('race-one',1),track=new Track(old.trackId),race=new Race(track).reset(old.roster.length,0,1,{scenarioId:old.id,scenarioVersion:old.version});
 const episode=createEpisode({format:'scenario',scenarioId:old.id,scenarioVersion:1,gameVersion:'0.6.0'}),heat=nextEpisodeRace(episode);
 assert.equal(heat.scenarioVersion,1);assert.deepEqual(restoreEpisode(episode),episode);
 race.start(true);const replay=new RaceReplay(track,{gameVersion:'0.6.0'}).begin(race);
 while(!race.done&&race.time<100){const events=race.step(DT,{});replay.record(race,events);}
 assert.equal(race.done,true);assert.equal(race.rank()[0].finishTime,74.43333333333864);
 const archive=RaceReplay.restore(track,replay.save());assert.deepEqual(archive.seek(archive.duration).save(),race.save());
 assert.equal(recordEpisodeResult(episode,race,{key:heat.key,metadata:archive.metadata}),true);
 assert.deepEqual(restoreEpisode(episode),episode);
 assert.throws(()=>createEpisode({format:'scenario',scenarioId:RACE_ONE.id,scenarioVersion:RACE_ONE.version,gameVersion:'0.6.0'}),/version/);
});
