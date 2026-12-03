import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1000,height:850}});
const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
 await page.addInitScript(()=>{window.SimVerse={register(reg){window.__registered=reg;}};});
 await page.goto('http://127.0.0.1:8000/game/',{waitUntil:'load'});
 await page.waitForFunction(()=>window.RacingDiagnostics?.getState().gpu,{timeout:60000});
 const initial=await page.evaluate(()=>window.RacingDiagnostics.getState());assert.equal(initial.canvas.width,1080);assert.equal(initial.canvas.height,1920);assert.equal(initial.registered,true);
 const canvas=page.locator('#game');mkdirSync('artifacts',{recursive:true});await canvas.screenshot({path:'artifacts/portrait-ready.png'});
 const colors=await page.evaluate(()=>{const c=document.querySelector('#game'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const s=new Set();for(let i=0;i<data.length;i+=4*251)s.add(data[i]+','+data[i+1]+','+data[i+2]);return s.size;});assert.ok(colors>60,'rendered scene should not be blank');
 await page.locator('#start').click();
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().phase==='running',{timeout:30000});
 await page.waitForFunction(()=>window.RacingDiagnostics.getState().car.speed>10,{timeout:45000});
 await canvas.screenshot({path:'artifacts/portrait-driving.png'});
 await page.locator('#pause').click();const paused=await page.evaluate(()=>window.RacingDiagnostics.getState().car.time);await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),paused);
 await page.selectOption('#ratio','16:9');assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().canvas.width),1920);await canvas.screenshot({path:'artifacts/landscape-driving.png'});
 await page.evaluate(()=>window.__registered.scene.setHostedUI(true));assert.equal(await page.locator('#controls').isVisible(),false);
 await page.evaluate(()=>window.__registered.recording.prepareRestart());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().car.time),0);
 await page.evaluate(()=>window.__registered.recording.launch());assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().phase),'intro');
 const snap=await page.evaluate(()=>window.__registered.snapshot.save());await page.evaluate(s=>window.__registered.snapshot.restore(s),snap);assert.equal(await page.evaluate(()=>window.RacingDiagnostics.getState().paused),true);
 await page.evaluate(()=>window.__registered.scene.setHostedUI(false));assert.equal(await page.locator('#controls').isVisible(),true);
 assert.deepEqual(errors,[]);console.log('Browser smoke passed; GPU, hosted controls, lifecycle and snapshots exercised.');
}finally{await browser.close();}
