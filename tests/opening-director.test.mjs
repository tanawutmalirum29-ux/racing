import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {StoryDirector,openingShot,OPENING_HOLD_SECONDS} from '../game/story-director.mjs';

test('opening follows the real front grid through GO, including shuffled eight-car grids',()=>{
 const track=new Track();
 for(const seed of [3,307,42,101]){
  const race=new Race(track).reset(8,seed,1),director=new StoryDirector();
  const front=[...race.entries].sort((a,b)=>a.grid-b.grid).slice(0,2).map(e=>e.id);
  assert.deepEqual(openingShot(race).ids,front);
  assert.deepEqual(director.update(race).ids,front);
  race.start(true);
  while(race.time<OPENING_HOLD_SECONDS-DT){
   race.step(DT,{intensity:1,drift:true,boost:true,technique:'auto',laps:1});
   assert.deepEqual(director.update(race).ids,front,'GO must not silently switch from the opening protagonists');
  }
 }
});

test('producer opening lock preserves the selected identities and drops absent IDs',()=>{
 const race=new Race(new Track()).reset(8,3,1);
 assert.deepEqual(openingShot(race,[5,2,5]).ids,[5,2]);
 assert.deepEqual(openingShot(race,[99,5]).ids,[5]);
 assert.deepEqual(openingShot(race,[-1]).ids,openingShot(race).ids);
 const director=new StoryDirector().lock([5,2]);
 assert.deepEqual(director.update(race).ids,[5,2]);
});
