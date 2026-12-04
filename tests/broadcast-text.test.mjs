import test from 'node:test';
import assert from 'node:assert/strict';
import {drawBroadcast,drawPortrait,portraitCrop,timeText} from '../game/broadcast.mjs';
import {Track} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {LAUNCH,TIMING_START,INTRO_END} from '../game/launch.mjs';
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

test('landscape ready, countdown, pause, results and prompts keep their anchors after other drawing state',()=>{
 const cases=[
  [{phase:'ready'},[['พร้อมสร้างการแข่งขัน',960,455],['8 นักแข่ง AI · เริ่มจากแผงผู้ผลิต',960,523]]],
  [{phase:'intro',introTime:0},[[track.title,960,805],[`${(track.length/1000).toFixed(2)} KM  ·  8 AI RACERS  ·  S+`,960,855]]],
  [{phase:'intro',introTime:LAUNCH.preview},[['5',960,235]]],
  [{phase:'intro',introTime:TIMING_START-.2},[['1',960,235]]],
  [{phase:'intro',introTime:TIMING_START+.2},[['READY',960,235]]],
  [{phase:'intro',introTime:INTRO_END},[['GO',960,235]]],
  [{paused:true},[['PAUSED',960,160],[shot.reason,960,1028],['MINT · AI INPUT',965,888],['●  THROTTLE  ',965,927]]],
  [{paused:true,replaying:true},[['REPLAY PAUSED',960,160]]],
  [{phase:'finished'},[['ผลการแข่งขัน',960,262]]]
 ];
 for(const [w,h] of [[1920,1080],[1280,720],[960,540],[740,416]])for(const [extra,messages] of cases){
  const ctx=canvasProbe(w,h),before=ctx.snapshot();drawBroadcast(ctx,state(extra));
  for(const [text,x,y] of messages)centered(ctx,text,x,y,1920,1080);
  assert.deepEqual(ctx.snapshot(),before,'broadcast drawing must restore the caller state');
  const clock=ctx.texts.find(t=>t.text===timeText(race.time)&&t.y===88);assert.ok(Math.abs(clock.right-1866*w/1920)<1e-7,'the existing race clock remains right anchored');
 }
});

test('Thai titles keep their anchors with the WebKit complex-text alignment regression',()=>{
 for(const [draw,logicalWidth,logicalHeight,expected] of [
  [ctx=>drawBroadcast(ctx,state({phase:'ready'})),1920,1080,[['พร้อมสร้างการแข่งขัน',960,455],['8 นักแข่ง AI · เริ่มจากแผงผู้ผลิต',960,523]]],
  [ctx=>drawBroadcast(ctx,state({phase:'finished'})),1920,1080,[['ผลการแข่งขัน',960,262]]],
  [ctx=>drawPortrait(ctx,{width:1920,height:1080},state({phase:'ready'})),1080,1920,[['เตรียมศึก S+ · 8 คัน',540,1280]]]
 ]){
  const ctx=canvasProbe(logicalWidth,logicalHeight,{dirty:false,brokenComplexAlignment:true});draw(ctx);
  for(const [text,x,y] of expected)centered(ctx,text,x,y,logicalWidth,logicalHeight);
 }
});

test('actual eight-car opening centers symbol, number and name together inside every callout',()=>{
 const opening=openingShot(race),car=race.entries.find(e=>e.id===opening.ids[0]).car,follow=frameCamera({...new Camera().update(car,track,0,'chase'),...opening},race.entries),view=introCamera(track,car,4,16/9,follow,race.entries);
 for(const [w,h] of [[1920,1080],[1280,720],[960,540]]){
  const ctx=canvasProbe(w,h,{brokenComplexAlignment:true});drawBroadcast(ctx,state({phase:'intro',introTime:4,shot:opening,view}));
  const plates=ctx.rects.filter(r=>Math.abs(r.w-190*w/1920)<1e-7&&Math.abs(r.h-41*h/1080)<1e-7);assert.equal(plates.length,8);
  for(const e of race.entries){
   const text=ctx.texts.find(t=>t.text===`${e.symbol} #${e.number} ${e.name}`);assert.ok(text,`${e.name} is labelled`);
   const plate=plates.find(r=>Math.abs(text.center-r.x-r.w/2)<1e-7&&Math.abs(text.yPixel-r.y-21*h/1080)<1e-7);assert.ok(plate,`${e.name} is centered in its actual drawn box`);
   assert.ok(text.left>=plate.x&&text.right<=plate.x+plate.w,`${e.name} fits its complete callout`);
  }
 }
});

test('portrait captions and gaps scale with their output and never leak Canvas state across frames',()=>{
 const cases=[
  [{phase:'ready'},'เตรียมศึก S+ · 8 คัน'],
  [{phase:'intro',introTime:LAUNCH.preview},'ออกตัวใน 5 วินาที'],
  [{phase:'intro',introTime:TIMING_START+.2},'เตรียมออกตัว'],
  [{phase:'intro',introTime:INTRO_END},'GO'],
  [{phase:'running'},'สองไลน์ · หนึ่งการตัดสินใจ']
 ];
 for(const [w,h] of [[1080,1920],[540,960],[270,480]])for(const [sw,sh] of [[1920,1080],[1280,720],[960,540]])for(const [extra,caption] of cases){
  const ctx=canvasProbe(w,h),before=ctx.snapshot();drawPortrait(ctx,{width:sw,height:sh},state(extra));
  centered(ctx,caption,540,1280,1080,1920);centered(ctx,'ห่างประมาณ 0.000 วินาที',540,1815,1080,1920);
  assert.deepEqual(ctx.snapshot(),before,'portrait drawing must restore state for the next frame and consumer');
 }
});

test('clean output and prepared restart preserve state without drawing misleading ready prompts',()=>{
 for(const draw of [ctx=>drawBroadcast(ctx,state({settings:{...settings,hud:false}})),ctx=>drawPortrait(ctx,{width:1920,height:1080},state({settings:{...settings,hud:false}}))]){
  const ctx=canvasProbe(1080,1920),before=ctx.snapshot();draw(ctx);assert.equal(ctx.texts.length,0);assert.deepEqual(ctx.snapshot(),before);
 }
 const ctx=canvasProbe(1920,1080);drawBroadcast(ctx,state({phase:'ready',prepared:true}));assert.equal(ctx.texts.some(t=>t.text==='พร้อมสร้างการแข่งขัน'),false);
});

test('a legal single-car tunnel view frames the visible car and labels the other selected driver offscreen',()=>{
 const localRace=new Race(track).reset(2,3,1),localShot={ids:[0,1],mode:'pair',reason:'ไล่กันในอุโมงค์'};
 localRace.entries[1].car.x+=60;
 const view={...broadcastCamera(track,localRace.entries,{ids:[0],mode:'chase'},16/9),ids:[0,1],mode:'pair',visibleIds:[0],offscreenIds:[1],framingReason:'tunnel-separated'},localState=state({race:localRace,shot:localShot,view}),before=JSON.stringify({race:localRace.save(),shot:localShot,view});
 assert.equal(portraitCrop(localRace.entries,[0,1],view,1920,1080).wide,true,'the unavailable second driver would force a misleading wide shot');
 const portrait=canvasProbe(1080,1920),crop=drawPortrait(portrait,{width:1920,height:1080},localState);
 assert.equal(crop.wide,false,'the legal primary view can fill the portrait safely');
 assert.deepEqual(portrait.texts.filter(t=>t.y===1714).map(t=>t.text),['CRIMSON','COBALT'],'requested identities and ranks remain available');
 assert.deepEqual(portrait.texts.filter(t=>t.y===1762).map(t=>t.text),['0 km/h','0 km/h · นอกเฟรม']);
 const landscape=canvasProbe(1920,1080);drawBroadcast(landscape,localState);
 const marker=landscape.texts.filter(t=>t.text==='นอกเฟรม');assert.equal(marker.length,1);assert.equal(marker[0].x,401);assert.equal(marker[0].y,1001,'the status has its own row below the secondary name and speed');
 const wide=canvasProbe(1080,1920);drawPortrait(wide,{width:1920,height:1080},{...localState,view:{...view,vp:null}});
 assert.equal(wide.texts.find(t=>t.y===1280).text,'ตาม CRIMSON · COBALT อยู่นอกเฟรม');
 assert.equal(JSON.stringify({race:localRace.save(),shot:localShot,view}),before,'framing metadata must not alter the race, selection or audio primary');
});

test('mounted scene and finish portraits keep the full master composition as visible HUD subjects change',()=>{
 const localRace=new Race(track).reset(2,3,1),moving=broadcastCamera(track,localRace.entries,{ids:[0],mode:'chase'},16/9);
 assert.equal(portraitCrop(localRace.entries,[0],moving,1920,1080).wide,false,'the visible car would otherwise trigger a moving portrait crop');
 for(const mode of ['trackside','finish'])for(const [sw,sh] of [[1920,1080],[1280,720],[960,540]]){
  const source={width:sw,height:sh},caption=mode==='finish'?'เส้นชัย · เข้าแล้ว 1 / 2 คัน':'Metro Tunnel';
  for(const ids of [[0],[1],[0,1],[]]){
   const view={...moving,mode,mounted:true,sceneId:`test:${mode}`,cameraId:'fixed-station',sceneStation:0,ids,sceneVisibleIds:ids,visibleIds:ids,offscreenIds:[]};
   const localShot={ids,mode,scenic:true,displayReason:caption},localState=state({race:localRace,shot:localShot,view}),before=JSON.stringify({race:localRace.save(),shot:localShot,view});
   const ctx=canvasProbe(1080,1920),crop=drawPortrait(ctx,source,localState);
   assert.deepEqual(crop,{wide:true,x:0,y:0,width:sw,height:sh,layout:'wide'});
   assert.deepEqual(ctx.images,[[source,0,450,1080,1080*sh/sw]],'badge changes cannot change the source rectangle or the fixed composition');
   assert.deepEqual(ctx.texts.filter(t=>t.y===1714).map(t=>t.text),ids.map(id=>localRace.entries.find(e=>e.id===id).name),'only the bound visible identities appear');
   assert.equal(ctx.texts.find(t=>t.y===1280).text,caption,'the caption describes this scene instead of inventing a two-line duel');
   assert.equal(JSON.stringify({race:localRace.save(),shot:localShot,view}),before);
  }
 }
 const ctx=canvasProbe(1080,1920);
 drawPortrait(ctx,{width:1920,height:1080},state({race:localRace,shot:{ids:[0,1],mode:'trackside',locked:true},view:{...moving,mounted:true,visibleIds:[0],offscreenIds:[1]}}));
 assert.equal(ctx.texts.find(t=>t.y===1280).text,'กล้องประจำจุด · COBALT อยู่นอกเฟรม');
 assert.deepEqual(ctx.texts.filter(t=>t.y===1762).map(t=>t.text),['0 km/h','0 km/h · นอกเฟรม']);
});

test('the landscape story caption has a dark measured plate clear of time gaps and offscreen badges',()=>{
 const observed='ตรวจปากอุโมงค์ · ติดตามรถที่เลือก';
 for(const [w,h] of [[1920,1080],[1280,720],[960,540]])for(const offscreen of [false,true])for(const text of [observed,observed+' · '+observed]){
  const ctx=canvasProbe(w,h),before=ctx.snapshot(),view={offscreenIds:offscreen?[shot.ids[1]]:[]};
  drawBroadcast(ctx,state({shot:{...shot,displayReason:text},view}));
  const sx=w/1920,sy=h/1080,caption=ctx.texts.find(t=>t.text===text&&t.y===1028),plate=ctx.rects.find(r=>Math.abs(r.y-1005*sy)<1e-7&&Math.abs(r.h-46*sy)<1e-7);
  assert.ok(caption&&plate);assert.ok(Math.abs(caption.center-960*sx)<1e-7);assert.equal(caption.text,text);assert.ok(plate.w<=800*sx+1e-7);
  assert.ok(caption.left>=plate.x+20*sx-1e-7&&caption.right<=plate.x+plate.w-20*sx+1e-7,'the entire unchanged caption fits on its plate');
  const gap=ctx.texts.find(t=>t.x===54&&t.y===1032);assert.ok(gap.right+20*sx<=plate.x+1e-7,'the time gap stays clear');
  if(offscreen)assert.ok(plate.x>=714*sx-1e-7,'the extended secondary driver badge stays clear');
  assert.deepEqual(ctx.snapshot(),before,'caption fitting cannot change the next HUD draw');
 }
});
