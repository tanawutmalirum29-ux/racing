import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {observeMusic,checkRaceAudio} from './browser-audio.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
 await page.addInitScript(observeMusic);
 await page.addInitScript(()=>{window.SimVerse={register(reg){window.__registered=reg;}};});
 await page.goto(new URL('/game/',process.env.RACING_BASE_URL || 'http://127.0.0.1:8000').href,{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,undefined,{timeout:90000,polling:250});
 const initial=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.equal(initial.canvas.width,1920);assert.equal(initial.canvas.height,1080);assert.equal(initial.registered,true);const L=initial.hudLayout;assert.ok(L.left.x<180&&L.right.x<180&&L.drift.x>720&&L.mini.x>700&&L.nitro.x>720&&L.nitro.w===130&&L.speed.x===480);assert.equal(initial.autoDrive,true);
 const canvas=page.locator('#game');mkdirSync('artifacts',{recursive:true});
 assert.equal(initial.race.count,6);assert.equal(initial.race.rendered,6);assert.equal(initial.race.playerHp,100);assert.ok(initial.race.entries.every(e=>!Object.hasOwn(e,'hp')));assert.equal(new Set(initial.race.entries.map(e=>e.color)).size,6);
 await canvas.screenshot({path:'artifacts/multi-grid.png'});
 const health=await page.evaluate(()=>{
  const reg=window.__registered,s=reg.snapshot.save(),ctx=document.querySelector('#game').getContext('2d'),orig=ctx.fillText,labels=[];
  try{ctx.fillText=function(t,...args){labels.push(String(t));return orig.call(this,t,...args);};s.phase='running';s.race.entries[0].hp=37;s.race.entries[1].hp=12;reg.snapshot.restore(s);return {labels,playerHp:window.RacingDiagnostics.getState().race.playerHp,saved:reg.snapshot.save().race.entries.map(e=>e.hp)};}
  finally{ctx.fillText=orig;}
 });
 assert.equal(health.playerHp,37);assert.equal(health.saved[1],12);assert.equal(health.labels.filter(t=>t==='HP').length,1);assert.ok(health.labels.includes('37 / 100'));assert.ok(!health.labels.includes('12 / 100'));
 await canvas.screenshot({path:'artifacts/player-hp-only.png'});
 await page.evaluate(()=>window.__registered.scene.controls.find(c=>c.id==='restart').apply());
 // Exercise the real multi-car grid/launch drawing, then keep legacy solo checks intact.
 await page.evaluate(()=>{const s=window.__registered.snapshot.save();s.phase='intro';s.introTime=4.1;window.__registered.snapshot.restore(s);});
 assert.equal((await page.evaluate(()=>window.RacingDiagnostics.getState())).race.count,6);
 await canvas.screenshot({path:'artifacts/multi-countdown.png'});
 await page.evaluate(()=>{const s=window.__registered.snapshot.save();s.introTime=8.78;window.__registered.snapshot.restore(s);});
 await canvas.screenshot({path:'artifacts/multi-launch.png'});
 // Manual launch timing accepts one real keyboard or touch event, not held/repeated input.
 for(const input of ['keyboard','touch']){
  const result=await page.evaluate(input=>{
   const reg=window.__registered,controls=reg.scene.controls,s=reg.snapshot.save();
   s.settings.autoDrive=false;s.introTime=8.65;s.race.entries[0].launchAt=null;
   reg.snapshot.restore(s);const pause=controls.find(c=>c.id==='pause');pause.apply(false);
   const canvas=document.querySelector('#game'),r=canvas.getBoundingClientRect();
   const press=()=>input==='keyboard'?document.dispatchEvent(new KeyboardEvent('keydown',{code:'Enter',bubbles:true,cancelable:true})):canvas.dispatchEvent(new PointerEvent('pointerdown',{pointerId:72,pointerType:'touch',clientX:r.left+r.width*.5,clientY:r.top+r.height*355/540,bubbles:true,cancelable:true}));
   press();const first=reg.snapshot.save().race.entries[0].launchAt;press();const second=reg.snapshot.save().race.entries[0].launchAt;pause.apply(true);return {first,second};
  },input);
  assert.ok(result.first!==null&&result.first>=.64&&result.first<=1.10,input+' launch must be accepted');assert.equal(result.first,result.second);
 }
 await page.evaluate(()=>{const controls=window.__registered.scene.controls;controls.find(c=>c.id==='restart').apply();controls.find(c=>c.id==='racers').apply(1);controls.find(c=>c.id==='autoDrive').apply(true);});
 assert.equal((await page.evaluate(()=>window.RacingDiagnostics.getState())).race.count,1);
 const checkLandscape=async()=>{const state=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.deepEqual(state.canvas,{width:1920,height:1080});const b=await canvas.boundingBox();assert.ok(b&&b.width>0&&b.height>0);assert.ok(Math.abs(b.width/b.height-16/9)<.025,JSON.stringify(b));assert.equal(await page.locator('#ratio').count(),0);assert.equal(await page.evaluate(()=>window.__registered.scene.controls.some(c=>c.id==='ratio')),false);};
 await checkLandscape();await canvas.screenshot({path:'artifacts/landscape-ready.png'});
 const colors=await page.evaluate(()=>{const c=document.querySelector('#game'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const s=new Set();for(let i=0;i<data.length;i+=4*251)s.add(data[i]+','+data[i+1]+','+data[i+2]);return s.size;});assert.ok(colors>60,'rendered scene should not be blank');
 // SwiftShader software rendering can be much slower than a device GPU. Keep the real lifecycle check,
 // but use low quality for it and pass Playwright's timeout options as its third argument.
 await page.selectOption('#quality','low');
 await page.locator('#start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='running',undefined,{timeout:120000,polling:250});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().car.speed>10,undefined,{timeout:120000,polling:250});
 await canvas.screenshot({path:'artifacts/landscape-driving.png'});
 await page.locator('#pause').click();const paused=await page.evaluate(()=>window.RacingDiagnostics.getState().car.time);await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),paused);
 for(const [width,height] of [[390,844],[844,390],[1024,768]]){await page.setViewportSize({width,height});await checkLandscape();assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),paused);}
 await page.setViewportSize({width:1440,height:900});await page.selectOption('#quality','low');await checkLandscape();await page.selectOption('#quality','high');await checkLandscape();await page.selectOption('#quality','medium');
 await page.evaluate(()=>window.__registered.scene.setHostedUI(true));assert.equal(await page.locator('#controls').isVisible(),false);await checkLandscape();await page.setViewportSize({width:390,height:844});await checkLandscape();await page.setViewportSize({width:1440,height:900});
 // Exercise actual rendered frames in each new sector using valid physics-generated snapshots.
 const scenes=await page.evaluate(async()=>{
  const {Track,Vehicle,Driver,DT}=await import('/game/physics.mjs');
  const {saveVehicle,saveDriver}=await import('/game/snapshot.mjs');
  const t=new Track(),v=new Vehicle(t),d=new Driver(t),base={...window.__registered.snapshot.save(),version:3,race:undefined},out=[];
  const goals=[['ramp',158],['expressway',566],['sky-link',652],['bridge',1008],['airborne',1100],
   ['descent',1390],['inside-cut',1498],['city',1790],['cargo-alley',2048],['tunnel',2200],['finish',2440]];
  for(let i=0;i<120*90 && out.length<goals.length;i++){
   v.step(d.update(v,DT));
   const [name,s]=goals[out.length];
   if(v.s>=s)out.push({name,snapshot:{...base,phase:'running',paused:true,vehicle:saveVehicle(v),driver:saveDriver(d)}});
  }
  return out;
 });
 assert.equal(scenes.length,11);
 for(const scene of scenes){
  await page.evaluate(s=>window.__registered.snapshot.restore(s),scene.snapshot);
  const state=await page.evaluate(()=>window.RacingDiagnostics.getState());
  assert.ok(state.gpu&&state.world.visibleTriangles>0&&state.world.visibleTriangles<=state.world.totalTriangles);
  if(scene.name==='bridge')assert.ok(state.car.height>26);
  if(scene.name==='tunnel')assert.equal(state.car.sector,'tunnel');
  if(scene.name==='airborne')assert.equal(state.car.airborne,true);
  if(['sky-link','inside-cut','cargo-alley'].includes(scene.name))assert.equal(state.car.roadId,scene.name);
  const saved=await page.evaluate(()=>window.__registered.snapshot.save());
  assert.deepEqual(saved.vehicle,scene.snapshot.vehicle);
  assert.deepEqual(saved.driver,scene.snapshot.driver);
  await canvas.screenshot({path:'artifacts/sector-'+scene.name+'.png'});
 }
 // Compare the actual glyph pixels with the same frame drawn without the branch label.
 const labelPixels=await page.evaluate(s=>{
  const {snapshot}=window.__registered,ctx=document.querySelector('#game').getContext('2d');
  const original=ctx.fillText,region=()=>ctx.getImageData(55,196,255,46).data;
  snapshot.restore(s);
  const normal=region();
  try{
   ctx.fillText=function(label,...args){if(label!=='CARGO ALLEY')original.call(this,label,...args);};
   snapshot.restore(s);
   const hidden=region();
   return normal.reduce((count,value,i)=>count+Number(Math.abs(value-hidden[i])>20),0);
  }finally{ctx.fillText=original;snapshot.restore(s);}
 },scenes.find(scene=>scene.name==='cargo-alley').snapshot);
 assert.ok(labelPixels>120,'the active branch name must be legible on the capture canvas');
 const atomic=await page.evaluate(()=>{
  const {snapshot}=window.__registered,before=snapshot.save();
  try{snapshot.restore({...before,vehicle:{...before.vehicle,roadId:'missing'}});return false;}
  catch{return JSON.stringify(snapshot.save())===JSON.stringify(before);}
 });
 assert.equal(atomic,true);
 // Capture actual input HUD states using snapshots produced by the same AI and physics.
 const hudStates=await page.evaluate(async()=>{const {Track,Vehicle,Driver,DT}=await import('/game/physics.mjs');const {miniReady}=await import('/game/boost.mjs');const t=new Track(),v=new Vehicle(t),d=new Driver(t),base={...window.__registered.snapshot.save(),version:3,race:undefined},found={};for(let i=0;i<120*130;i++){v.step(d.update(v,DT),DT);const state=Object.fromEntries(Object.keys(base.vehicle).map(k=>[k,v[k]])),snap={...base,phase:'running',paused:true,vehicle:state,driver:{clock:d.clock,command:{...d.command},fork:d.fork,takeCut:d.takeCut}};if(!found.charge&&v.driftActive&&v.boost>.2&&d.command.drift)found.charge=snap;if(!found.ready&&miniReady(v)&&v.miniCharges===2)found.ready=snap;if(!found.mini&&v.miniPulse>.12&&v.nitroRemaining===0)found.mini=snap;if(!found.nitro&&v.nitroPulse>.12)found.nitro=snap;if(!found.combo&&v.combo==='BEST CWW'&&v.comboBanner>1.5&&v.nitroRemaining>0)found.combo=snap;if(!found.wcw&&v.combo==='WCW'&&v.comboBanner>1.5)found.wcw=snap;if(!found.tank&&v.nitroStock>0&&v.speed>22&&!v.driftActive&&!v.offroad&&!v.wallCooldown)found.tank=snap;if(i<12*120&&v.speed>1&&Math.abs(d.command.steer)<=.035){if(!found.weakLeft&&d.command.steer<0)found.weakLeft=snap;if(!found.weakRight&&d.command.steer>0)found.weakRight=snap;}if(Object.keys(found).length===9)break;}return found;});
 assert.ok(hudStates.charge&&hudStates.ready&&hudStates.mini&&hudStates.nitro&&hudStates.combo&&hudStates.wcw&&hudStates.tank&&hudStates.weakLeft&&hudStates.weakRight);
 for(const [name,s] of Object.entries(hudStates)){await page.evaluate(data=>window.__registered.snapshot.restore(data),s);const d=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.equal(d.inputHud,true);assert.equal(d.car.boost.stock,s.vehicle.nitroStock);assert.equal(d.car.boost.miniCharges,s.vehicle.miniCharges);assert.equal(d.input.drift,s.driver.command.drift);if(name==='ready')assert.equal(d.car.boost.miniReady,true);if(name==='combo')assert.equal(d.car.boost.combo,'BEST CWW');if(name==='weakLeft'||name==='weakRight'){const dir=name==='weakLeft'?'left':'right',other=dir==='left'?'right':'left';assert.ok(Math.abs(d.input.steer)>0&&Math.abs(d.input.steer)<=.035);assert.equal(d.hudInput[dir],true);assert.equal(d.hudInput[other],false);const pixel=await page.evaluate(({dir,other})=>{const l=window.RacingDiagnostics.getState().hudLayout,ctx=document.querySelector('#game').getContext('2d');const sample=k=>Array.from(ctx.getImageData((l[k].x+20)*2,(l[k].y+10)*2,1,1).data);return {pressed:sample(dir),idle:sample(other)};},{dir,other});assert.ok(pixel.pressed[1]>200&&pixel.pressed[2]>230&&pixel.pressed[1]>pixel.idle[1]+35,'small steering must visibly light '+dir+': '+JSON.stringify(pixel));}if(name==='charge'){assert.ok(d.input.drift);const pixels=await page.evaluate(()=>{const {hudLayout:l}=window.RacingDiagnostics.getState(),c=document.querySelector('#game'),ctx=c.getContext('2d');function sample(b){return Array.from(ctx.getImageData(Math.floor((b.x+20)*2),Math.floor((b.y+7)*2),1,1).data);}return {drift:sample(l.drift),left:sample(l.left),right:sample(l.right)};});const violet=p=>p[2]>210&&p[0]>150&&p[2]-p[1]>45;assert.ok(violet(pixels.drift),'right-side DRIFT rail must light violet: '+JSON.stringify(pixels));for(const p of [pixels.left,pixels.right])assert.ok(!violet(p),'steering must not be violet');}await canvas.screenshot({path:'artifacts/hud-'+name+'.png'});}
 const comboText=await page.evaluate(s=>{const ctx=document.querySelector('#game').getContext('2d'),orig=ctx.fillText,drawn=[];ctx.fillText=function(t,...args){drawn.push(String(t));return orig.call(this,t,...args);};try{window.__registered.snapshot.restore(s);window.__registered.snapshot.restore({...s,settings:{...s.settings,inputHud:false}});return drawn;}finally{ctx.fillText=orig;}},hudStates.combo);assert.ok(!comboText.some(t=>['BEST CWW','CWW','WCW','WW','CW','MINI BOOST','NITRO'].includes(t)&&t!=='NITRO'),'combo name should never be rendered: '+comboText.join(', '));
 await page.evaluate(()=>{const c=window.__registered.scene.controls.find(x=>x.id==='inputHud');c.apply(false);});assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().inputHud),false);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().hudLayout),null);
 await page.evaluate(()=>{const c=window.__registered.scene.controls.find(x=>x.id==='inputHud');c.apply(true);const t=window.__registered.scene.controls.find(x=>x.id==='technique');t.apply('wcw');});assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().technique),'wcw');
 // Hosted Game Control switches driving mode; the canvas contains only driving buttons.
 const state=()=>page.evaluate(()=>window.RacingDiagnostics.getState());
 const point=async id=>{const l=(await state()).hudLayout[id],b=await canvas.boundingBox();return {x:b.x+(l.x+l.w/2)*b.width/960,y:b.y+(l.y+l.h/2)*b.height/540};};
 const clickKey=async id=>{const p=await point(id);await page.mouse.click(p.x,p.y);};
 const control=async(id,value)=>page.evaluate(([id,value])=>window.__registered.scene.controls.find(c=>c.id===id).apply(value),[id,value]);
 await page.evaluate(s=>window.__registered.snapshot.restore(s),hudStates.ready);
 const descriptor=await page.evaluate(()=>{const c=window.__registered.scene.controls.find(x=>x.id==='autoDrive');return {id:c.id,group:c.group,label:c.label,kind:c.kind,value:c.read(),hasApply:typeof c.apply==='function'};});
 assert.deepEqual(descriptor,{id:'autoDrive',group:'รถและบอท',label:'ขับอัตโนมัติ',kind:'boolean',value:true,hasApply:true});
 assert.equal(Object.hasOwn((await state()).hudLayout,'mode'),false);assert.equal(Object.hasOwn((await state()).hudLayout,'brake'),false);assert.equal(Object.hasOwn((await state()).hudInput,'brake'),false);assert.ok(!comboText.includes('BRAKE'),'brake label must not render');
 const bounds=await canvas.boundingBox();await page.mouse.click(bounds.x+86*bounds.width/960,bounds.y+141*bounds.height/540);
 assert.equal((await state()).autoDrive,true);
 await control('autoDrive',false);assert.equal((await state()).autoDrive,false);
 assert.equal(await page.evaluate(()=>window.__registered.scene.controls.find(c=>c.id==='autoDrive').read()),false);
 assert.equal(await page.locator('#controls').isVisible(),false);
 // Restore a legitimate drift exit without any fabricated charge/stock and keep manual mode.
 const manualSnap=async s=>page.evaluate(s=>window.__registered.snapshot.restore({...s,settings:{...s.settings,autoDrive:false,quality:'low'}}),s);
 await manualSnap(hudStates.ready);const miniBefore=(await state()).car.boost.miniCount;
 await control('pause',false);await clickKey('mini');
 await page.waitForFunction(n=>window.RacingDiagnostics.getState().car.boost.miniCount===n+1,miniBefore,{timeout:90000,polling:250});
 assert.ok((await state()).car.boost.miniRemaining>0);
 await control('pause',true);await canvas.screenshot({path:'artifacts/manual-pulse.png'});
 await manualSnap(hudStates.tank);const beforeC=(await state()).car.boost;
 await control('pause',false);await clickKey('nitro');
 await page.waitForFunction(n=>window.RacingDiagnostics.getState().car.boost.nitroCount===n+1,beforeC.nitroCount,{timeout:90000,polling:250});
 assert.equal((await state()).car.boost.stock,beforeC.stock-1);
 await control('pause',true);await canvas.screenshot({path:'artifacts/manual-nitro.png'});
 await manualSnap(hudStates.tank);await control('pause',false);
 const p=await point('left');await page.mouse.move(p.x,p.y);await page.mouse.down();await page.keyboard.down('Shift');
 await page.waitForFunction(()=>{const d=window.RacingDiagnostics.getState();return d.input.steer<-.03&&d.input.drift&&d.manualInput.left&&d.manualInput.drift;},undefined,{timeout:90000,polling:250});
 await page.mouse.up();await page.keyboard.up('Shift');
 await page.waitForFunction(()=>{const d=window.RacingDiagnostics.getState();return !d.manualInput.left&&!d.manualInput.drift&&d.input.steer===0&&!d.input.drift;},undefined,{timeout:90000,polling:250});
 await page.keyboard.down('ArrowDown');
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().input.brake>.8,undefined,{timeout:90000,polling:250});
 assert.equal(Object.hasOwn((await state()).hudInput,'brake'),false);assert.equal(Object.hasOwn((await state()).hudLayout,'brake'),false);
 await page.keyboard.up('ArrowDown');
 const noBrakeButton=await page.evaluate(()=>{const c=document.querySelector('#game'),r=c.getBoundingClientRect(),e=new PointerEvent('pointerdown',{pointerId:73,pointerType:'touch',clientX:r.left+755*r.width/960,clientY:r.top+479*r.height/540,bubbles:true,cancelable:true});c.dispatchEvent(e);const held=window.RacingDiagnostics.getState().manualInput.brake;c.dispatchEvent(new PointerEvent('pointerup',{pointerId:73,pointerType:'touch',bubbles:true}));return held;});assert.equal(noBrakeButton,false);
 // Separate pointer IDs mimic multi-touch; cancellation must release both without leaving stuck commands.
 await page.evaluate(()=>{const c=document.querySelector('#game'),l=window.RacingDiagnostics.getState().hudLayout,r=c.getBoundingClientRect();for(const [id,name] of [[70,'right'],[71,'drift']]){const b=l[name];c.dispatchEvent(new PointerEvent('pointerdown',{pointerId:id,pointerType:'touch',clientX:r.left+(b.x+b.w/2)*r.width/960,clientY:r.top+(b.y+b.h/2)*r.height/540,bubbles:true,cancelable:true}));}});
 let held=(await state()).manualInput;assert.equal(held.right,true);assert.equal(held.drift,true);
 await page.evaluate(()=>{const c=document.querySelector('#game');for(const id of [70,71])c.dispatchEvent(new PointerEvent('pointercancel',{pointerId:id,pointerType:'touch',bubbles:true}));});
 held=(await state()).manualInput;assert.equal(held.right,false);assert.equal(held.drift,false);
 const quick=await page.evaluate(()=>{const c=document.querySelector('#game'),l=window.RacingDiagnostics.getState().hudLayout.left,r=c.getBoundingClientRect(),p={pointerId:72,pointerType:'touch',clientX:r.left+(l.x+l.w/2)*r.width/960,clientY:r.top+(l.y+l.h/2)*r.height/540,bubbles:true,cancelable:true};c.dispatchEvent(new PointerEvent('pointerdown',p));c.dispatchEvent(new PointerEvent('pointerup',p));return window.RacingDiagnostics.getState();});assert.equal(quick.manualInput.left,false);assert.equal(quick.pendingVisualInput.left,true);
 await control('pause',true);await control('autoDrive',true);assert.equal((await state()).autoDrive,true);
 await page.evaluate(()=>window.__registered.recording.prepareRestart());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),0);
 await page.evaluate(()=>window.__registered.recording.launch());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().phase),'intro');
 const snap=await page.evaluate(()=>window.__registered.snapshot.save());snap.settings.ratio='9:16';delete snap.settings.autoDrive;await page.evaluate(s=>window.__registered.snapshot.restore(s),snap);await checkLandscape();assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().paused),true);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().motion.active),false);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().autoDrive),true);
 await page.evaluate(()=>window.__registered.scene.setHostedUI(false));assert.equal(await page.locator('#controls').isVisible(),true);
 await checkRaceAudio(page);
 // Deterministic GPU comparison at identical simulation poses, with and without speed FX.
 // A separate small canvas avoids changing the running SDK scene or capture dimensions.
 const compare=await page.evaluate(async()=>{
  const {Track,Vehicle,Driver,DT}=await import('/game/physics.mjs'),{Renderer}=await import('/game/renderer.mjs');
  const t=new Track(),v=new Vehicle(t),d=new Driver(t),runs=[];let boostPose=null,positions=[];
  for(let i=0;i<120*100;i++){v.step(d.update(v,DT),DT);if(i%2===0){if(v.s>250&&v.s<345&&v.speed>56&&!v.boosting)positions.push({...v});else if(positions.length){runs.push(positions);positions=[];}}if(v.boosting&&v.speed>43&&!boostPose)boostPose={...v};}
  if(positions.length)runs.push(positions);const longest=runs.sort((a,b)=>b.length-a.length)[0]||[];if(longest.length<20||!boostPose)throw Error('No high-speed and boost samples');
  const middle=Math.floor(longest.length/2),segment=longest.slice(middle-10,middle+10);
  const c=document.createElement('canvas'),ren=new Renderer(c,t);ren.resize(640,360);
  function pixels(){const p=new Uint8Array(c.width*c.height*4);ren.gl.readPixels(0,0,c.width,c.height,ren.gl.RGBA,ren.gl.UNSIGNED_BYTE,p);return p;}
  function renderSequence(fx){ren.reset();for(const p of segment)ren.render(p,1/60,'chase',fx,true);const image=pixels(),png=c.toDataURL('image/png').split(',')[1];ren.gl.bindFramebuffer(ren.gl.FRAMEBUFFER,ren.targets.scene.fbo);const mask=pixels();ren.gl.bindFramebuffer(ren.gl.FRAMEBUFFER,null);return {pixels:image,mask,stats:{...ren.motionStats},png};}
  const yes=renderSequence(true),no=renderSequence(false);
  let edgeSum=0,edgeN=0,centerSum=0,centerN=0,edgeChanged=0;
  for(let y=12;y<c.height-12;y+=2)for(let x=8;x<c.width-8;x+=2){const i=(y*c.width+x)*4,delta=(Math.abs(yes.pixels[i]-no.pixels[i])+Math.abs(yes.pixels[i+1]-no.pixels[i+1])+Math.abs(yes.pixels[i+2]-no.pixels[i+2]))/3;
   if(x<c.width*.22||x>c.width*.78){edgeSum+=delta;edgeN++;if(delta>3)edgeChanged++;}
   else if(yes.mask[i+3]<40&&no.mask[i+3]<40){centerSum+=delta;centerN++;}
  }
  ren.reset();ren.render(segment[0],1/60,'chase',true,true);const first=ren.motionStats.active;ren.render(segment[1],1/60,'chase',true,true);const second=ren.motionStats.active;ren.render(segment[2],1/60,'side',true,true);const cut=ren.motionStats.active;ren.render(segment[3],1/60,'side',true,false);const pause=ren.motionStats.active;ren.resize(480,270);ren.render(segment[4],1/60,'chase',true,true);const resized=ren.motionStats.active;
  ren.resize(640,360);ren.reset();const boostFrames=[];const v2=new Vehicle(t),d2=new Driver(t);for(let i=0;i<120*120;i++){v2.step(d2.update(v2,DT),DT);if(i%2===0){if(v2.nitroRemaining>0&&v2.speed>43){boostFrames.push({...v2});if(boostFrames.length===32)break;}else if(boostFrames.length>=20)break;else if(boostFrames.length)boostFrames.length=0;}}if(boostFrames.length<20)throw Error('No continuous boost sample');
  for(const p of boostFrames)ren.render(p,1/60,'chase',true,true);
  const boostPng=c.toDataURL('image/png').split(',')[1],boostStats={...ren.motionStats},glError=ren.gl.getError();
  ren.gl.getExtension('WEBGL_lose_context')?.loseContext();
  return {yes:yes.png,no:no.png,boost:boostPng,yesStats:yes.stats,noStats:no.stats,boostStats,edgeMean:edgeSum/edgeN,centerMean:centerSum/Math.max(1,centerN),carMaskSamples:centerN,edgeChanged:edgeChanged/edgeN,first,second,cut,pause,resized,glError};
 });
 assert.equal(compare.yesStats.active,true);assert.equal(compare.noStats.active,false);assert.equal(compare.first,false);assert.equal(compare.second,true);assert.equal(compare.cut,false);assert.equal(compare.pause,false);assert.equal(compare.resized,false);assert.equal(compare.glError,0);
 assert.ok(compare.edgeChanged>.025,'peripheral motion must visibly alter pixels');assert.ok(compare.carMaskSamples>50,'car mask must contain visible geometry');assert.ok(compare.edgeMean>compare.centerMean,'car region should remain sharper than the edges');
 assert.ok(compare.boostStats.boost>.45);
 for(const [name,data] of [['speed-fx-on',compare.yes],['speed-fx-off',compare.no],['nitro-fx',compare.boost]])writeFileSync('artifacts/'+name+'.png',Buffer.from(data,'base64'));
 console.log('Motion comparison',JSON.stringify({edgeMean:compare.edgeMean,centerMean:compare.centerMean,edgeChanged:compare.edgeChanged,stats:compare.yesStats,boost:compare.boostStats}));
 assert.deepEqual(errors,[]);console.log('Browser smoke passed; GPU, hosted controls, lifecycle and snapshots exercised.');
}catch(e){console.error('Browser failure state',await page.evaluate(()=>window.RacingDiagnostics?.getState()).catch(()=>null),errors);await page.locator('#game').screenshot({path:'artifacts/browser-failure.png',timeout:15000}).catch(()=>{});throw e;}finally{await browser.close();}
