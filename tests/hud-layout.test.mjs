import test from 'node:test';
import assert from 'node:assert/strict';
import {driveHudLayout,hitDriveHud,canvasPoint,HUD_ACTIONS} from '../game/hud-layout.mjs';
function overlap(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
test('Nitro Fury paddles and cartridges fit landscape and share hit targets',()=>{
 const w=960,h=540,l=driveHudLayout(w,h),keys=[...HUD_ACTIONS.map(k=>l[k]),l.charge];
 for(const q of keys){assert.ok(q.x>=16&&q.y>=16&&q.x+q.w<=w-16&&q.y+q.h<=h-(q===l.charge?8:16));}
 for(const q of [l.left,l.right])assert.ok(q.x+q.w<w*.25);
 for(const q of [l.mini,l.nitro,l.drift])assert.ok(q.x>w*.73);
 for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++)assert.equal(overlap(keys[i],keys[j]),false,'overlap '+i+' '+j);
 assert.ok(l.drift.w*l.drift.h>l.mini.w*l.mini.h&&l.drift.h>l.nitro.h);
 assert.equal(l.nitro.y,l.mini.y);assert.equal(l.speed.x,w/2);assert.equal(l.charge.x+l.charge.w/2,w/2);
 assert.ok(l.speed.y+12<l.charge.y);
 for(const id of HUD_ACTIONS){const b=l[id];assert.equal(hitDriveHud(b.x+b.w/2,b.y+b.h/2),id);}
 assert.equal(Object.hasOwn(l,'brake'),false);assert.equal(HUD_ACTIONS.includes('brake'),false);assert.equal(hitDriveHud(w-24-220+39,h-98+37),null);
 assert.equal(hitDriveHud(480,300),null);assert.equal(Object.hasOwn(l,'mode'),false);assert.equal(hitDriveHud(86,141),null);
});
test('CSS-scaled canvas uses the same logical hit coordinates',()=>{
 const l=driveHudLayout(960,540),b=l.drift,r={left:31,top:17,width:480,height:270};const p=canvasPoint(r.left+(b.x+b.w/2)/2,r.top+(b.y+b.h/2)/2,r);assert.equal(hitDriveHud(p.x,p.y),'drift');assert.equal(canvasPoint(0,0,r),null);
});
