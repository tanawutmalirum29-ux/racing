// Actual การแข่ง1 collision/landing windows rendered with the production
// physics, contact emitter and WebGL shaders. Paired PNGs use the same pose,
// same camera and same non-contact effects; only contact sparks are removed.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {saveVehicle,saveDriver} from '../game/snapshot.mjs';
import {GAME_VERSION} from '../game/version.mjs';

const output=process.env.NITRO_CONTACT_FX_OUTPUT??'artifacts/contact-effects',base=process.env.RACING_BASE_URL??'http://127.0.0.1:8000';
mkdirSync(output,{recursive:true});
const report={schema:'nitro-fury.contact-fx-native.v1',status:'running',version:GAME_VERSION,
 provenance:'One full actual120Hz การแข่ง1 simulation selects a door contact and a hard landing. Native windows resume actual pre-contact snapshots and regenerate collision points, suspension, particles and rendering. No car positions, velocities, scores or contact points are fabricated.',
 limitations:['Software Chromium/WebGL is composition evidence, not a physical iPad FPS measurement.','The before/after pair removes only the contact particles to isolate their actual pixels; it is not an alternate race.'],fixtures:[],frames:[]};
const persist=()=>writeFileSync(`${output}/contact-effects-review.json`,JSON.stringify(report,null,2));
function collect(){
 const track=new Track(),race=new Race(track).resetScenario(),selected={};race.start();let tick=0;
 while(!race.done&&tick<120*150){tick++;for(const event of race.step(DT)){
  if(event.type!=='surface-contact')continue;
  if(event.surface==='car'&&race.time<12&&event.normalSpeed>.8&&(!selected.car||event.normalSpeed>selected.car.event.normalSpeed))selected.car={tick,event:structuredClone(event)};
  if(event.surface==='ground'&&event.normalSpeed>3&&(!selected.ground||event.normalSpeed>selected.ground.event.normalSpeed))selected.ground={tick,event:structuredClone(event)};
 }}
 assert.equal(race.done,true);assert.equal(race.entries.filter(e=>e.status==='finished').length,8);
 assert.ok(selected.car,'authored race needs a real early door contact');assert.ok(selected.ground,'authored race needs a real hard landing metal contact');
 const fixtures=Object.entries(selected).map(([surface,chosen])=>({surface,targetTick:chosen.tick,baseTick:Math.max(0,chosen.tick-12),event:chosen.event}));
 const replayRace=new Race(new Track()).resetScenario();replayRace.start();
 for(let step=0;step<=Math.max(...fixtures.map(f=>f.baseTick));step++){
  for(const fixture of fixtures)if(step===fixture.baseTick)fixture.snapshot={race:replayRace.save(),vehicle:saveVehicle(replayRace.car),driver:saveDriver(replayRace.driver),landings:replayRace.entries.map(e=>e.car.contactLanding?{...e.car.contactLanding}:null)};
  replayRace.step(DT);
 }
 report.fixtures=fixtures.map(({snapshot,...fixture})=>fixture);
 report.finishes=race.rank().map(e=>({id:e.id,name:e.name,time:e.finishTime}));persist();return fixtures;
}

let browser;
try{
 const fixtures=collect();
 if(process.env.NITRO_FX_PREFLIGHT_ONLY==='1'){report.status='preflight-passed';persist();console.log('PASS actual contact-window fixtures',report.fixtures.map(f=>({surface:f.surface,time:f.event.time,impact:f.event.normalSpeed})));}
 else{
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/contact-fx-review.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="th"><meta charset="utf-8"><title>Contact effects review</title><canvas id="master"></canvas></html>'}));
  await page.goto(base+'/contact-fx-review.html');
  await page.evaluate(async()=>{
   const [{Track,DT},{Race},{Renderer}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs')]);
   const surface=document.createElement('canvas'),master=document.querySelector('#master'),ctx=master.getContext('2d'),probe=document.createElement('canvas');
   master.width=1920;master.height=1080;probe.width=960;probe.height=540;const pixels=probe.getContext('2d',{willReadFrequently:true});
   const track=new Track(),renderer=new Renderer(surface,track);renderer.setQuality('low');renderer.resize(960,540);
   const encode=()=>{ctx.clearRect(0,0,1920,1080);ctx.drawImage(surface,0,0,1920,1080);return master.toDataURL('image/png').split(',')[1];};
   const pixelData=()=>{pixels.clearRect(0,0,960,540);pixels.drawImage(surface,0,0);return pixels.getImageData(0,0,960,540).data;};
   const project=(point,view)=>{const [x,y,z]=point,m=view.vp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return {x:((m[0]*x+m[4]*y+m[8]*z+m[12])/w*.5+.5)*960,y:(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*.5)*540,w};};
   const physical=race=>JSON.stringify([race.save(),race.car],(key,value)=>key==='track'?undefined:value);
   window.__contactReview={
    run(fixture){
     const race=Race.restore(track,fixture.snapshot.race,fixture.snapshot.vehicle,fixture.snapshot.driver);
     race.entries.forEach((e,i)=>{e.car.contactLanding=fixture.snapshot.landings[i];});renderer.reset();
     const points=[],frames=[],event=fixture.event,ids=event.surface==='car'?[event.a,event.b]:[event.id];
     for(let tick=fixture.baseTick+1;tick<=fixture.targetTick+20;tick++){
      const events=race.step(DT);for(const ev of events)if(ev.type==='surface-contact')points.push({surface:ev.surface,point:ev.point});
      renderer.raceEffects(race.entries,events,DT,true);renderer.effects(race.car,DT,true);
      if(![fixture.targetTick+6,fixture.targetTick+12,fixture.targetTick+20].includes(tick))continue;
      const savedParticles=renderer.particles,savedEmitters=renderer.contactEmitters,contacts=savedParticles.filter(p=>p.contactSurface),state=physical(race),attempts=[];
      for(const mode of ['side','crane','pair']){
       renderer.reset();renderer.particles=savedParticles.filter(p=>!p.contactSurface);
       const focus=race.entries[ids[0]],shot={mode,ids,reason:'contact-review'};
       renderer.render(focus.car,0,mode,true,false,race.entries,null,shot);
       const before=pixelData(),beforePNG=encode(),beforeView={eye:renderer.lastView.eye.slice(),target:renderer.lastView.target.slice(),fov:renderer.lastView.fov};
       renderer.particles=savedParticles;renderer.history=null;renderer.render(focus.car,0,mode,true,false,race.entries,null,shot);
       const after=pixelData(),afterPNG=encode(),view=renderer.lastView,projected=contacts.map(p=>project([p.x,p.y,p.z],view));
       let changed=0,brightened=0,corresponding=0,maxDelta=0;const bounds={x:960,y:540,right:0,bottom:0};
       for(let p=0;p<960*540;p++){
        const i=p*4,delta=Math.max(Math.abs(after[i]-before[i]),Math.abs(after[i+1]-before[i+1]),Math.abs(after[i+2]-before[i+2]));maxDelta=Math.max(maxDelta,delta);if(delta<18)continue;
        changed++;if(after[i]>before[i]+20)brightened++;const x=p%960,y=Math.floor(p/960);bounds.x=Math.min(bounds.x,x);bounds.y=Math.min(bounds.y,y);bounds.right=Math.max(bounds.right,x);bounds.bottom=Math.max(bounds.bottom,y);
        if(projected.some(q=>q.w>0&&Math.abs(q.x-x)<24&&Math.abs(q.y-y)<24))corresponding++;
       }
       attempts.push({mode,time:race.time,tick,changedPixels:changed,brightenedPixels:brightened,maxDelta,particlePixelAgreement:changed?corresponding/changed:0,bounds,
        sameView:Math.hypot(...beforeView.eye.map((x,i)=>x-view.eye[i]))<1e-8&&Math.hypot(...beforeView.target.map((x,i)=>x-view.target[i]))<1e-8&&Math.abs(beforeView.fov-view.fov)<1e-10,
        eye:view.eye,target:view.target,fov:view.fov,eventPoint:project(event.point,view),
        contactParticles:contacts.map(p=>({surface:p.contactSurface,origin:p.origin,position:[p.x,p.y,p.z],age:p.age})),
        originError:Math.max(0,...contacts.map(p=>Math.min(...points.filter(q=>q.surface===p.contactSurface).map(q=>Math.hypot(...p.origin.map((x,i)=>x-q.point[i])))))),
        glError:renderer.gl.getError(),unchanged:state===physical(race),before:beforePNG,after:afterPNG});
      }
      const selected=attempts.reduce((a,b)=>b.brightenedPixels>a.brightenedPixels?b:a);
      selected.attempts=attempts.map(({before,after,contactParticles,...attempt})=>attempt);frames.push(selected);
      renderer.particles=savedParticles;renderer.contactEmitters=savedEmitters;
     }
     return {gpu:renderer.gpuInfo,frames};
    },
    close(){renderer.dispose();}
   };
  });
  for(const fixture of fixtures){
   const native=await page.evaluate(fixture=>window.__contactReview.run(fixture),fixture);report.gpu=native.gpu;
   for(const frame of native.frames){
    const stem=fixture.surface+'-'+frame.tick;for(const kind of ['before','after']){writeFileSync(`${output}/${stem}-${kind}.png`,Buffer.from(frame[kind],'base64'));delete frame[kind];frame[kind+'File']=stem+'-'+kind+'.png';}
    report.frames.push({surface:fixture.surface,...frame});persist();
    assert.equal(frame.glError,0,stem+' GL error');assert.equal(frame.unchanged,true,stem+' graphics changed competitive state');assert.equal(frame.sameView,true,stem+' before/after camera moved');
    assert.ok(frame.originError<1e-9,stem+' spark origin is not an actual contact event point');
    if(frame.changedPixels>=8)assert.ok(frame.particlePixelAgreement>.92,stem+' changed pixels must lie on projected contact streaks');
   }
   assert.ok(native.frames.some(f=>f.changedPixels>=8&&f.brightenedPixels>=5),fixture.surface+' contact sparks must be visible in the actual native render');
   console.log('PASS native localized sparks',fixture.surface,native.frames.map(f=>({time:f.time,mode:f.mode,pixels:f.changedPixels})));
  }
  assert.deepEqual(errors,[]);await page.evaluate(()=>window.__contactReview.close());report.status='passed';persist();
 }
}catch(error){report.status='failed';report.error=String(error.stack??error);persist();throw error;}
finally{if(browser)await browser.close();}
