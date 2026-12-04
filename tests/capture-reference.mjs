import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const source=JSON.parse(readFileSync(new URL('../docs/verification/baseline-66661c6.json',import.meta.url),'utf8'));
const label=process.env.REFERENCE_RENDER_LABEL??'before';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
await page.addInitScript(()=>{window.SimVerse={register(r){window.__registered=r;}};});
const report=[];mkdirSync(`artifacts/reference-${label}`,{recursive:true});
try{
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL??'http://127.0.0.1:8000').href);
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000});
 const run=source.runs[0];
 for(const pose of run.poses.filter((_,i)=>[2,3,4,6].includes(i))){
  await page.evaluate(({pose,run})=>{const base=window.__registered.snapshot.save();window.__registered.snapshot.restore({...base,version:5,phase:'running',paused:true,introTime:9.1,finishedTime:0,vehicle:pose.vehicle,driver:pose.driver,race:pose.race,replay:null,producer:undefined,settings:{...base.settings,quality:'medium',camera:'chase',focus:0,focusPair:-1,hud:false,inputHud:false,racers:6,intensity:run.intensity}});}, {pose,run:{intensity:run.intensity}});
  const state=await page.evaluate(()=>window.RacingDiagnostics.getState());
  const restored=await page.evaluate(()=>window.__registered.snapshot.save());
  assert.ok(Math.abs(state.race.time-pose.time)<1e-8,'reference capture must retain the archived race time');
  if(label==='after'&&state.shot?.ids?.[0]!==0)throw Error('Reference comparison must follow racer 0');
  // Both versions composite WebGL and HUD into this persistent 2D master.
  // Capture native pixels so sidebar CSS cannot resize the before/after evidence.
  const frame=await page.evaluate(()=>{
   const canvas=document.querySelector('#game');
   if(!canvas.getContext('2d'))throw Error('Reference surface must be the composited 2D master');
   return {width:canvas.width,height:canvas.height,png:canvas.toDataURL('image/png')};
  });
  assert.equal(frame.width,1920);assert.equal(frame.height,1080);
  assert.ok(frame.png.startsWith('data:image/png;base64,'));
  writeFileSync(`artifacts/reference-${label}/seed3-t${Math.round(pose.time)}-medium.png`,Buffer.from(frame.png.split(',')[1],'base64'));
  // Renovated roads can require a validated v5 route migration. Preserve both
  // poses in the evidence: this is the same archived race moment/route, not a
  // claim that a redesigned shortcut has identical world coordinates.
  const routeMigrations=pose.race.entries.flatMap((entry,id)=>{
   const before=id===0?pose.vehicle:entry.vehicle,after=id===0?restored.vehicle:restored.race.entries[id].vehicle;
   return Math.hypot(after.x-before.x,after.z-before.z)>1e-8?[{id,roadId:before.roadId,before:{x:before.x,y:before.y,z:before.z,s:before.s,roadS:before.roadS},after:{x:after.x,y:after.y,z:after.z,s:after.s,roadS:after.roadS}}]:[];
  });
  report.push({seed:3,time:pose.time,quality:'medium',vehicle:restored.vehicle,sourceVehicle:pose.vehicle,routeMigrations,comparison:'Same archived time and route; legacy poses that are invalid on the renovated road are migrated after original-layout validation.',capture:{width:frame.width,height:frame.height,surface:'composited-2d-master'},diagnostics:state});
 }
 writeFileSync(`artifacts/reference-${label}/frames.json`,JSON.stringify(report,null,2));
}finally{await browser.close();}
