import test from 'node:test';
import assert from 'node:assert/strict';
import {drawBroadcast,drawPortrait,portraitCrop,timeText} from '../game/broadcast.mjs';
import {Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {INTRO_END} from '../game/launch.mjs';
import {Camera,frameCamera,introCamera,broadcastCamera} from '../game/renderer.mjs';
import {openingShot} from '../game/story-director.mjs';

// A stateful Canvas probe: save/restore and transform composition behave like
// the native context. Text bounds are computed independently of HUD anchors.
// WebKit 316235 treats the cached advance of a complex glyph run as zero in
// drawText, while simple Latin runs still align. Model that specific defect.
function canvasProbe(width,height,{brokenComplexAlignment=false,dirty=true}={}){
 let state={matrix:dirty?[1.7,0,0,1.4,29,47]:[1,0,0,1,0,0],font:'11px serif',textAlign:'right',textBaseline:'top',direction:'rtl',fillStyle:'#bad',strokeStyle:'#bed',lineWidth:7,globalAlpha:.4},stack=[];
 const ctx={canvas:{width,height},texts:[],rects:[],images:[],snapshot:()=>structuredClone(state)};
 for(const key of ['font','textAlign','textBaseline','direction','fillStyle','strokeStyle','lineWidth','lineCap','globalAlpha'])Object.defineProperty(ctx,key,{get:()=>state[key],set:value=>{state[key]=value;},enumerable:true});
 const point=(x,y)=>({x:state.matrix[0]*x+state.matrix[2]*y+state.matrix[4],y:state.matrix[1]*x+state.matrix[3]*y+state.matrix[5]});
 ctx.save=()=>stack.push(structuredClone(state));ctx.restore=()=>{assert.ok(stack.length,'balanced canvas restore');state=stack.pop();};
 ctx.setTransform=(...matrix)=>{state.matrix=matrix;};
 ctx.scale=(x,y)=>{state.matrix[0]*=x;state.matrix[1]*=x;state.matrix[2]*=y;state.matrix[3]*=y;};
 ctx.translate=(x,y)=>{const p=point(x,y);state.matrix[4]=p.x;state.matrix[5]=p.y;};
 ctx.measureText=text=>({width:[...String(text)].length*Number(state.font.match(/([\d.]+)px/)?.[1]??11)*.53});
 ctx.fillText=(text,x,y)=>{
  const width=ctx.measureText(text).width,align=brokenComplexAlignment&&/[^\x00-\x7f]/u.test(text)?'left':state.textAlign,left=x-(align==='center'?width/2:align==='right'?width:0),p=point(left,y),end=point(left+width,y);
  ctx.texts.push({text:String(text),x,y,left:p.x,right:end.x,center:(p.x+end.x)/2,yPixel:p.y,align:state.textAlign,baseline:state.textBaseline,direction:state.direction});
 };
 ctx.fillRect=(x,y,w,h)=>ctx.rects.push({...point(x,y),w:w*state.matrix[0],h:h*state.matrix[3]});
 ctx.roundRect=(x,y,w,h)=>ctx.rects.push({...point(x,y),w:w*state.matrix[0],h:h*state.matrix[3]});
 ctx.drawImage=(...args)=>ctx.images.push(args);ctx.createLinearGradient=()=>({addColorStop(){}});
 for(const method of ['beginPath','fill','moveTo','lineTo','closePath','stroke','arc'])ctx[method]=()=>{};
 return ctx;
}
const track=new Track(),race=new Race(track).reset(8,3,1),settings={hud:true,inputHud:true,intensity:1,raceNumber:1,laps:1},shot={ids:[7,4],mode:'pair',reason:'ชิงไลน์ก่อนเข้าโค้ง'};
const state=(extra={})=>({race,track,settings,shot,phase:'running',...extra});
function centered(ctx,text,x,y,logicalWidth,logicalHeight){
 const found=ctx.texts.find(t=>t.text===text&&Math.abs(t.y-y)<.001);assert.ok(found,`missing ${text} at ${y}`);
 assert.ok(Math.abs(found.center-x*ctx.canvas.width/logicalWidth)<1e-7,`${text} center is ${found.center}`);
 assert.ok(Math.abs(found.yPixel-y*ctx.canvas.height/logicalHeight)<1e-7,`${text} baseline is ${found.yPixel}`);
 assert.equal(found.baseline,'middle');assert.equal(found.direction,'ltr');
}

test('landscape ready, countdown, pause and results keep Thai anchors and restore drawing state',()=>{
 const cases=[
  [{phase:'ready'},[['พร้อมออกตัว',960,455]]],
  [{phase:'intro',introTime:0,view:{introStage:'course-corner',introTitle:'โค้งย่านแสงสี',introCaption:'ชิงไลน์ก่อนขึ้นสะพาน'}},[]],
  [{phase:'intro',introTime:INTRO_END-3},[['3',960,235]]],
  [{phase:'intro',introTime:INTRO_END-2},[['2',960,235]]],
  [{phase:'intro',introTime:INTRO_END-1},[['1',960,235]]],
  [{phase:'intro',introTime:INTRO_END},[['GO',960,235]]],
  [{paused:true},[['หยุดชั่วคราว',960,160]]],
  [{paused:true,replaying:true},[['หยุดชั่วคราว',960,160]]],
  [{phase:'finished'},[['ผลการแข่งขัน',960,262]]]
 ];
 for(const [w,h] of [[1920,1080],[1280,720],[960,540],[740,416]])for(const [extra,messages] of cases){
  const ctx=canvasProbe(w,h),before=ctx.snapshot();drawBroadcast(ctx,state(extra));
  for(const [text,x,y] of messages)centered(ctx,text,x,y,1920,1080);
  if(extra.view?.introStage==='course-corner'){
   for(const [text,y] of [[extra.view.introTitle,904],[extra.view.introCaption,948]]){
    const caption=ctx.texts.find(t=>t.text===text&&t.y===y);assert.ok(caption,'the course card identifies the point shown');
    assert.ok(Math.abs(caption.left-82*w/1920)<1e-7&&caption.right<=766*w/1920,'the complete caption fits the lower-left card');
    assert.ok(Math.abs(caption.yPixel-y*h/1080)<1e-7);assert.equal(caption.baseline,'middle');
   }
   assert.equal(ctx.texts.some(t=>t.text===track.title&&t.y===805),false,'the old central panorama title is absent');
  }
  assert.deepEqual(ctx.snapshot(),before,'broadcast drawing must restore the caller state');
  const clock=ctx.texts.find(t=>t.text===timeText(race.time)&&t.y===88);
  if(['running','finished'].includes(extra.phase??'running'))assert.ok(clock&&Math.abs(clock.right-1866*w/1920)<1e-7,'the race clock keeps its tested right anchor');
  else assert.equal(clock,undefined,'a race clock is not shown before the race');
 }
});

test('Thai ready, pause and result titles withstand the WebKit complex-text alignment regression',()=>{
 for(const [draw,logicalWidth,logicalHeight,expected] of [
  [ctx=>drawBroadcast(ctx,state({phase:'ready'})),1920,1080,[['พร้อมออกตัว',960,455]]],
  [ctx=>drawBroadcast(ctx,state({paused:true})),1920,1080,[['หยุดชั่วคราว',960,160]]],
  [ctx=>drawBroadcast(ctx,state({phase:'finished'})),1920,1080,[['ผลการแข่งขัน',960,262]]],
  [ctx=>drawPortrait(ctx,{width:1920,height:1080},state({phase:'ready'})),1080,1920,[['พร้อมออกตัว',540,1280]]],
  [ctx=>drawPortrait(ctx,{width:1920,height:1080},state({phase:'finished'})),1080,1920,[['ผลการแข่งขัน',540,1182]]]
 ]){
  const ctx=canvasProbe(logicalWidth,logicalHeight,{dirty:false,brokenComplexAlignment:true});draw(ctx);
  for(const [text,x,y] of expected)centered(ctx,text,x,y,logicalWidth,logicalHeight);
 }
});

test('opening names identify at most two visible featured cars and leave the map tour clear',()=>{
 const opening=openingShot(race),car=race.entries.find(e=>e.id===opening.ids[0]).car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...opening},race.entries);
 for(const time of [0,1.5,3,4,5.6,7.4])for(const [w,h] of [[1920,1080],[1280,720],[960,540]]){
  const view=introCamera(track,car,time,16/9,follow,race.entries),ctx=canvasProbe(w,h,{brokenComplexAlignment:true});drawBroadcast(ctx,state({phase:'intro',introTime:time,shot:opening,view}));
  const plates=ctx.rects.filter(r=>Math.abs(r.w-190*w/1920)<1e-7&&Math.abs(r.h-41*h/1080)<1e-7),names=ctx.texts.filter(t=>/#[0-9]+ /.test(t.text));
  assert.ok(plates.length<=2,'the grid is not covered by eight floating labels');assert.equal(names.length,plates.length);
  if(view.introStage==='map'||view.introStage?.startsWith('course-')||time<4.4)assert.equal(plates.length,0,'the landmark vignettes have no racer callouts');
  for(const text of names){
   const e=race.entries.find(e=>text.text===`${e.symbol} #${e.number} ${e.name}`);assert.ok(e,'every callout names a real driver');
   if(view.visibleIds)assert.ok(view.visibleIds.includes(e.id),'only visible drivers get callouts');
   if(view.featuredIds)assert.ok(view.featuredIds.includes(e.id),'the callout follows the current grid feature');
   const plate=plates.find(r=>Math.abs(text.center-r.x-r.w/2)<1e-7&&Math.abs(text.yPixel-r.y-21*h/1080)<1e-7);assert.ok(plate,`${e.name} is centered in its box`);
   assert.ok(text.left>=plate.x&&text.right<=plate.x+plate.w,`${e.name} fits the complete callout`);
  }
 }
});

test('portrait countdown and results scale without leaking Canvas state',()=>{
 const cases=[
  [{phase:'ready'},'พร้อมออกตัว',1280],
  [{phase:'intro',introTime:INTRO_END-3},'3',1280],
  [{phase:'intro',introTime:INTRO_END-2},'2',1280],
  [{phase:'intro',introTime:INTRO_END-1},'1',1280],
  [{phase:'intro',introTime:INTRO_END},'GO',1280],
  [{phase:'finished'},'ผลการแข่งขัน',1182]
 ];
 for(const [w,h] of [[1080,1920],[540,960],[270,480]])for(const [sw,sh] of [[1920,1080],[1280,720],[960,540]])for(const [extra,caption,y] of cases){
  const ctx=canvasProbe(w,h),before=ctx.snapshot();drawPortrait(ctx,{width:sw,height:sh},state(extra));
  centered(ctx,caption,540,y,1080,1920);assert.equal(ctx.texts.some(t=>t.y===1815),false,'the former gap footer stays empty');
  assert.deepEqual(ctx.snapshot(),before,'portrait drawing must restore state for the next frame and consumer');
 }
});

test('audience HUD omits race setup, gaps, offscreen explanations, director notes and AI input telemetry',()=>{
 const forbidden=/\bSEED\b|\bRACE 1\b|AI RACERS|นักแข่ง AI|S\+|AI INPUT|THROTTLE|BRAKE|NITRO$|ระยะห่าง|ห่างประมาณ|ผลต่าง|นอกเฟรม|แยกเส้นทาง|ต่างเส้นทาง|เข้าแล้ว|ตรวจปากอุโมงค์|ชิงไลน์|กล้องประจำ|ผู้ผลิต/;
 for(const phase of ['ready','intro','running','finished'])for(const introTime of [0,5,8,10]){
  const noisy=state({phase,introTime,shot:{...shot,reason:'ตรวจปากอุโมงค์ · ติดตามรถที่เลือก',displayReason:'เส้นชัย · เข้าแล้ว 1 / 8 คัน'},view:{visibleIds:[7],offscreenIds:[4]},settings:{...settings,inputHud:true}});
  for(const portrait of [false,true]){
   const ctx=canvasProbe(portrait?1080:1920,portrait?1920:1080);
   if(portrait)drawPortrait(ctx,{width:1920,height:1080},noisy);else drawBroadcast(ctx,noisy);
   assert.deepEqual(ctx.texts.filter(t=>forbidden.test(t.text)),[],`${phase}/${portrait?'portrait':'landscape'} contains producer details`);
  }
 }
});

test('clean output and prepared restart preserve state without drawing misleading ready prompts',()=>{
 for(const draw of [ctx=>drawBroadcast(ctx,state({settings:{...settings,hud:false}})),ctx=>drawPortrait(ctx,{width:1920,height:1080},state({settings:{...settings,hud:false}}))]){
  const ctx=canvasProbe(1080,1920),before=ctx.snapshot();draw(ctx);assert.equal(ctx.texts.length,0);assert.deepEqual(ctx.snapshot(),before);
 }
 const ctx=canvasProbe(1920,1080);drawBroadcast(ctx,state({phase:'ready',prepared:true}));assert.equal(ctx.texts.some(t=>t.text==='พร้อมออกตัว'),false);
});

test('a tunnel view shows only its visible driver badge while preserving the producer selection',()=>{
 const localRace=new Race(track).reset(2,3,1),localShot={ids:[0,1],mode:'pair',reason:'ไล่กันในอุโมงค์'};
 localRace.entries[1].car.x+=60;
 const view={...broadcastCamera(track,localRace.entries,{ids:[0],mode:'chase'},16/9),ids:[0,1],mode:'pair',visibleIds:[0],offscreenIds:[1],framingReason:'tunnel-separated'},localState=state({race:localRace,shot:localShot,view}),before=JSON.stringify({race:localRace.save(),shot:localShot,view});
 assert.equal(portraitCrop(localRace.entries,[0,1],view,1920,1080).wide,true,'the unavailable second driver would force a misleading wide shot');
 const portrait=canvasProbe(1080,1920),crop=drawPortrait(portrait,{width:1920,height:1080},localState);
 assert.equal(crop.wide,false,'the legal primary view can fill the portrait safely');
 assert.deepEqual(portrait.texts.filter(t=>t.y===1714).map(t=>t.text),['CRIMSON']);
 assert.deepEqual(portrait.texts.filter(t=>t.y===1762).map(t=>t.text),['0 km/h']);
 const landscape=canvasProbe(1920,1080);drawBroadcast(landscape,localState);
 assert.deepEqual(landscape.texts.filter(t=>t.y===972).map(t=>t.text),['CRIMSON']);
 assert.equal(landscape.texts.some(t=>t.text.includes('นอกเฟรม')),false);
 const wide=canvasProbe(1080,1920);drawPortrait(wide,{width:1920,height:1080},{...localState,view:{...view,vp:null}});
 assert.equal(wide.texts.some(t=>t.y===1280),false,'camera limitations are not audience captions');
 assert.equal(JSON.stringify({race:localRace.save(),shot:localShot,view}),before,'framing metadata must not alter the race, producer selection or audio primary');
});

test('mounted and world-fixed portraits keep the master composition as visible subjects change',()=>{
 const localRace=new Race(track).reset(2,3,1),moving=broadcastCamera(track,localRace.entries,{ids:[0],mode:'chase'},16/9);
 assert.equal(portraitCrop(localRace.entries,[0],moving,1920,1080).wide,false,'the visible car would otherwise trigger a moving portrait crop');
 for(const flags of [{mounted:true},{mounted:false,worldFixed:true}])for(const mode of ['trackside','finish'])for(const [sw,sh] of [[1920,1080],[1280,720],[960,540]])for(const ids of [[0],[1],[0,1],[]]){
  const source={width:sw,height:sh},view={...moving,mode,...flags,sceneId:`test:${mode}`,cameraId:'fixed-station',sceneStation:0,ids,sceneVisibleIds:ids,visibleIds:ids,offscreenIds:[]};
  const localShot={ids,mode,scenic:true,displayReason:'เส้นชัย · เข้าแล้ว 1 / 2 คัน'},localState=state({race:localRace,shot:localShot,view}),before=JSON.stringify({race:localRace.save(),shot:localShot,view});
  const ctx=canvasProbe(1080,1920),crop=drawPortrait(ctx,source,localState);
  assert.deepEqual(crop,{wide:true,x:0,y:0,width:sw,height:sh,layout:'wide'});
  assert.deepEqual(ctx.images,[[source,0,450,1080,1080*sh/sw]],'badge changes cannot change the source rectangle or mounted composition');
  assert.deepEqual(ctx.texts.filter(t=>t.y===1714).map(t=>t.text),ids.map(id=>localRace.entries.find(e=>e.id===id).name));
  assert.equal(ctx.texts.some(t=>t.y===1280),false,'scene reasons and counts stay out of the audience frame');
  assert.equal(JSON.stringify({race:localRace.save(),shot:localShot,view}),before);
 }
});

test('portrait final results retain every classified driver and official time without a duplicate live badge',()=>{
 const localRace=new Race(track).reset(8,3,1);localRace.entries.forEach((e,i)=>{e.finishTime=70+i*.8;});
 const ctx=canvasProbe(1080,1920);drawPortrait(ctx,{width:1920,height:1080},state({race:localRace,phase:'finished'}));
 for(const e of localRace.entries){assert.ok(ctx.texts.some(t=>t.text===`${e.symbol} #${e.number} ${e.name}`));assert.ok(ctx.texts.some(t=>t.text===timeText(e.finishTime)));}
 assert.equal(ctx.texts.some(t=>t.y===1714),false);assert.equal(ctx.texts.some(t=>t.text.includes('km/h')),false);
});
