import test from 'node:test';
import assert from 'node:assert/strict';
import {portraitCrop,timeGap,timeText} from '../game/broadcast.mjs';
import {Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {broadcastCamera} from '../game/renderer.mjs';
test('portrait crop preserves a close pair or explicitly selects a full-width shot',()=>{
 const track=new Track(),race=new Race(track).reset(2,3),ids=[0,1],view=broadcastCamera(track,race.entries,{ids,mode:'pair'},16/9);
 const crop=portraitCrop(race.entries,ids,view,1920,1080);assert.ok(crop.x>=0&&crop.x+crop.width<=1920+.01);assert.ok(crop.height===1080);assert.ok(['pair','wide'].includes(crop.layout));
 race.entries[1].car.x+=60;assert.equal(portraitCrop(race.entries,ids,view,1920,1080).wide,true);
});
test('spectator gaps distinguish branched positions from actual finish timestamps',()=>{
 const a={finishTime:null,car:{roadId:'main',progress:50,speed:20}},b={finishTime:null,car:{roadId:'cut',progress:48,speed:20}};
 assert.deepEqual(timeGap(a,b),{branch:true});b.car.roadId='main';assert.equal(timeGap(a,b).exact,false);a.finishTime=81.733333;b.finishTime=81.783333;assert.ok(Math.abs(timeGap(a,b).seconds-.05)<1e-10);assert.equal(timeGap(a,b).exact,true);
});
test('timing readouts round at the millisecond boundary and handle missing finish time',()=>{assert.equal(timeText(59.9999),'01:00.000');assert.equal(timeText(null),'—');assert.equal(timeText(78.46666667),'01:18.467');});
