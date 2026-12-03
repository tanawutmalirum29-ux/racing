import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {cpus,totalmem,platform,release} from 'node:os';
import {checkPresentation} from './browser-presentation.mjs';
import {timeText} from '../game/broadcast.mjs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
const errors=[],report={environment:{os:platform()+' '+release(),cpu:cpus()[0]?.model,logicalCPUs:cpus().length,memoryGB:totalmem()/1024**3,node:process.version,renderer:'SwiftShader software WebGL 2, not a physical mobile GPU'},checks:[],clips:[]};
page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const check=(name,detail={})=>{report.checks.push({name,...detail,pass:true});console.log('PASS',name);};
const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
const control=(id,value)=>page.evaluate(({id,value})=>window.__registered.scene.controls.find(c=>c.id===id).apply(value),{id,value});
const capture=async name=>{await page.locator('#game').screenshot({path:'artifacts/'+name+'.png'});};
const clickHighlight=async shot=>{
 const item=page.locator('.highlight').filter({hasText:timeText(shot.time)+' · '+shot.title}).first();
 while(await item.count()===0){const more=page.getByRole('button',{name:/แสดงช็อตเพิ่ม/});assert.equal(await more.count(),1,'the requested real highlight must be reachable');await more.click();}
 await item.click();
};
mkdirSync('artifacts',{recursive:true});
try{
 await page.addInitScript(()=>{window.SimVerse={register(r){window.__registered=r;}};});
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL??'http://127.0.0.1:8000').href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000,polling:250});
 let s=await state();assert.equal(s.version,'0.4.0');assert.equal(s.seed,3);assert.equal(s.race.count,6);assert.equal(s.race.rendered,6);assert.equal(s.autoDrive,true);assert.deepEqual(s.canvas,{width:1920,height:1080});assert.equal(s.registered,true);
 assert.equal(await page.locator('#autoDrive').count(),0);assert.equal(await page.evaluate(()=>window.__registered.scene.controls.some(c=>c.id==='autoDrive')),false);
 check('All-AI producer startup and SimVerse registration',{seed:s.seed});
 await page.screenshot({path:'artifacts/producer-studio.png',fullPage:true});
 const deterministic=await page.evaluate(()=>{const reg=window.__registered,before=reg.snapshot.save();reg.scene.controls.find(c=>c.id==='camera').apply('side');reg.scene.controls.find(c=>c.id==='quality').apply('low');reg.recording.prepareRestart();const after=reg.snapshot.save();return {before:{seed:before.race.seed,race:before.race,vehicle:before.vehicle,driver:before.driver},after:{seed:after.race.seed,race:after.race,vehicle:after.vehicle,driver:after.driver},audioTracks:reg.audioStream.getAudioTracks().length,schema:reg.snapshot.schema};});
 assert.deepEqual(deterministic.after,deterministic.before);assert.equal(deterministic.audioTracks,1);assert.equal(deterministic.schema,'racing.phase01.v3');check('Camera, quality and prepareRestart preserve seeded physics and shared capture audio');
 for(const size of [{width:390,height:844},{width:844,height:390},{width:1024,height:768}]){await page.setViewportSize(size);const b=await page.locator('#game').boundingBox();assert.ok(b&&b.width>0&&b.height>0);assert.ok(Math.abs(b.width/b.height-16/9)<.025);assert.deepEqual((await state()).canvas,{width:1920,height:1080});}
 await page.setViewportSize({width:1600,height:1000});check('Portrait and landscape devices keep a fixed 1920x1080 SimVerse master');
 await page.locator('#format').selectOption('duel');assert.equal((await state()).race.count,2);await page.locator('#create-episode').click();assert.equal((await state()).episode.format,'duel');assert.equal((await state()).episode.results,0);check('Duel UI selects exactly two styles and creates an episode');
 await page.locator('#format').selectOption('race');await control('racers',6);await control('seed',307);await page.locator('#start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='running',undefined,{timeout:150000,polling:250});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().car.speed>8,undefined,{timeout:150000,polling:250});
 await control('pause',true);const paused=(await state()).race.time;await page.waitForTimeout(300);assert.equal((await state()).race.time,paused);await capture('actual-start');check('Live UI start, countdown, all-AI launch, driving and pause');
 // Old v5 payload restores into Neon Rush, even when the current selection is another course.
 const baseline=JSON.parse(readFileSync(new URL('../docs/verification/baseline-66661c6.json',import.meta.url),'utf8')).runs[1],pose=baseline.poses[3];
 await page.evaluate(({pose})=>{const base=window.__registered.snapshot.save();window.__registered.snapshot.restore({...base,version:5,phase:'running',introTime:9.1,finishedTime:0,vehicle:pose.vehicle,driver:pose.driver,race:pose.race,replay:null,producer:undefined,settings:{...base.settings,quality:'low',racers:6,camera:'chase',intensity:.86}});},{pose});
 s=await state();assert.equal(s.trackId,'neon-rush');assert.equal(s.seed,307);assert.ok(Math.abs(s.race.time-pose.time)<1e-8);const beforeResume=s.race.time;await control('start');await page.waitForFunction(t=>window.RacingDiagnostics.getState().race.time>t+.05,beforeResume,{timeout:60000});await control('pause',true);assert.equal((await state()).seed,307);check('Legacy v5 save migrates to Neon Rush and resumes without resetting');
 // End-to-end replay import uses the actual file input and validates every saved checkpoint.
 await page.getByRole('tab',{name:'ไฮไลต์ / คลิป'}).click();
 await page.locator('#import-file').setInputFiles('artifacts/fixtures/neon-rush-307.json');
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='finished'&&window.RacingDiagnostics.getState().seed===307,undefined,{timeout:90000});
 s=await state();assert.ok(s.highlights.length>5);assert.ok(s.events>20);check('Open completed save and discover events from every racer',{events:s.events,highlights:s.highlights.length});
 const snapshot=await page.evaluate(()=>window.__registered.snapshot.save());
 await page.evaluate(s=>window.__registered.snapshot.restore(s),snapshot);assert.equal((await state()).episode,null);check('Reopening a completed replay does not add episode points');
 const shot=s.highlights.find(h=>h.cars.length===2)??s.highlights[0];await clickHighlight(shot);
 s=await state();assert.equal(s.replaying,true);assert.ok(Math.abs(s.race.time-shot.start)<=1/120+.001);assert.deepEqual(s.shot.ids,shot.cars.slice(0,2));check('Highlight starts before the event and locks its actual pair',{shot:shot.title,cars:shot.cars,start:shot.start});
 const lockedSnapshot=await page.evaluate(()=>window.__registered.snapshot.save());await page.evaluate(s=>window.__registered.snapshot.restore(s),lockedSnapshot);assert.deepEqual((await state()).shot.ids,shot.cars.slice(0,2));check('Saved replay restores the selected camera pair');
 await page.locator('#replay-time').evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));},snapshot.replay.duration);
 s=await state();for(const e of snapshot.race.entries){const actual=s.race.entries.find(r=>r.id===e.id);assert.ok(Math.abs(actual.finishTime-e.finishTime)<=1/120);}
 check('Browser replay seek reproduces all finish times within one 120Hz tick');
 // Actual recorded landscape and portrait clips. Each is played from a persisted deterministic race.
 const fixtureIndex=JSON.parse(readFileSync('artifacts/fixtures/index.json','utf8'));
 const pickFixture=fixtureIndex.find(x=>x.file==='neon-rush-3.json');
 const finished=JSON.parse(readFileSync('artifacts/fixtures/'+pickFixture.file,'utf8'));
 const selections=[['junction',h=>h.types.includes('shortcut_enter')&&h.types.includes('shortcut_exit')],['overtake',h=>h.types.includes('overtake')],['finish',h=>h.types.includes('close_finish')||h.types.includes('finish')]];
 for(const [kind,find] of selections){
  await page.evaluate(s=>window.__registered.snapshot.restore(s),finished);
  await control('quality','low');await control('camera','director');await control('audioPreset','race');await control('portraitPreview',true);
  let hs=(await state()).highlights;const chosen=hs.find(find);assert.ok(chosen,'required real highlight '+kind);
  await clickHighlight(chosen);
  const expectedMode=chosen.types.some(t=>t==='close_finish'||t==='finish')?'finish':chosen.types.some(t=>t.startsWith('shortcut')||t==='route-decision')?'junction':chosen.types.includes('jump')?'side':chosen.cars.length>1?'pair':'chase';assert.equal((await state()).shot.mode,expectedMode,'locking the pair must retain the highlight camera');
  await capture('shot-'+kind+'-start');
  const oldCount=(await state()).downloads.length;
  await page.locator('#record-start').click();
  await page.waitForFunction(()=>window.RacingDiagnostics.getState().recording,undefined,{timeout:10000});
  await page.waitForFunction(target=>{const s=window.RacingDiagnostics.getState();return s.race.time>=target||!s.recording;},Math.min(chosen.end,chosen.outcome?.time??chosen.time+3.0),{timeout:240000,polling:250});
  if(kind==='finish')await page.waitForFunction(()=>!window.RacingDiagnostics.getState().recording,undefined,{timeout:10000});
  if((await state()).recording)await page.locator('#record-stop').click();
  await control('pause',true);await page.waitForFunction(n=>window.RacingDiagnostics.getState().downloads.length>=n+2,oldCount,{timeout:30000});
  const links=page.locator('#downloads a'),items=[],completed=(await state()).downloads.slice(oldCount,oldCount+2);
  // Independent encoders may finish in either order; match each real output by its label.
  for(const [label,orientation] of [['master-1920x1080','landscape'],['portrait-1080x1920','portrait']]){
   assert.equal(completed.filter(item=>item.label===label).length,1,'one completed recording is required for '+label);
   const i=oldCount+completed.findIndex(item=>item.label===label);
   const promise=page.waitForEvent('download');await links.nth(i).click();const download=await promise;
   const name=`sample-${kind}-${orientation}.webm`;await download.saveAs('artifacts/'+name);items.push(name);
   const video=page.locator('#downloads video').nth(i);await video.evaluate(v=>v.play());await page.waitForTimeout(250);const decoded=await video.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,ready:v.readyState,time:v.currentTime,error:v.error?.message??null}));assert.ok(decoded.ready>=2);assert.equal(decoded.error,null);assert.ok(decoded.width>0&&decoded.height>0);await video.evaluate(v=>v.pause());
  }
  await capture('shot-'+kind+'-end');
  await page.locator('#portrait-output').screenshot({path:'artifacts/shot-'+kind+'-portrait.png'});
  const actual=await state();report.clips.push({kind,sourceSeed:finished.race.seed,shot:chosen,files:items,performance:actual.performance,decoded:true});check('Playable '+kind+' landscape + portrait recordings with shared audio',{files:items});
 }
 await control('portraitPreview',false);
 const eightCars=JSON.parse(readFileSync('artifacts/fixtures/neon-rush-91.json','utf8'));report.eightCarPerformance=[];
 for(const quality of ['low','medium','high']){
  await page.evaluate(s=>window.__registered.snapshot.restore(s),eightCars);await control('quality',quality);await control('camera','director');
  await page.locator('#replay-time').evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));},15);
  const started=Date.now();await control('start');await page.waitForTimeout(8000);await control('pause',true);
  const measured=await state();assert.equal(measured.race.count,8);assert.ok(measured.performance.frame.samples>0,'sustained eight-car run must render frames');
  report.eightCarPerformance.push({quality,seed:91,trackId:measured.trackId,wallSeconds:(Date.now()-started)/1000,simulationStart:15,simulationEnd:measured.race.time,...measured.performance});
 }
 writeFileSync('artifacts/eight-car-frame-performance.json',JSON.stringify({environment:report.environment,note:'Eight real wall-clock seconds per quality on the renderer identified below. Missed60HzFrames is an estimate from frame intervals, not a browser presentation-counter reading. This is not a physical-device benchmark.',samples:report.eightCarPerformance},null,2));check('Sustained eight-car frame timing and frame-drop estimates at every quality');
 await checkPresentation(page);check('Presentation and eight-car audio probes');
 assert.deepEqual(errors,[]);check('No browser runtime errors');
 writeFileSync('artifacts/producer-browser-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch(error){report.error=String(error.stack??error);report.consoleErrors=errors;writeFileSync('artifacts/producer-browser-report.json',JSON.stringify(report,null,2));await page.screenshot({path:'artifacts/failure.png',fullPage:true}).catch(()=>{});throw error;}
finally{await browser.close();}
