import test from 'node:test';
import assert from 'node:assert/strict';
import {driveHudLayout} from '../game/hud-layout.mjs';
function overlap(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
test('mobile arcade HUD stays within landscape margins and leaves room for the car',()=>{
 const w=960,h=540,l=driveHudLayout(w,h),keys=[l.left,l.right,l.mini,l.nitro,l.nitro2,l.drift,l.brake,l.charge];
 for(const q of keys){assert.ok(q.x>=16&&q.y>=16&&q.x+q.w<=w-16&&q.y+q.h<=h-(q===l.charge?8:16));}
 for(const q of [l.left,l.right])assert.ok(q.x+q.w<w*.34);
 for(const q of [l.mini,l.nitro,l.nitro2,l.drift,l.brake])assert.ok(q.x>w*.73);
 for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++)assert.equal(overlap(keys[i],keys[j]),false,'overlap '+i+' '+j);
 assert.ok(l.drift.w===l.drift.h&&l.drift.w>l.mini.w&&l.drift.w>l.nitro.w);
 assert.ok(l.nitro.y+l.nitro.h<l.mini.y&&l.mini.y<l.drift.y);
 assert.equal(l.nitro.y,l.nitro2.y);assert.equal(l.speed.x,w/2);assert.equal(l.charge.x+l.charge.w/2,w/2);
 assert.ok(l.speed.y+12<l.charge.y);assert.ok(l.speed.y>=h-40);
});
