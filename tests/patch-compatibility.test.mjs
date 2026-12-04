import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GAME_VERSION,compatibleGameVersion,recordingVersions} from '../game/version.mjs';
import {Track,DT} from '../game/physics.mjs';
import {Race,AI_POLICY_VERSION} from '../game/race.mjs';
import {RaceReplay,raceMetadata} from '../game/replay.mjs';
import {readVehicle,readDriver} from '../game/snapshot.mjs';
import {compactHostedSnapshot,fitsHostedSnapshot} from '../game/hosted-snapshot.mjs';
import {createEpisode,nextEpisodeRace,recordEpisodeResult,episodeStandings,restoreEpisode} from '../game/production.mjs';
import {readBodyDamage} from '../game/body-damage.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const fixture=JSON.parse(readFileSync(new URL('./fixtures/patch-0.5.0-production107.json',import.meta.url),'utf8'));
const copy=value=>structuredClone(value);
const finishTicks=race=>race.rank().map(e=>({id:e.id,tick:Math.round(e.finishTime/DT)}));
function finish(race,rules){while(!race.done&&race.time<180)race.step(DT,rules);assert.equal(race.done,true);return race;}
function compareCrossRuntimeState(actual,expected,path='race'){
 if(typeof expected==='number'){
  assert.equal(typeof actual,'number',path);assert.ok(Number.isFinite(actual),path);
  const error=Math.abs(actual-expected);assert.ok(error<=1e-9,`${path}: cross-runtime numeric error ${error}`);return error;
 }
 if(expected&&typeof expected==='object'){
  // A pre-damage archive has no paint history. Continuing its real physics
  // can add cosmetic scars; validate that single additive field while still
  // comparing every historical force, pose, timer and outcome unchanged.
  const newPaint=/\.vehicle$/.test(path)&&actual.bodyDamage!==undefined&&expected.bodyDamage===undefined;
  if(newPaint)readBodyDamage(actual.bodyDamage);
  assert.deepEqual(Object.keys(actual).filter(key=>!newPaint||key!=='bodyDamage'),Object.keys(expected),path);
  return Math.max(0,...Object.keys(expected).map(key=>compareCrossRuntimeState(actual[key],expected[key],path+'.'+key)));
 }
 assert.equal(actual,expected,path);return 0;
}

test('0.6 reads the explicit legacy 0.5 family while old producers cannot read authored archives',()=>{
 assert.equal(GAME_VERSION,'0.7.1');assert.equal(compatibleGameVersion('0.7.0'),true);
 assert.equal(compatibleGameVersion('0.6.0','0.6.0'),true);assert.equal(compatibleGameVersion('0.6.0'),true);assert.equal(compatibleGameVersion('0.7.0','0.6.0'),false);
 for(const old of ['0.5.0','0.5.1','0.5.2','0.5.3']){assert.equal(compatibleGameVersion(old),true);assert.equal(compatibleGameVersion('0.6.0',old),false);}
 for(const source of ['0.5.0','0.5.1','0.5.2','0.5.3'])for(const target of ['0.5.0','0.5.1','0.5.2','0.5.3'])assert.equal(compatibleGameVersion(source,target),true);
 for(const invalid of ['0.4.0','0.5.4','0.5.10','1.5.0','0.5.1-beta',' 0.5.0','',0.5,null,undefined,NaN,{},new String('0.5.0')]){
  assert.equal(compatibleGameVersion(invalid),false,String(invalid));
  if(invalid!==undefined)assert.equal(compatibleGameVersion('0.5.0',invalid),false,String(invalid));
 }
 assert.deepEqual(recordingVersions(),{gameVersion:GAME_VERSION,presentationVersion:GAME_VERSION});
 assert.throws(()=>recordingVersions('0.4.0'),/version/);
});

test('actual 0.5.0 Chromium replay resumes at 70 seconds with exact finish ticks and equivalent state in 0.6.0',t=>{
 const track=new Track(fixture.replay.metadata.trackId),original=copy(fixture.replay);
 const replay=RaceReplay.restore(track,original),resumed=replay.seek(replay.startTime);
 assert.equal(replay.startTime,70);assert.equal(resumed.done,false);
 assert.ok(resumed.entries.every(e=>e.finishTime===null),'the archived checkpoint precedes every finisher');
 finish(resumed,replay.metadata.rules);
 const archivedEnd=replay.seek(replay.duration);
 assert.deepEqual(finishTicks(resumed),finishTicks(archivedEnd));
 // Chromium and Node can differ by a few floating-point ULPs in transcendental
 // arithmetic. Finish ticks/discrete state stay exact; numerical state is
 // checked separately, including pose, driver commands and narrative history.
 const error=compareCrossRuntimeState(resumed.save(),archivedEnd.save());
 t.diagnostic(`Maximum Chromium-to-Node numeric state difference: ${error}; finish difference: 0 ticks`);
 assert.deepEqual(replay.metadata,original.metadata);
 assert.equal(replay.metadata.gameVersion,'0.5.0');
 assert.deepEqual(replay.events,original.events);
 const reopened=RaceReplay.importJSON(track,replay.exportJSON());
 assert.deepEqual(reopened.seek(reopened.duration).save(),archivedEnd.save());
 assert.deepEqual(reopened.timeline(),replay.timeline());
 assert.deepEqual(original,fixture.replay,'import must not rewrite the old archive');
});

test('patch compatibility retains strict AI, track and snapshot checkpoint validation',()=>{
 const track=new Track(fixture.replay.metadata.trackId);
 for(const metadata of [{gameVersion:'0.4.0'},{gameVersion:'0.5.4'},{gameVersion:null},{aiPolicyVersion:'identity-3'},{trackVersion:2},{trackId:'saltline-speedway'}]){
  const archive=copy(fixture.replay);Object.assign(archive.metadata,metadata);
  assert.throws(()=>RaceReplay.restore(track,archive),/version/,JSON.stringify(metadata));
 }
 const badFrame=copy(fixture.replay);badFrame.frames[0].version=5;
 assert.throws(()=>RaceReplay.restore(track,badFrame),/checkpoint/);
 const badRules=copy(fixture.replay);badRules.metadata.rules.boost='true';
 assert.throws(()=>RaceReplay.restore(track,badRules),/rule/);
 const badCar=copy(fixture.replay);badCar.frames[0].vehicle.nextGate=99;
 assert.throws(()=>RaceReplay.restore(track,badCar),/Invalid/);
});

test('actual compact 0.5.0 SimVerse scene keeps completed physics, old provenance and points when reopened',()=>{
 const saved=copy(fixture.snapshot),compact=compactHostedSnapshot(saved);
 assert.equal(compact.version,6);assert.equal(compact.gameVersion,'0.5.0');
 assert.equal(compatibleGameVersion(compact.gameVersion),true);
 assert.equal(compact.replay,null);assert.equal(compact.hostedSnapshot.historyOmitted,true);
 assert.ok(fitsHostedSnapshot(compact));assert.deepEqual(compact,saved);
 const track=new Track(compact.trackId),vehicle=readVehicle(compact.vehicle,6,track),driver=readDriver(compact.driver,6,track,compact.settings.boost);
 const race=Race.restore(track,compact.race,vehicle,driver,compact.settings.boost,6),episode=restoreEpisode(compact.producer.episode);
 assert.deepEqual(race.save(),compact.race);assert.equal(race.done,true);
 assert.deepEqual(episode,compact.producer.episode);
 const standings=episodeStandings(episode),key=compact.producer.activeRace.key;
 assert.equal(recordEpisodeResult(episode,race,{key}),false);
 assert.deepEqual(episodeStandings(restoreEpisode(copy(episode))),standings);
 assert.deepEqual(saved,fixture.snapshot);
});

test('a 0.5.0 championship can complete its remaining races in 0.6.0 without relabelling old heats or counting twice',()=>{
 const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
 let episode=createEpisode({format:'championship',roster:[0,1],seed:42,gameVersion:'0.5.0',rules});
 let firstHeat;
 for(let heat=0;heat<3;heat++){
  const spec=nextEpisodeRace(episode),race=new Race(new Track(spec.trackId)).reset(spec.roster.length,spec.seed,rules.intensity,{roster:spec.roster});race.start();finish(race,rules);
  const gameVersion=heat===0?'0.5.0':GAME_VERSION,metadata=raceMetadata(race,{gameVersion,rules});
  assert.equal(recordEpisodeResult(episode,race,{key:spec.key,metadata}),true);
  const standings=episodeStandings(episode);
  assert.equal(recordEpisodeResult(episode,race,{key:spec.key,metadata}),false);
  assert.deepEqual(episodeStandings(episode),standings);
  if(heat===0)firstHeat=copy(episode.results[0]);else assert.deepEqual(episode.results[0],firstHeat);
  episode=restoreEpisode(copy(episode));assert.deepEqual(episodeStandings(episode),standings);
 }
 assert.equal(nextEpisodeRace(episode),null);
 assert.equal(episode.gameVersion,'0.5.0');
 assert.deepEqual(episode.results.map(heat=>heat.gameVersion),['0.5.0',GAME_VERSION,GAME_VERSION]);
 assert.equal(episodeStandings(episode).reduce((sum,row)=>sum+row.points,0),66);
 for(const change of [data=>{data.gameVersion='0.4.0';},data=>{data.results[1].gameVersion='0.5.4';},data=>{data.results[1].trackVersion=999;},data=>{data.results[1].results[0].points++;}]){
  const invalid=copy(episode);change(invalid);assert.throws(()=>restoreEpisode(invalid),/Invalid|version/);
 }
});

test('recording an old replay keeps strict map/timeline identity and separately identifies the current renderer',()=>{
 const replay=RaceReplay.restore(new Track(fixture.replay.metadata.trackId),fixture.replay),metadata=replay.timeline().metadata;
 const map={schema:'nitro-fury.recording-map.v1',file:'old-replay-new-renderer.webm',...recordingVersions(metadata.gameVersion),aiPolicyVersion:AI_POLICY_VERSION,trackId:metadata.trackId,trackVersion:metadata.trackVersion,seed:metadata.seed,mediaDuration:replay.duration-replay.startTime,frames:[{mediaTime:0,raceTime:replay.startTime,phase:'running'},{mediaTime:replay.duration-replay.startTime,raceTime:replay.duration,phase:'finished'}]};
 assert.equal(map.gameVersion,'0.5.0');assert.equal(map.presentationVersion,GAME_VERSION);
 const result=execFileSync('python3',['-c',`import json,sys\nsys.path.insert(0,'tools')\nfrom recording_map import validate_recording_map\ndata=json.load(sys.stdin)\nvalidate_recording_map(data['map'],metadata=data['metadata'])\nfor field,value in [('gameVersion','0.5.1'),('aiPolicyVersion','identity-3'),('trackVersion',2),('seed',307)]:\n bad={**data['map'],field:value}\n try: validate_recording_map(bad,metadata=data['metadata'])\n except ValueError: pass\n else: raise AssertionError('identity check weakened: '+field)\nprint('strict recording identity passed')`],{cwd:root,input:JSON.stringify({map,metadata}),encoding:'utf8'});
 assert.equal(result.trim(),'strict recording identity passed');
});
