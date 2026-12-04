import test from 'node:test';
import assert from 'node:assert/strict';
import {INTRO_END} from '../game/launch.mjs';
import {advanceOpeningTime,openingStageAt} from '../game/opening-programme.mjs';

function observedProgramme(pattern){
 let time=0,wall=0,frame=0;const frames=[{time,wall,stage:openingStageAt(time)}];
 while(time<INTRO_END){
  const elapsed=pattern[frame++%pattern.length];wall+=elapsed;
  time=advanceOpeningTime(time,elapsed);frames.push({time,wall,stage:openingStageAt(time)});
  assert.ok(frame<2000,'opening must finish');
 }
 return {frames,wall,time};
}
function assertCompleteProgramme(frames){
 const opening=frames.filter(frame=>frame.time<INTRO_END);
 assert.deepEqual([...new Set(opening.map(frame=>frame.stage))],['course-corner','course-feature','course-descent','course-shortcut','grid','focus']);
 assert.ok(opening.some(frame=>frame.time>=4.8&&frame.time<5.9),'the front half of the grid must actually be painted');
 assert.ok(opening.some(frame=>frame.time>=5.9&&frame.time<7),'the rear half of the grid must actually be painted');
 assert.deepEqual([...new Set(opening.filter(frame=>frame.time>=7).map(frame=>Math.ceil(INTRO_END-frame.time)))],[3,2,1]);
}

test('normal rendering retains the full ten-second opening without altering the race boundary remainder',()=>{
 for(const hz of [30,60,120]){
  const run=observedProgramme([1/hz]);assertCompleteProgramme(run.frames);
  assert.ok(Math.abs(run.wall-INTRO_END)<=1/hz+1e-9);
  assert.ok(Math.abs(run.time-run.wall)<1e-9,'ordinary frame time is never discarded');
 }
 const next=advanceOpeningTime(9.98,.04);
 assert.ok(Math.abs(next-10.02)<1e-9,'the caller can advance the first20ms of racing after the full opening');
});

test('realistic multi-second render gaps cannot skip any location, grid half or countdown digit',()=>{
 for(const pattern of [[2],[.6076,2,.5668,.7332,.6,.65,2.8],[3.7,.1,4.3,.2,6],[.9,8,.3,2.7]]){
  const run=observedProgramme(pattern);assertCompleteProgramme(run.frames);
  assert.ok(run.wall>=INTRO_END,'slow painting extends the presentation rather than starting the race early');
  for(let i=1;i<run.frames.length;i++)assert.ok(run.frames[i].time-run.frames[i-1].time<=1+1e-9);
 }
});

test('invalid or negative elapsed observations cannot rewind or corrupt the opening',()=>{
 for(const elapsed of [-1,NaN,Infinity,-Infinity])assert.equal(advanceOpeningTime(3.6,elapsed),3.6);
 assert.equal(advanceOpeningTime(3.6,0),3.6);
});
