import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {FrameAcknowledgements,createCaptureStartup} from '../game/capture.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const fixture=()=>({recorder:new EventTarget(),feed:{acks:new FrameAcknowledgements(),closed:false}});
const emit=(recorder,type,detail={})=>recorder.dispatchEvent(Object.assign(new Event(type),detail));
const assertClean=({recorder,feed})=>{
 assert.equal(feed.acks.pending.size,0,'startup must release its raw-frame waiter');
 for(const type of ['start','error','stop'])assert.equal(getEventListeners(recorder,type).length,0,'startup must remove its '+type+' listener');
};

test('both native encoders and fresh captured tracks must be ready before a pair can launch',async()=>{
 const master=fixture(),portrait=fixture();master.feed.acks.receive(1);
 const start=performance.now(),a=createCaptureStartup(master.recorder,master.feed),b=createCaptureStartup(portrait.recorder,portrait.feed);
 let ready=false;const both=Promise.all([a.ready,b.ready]).then(value=>{ready=true;return value;});
 master.recorder.state=portrait.recorder.state='recording';
 emit(master.recorder,'start');await turn();assert.equal(ready,false,'recording state and an old frame cannot prove startup');
 portrait.feed.acks.receive(2);master.feed.acks.receive(3);
 await turn();assert.equal(ready,false,'a fast master must wait for the delayed portrait start event');
 emit(portrait.recorder,'start');const receipts=await both;
 assert.equal(ready,true);assert.equal(receipts[0].firstFrameAt,master.feed.acks.last.at);assert.equal(receipts[1].firstFrameAt,portrait.feed.acks.last.at);
 assert.ok(receipts.every(receipt=>receipt.startedAt>=start&&receipt.startedAt<=performance.now()));
 assert.ok(receipts[0].startedAt<=receipts[0].firstFrameAt);assert.ok(receipts[1].firstFrameAt<=receipts[1].startedAt);
 assertClean(master);assertClean(portrait);
});

test('either missing startup signal times out and releases all listeners and feed waiters',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const waitingFrame=fixture(),waitingStart=fixture(),a=createCaptureStartup(waitingFrame.recorder,waitingFrame.feed,{timeoutMs:30}),b=createCaptureStartup(waitingStart.recorder,waitingStart.feed,{timeoutMs:30});
 const rejected=Promise.all([assert.rejects(a.ready,/Timed out waiting for capture startup/),assert.rejects(b.ready,/Timed out waiting for capture startup/)]);
 emit(waitingFrame.recorder,'start');waitingStart.feed.acks.receive(1);await turn();
 t.mock.timers.tick(30);await rejected;assertClean(waitingFrame);assertClean(waitingStart);
});

test('cancelling during encoder preparation is final even if real events arrive later',async()=>{
 const value=fixture(),startup=createCaptureStartup(value.recorder,value.feed),reason=Error('session replaced');
 emit(value.recorder,'start');startup.cancel(reason);await assert.rejects(startup.ready,error=>error===reason);
 assertClean(value);emit(value.recorder,'start');value.feed.acks.receive(2);startup.cancel(Error('second cancellation'));
 await assert.rejects(startup.ready,error=>error===reason);assertClean(value);
});

test('encoder error, early stop and raw-track failure each reject startup with cleanup',async()=>{
 for(const mode of ['encoder','stop','track']){
  const value=fixture(),startup=createCaptureStartup(value.recorder,value.feed),reason=Error(mode+' failed');
  if(mode==='encoder')emit(value.recorder,'error',{error:reason});
  else if(mode==='stop')emit(value.recorder,'stop');
  else value.feed.acks.fail(reason);
  await assert.rejects(startup.ready,mode==='stop'?/Encoder stopped before capture was ready/:error=>error===reason);
  assertClean(value);
 }
});

test('a synchronous recorder.start failure may cancel before its ready rejection is observed',async()=>{
 const value=fixture(),startup=createCaptureStartup(value.recorder,value.feed),reason=Error('encoder constructor rejected configuration');
 value.recorder.start=()=>{throw reason;};
 try{value.recorder.start();assert.fail('start should fail');}catch(error){startup.cancel(error);}
 // Let an event-loop turn pass before attaching the caller's rejection
 // handler. Node's test runner would fail on an unhandled interim rejection.
 await turn();await assert.rejects(startup.ready,error=>error===reason);assertClean(value);
});

test('successful and cancelled startup release their actual timeout handles',async t=>{
 const timers=new Set(),set=globalThis.setTimeout,clear=globalThis.clearTimeout;
 t.mock.method(globalThis,'setTimeout',(callback,ms,...args)=>{const timer=set(()=>{timers.delete(timer);callback(...args);},ms);timers.add(timer);return timer;});
 t.mock.method(globalThis,'clearTimeout',timer=>{timers.delete(timer);return clear(timer);});
 for(const success of [true,false]){
  const value=fixture(),startup=createCaptureStartup(value.recorder,value.feed,{timeoutMs:30000});assert.equal(timers.size,2);
  if(success){emit(value.recorder,'start');value.feed.acks.receive(1);await startup.ready;}
  else{startup.cancel();await assert.rejects(startup.ready,/cancelled/);}
  assertClean(value);assert.equal(timers.size,0,'neither the startup deadline nor its feed timeout may remain');
 }
});

test('aborting one raw-frame wait leaves other consumers and future acknowledgements intact',async()=>{
 const acks=new FrameAcknowledgements(),controller=new AbortController(),reason=Error('wait cancelled');
 const cancelled=acks.next(1000,{signal:controller.signal}),other=acks.next(1000);controller.abort(reason);
 await assert.rejects(cancelled,error=>error===reason);assert.equal(acks.pending.size,1);assert.equal(getEventListeners(controller.signal,'abort').length,0);
 acks.receive(4);assert.equal((await other).timestamp,4);assert.equal(acks.pending.size,0);assert.equal(acks.error,null);
 await assert.rejects(acks.next(1000,{signal:controller.signal}),error=>error===reason);assert.equal(acks.pending.size,0);
 const success=new AbortController(),fresh=acks.next(1000,{signal:success.signal});acks.receive(5);await fresh;
 assert.equal(getEventListeners(success.signal,'abort').length,0,'successful acknowledgement also releases the abort listener');
});

test('closed feeds and invalid deadlines cannot leave an armed startup',async()=>{
 const value=fixture();value.feed.closed=true;
 const startup=createCaptureStartup(value.recorder,value.feed);await assert.rejects(startup.ready,/feed closed/);assertClean(value);
 for(const timeoutMs of [0,-1,NaN,Infinity])assert.throws(()=>createCaptureStartup(value.recorder,value.feed,{timeoutMs}),/Invalid capture startup timeout/);
 assertClean(value);
});
