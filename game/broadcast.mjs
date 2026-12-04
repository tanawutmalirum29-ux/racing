import {clamp} from './physics.mjs';
import {portraitFraming,OPENING_HOLD_SECONDS} from './story-director.mjs';
import {carPose} from './renderer.mjs';
import {LAUNCH,TIMING_START,INTRO_END} from './launch.mjs';
export const OUTPUT_WIDTH=1920,OUTPUT_HEIGHT=1080;
export const timeText=t=>{if(!Number.isFinite(t))return '—';const ms=Math.round(t*1000);return `${String(Math.floor(ms/60000)).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;};
const label=(ctx,value,x,y,size=24,color='#f1f6ff',align='left',weight=700)=>{
 ctx.font=`${weight} ${size}px system-ui,sans-serif`;ctx.direction='ltr';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle=color;
 // WebKit 316235 can give center/right drawText a zero advance for Thai and
 // other complex glyph runs. Measure the complete shaped string, then draw
 // from an explicit left anchor; never split Thai marks into separate glyphs.
 const text=String(value),width=align==='left'?0:ctx.measureText(text).width;
 ctx.fillText(text,x-(align==='center'?width/2:align==='right'?width:0),y);
};
const box=(ctx,x,y,w,h,fill='#07121fe8',r=12)=>{ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();};
export function projectCar(car,vp,width,height){if(!vp)return null;const x=car.x,y=car.y+1,z=car.z,w=vp[3]*x+vp[7]*y+vp[11]*z+vp[15];if(w<=0)return null;return {x:((vp[0]*x+vp[4]*y+vp[8]*z+vp[12])/w*.5+.5)*width,y:(.5-(vp[1]*x+vp[5]*y+vp[9]*z+vp[13])/w*.5)*height};}
export function introLabelLayout(entries,vp,{countdownWidth=100}={}){
 const gap=8,bounds={left:24,right:1896,top:170,bottom:940},reserved={x:960-countdownWidth/2-12,y:170,w:countdownWidth+24,h:130};
 const overlaps=(a,b)=>a.x<b.x+b.w+gap&&a.x+a.w+gap>b.x&&a.y<b.y+b.h+gap&&a.y+a.h+gap>b.y;
 const fits=q=>q.x>=bounds.left&&q.x+q.w<=bounds.right&&q.y>=bounds.top&&q.y+q.h<=bounds.bottom;
 const projected=entries.map(e=>({id:e.id,anchor:projectCar(e.car,vp,1920,1080)})).filter(q=>q.anchor&&q.anchor.x>80&&q.anchor.x<1840&&q.anchor.y>220&&q.anchor.y<940).map(q=>({...q,x:q.anchor.x-95,y:q.anchor.y-70,w:190,h:41}));
 const placed=[],pending=[];
 // Keep already legible names still. Only the crowded rows need callouts.
 for(const q of projected){if(fits(q)&&!overlaps(q,reserved)&&!projected.some(other=>other!==q&&overlaps(q,other)))placed.push({...q,moved:false});else pending.push(q);}
 pending.sort((a,b)=>a.anchor.y-b.anchor.y||a.anchor.x-b.anchor.x||a.id-b.id);
 for(const q of pending){
  const obstacles=[reserved,...placed],xs=[q.x,bounds.left,bounds.right-q.w],ys=[q.y,bounds.top,bounds.bottom-q.h];
  for(const o of obstacles){xs.push(o.x-q.w-gap,o.x+o.w+gap);ys.push(o.y-q.h-gap,o.y+o.h+gap);}
  const candidates=[];
  for(const x of new Set(xs))for(const y of new Set(ys)){const c={...q,x,y};if(fits(c)&&!obstacles.some(o=>overlaps(c,o)))candidates.push(c);}
  // Prefer a sideways callout on the same projected row; avoid covering the
  // next row's body just to clear a neighbour's name. The distance tie-break
  // makes the result deterministic while the camera moves.
  candidates.sort((a,b)=>(Math.abs(a.y-q.y)<.01?0:1)-(Math.abs(b.y-q.y)<.01?0:1)||(Math.abs(a.x-q.x)+2*Math.abs(a.y-q.y))-(Math.abs(b.x-q.x)+2*Math.abs(b.y-q.y))||a.y-b.y||a.x-b.x);
  const chosen=candidates[0];if(chosen)placed.push({...chosen,moved:Math.abs(chosen.x-q.x)>.5||Math.abs(chosen.y-q.y)>.5});
 }
 return placed.sort((a,b)=>a.id-b.id);
}
function projectedBodyBounds(car,vp,width,height){
 if(!vp)return null;
 const road=car.track?.road(car.roadId),surface=road?.at(car.roadS)??{yaw:car.yaw,grade:0},pose=carPose({...car,pitch:car.pitch??0,roll:car.roll??0},surface);
 if(car.airborne)pose.pitch-=Math.atan2(car.vy??0,Math.max(5,car.speed??0))*.75;
 const jump=car.track?.jump;
 if(!car.airborne&&jump&&road===car.track&&car.s>=jump.start&&car.s<=jump.end){const near=road.nearest(car.x,car.z,car.index);pose.pitch-=Math.atan2(car.track.rampProfile(car.s,near.offset)-car.track.rampProfile(car.s-.1,near.offset),.1);}
 const sy=Math.sin(car.yaw),cy=Math.cos(car.yaw),sp=Math.sin(pose.pitch),cp=Math.cos(pose.pitch),sr=Math.sin(pose.roll),cr=Math.cos(pose.roll),bounds={left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};
 // Conservative GT body/wing envelope, including suspension travel. Apply the
 // rendered roll, pitch and heading; center positions alone can fit while both
 // wings and rear quarters are cut off by the portrait crop.
 for(const x of [-1.3,1.3])for(const z of [-2.6,2.6])for(const y of [-.18,1.75]){
  const rx=x*cr-y*sr,ry=x*sr+y*cr,py=ry*cp-z*sp,pz=ry*sp+z*cp;
  const wx=car.x+rx*cy+pz*sy,wy=car.y+.035+py,wz=car.z-rx*sy+pz*cy,w=vp[3]*wx+vp[7]*wy+vp[11]*wz+vp[15];
  if(w<=0)return null;
  const px=((vp[0]*wx+vp[4]*wy+vp[8]*wz+vp[12])/w*.5+.5)*width,screenY=(.5-(vp[1]*wx+vp[5]*wy+vp[9]*wz+vp[13])/w*.5)*height;
  if(!Number.isFinite(px)||!Number.isFinite(screenY))return null;
  bounds.left=Math.min(bounds.left,px);bounds.right=Math.max(bounds.right,px);bounds.top=Math.min(bounds.top,screenY);bounds.bottom=Math.max(bounds.bottom,screenY);
 }
 return bounds;
}
export function portraitCrop(entries,ids,view,width,height,{opening=false}={}){
 const framing=portraitFraming(entries,ids),selected=ids.map(id=>entries.find(e=>e.id===id)).filter(Boolean),bodies=selected.map(e=>projectedBodyBounds(e.car,view?.vp,width,height)),valid=bodies.length>0&&bodies.length===ids.length&&bodies.every(Boolean);
 const cropWidth=Math.min(width,height*1080/1370),margin=cropWidth*.06;
 const min=valid?Math.min(...bodies.map(b=>b.left)):width/2,max=valid?Math.max(...bodies.map(b=>b.right)):width/2,x=clamp((min+max)/2-cropWidth/2,0,Math.max(0,width-cropWidth));
 const fit=valid&&min>=x+margin&&max<=x+cropWidth-margin&&bodies.every(b=>b.top>=0&&b.bottom<=height);
 // A mounted camera observes the road, even while different racers pass its
 // lens. Keep that whole composition stable when the HUD changes subjects.
 const wide=opening||view?.mode==='intro'||view?.mounted||framing.layout==='wide'||!fit;
 return {wide,x:wide?0:x,y:0,width:wide?width:cropWidth,height,layout:wide?'wide':framing.layout};
}
export function timeGap(a,b){
 if(!a||!b)return null;
 if(a.finishTime!==null&&b.finishTime!==null)return {seconds:Math.abs(a.finishTime-b.finishTime),exact:true};
 // An on-road estimate is explicitly labelled; branches never masquerade as a timed split.
 if(a.car.roadId!==b.car.roadId)return {branch:true};
 return {seconds:Math.abs(a.car.progress-b.car.progress)/Math.max(8,(a.car.speed+b.car.speed)/2),exact:false};
}
export function drawMap(ctx,track,race,focusIds,x,y,w,h){
 const bounds=track.roads.flatMap(r=>r.nodes).reduce((a,p)=>({l:Math.min(a.l,p.x),r:Math.max(a.r,p.x),t:Math.min(a.t,p.z),b:Math.max(a.b,p.z)}),{l:Infinity,r:-Infinity,t:Infinity,b:-Infinity});
 const scale=Math.min(w/(bounds.r-bounds.l),h/(bounds.b-bounds.t));ctx.save();ctx.translate(x+(w-(bounds.r-bounds.l)*scale)/2,y+(h+(bounds.b-bounds.t)*scale)/2);ctx.scale(scale,-scale);ctx.translate(-bounds.l,-bounds.t);ctx.lineCap='round';
 for(const road of track.roads){ctx.beginPath();road.nodes.forEach((p,i)=>{if(i%4&&i!==road.nodes.length-1)return;i?ctx.lineTo(p.x,p.z):ctx.moveTo(p.x,p.z);});if(road.closed)ctx.closePath();ctx.lineWidth=(road===track?2.5:2)/scale;ctx.strokeStyle=road===track?'#a0b5ca80':'#ffc36d';ctx.stroke();}
 for(const e of race.entries){const focused=focusIds.includes(e.id);ctx.fillStyle=e.color;ctx.beginPath();ctx.arc(e.car.x,e.car.z,(focused?5:3)/scale,0,Math.PI*2);ctx.fill();if(focused){ctx.lineWidth=1.8/scale;ctx.strokeStyle='#fff';ctx.stroke();}}
 ctx.restore();
}
function driverBadge(ctx,e,rank,x,y,w=310,offscreen=false){
 const height=offscreen?92:74;
 box(ctx,x,y,w,height);ctx.fillStyle=e.color;ctx.fillRect(x,y,5,height);label(ctx,`P${rank}  ${e.symbol??'◆'} ${String(e.number??e.id+1).padStart(2,'0')}`,x+17,y+20,19,e.color);label(ctx,e.name,x+17,y+48,26);label(ctx,`${Math.round(e.car.speed*3.6)}`,x+w-17,y+29,30,e.color,'right',900);label(ctx,'km/h',x+w-17,y+55,14,'#afbed2','right');
 if(offscreen)label(ctx,'นอกเฟรม',x+17,y+77,14,'#afbed2');
}
export function drawBroadcast(ctx,state){
 const {race,track,settings,shot,phase,introTime=0,paused=false,prepared=false,replaying=false,view}=state;
 if(!settings.hud)return;
 const w=ctx.canvas.width,h=ctx.canvas.height;ctx.save();ctx.setTransform(w/1920,0,0,h/1080,0,0);ctx.globalAlpha=1;
 const ids=shot?.ids??[0],rank=race.rank(),selected=ids.map(id=>race.entries.find(e=>e.id===id)).filter(Boolean),focus=selected[0]??race.player;
 const gradient=ctx.createLinearGradient(0,0,0,190);gradient.addColorStop(0,'#050c18eb');gradient.addColorStop(1,'#050c1800');ctx.fillStyle=gradient;ctx.fillRect(0,0,1920,190);
 label(ctx,'NITRO FURY',54,47,27,'#72e7ff','left',900);label(ctx,track.title??'NEON RUSH',54,88,35);
 label(ctx,`${replaying?'REPLAY  ·  ':''}RACE ${settings.raceNumber}  /  SEED ${race.seed}`,54,125,17,'#adbed1');
 const lap=Math.min(settings.laps,focus.car.lap+1);label(ctx,`LAP ${lap} / ${settings.laps}`,1866,47,24,'#dfeeff','right');label(ctx,timeText(race.time),1866,88,32,'#fff','right');
 if(phase==='intro'){
  if(introTime<LAUNCH.preview){box(ctx,540,760,840,134,'#071321d9');label(ctx,track.title??'NEON RUSH',960,805,45,'#fff','center',900);label(ctx,`${(track.length/1000).toFixed(2)} KM  ·  ${race.entries.length} AI RACERS  ·  ${settings.intensity===1?'S+':'AI'}`,960,855,24,'#84e5ff','center');}
  else {
   const countdown=introTime<TIMING_START?Math.ceil(TIMING_START-introTime):introTime<INTRO_END?'READY':'GO';
   label(ctx,countdown,960,235,110,'#fff','center',900);
   const plates=introLabelLayout(race.entries,view?.vp,{countdownWidth:ctx.measureText(String(countdown)).width});
   ctx.save();ctx.lineWidth=1.5;ctx.globalAlpha=.75;
   for(const q of plates)if(q.moved){const e=race.entries.find(e=>e.id===q.id);ctx.strokeStyle=e.color;ctx.beginPath();ctx.moveTo(clamp(q.anchor.x,q.x+4,q.x+q.w-4),clamp(q.anchor.y,q.y+4,q.y+q.h-4));ctx.lineTo(q.anchor.x,q.anchor.y);ctx.stroke();}
   ctx.restore();
   for(const q of plates){const e=race.entries.find(e=>e.id===q.id);box(ctx,q.x,q.y,q.w,q.h,'#071321d9');label(ctx,`${e.symbol??'◆'} #${e.number??e.id+1} ${e.name}`,q.x+q.w/2,q.y+21,19,e.color,'center');}
  }
 } else if(phase==='ready'&&!prepared){box(ctx,550,395,820,180,'#071321cc');label(ctx,'พร้อมสร้างการแข่งขัน',960,455,46,'#fff','center',850);label(ctx,`${race.entries.length} นักแข่ง AI · เริ่มจากแผงผู้ผลิต`,960,523,25,'#a9d8ed','center');}
 else {
  selected.slice(0,2).forEach((e,i)=>driverBadge(ctx,e,rank.indexOf(e)+1,54+i*330,924,310,view?.offscreenIds?.includes(e.id)));
  let footerRight=54;
  if(selected.length>1){const gap=timeGap(...selected),txt=gap?.branch?'ต่างเส้นทาง · รอดูผลหลังรวม':gap?`${gap.exact?'ผลต่าง':'ระยะห่างประมาณ'} ${gap.seconds.toFixed(3)} วินาที`:'';label(ctx,txt,54,1032,22,'#e4effa');footerRight+=ctx.measureText(txt).width;}
  else {const txt=track.sectorAt?.(focus.car.s)?.name??track.road(focus.car.roadId)?.name??'';label(ctx,txt,54,1032,22,'#adcee1');footerRight+=ctx.measureText(txt).width;}
  box(ctx,1600,760,270,272,'#06111fbb');drawMap(ctx,track,race,ids,1624,785,222,222);
  // Compact standings identifies all cars by color, symbol and immutable race number.
  rank.forEach((e,i)=>{box(ctx,54,180+i*47,252,40,'#07121fbb',6);label(ctx,i+1,74,201+i*47,19);label(ctx,`${e.symbol??'◆'} ${String(e.number??e.id+1).padStart(2,'0')} ${e.name}`,110,201+i*47,19,e.color);});
  if(shot?.reason){
   const text=shot.displayReason??shot.reason;ctx.font='700 24px system-ui,sans-serif';
   const measured=ctx.measureText(text).width,extendedBadge=selected.slice(0,2).reduce((right,e,i)=>view?.offscreenIds?.includes(e.id)?Math.max(right,54+i*330+310):right,0);
   const maxWidth=Math.min(800,2*(960-Math.max(560,footerRight+20,extendedBadge+20))),textWidth=Math.min(measured,maxWidth-40),width=textWidth+40;
   ctx.save();box(ctx,960-width/2,1005,width,46,'#07121ff0',10);
   // Keep the complete caption and its existing center/baseline. Only a long
   // caption needs horizontal fitting inside the remaining safe HUD space.
   if(measured>textWidth){ctx.translate(960,0);ctx.scale(textWidth/measured,1);ctx.translate(-960,0);}
   label(ctx,text,960,1028,24,'#e7f5ff','center');ctx.restore();
  }
 }
 if(settings.inputHud&&phase==='running'){box(ctx,795,865,340,110,'#07121fe5');const c=focus.driver.command;label(ctx,focus.name+' · AI INPUT',965,888,17,focus.color,'center');label(ctx,`${c.steer<-.001?'◀':c.steer>.001?'▶':'●'}  ${c.brake>.02?'BRAKE':c.drift?'DRIFT':'THROTTLE'}  ${focus.car.nitroRemaining>0?'NITRO':''}`,965,927,26,'#fff','center');}
 if(paused&&phase==='running'&&!prepared)label(ctx,replaying?'REPLAY PAUSED':'PAUSED',960,160,22,'#ced8e7','center');
 if(phase==='finished'){
  const top=210,row=70;box(ctx,505,top,910,130+rank.length*row,'#06101ff0',18);label(ctx,'ผลการแข่งขัน',960,top+52,44,'#fff','center',850);
  rank.forEach((e,i)=>{const y=top+125+i*row;label(ctx,i+1,550,y,28,i===0?'#ffda7a':'#fff');label(ctx,`${e.symbol??'◆'} #${e.number??e.id+1} ${e.name}`,625,y,29,e.color);label(ctx,e.finishTime===null?'DNF':timeText(e.finishTime),1370,y,29,'#fff','right');});
 }
 ctx.restore();
}
export function drawPortrait(ctx,source,state){
 ctx.save();ctx.setTransform(ctx.canvas.width/1080,0,0,ctx.canvas.height/1920,0,0);ctx.globalAlpha=1;
 try {
 const {race,track,settings,shot,view}=state,ids=shot?.ids??[0],rank=race.rank(),selected=ids.map(id=>race.entries.find(e=>e.id===id)).filter(Boolean),framedIds=view?.visibleIds??ids,offscreenIds=new Set(view?.offscreenIds??[]),offscreen=selected.filter(e=>offscreenIds.has(e.id));
 const opening=state.phase==='ready'||state.phase==='intro'||(shot?.opening&&race.time<OPENING_HOLD_SECONDS),crop=portraitCrop(race.entries,framedIds,view,source.width,source.height,{opening});
 let badgeEntries=selected;
 if(opening&&selected.length===2){const a=projectCar(selected[0].car,view?.vp,source.width,source.height),b=projectCar(selected[1].car,view?.vp,source.width,source.height);if(a&&b&&Math.abs(a.x-b.x)>source.width*.02&&a.x>b.x)badgeEntries=[selected[1],selected[0]];}
 ctx.fillStyle='#07101d';ctx.fillRect(0,0,1080,1920);
 if(crop.wide){ctx.drawImage(source,0,450,1080,1080*source.height/source.width);if(settings.hud){
  const frameCaption=offscreen.length?`${view?.mounted?'กล้องประจำจุด':`ตาม ${selected.find(e=>framedIds.includes(e.id))?.name??'รถหลัก'}`} · ${offscreen.map(e=>e.name).join(' / ')} อยู่นอกเฟรม`:view?.mounted?shot?.displayReason??shot?.reason??'กล้องประจำสนาม':'สองไลน์ · หนึ่งการตัดสินใจ';
  const intro=state.phase==='intro',time=state.introTime??0,caption=state.phase==='ready'||intro&&time<LAUNCH.preview?`เตรียมศึก ${settings.intensity===1?'S+':'AI'} · ${race.entries.length} คัน`:intro?time<TIMING_START?`ออกตัวใน ${Math.ceil(TIMING_START-time)} วินาที`:time<INTRO_END?'เตรียมออกตัว':'GO':opening?shot?.displayReason??shot?.reason??'ออกตัว · สู้กันตั้งแต่กริด':frameCaption;
  label(ctx,caption,540,1280,40,'#9bb9d4','center');drawMap(ctx,track,race,ids,330,1340,420,270);
 }}
 else ctx.drawImage(source,crop.x,0,crop.width,crop.height,0,240,1080,1370);
 if(!settings.hud)return crop;
 const grad=ctx.createLinearGradient(0,0,0,300);grad.addColorStop(0,'#07101d');grad.addColorStop(.75,'#07101df5');grad.addColorStop(1,'#07101d00');ctx.fillStyle=grad;ctx.fillRect(0,0,1080,300);
 label(ctx,'NITRO FURY',64,89,47,'#75e5ff','left',900);label(ctx,track.title??'NEON RUSH',64,151,37);label(ctx,`RACE ${settings.raceNumber}  ·  LAP ${Math.min(settings.laps,(selected[0]??race.player).car.lap+1)} / ${settings.laps}  ·  ${timeText(race.time)}`,64,206,26,'#bccbdf');
 box(ctx,50,1624,980,225,'#07101ff2',20);
 badgeEntries.slice(0,2).forEach((e,i)=>{const x=80+i*495;label(ctx,`P${rank.indexOf(e)+1}  ${e.symbol??'◆'} #${e.number??e.id+1}`,x,1667,28,e.color);label(ctx,e.name,x,1714,40,'#fff');label(ctx,`${Math.round(e.car.speed*3.6)} km/h${offscreenIds.has(e.id)?' · นอกเฟรม':''}`,x,1762,28,e.color);});
 const gap=selected.length>1?timeGap(...selected):null;label(ctx,gap?.branch?'แยกเส้นทาง · ใครออกมาเร็วกว่า?':gap?`ห่าง${gap.exact?'':'ประมาณ'} ${gap.seconds.toFixed(3)} วินาที`:shot?.displayReason??shot?.reason??'การตัดสินใจในทุกโค้ง',540,1815,28,'#dceafb','center');
 return crop;
 } finally {ctx.restore();}
}
