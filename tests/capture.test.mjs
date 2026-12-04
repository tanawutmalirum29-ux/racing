import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameAcknowledgements,CanvasCaptureFeed,sampleCapturePixels,compareCapturePixels,flushCaptureFeeds,encoderDrainBudget,pauseAndDrainRecorders} from '../game/capture.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
function fakeFeed(name){const acks=new FrameAcknowledgements();return {name,acks,method:'test-captured-track',paints:0,frozen:false,freeze(){this.frozen=true;},frameAfterPaint(ms){assert.equal(this.frozen,true);this.paints++;return acks.next(ms);},paintFrozen(){assert.equal(this.frozen,true);this.paints++;}};}

test('capture finish requires a matching proof from both outputs, not duplicate callbacks',async()=>{
 const landscape=fakeFeed('landscape'),portrait=fakeFeed('portrait'),result=flushCaptureFeeds([landscape,portrait],{holdMs:0,paceMs:1});let complete=false;result.then(()=>complete=true);
 assert.deepEqual([landscape.paints,portrait.paints],[1,1]);
 landscape.acks.receive(1);await turn();assert.equal(complete,false);
 portrait.acks.receive(3);const frames=await result;assert.deepEqual(frames.map(frame=>frame.timestamp),[1,3]);
 assert.ok(frames.every(frame=>frame.count===1&&frame.rawFramesConfirmed===1));
});

test('a stalled capture times out instead of claiming a final video frame',async()=>{
 const feed=fakeFeed('stalled');await assert.rejects(flushCaptureFeeds([feed],{timeoutMs:10,holdMs:0,paceMs:100}),/Timed out/);
 assert.equal(feed.acks.pending.size,0);assert.equal(feed.paints,1);
});

test('closing a capture rejects pending acknowledgements and cannot reuse an old frame',async()=>{
 const acks=new FrameAcknowledgements();acks.receive(1);const pending=acks.next(1000);acks.fail(Error('closed'));
 await assert.rejects(pending,/closed/);await assert.rejects(acks.next(1000),/closed/);assert.equal(acks.pending.size,0);
});

test('raw capture comparison allows RGB conversion noise but rejects a changed scene',()=>{
 const pixels=(red,green,blue)=>Uint8ClampedArray.from(Array.from({length:100},()=>[red,green,blue,255]).flat());
 const expected=pixels(30,70,110),same=compareCapturePixels(expected,expected);
 assert.equal(same.matched,true);assert.equal(same.meanAbsoluteChannelError,0);assert.equal(same.referenceHash,same.observedHash);
 assert.equal(compareCapturePixels(expected,pixels(32,69,108)).matched,true);
 const stale=pixels(30,70,110);for(let i=0;i<40;i+=4)stale[i]=230;
 const proof=compareCapturePixels(expected,stale);assert.equal(proof.matched,false);assert.equal(proof.changedPixelFraction,.1);assert.notEqual(proof.referenceHash,proof.observedHash);
 assert.throws(()=>compareCapturePixels(expected,new Uint8Array(4)),/matching RGBA/);
});

test('area samples survive chroma subsampling at coloured edges without loosening comparison thresholds',()=>{
 const width=8,height=8,source=new Uint8ClampedArray(width*height*4),roundTrip=new Uint8ClampedArray(source.length);
 const colours=[[200,70,40],[40,120,190]];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)source.set([...colours[(x+y)%2],255],(y*width+x)*4);
 // Full-range RGB -> YCbCr 4:2:0 -> RGB. Each 2x2 block shares its averaged
 // chroma; luma is retained per pixel, as in the raw capture conversion.
 for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
  const block=[];let cb=0,cr=0;
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
   const i=((y+dy)*width+x+dx)*4,[r,g,b]=source.slice(i,i+3);block.push([i,.299*r+.587*g+.114*b]);cb+=-.168736*r-.331264*g+.5*b;cr+=.5*r-.418688*g-.081312*b;
  }
  cb/=4;cr/=4;for(const [i,luma] of block)roundTrip.set([luma+1.402*cr,luma-.344136*cb-.714136*cr,luma+1.772*cb,255],i);
 }
 const nearest=pixels=>Uint8ClampedArray.from([0,4,32,36].flatMap(pixel=>Array.from(pixels.slice(pixel*4,pixel*4+4))));
 assert.equal(compareCapturePixels(nearest(source),nearest(roundTrip)).matched,false,'isolated edge pixels falsely reject the same chroma-subsampled scene');
 const expected=sampleCapturePixels(source,width,height,2),observed=sampleCapturePixels(roundTrip,width,height,2),proof=compareCapturePixels(expected.data,observed.data);
 assert.deepEqual([expected.width,expected.height],[2,2]);assert.equal(proof.matched,true);assert.ok(proof.meanAbsoluteChannelError<=1);
 const changed=new Uint8ClampedArray(roundTrip);for(let i=0;i<changed.length/2;i+=4)changed.set([30,30,30,255],i);
 assert.equal(compareCapturePixels(expected.data,sampleCapturePixels(changed,width,height,2).data).matched,false,'area averaging must still reject a different scene');
});

test('an earlier raw frame cannot acknowledge frozen pixels and remains available for diagnosis',async()=>{
 const acks=new FrameAcknowledgements(),expected=new Uint8ClampedArray([30,70,110,255,40,80,120,255]);
 const lastObservedFrame={width:2,height:1,data:null},confirmedFrame={width:2,height:1,data:null};let paints=0;
 const feed={acks,frozen:{},canvas:{width:2,height:1},expectedSample:expected,lastObservedFrame,confirmedFrame,
  observedContext:{drawImage(frame){lastObservedFrame.data=frame.data;},getImageData(){return {data:lastObservedFrame.data};}},
  confirmedContext:{drawImage(frame){confirmedFrame.data=new Uint8ClampedArray(frame.data);}},
  paint(){paints++;}
 };
 const pending=acks.next(1000),stale={data:new Uint8ClampedArray([220,10,10,255,210,10,10,255])};
 CanvasCaptureFeed.prototype.observeFrame.call(feed,stale,10);
 assert.equal(acks.pending.size,1);assert.equal(acks.count,0);assert.equal(paints,1);assert.equal(feed.lastPixelProof.matched,false);assert.deepEqual(lastObservedFrame.data,stale.data);assert.equal(confirmedFrame.data,null);
 CanvasCaptureFeed.prototype.observeFrame.call(feed,{data:expected},20);
 const result=await pending;assert.equal(result.timestamp,20);assert.equal(result.pixelProof.matched,true);assert.deepEqual(confirmedFrame.data,expected);
 CanvasCaptureFeed.prototype.observeFrame.call(feed,stale,30);
 assert.deepEqual(confirmedFrame.data,expected,'a later unmatched frame must not overwrite the confirmed raw frame');assert.deepEqual(lastObservedFrame.data,expected,'duplicate callbacks after proof need no full-sized readback');assert.equal(paints,1,'a mismatch without a pending capture must not generate more frames');
});

test('closing a feed drains and closes queued raw frames before releasing its reader',async()=>{
 const events=[],frames=[1,2,3].map(timestamp=>({timestamp,close(){events.push('close '+timestamp);}}));let index=0;
 const referenceFrame={pixels:'frozen'},feed={closed:false,acks:new FrameAcknowledgements(),referenceFrame,frozen:referenceFrame,expectedSample:new Uint8Array(4),
  observer:{stop(){events.push('stop observer');}},stream:{getTracks:()=>[{stop(){events.push('stop source');}}]},
  reader:{async read(){return index<frames.length?{value:frames[index++],done:false}:{done:true};},async cancel(){events.push('cancel');},releaseLock(){events.push('release');}},
  observeFrame(frame){events.push('observe '+frame.timestamp);CanvasCaptureFeed.prototype.close.call(this);}
 };
 await CanvasCaptureFeed.prototype.readFrames.call(feed);
 assert.deepEqual(events,['observe 1','stop observer','stop source','close 1','close 2','close 3','release']);
 assert.equal(feed.readerDone,true);assert.equal(feed.referenceFrame,referenceFrame);assert.equal(feed.frozen,null);
});

test('a raw-frame inspection exception still closes the frame and releases the reader',async()=>{
 const events=[],acks=new FrameAcknowledgements(),frame={timestamp:1,close(){events.push('close');}};
 const feed={closed:false,acks,reader:{async read(){return {value:frame,done:false};},releaseLock(){events.push('release');}},observeFrame(){throw Error('pixel read failed');}};
 await CanvasCaptureFeed.prototype.readFrames.call(feed);
 assert.deepEqual(events,['close','release']);assert.match(acks.error.message,/pixel read failed/);
});

test('frozen final pixels are paced while recording and their hold remains inside media duration',async()=>{
 let now=1000;const paintTimes=[],waits=[],recorders=['landscape','portrait'].map(name=>({name,state:'recording',pause(){this.state='paused';}}));
 const feeds=recorders.map(recorder=>({method:'test-raw-pixels',freeze(){},paintFrozen(){
  assert.equal(recorder.state,'recording','recorders must still accept input during the hold');paintTimes.push([recorder.name,now]);
 },frameAfterPaint(){this.paintFrozen();return Promise.resolve({at:now,timestamp:now*1000,pixelProof:{matched:true}});}}));
 // The fake clock only advances during scheduled holds; let promise callbacks
 // settle before advancing it so proof latency is independent of hold timing.
 const frames=await flushCaptureFeeds(feeds,{holdMs:240,paceMs:100,now:()=>now,wait:async ms=>{await turn();waits.push(ms);now+=ms;}});
 assert.ok(frames.every(frame=>frame.holdMs===240&&frame.heldMs===240&&frame.pacedFrames===3&&frame.rawFramesConfirmed===1&&frame.pixelProof.matched));
 const finalRequest=frames[0].lastRequestedAt;assert.equal(finalRequest-frames[0].at>=240,true);
 assert.ok(paintTimes.filter(([name])=>name==='landscape').length>=4);
 const drain=await pauseAndDrainRecorders(recorders,{now:()=>now,wait:async ms=>{assert.ok(recorders.every(recorder=>recorder.state==='paused'));now+=ms;}});
 assert.equal(drain.pausedAt,finalRequest,'media duration includes final-frame delivery before pausing');assert.equal(drain.drainedAt,finalRequest+2000,'the separate paused encoder drain is excluded from media duration');
});

test('pacing does not stall on coalesced identical frames after a positive pixel proof',async()=>{
 const feed=fakeFeed('coalesced');const result=flushCaptureFeeds([feed],{holdMs:30,paceMs:5,timeoutMs:100});
 feed.acks.receive(8,{pixelProof:{matched:true}});
 const [frame]=await result;
 assert.equal(frame.timestamp,8);assert.ok(frame.pacedFrames>=1);assert.equal(frame.rawFramesConfirmed,1);assert.ok(feed.paints>1);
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
