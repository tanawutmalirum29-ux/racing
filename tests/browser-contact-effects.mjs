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
 limitations:['Software Chromium/WebGL is composition evidence, not a physical iPad FPS measurement.','The before/after pair removes only the contact particles to isolate their actual pixels; it is not an alternate race.'],quality:'medium',rendererSize:[1280,720],probeSize:[960,540],fixtures:[],frames:[],damageFrames:[]};
const persist=()=>writeFileSync(`${output}/contact-effects-review.json`,JSON.stringify(report,null,2));
function collect(){
 const track=new Track(),race=new Race(track).resetScenario(),selected={};race.start();let tick=0;
 while(!race.done&&tick<120*150){tick++;for(const event of race.step(DT)){
  if(event.type!=='surface-contact')continue;
  if(event.surface==='car'&&race.time<12&&event.normalSpeed>.8&&(!selected.car||event.normalSpeed>selected.car.event.normalSpeed))selected.car={tick,event:structuredClone(event)};
  if(event.surface==='ground'&&event.landingNose===true&&event.normalSpeed>4&&(!selected.ground||event.normalSpeed>selected.ground.event.normalSpeed))selected.ground={tick,event:structuredClone(event)};
 }}
 assert.equal(race.done,true);assert.equal(race.entries.filter(e=>e.status==='finished').length,8);
 assert.ok(selected.car,'authored race needs a real early door contact');assert.ok(selected.ground,'authored race needs a real hard landing front splitter contact');
 const fixtures=Object.entries(selected).map(([surface,chosen])=>({surface,targetTick:chosen.tick,baseTick:Math.max(0,chosen.tick-12),event:chosen.event}));
 const replayRace=new Race(new Track()).resetScenario();replayRace.start();
 for(let step=0;step<=Math.max(...fixtures.map(f=>f.baseTick));step++){
  for(const fixture of fixtures)if(step===fixture.baseTick)fixture.snapshot={race:replayRace.save(),vehicle:saveVehicle(replayRace.car),driver:saveDriver(replayRace.driver),landings:replayRace.entries.map(e=>e.car.contactLanding?{...e.car.contactLanding}:null)};
  replayRace.step(DT);
 }
 report.fixtures=fixtures.map(({snapshot,...fixture})=>({...fixture,participants:(fixture.surface==='car'?[fixture.event.a,fixture.event.b]:[fixture.event.id]).map(id=>({id,name:race.entries[id].name}))}));
 report.finishes=race.rank().map(e=>({id:e.id,name:e.name,time:e.finishTime}));persist();return fixtures;
}

let browser;
try{
 const fixtures=collect();
 if(process.env.NITRO_FX_PREFLIGHT_ONLY==='1'){report.status='preflight-passed';persist();console.log('PASS actual contact-window fixtures',report.fixtures.map(f=>({surface:f.surface,time:f.event.time,impact:f.event.normalSpeed})));}
 else{
  browser=await chromium.launch({headless:true,...(process.env.NITRO_BROWSER_EXECUTABLE?{executablePath:process.env.NITRO_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/contact-fx-review.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="th"><meta charset="utf-8"><title>Contact effects review</title><canvas id="master"></canvas></html>'}));
  await page.goto(base+'/contact-fx-review.html');
  await page.evaluate(async()=>{
   const [{Track,DT},{Race},{Renderer}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs')]);
   const surface=document.createElement('canvas'),master=document.querySelector('#master'),ctx=master.getContext('2d'),probe=document.createElement('canvas');
   master.width=1920;master.height=1080;probe.width=960;probe.height=540;const pixels=probe.getContext('2d',{willReadFrequently:true});
   const track=new Track(),renderer=new Renderer(surface,track);renderer.setQuality('medium');renderer.resize(1280,720);
   const encode=()=>{ctx.clearRect(0,0,1920,1080);ctx.drawImage(surface,0,0,1920,1080);return master.toDataURL('image/png').split(',')[1];};
   const pixelData=()=>{pixels.clearRect(0,0,960,540);pixels.drawImage(surface,0,0,960,540);return pixels.getImageData(0,0,960,540).data;};
   const project=(point,view)=>{const [x,y,z]=point,m=view.vp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return {x:((m[0]*x+m[4]*y+m[8]*z+m[12])/w*.5+.5)*960,y:(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*.5)*540,w};};
   const inFrame=q=>q.w>.1&&q.x>=8&&q.x<=952&&q.y>=8&&q.y<=532;
   const participantFrame=(entry,view)=>{
    const c=entry.car,points=[-1.25,1.25].flatMap(x=>[-2.5,2.5].flatMap(z=>[.02,1.52].map(y=>project([c.x+x*Math.cos(c.yaw)+z*Math.sin(c.yaw),c.y+y,c.z-x*Math.sin(c.yaw)+z*Math.cos(c.yaw)],view))));
    return {id:entry.id,name:entry.name,center:project([c.x,c.y+.8,c.z],view),bounds:{x:Math.min(...points.map(q=>q.x)),y:Math.min(...points.map(q=>q.y)),right:Math.max(...points.map(q=>q.x)),bottom:Math.max(...points.map(q=>q.y))},inFrame:points.every(inFrame)};
   };
   const physical=race=>JSON.stringify([race.save(),race.car],(key,value)=>key==='track'?undefined:value);
   window.__contactReview={
    run(fixture){
     const race=Race.restore(track,fixture.snapshot.race,fixture.snapshot.vehicle,fixture.snapshot.driver);
     race.entries.forEach((e,i)=>{e.car.contactLanding=fixture.snapshot.landings[i];});renderer.reset();
     const points=[],frames=[],damageFrames=[],event=fixture.event,ids=event.surface==='car'?[event.a,event.b]:[event.id];
     for(let tick=fixture.baseTick+1;tick<=fixture.targetTick+20;tick++){
      const events=race.step(DT);for(const ev of events)if(ev.type==='surface-contact')points.push({surface:ev.surface,point:ev.point});
      renderer.raceEffects(race.entries,events,DT,true);renderer.effects(race.car,DT,true);
      const offsets=event.surface==='car'?[0,2,4,6,12,20]:[0,2,6,12,20];
      if(!offsets.some(offset=>tick===fixture.targetTick+offset))continue;
      const stage=event.surface==='car'&&tick<=fixture.targetTick+4?'onset':'decay';
      const savedParticles=renderer.particles,savedEmitters=renderer.contactEmitters,contacts=savedParticles.filter(p=>p.contactSurface),state=physical(race),attempts=[];
      for(const mode of ['side','crane','pair']){
       renderer.reset();renderer.particles=savedParticles.filter(p=>!p.contactSurface);
       const focus=race.entries[ids[0]],shot={mode,ids,reason:'contact-review'};
       renderer.render(focus.car,0,mode,true,false,race.entries,null,shot);
       const before=pixelData(),beforePNG=encode(),beforeView={eye:renderer.lastView.eye.slice(),target:renderer.lastView.target.slice(),fov:renderer.lastView.fov};
       renderer.particles=savedParticles;renderer.history=null;renderer.render(focus.car,0,mode,true,false,race.entries,null,shot);
       const after=pixelData(),afterPNG=encode(),view=renderer.lastView,projected=contacts.map(p=>project([p.x,p.y,p.z],view));
       const eventPoint=project(event.point,view),participants=ids.map(id=>participantFrame(race.entries[id],view)),contactPointInFrame=inFrame(eventPoint),impactContextInFrame=contactPointInFrame&&participants.every(p=>p.inFrame);
       let changed=0,brightened=0,corresponding=0,maxDelta=0;const bounds={x:960,y:540,right:0,bottom:0};
       for(let p=0;p<960*540;p++){
        const i=p*4,delta=Math.max(Math.abs(after[i]-before[i]),Math.abs(after[i+1]-before[i+1]),Math.abs(after[i+2]-before[i+2]));maxDelta=Math.max(maxDelta,delta);if(delta<18)continue;
        changed++;if(after[i]>before[i]+20)brightened++;const x=p%960,y=Math.floor(p/960);bounds.x=Math.min(bounds.x,x);bounds.y=Math.min(bounds.y,y);bounds.right=Math.max(bounds.right,x);bounds.bottom=Math.max(bounds.bottom,y);
        // Maximum 58px source streak plus the real bloom kernel, rescaled
        // from the 1280 master to this 960px review image.
        if(projected.some(q=>q.w>0&&Math.abs(q.x-x)<42&&Math.abs(q.y-y)<42))corresponding++;
       }
       attempts.push({mode,time:race.time,tick,stage,secondsAfterContact:race.time-event.time,changedPixels:changed,brightenedPixels:brightened,maxDelta,particlePixelAgreement:changed?corresponding/changed:0,bounds,
        sameView:Math.hypot(...beforeView.eye.map((x,i)=>x-view.eye[i]))<1e-8&&Math.hypot(...beforeView.target.map((x,i)=>x-view.target[i]))<1e-8&&Math.abs(beforeView.fov-view.fov)<1e-10,
        eye:view.eye,target:view.target,fov:view.fov,eventPoint,participants,contactPointInFrame,impactContextInFrame,
        fixtureParticleCount:contacts.filter(p=>p.contactSurface===event.surface&&Math.hypot(...p.origin.map((v,i)=>v-event.point[i]))<1e-9).length,
        contactParticles:contacts.map(p=>({surface:p.contactSurface,origin:p.origin,position:[p.x,p.y,p.z],age:p.age})),
        originError:Math.max(0,...contacts.map(p=>Math.min(...points.filter(q=>q.surface===p.contactSurface).map(q=>Math.hypot(...p.origin.map((x,i)=>x-q.point[i])))))),
        glError:renderer.gl.getError(),unchanged:state===physical(race),before:beforePNG,after:afterPNG});
       if(event.surface==='car'&&tick===fixture.targetTick+20){
        const cleanEntries=race.entries.map(entry=>{
         const car=Object.create(Object.getPrototypeOf(entry.car),Object.getOwnPropertyDescriptors(entry.car));
         car.bodyDamage={version:1,patches:[]};return {...entry,car};
        });
        renderer.reset();renderer.render(cleanEntries[ids[0]].car,0,mode,false,false,cleanEntries,null,shot);
        const clean=pixelData(),cleanPNG=encode(),cleanEye=renderer.lastView.eye.slice();
        renderer.reset();renderer.render(focus.car,0,mode,false,false,race.entries,null,shot);
        const scarred=pixelData(),scarredPNG=encode();let damagedPixels=0;const damageBounds={x:960,y:540,right:0,bottom:0};
        for(let p=0;p<960*540;p++){
         const i=p*4;if(Math.max(Math.abs(clean[i]-scarred[i]),Math.abs(clean[i+1]-scarred[i+1]),Math.abs(clean[i+2]-scarred[i+2]))<18)continue;
         damagedPixels++;const x=p%960,y=Math.floor(p/960);damageBounds.x=Math.min(damageBounds.x,x);damageBounds.y=Math.min(damageBounds.y,y);damageBounds.right=Math.max(damageBounds.right,x);damageBounds.bottom=Math.max(damageBounds.bottom,y);
        }
        damageFrames.push({mode,tick,time:race.time,damagedPixels,bounds:damageBounds,clean:cleanPNG,scarred:scarredPNG,
         sameView:Math.hypot(...cleanEye.map((x,i)=>x-renderer.lastView.eye[i]))<1e-8,unchanged:state===physical(race),glError:renderer.gl.getError(),
         scars:race.entries.map(e=>({id:e.id,name:e.name,hp:e.hp,bodyDamage:e.car.bodyDamage}))});
       }
      }
      // Onset evidence must frame the original physical patch and the full
      // bodies of its actual participants. A brighter old trail by another
      // passing car is useful decay evidence, never the impact proof.
      const readable=stage==='onset'?attempts.filter(a=>a.impactContextInFrame):attempts;
      const selected=(readable.length?readable:attempts).reduce((a,b)=>b.brightenedPixels>a.brightenedPixels?b:a);
      selected.attempts=attempts.map(({before,after,contactParticles,...attempt})=>attempt);frames.push(selected);
      renderer.particles=savedParticles;renderer.contactEmitters=savedEmitters;
     }
     const onset=frames.filter(f=>f.stage==='onset'&&f.impactContextInFrame);
     const onsetEvidence=onset.length?onset.reduce((a,b)=>b.brightenedPixels>a.brightenedPixels?b:a):null;
     if(onsetEvidence)onsetEvidence.designatedImpactEvidence=true;
     return {gpu:renderer.gpuInfo,frames,damageFrames};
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
   assert.ok(native.frames.some(f=>f.changedPixels>=48&&f.brightenedPixels>=30),fixture.surface+' contact sparks must be visibly readable in the actual medium-quality render');
   for(const frame of native.damageFrames){
    const stem='body-damage-'+frame.tick+'-'+frame.mode;for(const kind of ['clean','scarred']){writeFileSync(`${output}/${stem}-${kind}.png`,Buffer.from(frame[kind],'base64'));delete frame[kind];frame[kind+'File']=stem+'-'+kind+'.png';}
    report.damageFrames.push(frame);persist();assert.equal(frame.glError,0);assert.equal(frame.unchanged,true);assert.equal(frame.sameView,true);
   }
   if(fixture.surface==='ground')assert.ok(native.frames.some(f=>f.secondsAfterContact<=.11&&f.fixtureParticleCount>0&&f.changedPixels>=48&&f.brightenedPixels>=30),'front splitter sparks must be visible near actual touchdown, not just later underbody trails');
   if(fixture.surface==='car')assert.ok(native.damageFrames.some(f=>f.damagedPixels>=40),'actual contact must leave visible persistent body scars/deformation, even when HP remains high');
   if(fixture.surface==='car'){
    const onset=native.frames.find(f=>f.designatedImpactEvidence);
    assert.ok(onset,'car impact onset must frame the contact point and both actual participants');
    assert.equal(onset.contactPointInFrame,true);assert.ok(onset.participants.every(p=>p.inFrame));
    assert.ok(onset.fixtureParticleCount>0,'designated onset must contain sparks from the chosen physical impact');
    report.carImpactEvidence={tick:onset.tick,time:onset.time,secondsAfterContact:onset.secondsAfterContact,mode:onset.mode,participants:onset.participants,contactPointInFrame:onset.contactPointInFrame,brightenedPixels:onset.brightenedPixels,visible:onset.changedPixels>=8&&onset.brightenedPixels>=5,
     note:'Full body envelopes and original contact patch are in frame. Native paired images determine whether bodywork hides the first streaks; later frames separately show trail decay.'};persist();
   }
   console.log('PASS native localized sparks',fixture.surface,native.frames.map(f=>({time:f.time,mode:f.mode,pixels:f.changedPixels})));
  }
  assert.deepEqual(errors,[]);await page.evaluate(()=>window.__contactReview.close());report.status='passed';persist();
 }
}catch(error){report.status='failed';report.error=String(error.stack??error);persist();throw error;}
finally{if(browser)await browser.close();}
