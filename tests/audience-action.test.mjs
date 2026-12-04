import test from 'node:test';
import assert from 'node:assert/strict';
import {actionCaption} from '../game/broadcast.mjs';

test('action captions name the visible rivals briefly, never an unrelated car or empty shot',()=>{
 const race={time:8.6,entries:[{id:0,name:'CRIMSON'},{id:6,name:'EMBER'},{id:2,name:'VENOM'}]},shot={ids:[0,6],startedAt:7,actionCue:{title:'เบียดแย่งไลน์',ids:[0,6]}},view={visibleIds:[0,6],offscreenIds:[]};
 assert.equal(actionCaption(race,shot,view,'running').title,'เบียดแย่งไลน์');
 assert.deepEqual(actionCaption(race,shot,view,'running').entries.map(e=>e.id),[0,6]);
 assert.equal(actionCaption(race,shot,{visibleIds:[0,2]},'running'),null);
 assert.equal(actionCaption(race,{...shot,ids:[0,2]},view,'running'),null);
 assert.equal(actionCaption(race,shot,{visibleIds:[0,6],offscreenIds:[6]},'running'),null);
 for(const phase of ['ready','intro','finished'])assert.equal(actionCaption(race,shot,view,phase),null);
 assert.equal(actionCaption({...race,time:10},shot,view,'running'),null);
});
