import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameAcknowledgements,flushCaptureFeeds,encoderDrainBudget,pauseAndDrainRecorders} from '../game/capture.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
function fakeFeed(name){const acks=new FrameAcknowledgements();return {name,acks,method:'test-captured-track',paints:0,frozen:false,freeze(){this.frozen=true;},frameAfterPaint(ms){assert.equal(this.frozen,true);this.paints++;return acks.next(ms);}};}

test('capture finish waits for both outputs and a fresh frame after the in-flight barrier',async()=>{
 const landscape=fakeFeed('landscape'),portrait=fakeFeed('portrait'),result=flushCaptureFeeds([landscape,portrait]);let complete=false;result.then(()=>complete=true);
 assert.deepEqual([landscape.paints,portrait.paints],[1,1]);
 landscape.acks.receive(1);await turn();assert.deepEqual([landscape.paints,portrait.paints],[1,1]);assert.equal(complete,false);
 portrait.acks.receive(1);await turn();assert.deepEqual([landscape.paints,portrait.paints],[2,2]);assert.equal(complete,false);
 landscape.acks.receive(2);await turn();assert.equal(complete,false);
 portrait.acks.receive(3);const frames=await result;assert.deepEqual(frames.map(frame=>frame.timestamp),[2,3]);
 assert.ok(frames.every(frame=>frame.count===2));
});

test('a stalled capture times out instead of claiming a final video frame',async()=>{
 const feed=fakeFeed('stalled');await assert.rejects(flushCaptureFeeds([feed],{timeoutMs:10}),/Timed out/);
 assert.equal(feed.acks.pending.size,0);assert.equal(feed.paints,1);
});

test('closing a capture rejects pending acknowledgements and cannot reuse an old frame',async()=>{
 const acks=new FrameAcknowledgements();acks.receive(1);const pending=acks.next(1000);acks.fail(Error('closed'));
 await assert.rejects(pending,/closed/);await assert.rejects(acks.next(1000),/closed/);assert.equal(acks.pending.size,0);
});

test('encoder drain uses recent frame timing with a two-second floor and four-second ceiling',()=>{
 assert.deepEqual(encoderDrainBudget([]),{encoderDrainMs:2000,recentFrameP95Ms:0});
 assert.equal(encoderDrainBudget(Array(120).fill(16.67)).encoderDrainMs,2000);
 assert.deepEqual(encoderDrainBudget(Array(120).fill(620)),{encoderDrainMs:2480,recentFrameP95Ms:620});
 assert.equal(encoderDrainBudget(Array(120).fill(1500)).encoderDrainMs,4000);
 assert.equal(encoderDrainBudget([...Array(120).fill(1500),...Array(120).fill(25),NaN,-1]).encoderDrainMs,2000);
});

test('both recorders pause before encoder drain and the processing delay stays outside media time',async()=>{
 let now=101238.7;const calls=[],startedAt=1000;
 const recorders=['landscape','portrait'].map(name=>({name,state:'recording',pause(){calls.push('pause '+name);this.state='paused';}}));
 const receipt=await pauseAndDrainRecorders(recorders,{frameIntervalsMs:Array(120).fill(620),now:()=>now,wait:async ms=>{
  assert.deepEqual(calls,['pause landscape','pause portrait']);assert.ok(recorders.every(recorder=>recorder.state==='paused'));
  calls.push('drain '+ms);now+=ms;
 }});
 const mediaDuration=(receipt.pausedAt-startedAt)/1000;
 assert.equal(mediaDuration,100.2387);assert.equal(receipt.drainedAt-receipt.pausedAt,2480);assert.equal(receipt.encoderDrainMs,2480);
 assert.deepEqual(calls,['pause landscape','pause portrait','drain 2480']);
});
