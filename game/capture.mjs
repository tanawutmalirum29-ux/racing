// Canvas capture is asynchronous: requestFrame() requests the next painted frame,
// not a synchronous copy. Acknowledgements come from the captured video track.
// Capture specification references are in docs/verification/CAPTURE-NOTES.md.

export class FrameAcknowledgements {
 constructor(){this.count=0;this.last=null;this.pending=new Set();this.error=null;}
 receive(timestamp=null){
  this.count++;this.last={count:this.count,at:performance.now(),timestamp};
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
    const receive=(_now,metadata)=>{if(this.closed)return;this.acks.receive(metadata.mediaTime*1e6);this.callback=video.requestVideoFrameCallback(receive);};
    this.callback=video.requestVideoFrameCallback(receive);
    video.play().catch(error=>this.acks.fail(error));
   }
  }catch(error){this.close();throw error;}
 }
 async readFrames(){
  try{
   while(!this.closed){const {value,done}=await this.reader.read();if(done)break;const timestamp=value.timestamp;value.close();if(!this.closed)this.acks.receive(timestamp);}
  }catch(error){if(!this.closed)this.acks.fail(error);}
 }
 paint(source){if(this.closed)return;this.context.drawImage(source,0,0);this.track.requestFrame();}
 freeze(){
  this.frozen=document.createElement('canvas');this.frozen.width=this.canvas.width;this.frozen.height=this.canvas.height;
  this.frozen.getContext('2d',{alpha:false}).drawImage(this.canvas,0,0);
 }
 frameAfterPaint(timeoutMs){const captured=this.acks.next(timeoutMs);this.paint(this.frozen);return captured;}
 close(){
  if(this.closed)return;this.closed=true;this.acks?.fail(Error('Capture feed closed'));
  this.reader?.cancel().catch(()=>{});this.observer?.stop();
  if(this.monitor){if(this.callback!==undefined)this.monitor.cancelVideoFrameCallback?.(this.callback);this.monitor.pause();this.monitor.srcObject=null;this.monitor.remove();}
  for(const track of this.stream?.getTracks()??[])track.stop();
 }
}

export async function flushCaptureFeeds(feeds,{timeoutMs=8000}={}){
 const deadline=performance.now()+timeoutMs;
 for(const feed of feeds)feed.freeze();
 // The first round retires an already in-flight capture. The second requests a
 // fresh paint only after all outputs crossed that barrier, using frozen pixels.
 let frames=[];
 for(let round=0;round<2;round++)frames=await Promise.all(feeds.map(feed=>feed.frameAfterPaint(Math.max(1,deadline-performance.now()))));
 return frames.map((frame,index)=>({...frame,method:feeds[index].method}));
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
