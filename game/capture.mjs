// Canvas capture is asynchronous: requestFrame() requests the next painted frame,
// not a synchronous copy. Acknowledgements come from the captured video track.
// Capture specification references are in docs/verification/CAPTURE-NOTES.md.

export class FrameAcknowledgements {
 constructor(){this.count=0;this.last=null;this.pending=new Set();this.error=null;}
 receive(timestamp=null,detail={}){
  this.count++;this.last={...detail,count:this.count,at:performance.now(),timestamp};
  for(const waiter of [...this.pending])waiter.resolve(this.last);
 }
 next(timeoutMs,{signal}={}){
  if(this.error)return Promise.reject(this.error);
  if(signal?.aborted)return Promise.reject(signal.reason??Error('Captured frame wait cancelled'));
  return new Promise((resolve,reject)=>{
   const waiter={timer:null},settle=(complete,value)=>{
    if(!this.pending.delete(waiter))return;
    clearTimeout(waiter.timer);signal?.removeEventListener('abort',abort);complete(value);
   },abort=()=>waiter.reject(signal.reason??Error('Captured frame wait cancelled'));
   waiter.resolve=value=>settle(resolve,value);waiter.reject=error=>settle(reject,error);
   this.pending.add(waiter);
   signal?.addEventListener('abort',abort,{once:true});
   waiter.timer=setTimeout(()=>waiter.reject(Error('Timed out waiting for the final captured video frame')),timeoutMs);
  });
 }
 fail(error){
  this.error=error;
  for(const waiter of [...this.pending])waiter.reject(error);
 }
}

// Install this before calling recorder.start(). A recording state alone does
// not mean the browser has started its asynchronous encoder. Both a real
// start event and a fresh raw-track acknowledgement are required; neither
// changes the recording's media origin or advances the game clock.
export function createCaptureStartup(recorder,feed,{timeoutMs=30000}={}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0)throw Error('Invalid capture startup timeout');
 if(!recorder?.addEventListener||!recorder?.removeEventListener||!feed?.acks?.next)throw Error('Capture startup needs a recorder and an acknowledged feed');
 const controller=new AbortController();let settled=false,startedAt=null,firstFrameAt=null,timer=null,resolveReady,rejectReady;
 const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
 // recorder.start() can throw synchronously before its caller can await ready.
 // Keep the returned promise rejectable without an unhandled interim rejection.
 ready.catch(()=>{});
 const cleanup=()=>{clearTimeout(timer);for(const [type,listener] of listeners)recorder.removeEventListener(type,listener);controller.abort();};
 const fail=reason=>{if(settled)return;settled=true;cleanup();rejectReady(reason instanceof Error?reason:Error(String(reason??'Capture startup cancelled')));};
 const complete=()=>{if(settled||startedAt===null||firstFrameAt===null)return;settled=true;cleanup();resolveReady({startedAt,firstFrameAt});};
 const listeners=[['start',()=>{startedAt??=performance.now();complete();}],['error',event=>fail(event.error??Error('Encoder failed while starting capture'))],['stop',()=>fail(Error('Encoder stopped before capture was ready'))]];
 try{
  for(const [type,listener] of listeners)recorder.addEventListener(type,listener);
  timer=setTimeout(()=>fail(Error('Timed out waiting for capture startup')),timeoutMs);
  feed.acks.next(timeoutMs,{signal:controller.signal}).then(frame=>{
   if(settled)return;if(!Number.isFinite(frame?.at)){fail(Error('Invalid captured frame acknowledgement'));return;}
   firstFrameAt=frame.at;complete();
  },fail);
  if(feed.closed)fail(Error('Capture feed closed before startup'));
 }catch(error){fail(error);}
 return {ready,cancel:fail};
}

// This comparison concerns the raw capture feed, before encoding. Allow the
// small RGB conversion error of a captured VideoFrame, while rejecting a
// different scene. The saved full-size raw frame supplies independent content
// checks (for example the race clock); this is not encoded-file verification.
export function sampleCapturePixels(pixels,width,height,maxDimension=96){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||pixels.length!==width*height*4||!Number.isInteger(maxDimension)||maxDimension<1)throw Error('Invalid capture sample dimensions');
 const scale=Math.min(1,maxDimension/Math.max(width,height)),sampleWidth=Math.max(1,Math.round(width*scale)),sampleHeight=Math.max(1,Math.round(height*scale));
 const data=new Uint8ClampedArray(sampleWidth*sampleHeight*4);
 // Average the whole cell, rather than choosing one saturated edge pixel.
 // Capture may subsample chroma to 4:2:0: individual edge colours can change
 // substantially while their area average and the actual scene stay intact.
 for(let y=0;y<sampleHeight;y++)for(let x=0;x<sampleWidth;x++){
  const left=Math.floor(x*width/sampleWidth),right=Math.floor((x+1)*width/sampleWidth),top=Math.floor(y*height/sampleHeight),bottom=Math.floor((y+1)*height/sampleHeight);
  let red=0,green=0,blue=0;
  for(let row=top;row<bottom;row++)for(let column=left;column<right;column++){const i=(row*width+column)*4;red+=pixels[i];green+=pixels[i+1];blue+=pixels[i+2];}
  const count=(right-left)*(bottom-top),out=(y*sampleWidth+x)*4;data[out]=red/count;data[out+1]=green/count;data[out+2]=blue/count;data[out+3]=255;
 }
 return {data,width:sampleWidth,height:sampleHeight};
}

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
    this.method='track-processor';this.reading=this.readFrames();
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
  const reader=this.reader;
  try{
   // A stopped track can still have a delivered or queued frame. Consume it
   // through `done` and close it, rather than abandoning it when closed flips.
   for(;;){const {value,done}=await reader.read();try{if(!done&&!this.closed)this.observeFrame(value,value.timestamp);}finally{value?.close();}if(done)break;}
  }catch(error){if(!this.closed)this.acks.fail(error);}
  finally{this.readerDone=true;clearTimeout(this.readerCloseTimer);try{reader.releaseLock();}catch{}}
 }
 observeFrame(frame,timestamp){
  if(!this.frozen){this.acks.receive(timestamp);return;}
  // Identical post-proof requests still reach the encoder; they need no repeated readback.
  if(this.confirmedFrame&&!this.acks.pending.size)return;
  if(!this.lastObservedFrame){this.lastObservedFrame=document.createElement('canvas');this.lastObservedFrame.width=this.canvas.width;this.lastObservedFrame.height=this.canvas.height;this.observedContext=this.lastObservedFrame.getContext('2d',{alpha:false,willReadFrequently:true});}
  this.observedContext.drawImage(frame,0,0,this.lastObservedFrame.width,this.lastObservedFrame.height);
  const sample=sampleCapturePixels(this.observedContext.getImageData(0,0,this.lastObservedFrame.width,this.lastObservedFrame.height).data,this.lastObservedFrame.width,this.lastObservedFrame.height);
  const pixelProof={...compareCapturePixels(this.expectedSample,sample.data),sampleWidth:sample.width,sampleHeight:sample.height,sampleMethod:'area-average'};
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
  const context=this.frozen.getContext('2d',{alpha:false,willReadFrequently:true});context.drawImage(this.canvas,0,0);
  this.expectedSample=sampleCapturePixels(context.getImageData(0,0,this.frozen.width,this.frozen.height).data,this.frozen.width,this.frozen.height).data;
  this.referenceFrame=this.frozen;
 }
 frameAfterPaint(timeoutMs){const captured=this.acks.next(timeoutMs);this.paintFrozen();return captured;}
 paintFrozen(){this.paint(this.frozen);}
 close(){
  if(this.closed)return;this.closed=true;this.acks?.fail(Error('Capture feed closed'));
  // Ending the input closes the processor stream. Let readFrames release any
  // values already delivered; cancel only if that stopped stream fails to end.
  this.observer?.stop();
  if(this.reader&&!this.readerDone)this.readerCloseTimer=setTimeout(()=>{if(!this.readerDone)this.reader.cancel().catch(()=>{});},1000);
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
