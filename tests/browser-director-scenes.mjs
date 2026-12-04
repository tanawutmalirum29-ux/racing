// Native WebGL keyframes of every scheduled scene, at actual seed-3 race
// states. This is a composition review, not a hardware FPS benchmark.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {cpus,platform} from 'node:os';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {StoryDirector,cameraStations} from '../game/story-director.mjs';
import {CameraRig,broadcastCamera,buildCity,cameraShotKey} from '../game/renderer.mjs';
import {finishRunoutView} from '../game/finish-runout.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {GAME_VERSION} from '../game/version.mjs';

const output=process.env.NITRO_DIRECTOR_SCENES_OUTPUT??'artifacts/director/scenes';
mkdirSync(output,{recursive:true});
const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};
const report={schema:'nitro-fury.director-gpu-scenes.v2',status:'running',version:GAME_VERSION,
 environment:{cpu:cpus()[0]?.model,platform:platform(),node:process.version,quality:'Low',renderResolution:[960,540],masterResolution:[1920,1080]},
 note:'Actual seeded race snapshots and 30 Hz production director/camera feedback rendered through WebGL. Every selected station is reviewed; unused catalogue stations do not force cuts. Projected visibilityProbeBounds describe interior ray probes, not whole-body pixel silhouettes. The native finish video is produced by browser-director-finish.mjs. No physical-device performance claim.',tracks:[]};

function collect(trackId){
 const track=new Track(trackId),race=new Race(track).reset(8,3,1),director=new StoryDirector(),rig=new CameraRig(),obstacles=buildCity(track,'low').cameraOccluders,scenes=new Map();
 race.start(true);const replay=new RaceReplay(track,{rules,raceNumber:1}).begin(race);
 for(let tick=1;!race.done&&tick<180/DT;tick++){
  replay.record(race,race.step(DT,rules));if(tick%4&&!race.done)continue;
  const view=finishRunoutView(race),shot=director.update(view,1/30,replay.events.slice(-24),rules),desired=broadcastCamera(track,view.entries,shot,16/9,obstacles);
  director.observe(rig.update(desired,track,view.entries,1/30,16/9,{key:cameraShotKey(shot),obstacles}),view);
  if(!shot.cameraId)continue;
  if(!scenes.has(shot.cameraId))scenes.set(shot.cameraId,[]);
  scenes.get(shot.cameraId).push({time:race.time,shot:structuredClone(shot)});
 }
 const catalogue=cameraStations(track);assert.equal(race.done,true);assert.ok(scenes.size>=2,'a complete race receives coverage from multiple map cameras');assert.ok([...scenes.keys()].every(id=>catalogue.some(camera=>camera.id===id)),'every selected camera belongs to the real map');
 const samples=[];
 for(const [cameraId,frames] of scenes){
  for(const [stage,fraction] of [['entry',.12],['middle',.5],['exit',.88]]){
   const frame=frames[Math.round((frames.length-1)*fraction)],pose=replay.seek(frame.time);
   samples.push({...frame,cameraId,stage,snapshot:{race:pose.save(),vehicle:saveVehicle(pose.car),driver:saveDriver(pose.driver)}});
  }
 }
 return {trackId,cameras:catalogue.filter(camera=>scenes.has(camera.id)).map(({id,sectorId,kind})=>({id,sectorId,kind})),catalogue:catalogue.map(({id,sectorId,kind})=>({id,sectorId,kind})),seed:3,count:8,rules,
  finishes:race.rank().map(entry=>({id:entry.id,name:entry.name,tick:Math.round(entry.finishTime/DT)})),samples};
}

let browser,page;
try{
 const fixtures=['neon-rush','saltline-speedway','terrace-switchback'].map(collect);
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 report.environment.browser=browser.version();
 page=await browser.newPage({viewport:{width:1920,height:1080}});const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await page.route('**/director-scenes-review.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="th"><meta charset="utf-8"><title>Director scene review</title><canvas id="review"></canvas></html>'}));
 await page.goto((process.env.RACING_BASE_URL??'http://127.0.0.1:8000')+'/director-scenes-review.html');
 await page.evaluate(async()=>{
  const [{Track},{Race},{Renderer,racerVisibilityPoints,buildCar,carPose},{drawBroadcast,drawPortrait},{finishRunoutView},{bindSceneSubjects}]=await Promise.all([
   import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs'),import('/game/broadcast.mjs'),import('/game/finish-runout.mjs'),import('/game/scene-subjects.mjs')]);
  const surface=document.createElement('canvas'),master=document.querySelector('#review'),portrait=document.createElement('canvas');
  master.width=1920;master.height=1080;portrait.width=1080;portrait.height=1920;
  const ctx=master.getContext('2d'),portraitCtx=portrait.getContext('2d');let renderer,track;
  const mesh=buildCar().body.a,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<mesh.length;i+=11)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],mesh[i+axis]);max[axis]=Math.max(max[axis],mesh[i+axis]);}
  const meshBounds=(car,view)=>{
   const pose=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch),sr=Math.sin(pose.roll),cr=Math.cos(pose.roll),points=[];
   for(const x of [min[0],max[0]])for(const y of [min[1],max[1]])for(const z of [min[2],max[2]]){
    const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,m=view.vp,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
    if(w<=0)return null;points.push({x:((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920,y:(.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080});
   }
   const xs=points.map(p=>p.x),ys=points.map(p=>p.y);return {x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
  };
  window.__sceneReview={
   start(trackId){
    if(renderer){renderer.dispose();renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();}
    track=new Track(trackId);const canvas=document.createElement('canvas');renderer=new Renderer(canvas,track);renderer.setQuality('low');renderer.resize(960,540);this.surface=canvas;
   },
   render(sample){
    const {snapshot,shot}=sample,race=Race.restore(track,snapshot.race,snapshot.vehicle,snapshot.driver),physical=JSON.stringify([race.save(),race.car,race.driver],(key,value)=>key==='track'?undefined:value);
    const viewRace=finishRunoutView(race),focus=viewRace.entries.find(entry=>entry.id===shot.ids[0])??viewRace.player;
    renderer.reset();renderer.render(focus.car,1/30,'chase',true,true,viewRace.entries,null,shot);
    const view=renderer.lastView,presentation=bindSceneSubjects(viewRace.entries,shot,view),state={race:viewRace,track,settings:{...rules,hud:true,inputHud:false,raceNumber:1},shot:presentation.shot,phase:'running',paused:false,view:presentation.view};
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(this.surface,0,0,1920,1080);drawBroadcast(ctx,state);
    const layout=drawPortrait(portraitCtx,this.surface,state).layout;
    const bodies=(view.sceneVisibleIds??view.visibleIds??view.ids).map(id=>{
     const entry=viewRace.entries.find(entry=>entry.id===id),points=racerVisibilityPoints(entry.car).map(([x,y,z])=>{
      const m=view.vp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return {x:((m[0]*x+m[4]*y+m[8]*z+m[12])/w*.5+.5)*1920,y:(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*.5)*1080};
     });
     const xs=points.map(p=>p.x),ys=points.map(p=>p.y);return {id,name:entry.name,roadId:entry.car.roadId,airborne:entry.car.airborne,meshBounds:meshBounds(entry.car,view),visibilityProbeBounds:{x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)}};
    });
    return {time:race.time,cameraId:sample.cameraId,stage:sample.stage,sceneId:view.sceneId??null,mounted:!!view.mounted,worldFixed:!!view.worldFixed,finishSession:!!view.finishSession,mountPreset:view.mountPreset??null,panMounted:!!view.panMounted,maximumBodyWidth:view.maximumBodyWidth??null,eye:view.eye,target:view.target,fov:view.fov,requestedIds:shot.ids,hudIds:presentation.shot.ids,sceneVisibleIds:view.sceneVisibleIds??[],bodies,layout,
     unchanged:physical===JSON.stringify([race.save(),race.car,race.driver],(key,value)=>key==='track'?undefined:value),glError:renderer.gl.getError(),gpu:renderer.gpuInfo,
     master:master.toDataURL('image/png').split(',')[1],portrait:sample.stage==='middle'?portrait.toDataURL('image/png').split(',')[1]:null};
   },
   close(){renderer?.dispose();renderer?.gl.getExtension('WEBGL_lose_context')?.loseContext();}
  };
  const rules={laps:1,intensity:1,drift:true,boost:true,technique:'auto'};await document.fonts.ready;
 });
 for(const fixture of fixtures){
  const {samples,...metadata}=fixture,run={...metadata,samples:[]};report.tracks.push(run);
  await page.evaluate(trackId=>window.__sceneReview.start(trackId),fixture.trackId);
  for(const sample of samples){
   const frame=await page.evaluate(sample=>window.__sceneReview.render(sample),sample),stem=`${fixture.trackId}-${sample.cameraId}-${sample.stage}`;
   writeFileSync(`${output}/${stem}.png`,Buffer.from(frame.master,'base64'));delete frame.master;frame.masterFile=stem+'.png';
   if(frame.portrait){writeFileSync(`${output}/${stem}-portrait.png`,Buffer.from(frame.portrait,'base64'));delete frame.portrait;frame.portraitFile=stem+'-portrait.png';}
   run.samples.push(frame);writeFileSync(`${output}/director-scenes-review.json`,JSON.stringify(report,null,2));
   assert.equal(frame.glError,0,stem+' GL error');assert.equal(frame.unchanged,true,stem+' mutated competitive state');
   if(sample.shot.scenic){assert.equal(frame.mounted,true,stem+' must be a world-space camera');assert.equal(frame.layout,'wide',stem+' portrait must preserve the mounted composition');assert.ok(frame.hudIds.every(id=>frame.sceneVisibleIds.includes(id)),stem+' labelled an unseen car');}
  }
  for(const camera of fixture.cameras){
   const frames=run.samples.filter(frame=>frame.cameraId===camera.id),mounted=frames.filter(frame=>frame.mounted);
   if(mounted.length){
    assert.ok(mounted.every(frame=>frame.sceneVisibleIds.length>0),camera.id+' must show a passing car in every native keyframe');
    for(const frame of mounted){
     const sameMount=mounted.find(other=>other.mountPreset===frame.mountPreset);assert.deepEqual(frame.eye,sameMount.eye,camera.id+' physical receiving mount must stay fixed');assert.ok(frame.bodies.some(body=>body.visibilityProbeBounds.width>=28),camera.id+' cars are too small in the master image');
     if(frame.finishSession){assert.equal(frame.panMounted,true,camera.id+' preserves its deliberate finish/parking pan');}
     else {assert.equal(frame.worldFixed,true,camera.id+' field view is a fixed world camera');assert.equal(frame.panMounted,false,camera.id+' cannot track the passing group');assert.deepEqual(frame.target,sameMount.target,camera.id+' target stays fixed as racers pass');assert.equal(frame.fov,sameMount.fov,camera.id+' lens stays fixed as racers pass');assert.ok(frame.bodies.some(body=>{const b=body.meshBounds;return b&&b.width>=48&&b.height>=12&&b.x>=0&&b.y>=0&&b.x+b.width<=1920&&b.y+b.height<=1080;}),camera.id+' needs at least one complete48px car-mesh body in the master');}
    }
   }
  }
  console.log('PASS native WebGL scene keyframes',fixture.trackId,fixture.cameras.length+' cameras');
 }
 await page.evaluate(()=>window.__sceneReview.close());assert.deepEqual(errors,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{writeFileSync(`${output}/director-scenes-review.json`,JSON.stringify(report,null,2));if(browser)await browser.close();}
