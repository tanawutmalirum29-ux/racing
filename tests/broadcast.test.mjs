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

test('the historical CI105 center fit cannot crop away MINT and GOLDEN body or wings',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),ids=[7,4];
 // The actual 7.4s view from 4bf76b33 (0.5.1), retained independently of the
 // new opening choreography so this body-vs-center regression remains real.
 const view={mode:'chase',vp:new Float32Array([.05745362490415573,.6898988485336304,.9435566067695618,.9434307813644409,0,1.9867435693740845,-.3284255266189575,-.3283817172050476,-1.1817591190338135,.033540841192007065,.04587292671203613,.04586680978536606,-292.815185546875,105.60651397705078,156.4145965576172,156.59371948242188])};
 const crop=portraitCrop(race.entries,ids,view,1920,1080),cropWidth=1080*1080/1370,centers=ids.map(id=>projectCar(race.entries[id].car,view.vp,1920,1080).x),points=ids.flatMap(id=>bodyPixels(race.entries[id].car,view));
 assert.ok(Math.max(...centers)-Math.min(...centers)<cropWidth*.74,'the former center-only rule incorrectly allowed this crop');
 assert.ok(Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x))>cropWidth,'the complete GT bodies cannot fit the close window');
 assert.equal(crop.wide,true);assertBodiesFit(race.entries,ids,view,crop);
});

test('portrait opening stays full-width throughout map, grid and focus moves',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),before=JSON.stringify(race.save());
 for(const ids of [openingShot(race).ids,[0],[5]]){
  const shot=openingShot(race,ids),car=race.entries[ids[0]].car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...shot},race.entries);
  for(let frame=0;frame<=600;frame++){
   const view=introCamera(track,car,frame/60,16/9,follow,race.entries),crop=portraitCrop(race.entries,ids,view,1920,1080);
   assert.deepEqual(crop,{wide:true,x:0,y:0,width:1920,height:1080,layout:'wide'});assertBodiesFit(race.entries,view.featuredIds??[],view,crop);
  }
 }
 assert.equal(JSON.stringify(race.save()),before,'portrait composition cannot change the race or selected driver');
});

test('portrait ready and GO hold the opening layout, captions and spatial badges without changing shot IDs or clock',()=>{
 const track=new Track(),race=new Race(track).reset(8,3,1),shot=openingShot(race),ids=[...shot.ids],settings={hud:true,intensity:1,raceNumber:1,laps:1},source={width:1920,height:1080},car=race.entries[ids[0]].car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...shot},race.entries);
 for(const [introTime,caption] of [[0,undefined],[8,'2'],[10,'GO']]){
  const view=introCamera(track,car,introTime,16/9,follow,race.entries),ctx=portraitContext(),crop=drawPortrait(ctx,source,{race,track,settings,shot,view,phase:'intro',introTime});
  assert.equal(crop.wide,true);assert.deepEqual(ctx.images[0],[source,0,450,1080,607.5]);
  const names=ctx.texts.filter(t=>t.y===1714).map(t=>t.text);assert.ok(names.length<=2);
  if(introTime===0)assert.deepEqual(names,[],'map tour has no driver badges');
  else for(const name of names)assert.ok(view.visibleIds.includes(race.entries.find(e=>e.name===name).id));
  assert.equal(ctx.texts.find(t=>t.y===1280)?.text,caption);assert.equal(ctx.texts.some(t=>t.y===206),false,'the clock starts with the race');
  const rank=race.rank();for(const [index,name] of names.entries()){const entry=race.entries.find(e=>e.name===name),badge=ctx.texts.filter(t=>t.y===1667)[index];assert.equal(badge.text,`P${rank.indexOf(entry)+1}  ${entry.symbol} #${entry.number}`);}
 }
 const view=broadcastCamera(track,race.entries,shot,16/9);
 assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot,view,phase:'ready'}).wide,true);
 for(const time of [0,OPENING_HOLD_SECONDS-1/120,OPENING_HOLD_SECONDS+2]){race.time=time;assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot,view,phase:'running'}).wide,true,'the fixed launch camera keeps its source rectangle as cars move');}
 const manualShot={ids,mode:'pair'},manualView=broadcastCamera(track,race.entries,manualShot,16/9);
 assert.equal(portraitCrop(race.entries,ids,manualView,1920,1080).wide,false,'an explicitly selected close pair can still use the existing portrait crop');
 assert.equal(drawPortrait(portraitContext(),source,{race,track,settings,shot:manualShot,view:manualView,phase:'running'}).wide,false);
 assert.deepEqual(shot.ids,ids);
});
test('timing calculations distinguish branched positions from actual finish timestamps',()=>{
 const a={finishTime:null,car:{roadId:'main',progress:50,speed:20}},b={finishTime:null,car:{roadId:'cut',progress:48,speed:20}};
 assert.deepEqual(timeGap(a,b),{branch:true});b.car.roadId='main';assert.equal(timeGap(a,b).exact,false);a.finishTime=81.733333;b.finishTime=81.783333;assert.ok(Math.abs(timeGap(a,b).seconds-.05)<1e-10);assert.equal(timeGap(a,b).exact,true);
});
test('timing readouts round at the millisecond boundary and handle missing finish time',()=>{assert.equal(timeText(59.9999),'01:00.000');assert.equal(timeText(null),'—');assert.equal(timeText(78.46666667),'01:18.467');});
