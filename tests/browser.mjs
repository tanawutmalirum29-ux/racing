import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
 await page.addInitScript(()=>{window.SimVerse={register(reg){window.__registered=reg;}};});
 await page.goto('http://127.0.0.1:8000/game/',{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,{timeout:60000});
 const initial=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.equal(initial.canvas.width,1920);assert.equal(initial.canvas.height,1080);assert.equal(initial.registered,true);
 const canvas=page.locator('#game');mkdirSync('artifacts',{recursive:true});
 const checkLandscape=async()=>{const state=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.deepEqual(state.canvas,{width:1920,height:1080});const b=await canvas.boundingBox();assert.ok(b&&b.width>0&&b.height>0);assert.ok(Math.abs(b.width/b.height-16/9)<.025,JSON.stringify(b));assert.equal(await page.locator('#ratio').count(),0);assert.equal(await page.evaluate(()=>window.__registered.scene.controls.some(c=>c.id==='ratio')),false);};
 await checkLandscape();await canvas.screenshot({path:'artifacts/landscape-ready.png'});
 const colors=await page.evaluate(()=>{const c=document.querySelector('#game'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const s=new Set();for(let i=0;i<data.length;i+=4*251)s.add(data[i]+','+data[i+1]+','+data[i+2]);return s.size;});assert.ok(colors>60,'rendered scene should not be blank');
 await page.locator('#start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='running',{timeout:30000});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().car.speed>10,{timeout:45000});
 await canvas.screenshot({path:'artifacts/landscape-driving.png'});
 await page.locator('#pause').click();const paused=await page.evaluate(()=>window.RacingDiagnostics.getState().car.time);await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),paused);
 for(const [width,height] of [[390,844],[844,390],[1024,768]]){await page.setViewportSize({width,height});await checkLandscape();assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),paused);}
 await page.setViewportSize({width:1440,height:900});await page.selectOption('#quality','low');await checkLandscape();await page.selectOption('#quality','high');await checkLandscape();await page.selectOption('#quality','medium');
 await page.evaluate(()=>window.__registered.scene.setHostedUI(true));assert.equal(await page.locator('#controls').isVisible(),false);await checkLandscape();await page.setViewportSize({width:390,height:844});await checkLandscape();await page.setViewportSize({width:1440,height:900});
 // Exercise actual rendered frames in each new sector using valid physics-generated snapshots.
 const scenes=await page.evaluate(async()=>{const {Track,Vehicle,Driver,DT}=await import('/game/physics.mjs');const t=new Track(),v=new Vehicle(t),d=new Driver(t),base=window.__registered.snapshot.save(),out=[];const goals=[['ramp',290],['expressway',675],['bridge',1170],['descent',1485],['tunnel',1820],['city',2075]];let j=0;for(let i=0;i<120*100&&j<goals.length;i++){v.step(d.update(v,DT),DT);if(v.progress+5>=goals[j][1]){const vehicle=Object.fromEntries(Object.keys(base.vehicle).map(k=>[k,v[k]]));out.push({name:goals[j][0],snapshot:{...base,phase:'running',paused:true,vehicle,driver:{clock:d.clock,command:{...d.command}}}});j++;}}return out;});
 assert.equal(scenes.length,6);
 for(const scene of scenes){await page.evaluate(s=>window.__registered.snapshot.restore(s),scene.snapshot);const state=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.ok(state.gpu&&state.world.visibleTriangles>0&&state.world.visibleTriangles<=state.world.totalTriangles);if(scene.name==='bridge')assert.ok(state.car.height>26);if(scene.name==='tunnel')assert.equal(state.car.sector,'tunnel');await canvas.screenshot({path:'artifacts/sector-'+scene.name+'.png'});}
 await page.evaluate(()=>window.__registered.recording.prepareRestart());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),0);
 await page.evaluate(()=>window.__registered.recording.launch());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().phase),'intro');
 const snap=await page.evaluate(()=>window.__registered.snapshot.save());snap.settings.ratio='9:16';await page.evaluate(s=>window.__registered.snapshot.restore(s),snap);await checkLandscape();assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().paused),true);
 await page.evaluate(()=>window.__registered.scene.setHostedUI(false));assert.equal(await page.locator('#controls').isVisible(),true);
 assert.deepEqual(errors,[]);console.log('Browser smoke passed; GPU, hosted controls, lifecycle and snapshots exercised.');
}finally{await browser.close();}
