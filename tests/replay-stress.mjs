import {GAME_VERSION} from '../game/version.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {cpus,platform,arch} from 'node:os';
import {dirname} from 'node:path';
import {Track,DT} from '../game/physics.mjs';
import {Race,AI_POLICY_VERSION} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';

const track=new Track('neon-rush'),rules={laps:5,intensity:.86,drift:true,boost:true,technique:'auto'},race=new Race(track).reset(8,307,.86);race.start(true);
const replay=new RaceReplay(track,{gameVersion:GAME_VERSION,rules}).begin(race);
while(!race.done&&race.time<1800){race.step(DT,rules);replay.record(race);}
assert.ok(race.done&&race.entries.every(e=>e.finishTime!==null));
const json=replay.exportJSON();assert.ok(Buffer.byteLength(json)<32*1024*1024,'maximum UI race should remain importable');
const restored=RaceReplay.importJSON(track,json),end=restored.seek(restored.duration);assert.deepEqual(end.save(),race.save());assert.deepEqual(restored.timeline(),replay.timeline());
const report={schema:'nitro-fury.replay-stress.v1',gameVersion:GAME_VERSION,aiPolicyVersion:AI_POLICY_VERSION,trackId:track.trackId,trackVersion:track.version,seed:307,cars:8,rules,physicsHz:120,duration:race.time,finished:race.entries.filter(e=>e.finishTime!==null).length,checkpoints:replay.frames.length,events:replay.events.length,telemetryRecords:replay.telemetryRecords.length,prettyJsonBytes:Buffer.byteLength(json),maxImportBytes:32*1024*1024,exactFinalState:true,exactEventTimeline:true,maximumFinishTickDifference:0,environment:{platform:platform(),arch:arch(),node:process.version,cpu:cpus()[0]?.model},results:race.rank().map(e=>({name:e.name,seconds:e.finishTime,tick:Math.round(e.finishTime/DT)}))};
const output=process.argv[2]??`docs/verification/replay-stress-${GAME_VERSION}.json`;await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
