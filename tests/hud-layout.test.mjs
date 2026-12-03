import test from 'node:test';
import assert from 'node:assert/strict';
import {driveHudLayout} from '../game/hud-layout.mjs';
function overlap(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
test('left thumb steers; right thumb operates drift and both boost buttons',()=>{
 const w=960,h=540,l=driveHudLayout(w,h),keys=[l.left,l.right,l.mini,l.nitro,l.drift];
 for(const q of keys){assert.ok(q.x>=22&&q.y>=22&&q.x+q.w<=w-22&&q.y+q.h<=h-22);assert.ok(q.w>=58&&q.h>=54);}
 for(const q of [l.left,l.right])assert.ok(q.x+q.w<w*.25);
 for(const q of [l.mini,l.nitro,l.drift])assert.ok(q.x>w*.75);
 for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++)assert.equal(overlap(keys[i],keys[j]),false);
 assert.ok(l.drift.w*l.drift.h>l.nitro.w*l.nitro.h&&l.drift.w*l.drift.h>l.mini.w*l.mini.h);
 assert.ok(l.mini.y+l.mini.h<l.drift.y&&l.nitro.y+l.nitro.h<l.drift.y);
 assert.ok(l.charge.y+l.charge.h<l.nitro.y&&l.pedals.y<l.charge.y);
 assert.ok(l.speed.y+27<l.pedals.y);
 assert.ok(l.left.y===l.right.y&&l.left.y+l.left.h===l.drift.y+l.drift.h);
});
