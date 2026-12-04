import test from 'node:test';
import assert from 'node:assert/strict';
import {driveHudLayout,hitDriveHud,canvasPoint,HUD_ACTIONS} from '../game/hud-layout.mjs';
import {introLabelLayout,projectCar} from '../game/broadcast.mjs';
import {Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {Camera,frameCamera,introCamera} from '../game/renderer.mjs';
import {openingShot} from '../game/story-director.mjs';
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

function openingView(race,time){
 const shot=openingShot(race),car=race.entries.find(e=>e.id===shot.ids[0]).car;
 const follow=frameCamera({...new Camera().update(car,race.track,0,'chase',16/9),...shot},race.entries,16/9);
 return introCamera(race.track,car,time,16/9,follow,race.entries);
}
function clearIntroNames(plates,countdownWidth){
 const counter={x:960-countdownWidth/2-12,y:170,w:countdownWidth+24,h:130};
 for(const q of plates){
  assert.ok(q.x>=24&&q.x+q.w<=1896&&q.y>=170&&q.y+q.h<=940,'the full name stays inside the title-safe area');
  assert.equal(overlap(q,counter),false,'a name cannot cover the countdown');
  assert.equal(q.w,190);assert.equal(q.h,41);
 }
 for(let i=0;i<plates.length;i++)for(let j=i+1;j<plates.length;j++){
  const padded={...plates[i],x:plates[i].x-7.9,y:plates[i].y-7.9,w:plates[i].w+15.8,h:plates[i].h+15.8};
  assert.equal(overlap(padded,plates[j]),false,`names ${plates[i].id}/${plates[j].id} need breathing room`);
 }
}
test('authored eight-car opening introduces every driver one clear grid row at a time',()=>{
 const race=new Race(new Track()).resetScenario(),before=JSON.stringify(race.save()),course=openingView(race,1.8),seen=new Set();
 assert.equal(course.introStage,'course-feature');assert.deepEqual(course.featuredIds,[],'the bridge vignette has no driver labels');
 assert.deepEqual(introLabelLayout(race.entries.filter(e=>course.featuredIds.includes(e.id)),course.vp,{countdownWidth:0}),[]);
 for(const time of [4.8,5.5,6.0,6.7]){
  const view=openingView(race,time),featured=race.entries.filter(e=>view.featuredIds.includes(e.id)),plates=introLabelLayout(featured,view.vp,{countdownWidth:0});
  assert.equal(view.introStage,'grid');assert.equal(plates.length,2);
  assert.deepEqual(plates.map(p=>p.id),featured.map(e=>e.id).sort((a,b)=>a-b));clearIntroNames(plates,0);
  for(const plate of plates){
   seen.add(plate.id);assert.ok(view.visibleIds.includes(plate.id),'only cars visible in this row receive a name');
   const projected=projectCar(featured.find(e=>e.id===plate.id).car,view.vp,1920,1080);
   assert.equal(plate.moved,false,'already clear grid-row names stay anchored to their cars');assert.equal(plate.x,projected.x-95);assert.equal(plate.y,projected.y-70);
  }
  assert.deepEqual(introLabelLayout(featured,view.vp,{countdownWidth:0}),plates,'row labels remain deterministic');
 }
 assert.deepEqual([...seen].sort((a,b)=>a-b),race.entries.map(e=>e.id).sort((a,b)=>a-b),'the complete grid pass introduces all eight drivers');
 const countdown=openingView(race,8),featured=race.entries.filter(e=>countdown.featuredIds.includes(e.id)),plates=introLabelLayout(featured,countdown.vp,{countdownWidth:100});
 assert.equal(countdown.introStage,'focus');assert.equal(plates.length,2);clearIntroNames(plates,100);
 assert.ok(plates.some(p=>p.moved),'a countdown conflict moves the name into a clear callout');
 assert.deepEqual(introLabelLayout(featured,countdown.vp,{countdownWidth:100}),plates);
 assert.equal(JSON.stringify(race.save()),before,'presentation cannot change the authored starting grid');
});
test('intro name layout follows only the row actually featured by the travelling grid camera',()=>{
 const race=new Race(new Track()).reset(8,3,1);
 for(const time of [3.3,4,4.5,5,5.5,6,6.5,7,8,9,9.9]){
  const view=openingView(race,time),countdownWidth=time>=7?100:0,featured=race.entries.filter(e=>view.featuredIds.includes(e.id)),plates=introLabelLayout(featured,view.vp,{countdownWidth});
  clearIntroNames(plates,countdownWidth);assert.ok(plates.length<=2,'the viewer sees at most the featured pair');
  assert.ok(plates.every(p=>view.visibleIds.includes(p.id)),'do not label a driver outside this shot');
 }
});
