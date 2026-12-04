import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';

// Called by the producer end-to-end suite on its existing, locally served page.
// These are real GPU renders and a real MediaRecorder audio file, not synthetic reports.
export async function checkPresentation(page){
 mkdirSync('artifacts/presentation',{recursive:true});
 const pictures=await page.evaluate(async()=>{
  const [{Track,DT},{Race},{Renderer},{TRACKS}]=await Promise.all([
   import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs'),import('/game/tracks.mjs')]);
  const results=[];
  for(const definition of TRACKS){
   const track=new Track(definition.id),race=new Race(track).reset(8,3,.86);race.start(true);
   for(let i=0;i<120*32;i++)race.step(DT,{intensity:.86,drift:true,boost:true,technique:'auto',laps:1});
   const canvas=document.createElement('canvas'),renderer=new Renderer(canvas,track),identity=JSON.stringify(race.save());
   const debug=renderer.gl.getExtension('WEBGL_debug_renderer_info');
   const device={vendor:debug?renderer.gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):renderer.gl.getParameter(renderer.gl.VENDOR),renderer:debug?renderer.gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):renderer.gl.getParameter(renderer.gl.RENDERER),userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency};
   for(const [quality,width,height] of [['low',960,540],['medium',1280,720],['high',1920,1080]]){
    renderer.setQuality(quality);renderer.resize(width,height);renderer.reset();
    const cpu=[];for(let i=0;i<3;i++){renderer.render(race.entries[0].car,1/60,'chase',true,true,race.entries,null,{mode:'pair',ids:[0,1],reason:'same-pose-quality-check'});cpu.push(renderer.renderStats.cpuMs);await new Promise(requestAnimationFrame);}
    const error=renderer.gl.getError();
    const png=canvas.toDataURL('image/png').split(',')[1];
    results.push({track:definition.id,quality,width,height,seed:3,raceTime:race.time,poseUnchanged:identity===JSON.stringify(race.save()),glError:error,renderedCars:renderer.racerDrawCount,triangles:renderer.worldStats.totalTriangles,visibleTriangles:renderer.worldStats.visibleTriangles,cpuMs:cpu,gpuMs:renderer.renderStats.gpuMs,device,png});
   }
   renderer.dispose();renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return results;
 });
 for(const picture of pictures){
  assert.equal(picture.glError,0,`${picture.track}/${picture.quality} shader or drawing error`);
  assert.equal(picture.poseUnchanged,true,'camera and quality must not alter race state');
  assert.ok(picture.renderedCars>=2,'both protagonists should remain in the shot');
  writeFileSync(`artifacts/presentation/${picture.track}-${picture.quality}.png`,Buffer.from(picture.png,'base64'));delete picture.png;
 }
 writeFileSync('artifacts/presentation/graphics-measurements.json',JSON.stringify({note:'CI software/hardware shown per sample. Three warmed frames per quality are rendering diagnostics, not a device FPS certification.',samples:pictures},null,2));
 const renovatedViews=await page.evaluate(async()=>{
  const [{Track,DT},{Race},{Renderer,headlightRig}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs')]);
  const track=new Track(),race=new Race(track).reset(8,3,1);race.start(true);
  const canvas=document.createElement('canvas'),renderer=new Renderer(canvas,track),views=[];
  renderer.setQuality('high');renderer.resize(1920,1080);
  const rules={intensity:1,drift:true,boost:true,technique:'auto',laps:1},tunnelSector=track.sectors.find(s=>s.id==='tunnel');
  async function capture(name,ids,mode){
   const identity=JSON.stringify(race.save()),focus=race.entries.find(e=>e.id===ids[0]);renderer.reset();
   for(let frame=0;frame<3;frame++){renderer.render(focus.car,1/60,mode,true,true,race.entries,null,{mode,ids,reason:name,cameraId:name==='tunnel-duel'?'tunnel-duel':undefined});await new Promise(requestAnimationFrame);}
   const actualView=renderer.lastView,selected=ids.map(id=>race.entries.find(e=>e.id===id)),m=actualView.vp;
   const selectedBounds=selected.map(({id,car:c})=>{
    const points=[];let inFront=true;
    for(const x of [-1.3,1.3])for(const y of [.04,1.5])for(const z of [-2.6,2.6]){
     const X=c.x+x*Math.cos(c.yaw)+z*Math.sin(c.yaw),Y=c.y+y,Z=c.z-x*Math.sin(c.yaw)+z*Math.cos(c.yaw),w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
     inFront&&=w>0;points.push({x:((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920,y:(.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080});
    }
    return {id,inFront,left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};
   });
   const selectedSeparationMeters=selected.length===2?Math.hypot(selected[0].car.x-selected[1].car.x,selected[0].car.y-selected[1].car.y,selected[0].car.z-selected[1].car.z):null;
   views.push({name,seed:3,intensity:1,trackVersion:track.version,raceTime:race.time,width:1920,height:1080,quality:'high',ids,mode,actualView:{ids:actualView.ids,mode:actualView.mode,eye:actualView.eye,target:actualView.target,fov:actualView.fov},selectedBounds,selectedSeparationMeters,glError:renderer.gl.getError(),poseUnchanged:identity===JSON.stringify(race.save()),headlightIds:headlightRig(race.entries,actualView.eye,4).ids,entries:race.entries.map(e=>({id:e.id,name:e.name,number:e.number,s:e.car.s,roadId:e.car.roadId,speedKmh:e.car.speed*3.6,gear:e.car.gear,boosting:e.car.boosting,nitroRemaining:e.car.nitroRemaining})),png:canvas.toDataURL('image/png').split(',')[1]});
  }
  while(!race.done&&race.time<120&&views.length<3){
   race.step(DT,rules);
   if(race.time>=3&&!views.some(v=>v.name==='night-headlights'))await capture('night-headlights',race.rank().slice(0,2).map(e=>e.id),'pair');
   const boost=race.entries.find(e=>e.car.nitroRemaining>0&&e.car.boosting&&e.car.speed>30);
   if(boost&&!views.some(v=>v.name==='gt-exhaust-boost'))await capture('gt-exhaust-boost',[boost.id],'chase');
   if(!views.some(v=>v.name==='tunnel-duel')){
    const tunnel=race.entries.filter(e=>e.status==='active'&&e.car.roadId==='main'&&e.car.s>=tunnelSector.start+20&&e.car.s<=tunnelSector.end-20),pairs=[];
    for(let i=0;i<tunnel.length;i++)for(const b of tunnel.slice(i+1)){const a=tunnel[i],distance=Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z);if(distance<=8&&Math.abs(a.car.y-b.car.y)<1.4)pairs.push({a,b,distance});}
    pairs.sort((a,b)=>a.distance-b.distance||a.a.id-b.a.id||a.b.id-b.b.id);
    // Follow the catching car through a real close encounter. Taking the first
    // two IDs as they reached the sector previously selected cars 62m apart.
    if(pairs.length){const {a,b}=pairs[0];await capture('tunnel-duel',[a,b].sort((a,b)=>a.car.progress-b.car.progress).map(e=>e.id),'pair');}
   }
  }
  renderer.dispose();renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();return views;
 });
 assert.equal(renovatedViews.length,3,'capture actual straight, nitro and tunnel situations in the S+ race');
 for(const view of renovatedViews){
  assert.equal(view.glError,0);assert.equal(view.poseUnchanged,true);
  assert.deepEqual(view.actualView.ids,view.ids,'the photographed camera must track the declared protagonists');
  if(view.name==='tunnel-duel'){
   assert.ok(view.selectedSeparationMeters<=8.1,'both actual cars must be close on the same tunnel deck');
   for(const b of view.selectedBounds)assert.ok(b.inFront&&b.left>=0&&b.right<=1920&&b.top>=0&&b.bottom<=1080&&b.right-b.left>=110&&b.bottom-b.top>=65,'each tunnel protagonist must have a visible, readable body extent');
  }
  writeFileSync(`artifacts/presentation/renovated-${view.name}.png`,Buffer.from(view.png,'base64'));delete view.png;
 }
 writeFileSync('artifacts/presentation/renovated-views.json',JSON.stringify({note:'Three actual 8-car seed3/intensity1 race states rendered on High; no pose modification or motion interpolation.',views:renovatedViews},null,2));
 const audio=await page.evaluate(async()=>{
  const [{Track,DT},{Race},{RaceAudio}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/audio.mjs')]);
  const live=document.createElement('audio'),button=document.createElement('button');
  const sound=new RaceAudio(live,button,{volume:.85,musicVolume:0,engineVolume:1,fieldVolume:.8,audioPreset:'race'});
  if(!sound.ctx||!sound.capture)throw Error('Web Audio capture unavailable');
  await sound.ctx.resume();
  const track=new Track(),race=new Race(track).reset(8,3,.86);race.start(true);sound.resetRace(race.entries);
  const p=track.at(42),listener={eye:[p.x+p.rx*13,p.height+2.2,p.z+p.rz*13],target:[p.x,p.height+.6,p.z],mode:'trackside'};
  const mime=['audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mime)throw Error('No supported audio recording codec');
  const recorder=new MediaRecorder(sound.capture.stream,{mimeType:mime,audioBitsPerSecond:192000}),chunks=[];
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.start(250);
  const samples=[];let ticks=0;const totalTicks=Math.round(6/DT),started=sound.ctx.currentTime;
  await new Promise((resolve,reject)=>{
   function pump(){try{
    const elapsed=sound.ctx.currentTime-started,targetTicks=Math.min(totalTicks,Math.floor(elapsed/DT+1e-7));
    while(ticks<targetTicks){const events=race.step(DT,{intensity:.86,drift:true,boost:true,technique:'auto',laps:1});sound.stepRace(race.entries,events,1);ticks++;}
    sound.updateRace(race.entries,true,listener,track,0);samples.push({...sound.mixStats,time:race.time,audioTime:elapsed});
    if(ticks>=totalTicks)resolve();else setTimeout(pump,10);
   }catch(error){reject(error);}}
   pump();
  });
  const voicesBefore=sound.fleet.size;sound.resetRace(race.entries);sound.resetRace(race.entries);sound.resetRace(race.entries);
  sound.updateRace(race.entries,false,listener,track,0);
  await new Promise(resolve=>setTimeout(resolve,350));
  sound.updateRace(race.entries,false,listener,track,0);
  const resetRms=sound.mixStats.rms,voicesAfter=sound.fleet.size;
  recorder.stop();await stopped;
  const blob=new Blob(chunks,{type:mime});
  const data=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.readAsDataURL(blob);});
  const result={mime,bytes:blob.size,samples,physicsTicks:ticks,physicsSeconds:race.time,voicesBefore,voicesAfter,resetRms,data,contextSampleRate:sound.ctx.sampleRate,audioTracks:sound.capture.stream.getAudioTracks().length};
  sound.capture.stream.getTracks().forEach(t=>t.stop());await sound.ctx.close();return result;
 });
 assert.equal(audio.audioTracks,1);assert.equal(audio.voicesBefore,8);assert.equal(audio.voicesAfter,8);
 assert.equal(audio.physicsTicks,720);assert.ok(Math.abs(audio.physicsSeconds-6)<1/240);
 assert.ok(audio.bytes>12000,'actual six-second audio recording should contain encoded audio');
 assert.ok(Math.max(...audio.samples.map(s=>s.peak))>.01,'recording must contain racing audio');
 assert.ok(audio.samples.every(s=>s.clippedSamples===0),'master mix must not clip');
 assert.ok(audio.resetRms<.002,'restart/seek must not leave racing sources sounding');
 writeFileSync(`artifacts/presentation/audio-eight-cars.${audio.mime.includes('ogg')?'ogg':'webm'}`,Buffer.from(audio.data,'base64'));delete audio.data;
 writeFileSync('artifacts/presentation/audio-measurements.json',JSON.stringify(audio,null,2));
 console.log('Presentation GPU and eight-car recorded-audio checks passed',JSON.stringify({pictures:pictures.length,peak:Math.max(...audio.samples.map(s=>s.peak)),audioBytes:audio.bytes,voices:audio.voicesAfter,resetRms:audio.resetRms}));
 return {pictures,audio};
}
