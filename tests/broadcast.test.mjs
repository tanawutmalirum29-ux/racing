import test from 'node:test';
import assert from 'node:assert/strict';
import {portraitCrop,projectCar,drawPortrait,timeGap,timeText} from '../game/broadcast.mjs';
import {Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {broadcastCamera,Camera,frameCamera,introCamera,buildCar,carPose} from '../game/renderer.mjs';
import {openingShot,OPENING_HOLD_SECONDS} from '../game/story-director.mjs';

// Derive the test envelope from the actual rendered GT mesh, independently of
// the larger conservative envelope used by the portrait crop.
const body=buildCar().body.a,bodyBounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
for(let i=0;i<body.length;i+=11)for(let axis=0;axis<3;axis++){bodyBounds.min[axis]=Math.min(bodyBounds.min[axis],body[i+axis]);bodyBounds.max[axis]=Math.max(bodyBounds.max[axis],body[i+axis]);}
function bodyPixels(car,view){
 const pose=carPose(car,car.track.road(car.roadId).at(car.roadS)),sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch),sr=Math.sin(pose.roll),cr=Math.cos(pose.roll),m=view.vp,points=[];
 for(const x of [bodyBounds.min[0],bodyBounds.max[0]])for(const y of [bodyBounds.min[1],bodyBounds.max[1]])for(const z of [bodyBounds.min[2],bodyBounds.max[2]]){
  const rx=x*cr-y*sr,ry=x*sr+y*cr,pz=ry*sp+z*cp,X=car.x+rx*cy+pz*sy,Y=car.y+.035+ry*cp-z*sp,Z=car.z-rx*sy+pz*cy,w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
  assert.ok(w>0);points.push({x:((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w*.5+.5)*1920,y:(.5-(m[1]*X+m[5]*Y+m[9]*Z+m[13])/w*.5)*1080});
 }
 return points;
}
function assertBodiesFit(entries,ids,view,crop){
 for(const id of ids)for(const point of bodyPixels(entries.find(e=>e.id===id).car,view))assert.ok(point.x>=crop.x&&point.x<=crop.x+crop.width&&point.y>=0&&point.y<=crop.height,`GT body ${id} clipped at ${point.x}, ${point.y}`);
}
function portraitContext(){
 const context={canvas:{width:1080,height:1920},texts:[],images:[],fillText(text,x,y){this.texts.push({text:String(text),x,y});},measureText(text){return {width:[...String(text)].length*Number(this.font.match(/([\d.]+)px/)?.[1]??24)*.53};},drawImage(...args){this.images.push(args);},createLinearGradient(){return {addColorStop(){}};}};
 for(const method of ['save','restore','setTransform','translate','scale','fillRect','beginPath','roundRect','fill','moveTo','lineTo','closePath','stroke','arc'])context[method]=()=>{};
 return context;
}
test('portrait crop preserves a close pair or explicitly selects a full-width shot',()=>{
 const track=new Track(),race=new Race(track).reset(2,3),ids=[0,1],view=broadcastCamera(track,race.entries,{ids,mode:'pair'},16/9);
 const crop=portraitCrop(race.entries,ids,view,1920,1080);assert.ok(crop.x>=0&&crop.x+crop.width<=1920+.01);assert.ok(crop.height===1080);assert.ok(['pair','wide'].includes(crop.layout));
 assert.equal(crop.wide,false,'a safely fitting pair still gets a close portrait');assertBodiesFit(race.entries,ids,view,crop);
 race.entries[1].car.x+=60;assert.equal(portraitCrop(race.entries,ids,view,1920,1080).wide,true);
});

test('CI105 late-intro center fit cannot crop away MINT and GOLDEN body or wings',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),shot=openingShot(race),focus=race.entries[shot.ids[0]].car,follow=frameCamera({...new Camera().update(focus,track,0,'chase'),...shot},race.entries);
 assert.deepEqual(shot.ids,[7,4]);
 for(const time of [7.4,8,10]){
  const view={...introCamera(track,focus,time,16/9,follow,race.entries),mode:'chase'},crop=portraitCrop(race.entries,shot.ids,view,1920,1080),cropWidth=1080*1080/1370;
  if(time===7.4){
   const centers=shot.ids.map(id=>projectCar(race.entries[id].car,view.vp,1920,1080).x),points=shot.ids.flatMap(id=>bodyPixels(race.entries[id].car,view));
   assert.ok(Math.max(...centers)-Math.min(...centers)<cropWidth*.74,'the former center-only rule incorrectly allowed this crop');
   assert.ok(Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x))>cropWidth,'the complete real GT bodies cannot fit the allowed close window');
  }
  assert.equal(crop.wide,true,`${time}s needs the complete master width`);assertBodiesFit(race.entries,shot.ids,view,crop);
 }
});

test('portrait opening stays full-width throughout the ten-second grid move for front and rear focus',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),before=JSON.stringify(race.save());
 for(const ids of [openingShot(race).ids,[0],[5]]){
  const shot=openingShot(race,ids),car=race.entries[ids[0]].car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...shot},race.entries);
  for(let frame=0;frame<=600;frame++){
   const view=introCamera(track,car,frame/60,16/9,follow,race.entries),crop=portraitCrop(race.entries,ids,view,1920,1080);
   assert.deepEqual(crop,{wide:true,x:0,y:0,width:1920,height:1080,layout:'wide'});assertBodiesFit(race.entries,ids,view,crop);
  }
 }
 assert.equal(JSON.stringify(race.save()),before,'portrait composition cannot change the race or selected driver');
});

test('portrait ready and GO hold the opening layout, captions and spatial badges without changing shot IDs or clock',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),shot=openingShot(race),ids=[...shot.ids],settings={hud:true,intensity:1,raceNumber:1,laps:1},source={width:1920,height:1080},car=race.entries[ids[0]].car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...shot},race.entries);
 for(const [introTime,caption,names] of [[0,'เตรียมศึก S+ · 8 คัน',['GOLDEN','MINT']],[8,'ออกตัวใน 1 วินาที',['MINT','GOLDEN']],[10,'GO',['MINT','GOLDEN']]]){
  const view=introCamera(track,car,introTime,16/9,follow,race.entries),ctx=portraitContext(),crop=drawPortrait(ctx,source,{race,track,settings,shot,view,phase:'intro',introTime});
  assert.equal(crop.wide,true);assert.deepEqual(ctx.images[0],[source,0,450,1080,607.5]);assert.deepEqual(ctx.texts.filter(t=>t.y===1714).map(t=>t.text),names);
  assert.equal(ctx.texts.find(t=>t.y===1280).text,caption);assert.equal(ctx.texts.find(t=>t.y===206).text,'RACE 1  ·  LAP 1 / 1  ·  00:00.000');
  const rank=race.rank();for(const [index,name] of names.entries()){const entry=race.entries.find(e=>e.name===name),badge=ctx.texts.filter(t=>t.y===1667)[index];assert.equal(badge.text,`P${rank.indexOf(entry)+1}  ${entry.symbol} #${entry.number}`);}
 }
 // This pair safely fits a close crop, so the early wide hold is intentional,
 // rather than an incidental consequence of the late-intro body-fit fallback.
 const view=broadcastCamera(track,race.entries,{...shot,mode:'pair'},16/9);assert.equal(portraitCrop(race.entries,ids,view,1920,1080).wide,false);
 assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot,view,phase:'ready'}).wide,true);
 for(const time of [0,OPENING_HOLD_SECONDS-1/120]){race.time=time;assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot,view,phase:'running'}).wide,true);}
 race.time=OPENING_HOLD_SECONDS;assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot,view,phase:'running'}).wide,false,'a later safe close shot is not stuck in the opening layout');
 assert.deepEqual(shot.ids,ids);
});
test('spectator gaps distinguish branched positions from actual finish timestamps',()=>{
 const a={finishTime:null,car:{roadId:'main',progress:50,speed:20}},b={finishTime:null,car:{roadId:'cut',progress:48,speed:20}};
 assert.deepEqual(timeGap(a,b),{branch:true});b.car.roadId='main';assert.equal(timeGap(a,b).exact,false);a.finishTime=81.733333;b.finishTime=81.783333;assert.ok(Math.abs(timeGap(a,b).seconds-.05)<1e-10);assert.equal(timeGap(a,b).exact,true);
});
test('timing readouts round at the millisecond boundary and handle missing finish time',()=>{assert.equal(timeText(59.9999),'01:00.000');assert.equal(timeText(null),'—');assert.equal(timeText(78.46666667),'01:18.467');});
