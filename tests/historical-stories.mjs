import {GAME_VERSION} from '../game/version.mjs';
// Real historical races, observed by the new story detector without changing
// their old physics. These reports are deliberately NOT replay archives.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {RaceReplay} from '../game/replay.mjs';

const expectedCommit='66661c6d687cb83a4c4b427384201dbea5dc8a78';
const baseline=resolve(process.env.NITRO_BASELINE_DIR??resolve(dirname(fileURLToPath(import.meta.url)),'../../racing-baseline'));
const commit=execFileSync('git',['-C',baseline,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(commit,expectedCommit,'historical fixture must be the unmodified requested commit');
assert.equal(execFileSync('git',['-C',baseline,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'','historical tracked source must be clean');
const oldPhysics=await import(pathToFileURL(resolve(baseline,'game/physics.mjs')).href),{Race:OldRace}=await import(pathToFileURL(resolve(baseline,'game/race.mjs')).href);
const files=['game/physics.mjs','game/race.mjs','game/road-network.mjs','game/boost.mjs','game/snapshot.mjs'];
const sourceHashes=Object.fromEntries(await Promise.all(files.map(async file=>[file,createHash('sha256').update(await readFile(resolve(baseline,file))).digest('hex')])));
const report={schema:'nitro-fury.historical-observer.v1',gameVersion:'0.3.2',sourceCommit:commit,sourceHashes,observerVersion:GAME_VERSION,physicsHz:120,replayCompatible:false,method:'Old Track, Race, Driver, Vehicle and fixed-step rules run from the immutable baseline checkout. New detector observes after each step. Only a read-only sectorAt adapter is added; no seek or current-version race restore is used.',runs:[]};
for(const fixture of [{seed:3,intensity:.70,cars:['VENOM','PHANTOM'],positions:[1,2],gap:.475},{seed:307,intensity:.86,cars:['COBALT','CRIMSON'],positions:[5,6],gap:.050}]){
 const track=new oldPhysics.Track();
 Object.defineProperty(track,'sectorAt',{value:s=>oldPhysics.sectorAt(s,track.length)});
 const rules={laps:1,intensity:fixture.intensity,drift:true,boost:true,technique:'auto'},race=new OldRace(track).reset(6,fixture.seed,fixture.intensity);race.start(true);
 const observer=new RaceReplay(track,{gameVersion:'0.3.2',rules}).begin(race);
 while(!race.done&&race.time<180){const events=race.step(oldPhysics.DT,rules);observer.record(race,events);}
 assert.ok(race.done&&race.entries.every(e=>e.finishTime!==null),'historical race must fully finish');
 const rank=race.rank().map((e,i)=>({position:i+1,id:e.id,name:e.name,seconds:e.finishTime,tick:Math.round(e.finishTime/oldPhysics.DT)}));
 const [first,second]=fixture.cars.map(name=>rank.find(e=>e.name===name));
 assert.deepEqual([first.position,second.position],fixture.positions);assert.ok(Math.abs(second.seconds-first.seconds-fixture.gap)<1e-9,'baseline finish gap must match');
 const event=observer.events.find(e=>e.type==='close_finish'&&e.cars.includes(first.id)&&e.cars.includes(second.id));
 assert.ok(event,'new detector must discover the historical story');assert.deepEqual(event.details.positions,fixture.positions);assert.ok(Math.abs(event.details.gapSeconds-fixture.gap)<1e-9);
 const shots=observer.highlights(),shot=shots.find(s=>s.events.includes(event.id));assert.ok(shot);assert.ok(shot.start<=event.time-3+1e-8);
 const timeline=observer.timeline();timeline.schema='nitro-fury.historical-timeline.v1';timeline.replayCompatible=false;timeline.metadata={...timeline.metadata,gameVersion:'0.3.2',snapshotVersion:5,trackId:'neon-rush',trackVersion:'baseline-66661c6',aiPolicyVersion:'legacy-66661c6',sourceCommit:commit,observerVersion:GAME_VERSION};
 report.runs.push({seed:fixture.seed,rules,rank,expectedStory:{cars:fixture.cars,positions:fixture.positions,gapSeconds:fixture.gap},detectedEvent:event,highlight:shot,highlightRank:shots.indexOf(shot)+1,timeline});
}
report.pass=true;
const output=resolve(process.env.NITRO_HISTORICAL_REPORT??'docs/verification/historical-story-detection.json');await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({path:output,sourceCommit:commit,runs:report.runs.map(r=>({seed:r.seed,story:r.expectedStory,highlightRank:r.highlightRank})),pass:true,replayCompatible:false}));
