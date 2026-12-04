// Canvas capture is asynchronous: requestFrame() requests the next painted frame,
// not a synchronous copy. Acknowledgements come from the captured video track.
// Capture specification references are in docs/verification/CAPTURE-NOTES.md.

export class FrameAcknowledgements {
 constructor(){this.count=0;this.last=null;this.pending=new Set();this.error=null;}
 receive(timestamp=null,detail={}){
  this.count++;this.last={...detail,count:this.count,at:performance.now(),timestamp};
  for(const waiter of [...this.pending]){clearTimeout(waiter.timer);this.pending.delete(waiter);waiter.resolve(this.last);}
 }
 next(timeoutMs){
  if(this.error)return Promise.reject(this.error);
  return new Promise((resolve,reject)=>{
   const waiter={resolve,reject,timer:null};
   waiter.timer=setTimeout(()=>{this.pending.delete(waiter);reject(Error('Timed out waiting for the final captured video frame'));},timeoutMs);
   this.pending.add(waiter);
  });
 }
 fail(error){
  this.error=error;
  for(const waiter of this.pending){clearTimeout(waiter.timer);waiter.reject(error);}this.pending.clear();
 }
}

// This comparison concerns the raw capture feed, before encoding. Allow the
// small RGB conversion error of a captured VideoFrame, while rejecting a
// different scene. The saved full-size raw frame supplies independent content
// checks (for example the race clock); this is not encoded-file verification.
export function compareCapturePixels(expected,actual){
 if(!expected.length||expected.length!==actual.length||expected.length%4)throw Error('Capture pixel samples must have matching RGBA dimensions');
 let difference=0,changed=0,maximum=0,expectedHash=2166136261,actualHash=2166136261;
 for(let i=0;i<expected.length;i+=4){
  let pixelDifference=0;
  for(let channel=0;channel<3;channel++){
   const a=expected[i+channel],b=actual[i+channel],delta=Math.abs(a-b);
   difference+=delta;pixelDifference=Math.max(pixelDifference,delta);
   expectedHash=Math.imul(expectedHash^a,16777619);actualHash=Math.imul(actualHash^b,16777619);
  }
  maximum=Math.max(maximum,pixelDifference);if(pixelDifference>16)changed++;
 }
 const pixels=expected.length/4,meanAbsoluteChannelError=difference/(pixels*3),changedPixelFraction=changed/pixels;
 return {matched:meanAbsoluteChannelError<=4&&changedPixelFraction<=.025,meanAbsoluteChannelError,changedPixelFraction,maxChannelDifference:maximum,comparedPixels:pixels,referenceHash:(expectedHash>>>0).toString(16).padStart(8,'0'),observedHash:(actualHash>>>0).toString(16).padStart(8,'0')};
}

export class CanvasCaptureFeed {
 constructor(source){
  this.canvas=document.createElement('canvas');this.canvas.width=source.width;this.canvas.height=source.height;
  this.context=this.canvas.getContext('2d',{alpha:false});this.context.drawImage(source,0,0);
  this.stream=this.canvas.captureStream(0);this.track=this.stream.getVideoTracks()[0];
  this.acks=new FrameAcknowledgements();this.closed=false;this.method=null;
  if(!this.track?.requestFrame){this.close();throw Error('This browser cannot request a captured video frame');}
  try{
   this.observer=this.track.clone();
   if(globalThis.MediaStreamTrackProcessor){
    this.reader=new MediaStreamTrackProcessor({track:this.observer,maxBufferSize:1}).readable.getReader();
    this.method='track-processor';this.readFrames();
   }else{
    const video=this.monitor=document.createElement('video');
    if(!video.requestVideoFrameCallback)throw Error('This browser cannot confirm a captured video frame');
    video.muted=true;video.playsInline=true;video.autoplay=true;
    video.style.cssText='position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none';
    video.srcObject=new MediaStream([this.observer]);document.body.append(video);
    this.method='video-frame-callback';
    const receive=(_now,metadata)=>{if(this.closed)return;try{this.observeFrame(video,metadata.mediaTime*1e6);}catch(error){this.acks.fail(error);return;}this.callback=video.requestVideoFrameCallback(receive);};
    this.callback=video.requestVideoFrameCallback(receive);
    video.play().catch(error=>this.acks.fail(error));
   }
  }catch(error){this.close();throw error;}
 }
 async readFrames(){
  try{
   // Drain queued frames even when close() races with a pending read. Every
   // frame handed out by the processor is explicitly closed.
   while(true){const {value,done}=await this.reader.read();if(done)break;try{if(!this.closed)this.observeFrame(value,value.timestamp);}finally{value.close();}}
  }catch(error){if(!this.closed)this.acks.fail(error);}
  finally{this.reader.releaseLock();}
 }
 observeFrame(frame,timestamp){
  if(!this.frozen){this.acks.receive(timestamp);return;}
  // Once the frozen image is proven, repeated identical frames need no
  // full-resolution copies or acknowledgements. They still reach the encoder.
  if(this.confirmedFrame&&!this.acks.pending.size)return;
  if(!this.lastObservedFrame){this.lastObservedFrame=document.createElement('canvas');this.lastObservedFrame.width=this.canvas.width;this.lastObservedFrame.height=this.canvas.height;this.observedContext=this.lastObservedFrame.getContext('2d',{alpha:false});}
  this.observedContext.drawImage(frame,0,0,this.lastObservedFrame.width,this.lastObservedFrame.height);
  this.sampleContext.drawImage(this.lastObservedFrame,0,0,this.sample.width,this.sample.height);
  const pixelProof={...compareCapturePixels(this.expectedSample,this.sampleContext.getImageData(0,0,this.sample.width,this.sample.height).data),sampleWidth:this.sample.width,sampleHeight:this.sample.height};
  this.lastPixelProof=pixelProof;
  if(!pixelProof.matched){
   // A cloned track can deliver an earlier in-flight frame. Keep waiting for
   // the frozen pixels instead of treating any frame callback as confirmation.
   if(this.acks.pending.size)this.paint(this.frozen);
   return;
  }
  if(!this.confirmedFrame){this.confirmedFrame=document.createElement('canvas');this.confirmedFrame.width=this.canvas.width;this.confirmedFrame.height=this.canvas.height;this.confirmedContext=this.confirmedFrame.getContext('2d',{alpha:false});}
  this.confirmedContext.drawImage(this.lastObservedFrame,0,0,this.confirmedFrame.width,this.confirmedFrame.height);
  this.acks.receive(timestamp,{pixelProof});
 }
 paint(source){if(this.closed)return;this.context.drawImage(source,0,0);this.track.requestFrame();}
 freeze(){
  this.frozen=document.createElement('canvas');this.frozen.width=this.canvas.width;this.frozen.height=this.canvas.height;
  this.frozen.getContext('2d',{alpha:false}).drawImage(this.canvas,0,0);
  const scale=96/Math.max(this.canvas.width,this.canvas.height);
  this.sample=document.createElement('canvas');this.sample.width=Math.max(1,Math.round(this.canvas.width*scale));this.sample.height=Math.max(1,Math.round(this.canvas.height*scale));
  this.sampleContext=this.sample.getContext('2d',{alpha:false,willReadFrequently:true});this.sampleContext.imageSmoothingEnabled=false;
  this.sampleContext.drawImage(this.frozen,0,0,this.sample.width,this.sample.height);
  this.expectedSample=this.sampleContext.getImageData(0,0,this.sample.width,this.sample.height).data;
 }
 frameAfterPaint(timeoutMs){const captured=this.acks.next(timeoutMs);this.paintFrozen();return captured;}
 paintFrozen(){this.paint(this.frozen);}
 close(){
  if(this.closed)return;this.closed=true;this.acks?.fail(Error('Capture feed closed'));
  // Stop the observer first, letting readFrames close every queued VideoFrame.
  // Cancelling the reader while buffered frames exist can leave them to GC.
  this.observer?.stop();
  if(this.monitor){if(this.callback!==undefined)this.monitor.cancelVideoFrameCallback?.(this.callback);this.monitor.pause();this.monitor.srcObject=null;this.monitor.remove();}
  for(const track of this.stream?.getTracks()??[])track.stop();
  this.frozen=null;this.expectedSample=null;
 }
}

export async function flushCaptureFeeds(feeds,{timeoutMs=8000,holdMs=2000,paceMs=100,now=()=>performance.now(),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(holdMs)||holdMs<0||!Number.isFinite(paceMs)||paceMs<=0)throw Error('Invalid final capture hold timing');
 for(const feed of feeds)feed.freeze();
 // A positive pixel match on each independent raw track proves the frozen
 // image reached that track. Identical repaint requests can be coalesced by
 // a browser, so never require a fresh callback for every repeated request.
 let frames=null,pacedFrames=0,proofRequests=0;
 const proof=Promise.all(feeds.map(feed=>feed.frameAfterPaint(timeoutMs))).then(value=>{frames=value;return value;});
 while(!frames){
  let timer;
  try{await Promise.race([proof,new Promise(resolve=>{timer=setTimeout(resolve,paceMs);})]);}
  finally{clearTimeout(timer);}
  if(frames)break;
  for(const feed of feeds)feed.paintFrozen();
  proofRequests++;
 }
 const heldAt=now();
 // Keep the encoders accepting paced input after the initial pixel proof.
 // These are requests, not claims of additional decoded/encoded frames.
 while(now()-heldAt<holdMs){
  await wait(Math.min(paceMs,holdMs-(now()-heldAt)));
  for(const feed of feeds)feed.paintFrozen();
  pacedFrames++;
 }
 const heldMs=now()-heldAt;
 return frames.map((frame,index)=>({...frame,method:feeds[index].method,holdMs,heldMs,pacedFrames,proofRequests,rawFramesConfirmed:1,lastRequestedAt:now()}));
}

export function encoderDrainBudget(frameIntervalsMs=[]){
 const recent=frameIntervalsMs.slice(-120).filter(value=>Number.isFinite(value)&&value>0).sort((a,b)=>a-b);
 const p95Ms=recent[Math.floor((recent.length-1)*.95)]??0;
 // CI exposed about four rendered frames still queued at encoder shutdown.
 // Pause input while those jobs run; the budget is bounded and is not evidence
 // of encoded-frame delivery. The decoded-file acceptance check supplies that.
 return {encoderDrainMs:Math.min(4000,Math.max(2000,p95Ms*4)),recentFrameP95Ms:p95Ms};
}

export async function pauseAndDrainRecorders(recorders,{frameIntervalsMs=[],now=()=>performance.now(),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const pausedAt=now(),budget=encoderDrainBudget(frameIntervalsMs);
 for(const recorder of recorders){
  if(recorder.state==='recording')recorder.pause();
  else if(recorder.state!=='paused')throw Error('An encoder stopped before its queued frames could drain');
 }
 await wait(budget.encoderDrainMs);
 return {pausedAt,drainedAt:now(),...budget};
}
