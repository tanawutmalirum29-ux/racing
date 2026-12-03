import test from 'node:test';
import assert from 'node:assert/strict';
import {InputFeedback,FEEDBACK_FRAMES} from '../game/input-feedback.mjs';
import {Track,Vehicle,Driver,DT} from '../game/physics.mjs';
test('every nonzero steering command lights the matching button; internal braking stays hidden',()=>{
 const f=new InputFeedback();f.observe({steer:-1e-9,brake:.00001});assert.equal(f.isPressed('left'),true);assert.equal(f.isPressed('right'),false);assert.equal(f.isPressed('brake'),false);assert.equal(Object.hasOwn(f.getState(),'brake'),false);
 f.clear();f.observe({steer:1e-9,brake:0});assert.equal(f.isPressed('right'),true);assert.equal(f.isPressed('left'),false);assert.equal(f.isPressed('brake'),false);
 f.clear();f.observe({steer:0,brake:0});assert.ok(Object.values(f.getState()).every(x=>!x));
});
test('single-step commands survive until at least two displayed frames, even with low FPS',()=>{
 const f=new InputFeedback();f.observe({mini:true,boost:true,drift:true,steer:.002});f.observe({steer:0});
 assert.equal(FEEDBACK_FRAMES,2);assert.equal(f.isPressed('mini'),true);f.presented(.3);assert.equal(f.isPressed('mini'),true);f.presented(.3);assert.equal(f.isPressed('mini'),false);assert.equal(f.isPressed('right'),false);
 f.mark('nitro');f.presented(.016);f.presented(.016);assert.equal(f.isPressed('nitro'),true);for(let i=0;i<12;i++)f.presented(.016);assert.equal(f.isPressed('nitro'),false);
 f.clear();f.observe({brake:1});f.mark('brake');assert.ok(Object.values(f.getState()).every(x=>!x));
 f.mark('drift');f.clear();assert.ok(Object.values(f.getState()).every(x=>!x));
});
test('real opening track corrections are visible without changing simulation',()=>{
 const t=new Track(),v=new Vehicle(t),d=new Driver(t),f=new InputFeedback();let small=0,old=0,visible=0;const weakDirections=new Set();
 for(let i=0;i<12*120;i++){const cmd=d.update(v,DT);v.step(cmd,DT);f.observe(cmd);if(v.speed>1&&cmd.steer!==0){if(Math.abs(cmd.steer)<=.035){small++;weakDirections.add(Math.sign(cmd.steer));}else old++;if(f.isPressed(cmd.steer<0?'left':'right'))visible++;}if(i%2===1)f.presented(1/60);}
 assert.deepEqual(weakDirections,new Set([-1,1]));assert.ok(old>0);assert.equal(visible,small+old);assert.equal(v.wallHits,0);
});
