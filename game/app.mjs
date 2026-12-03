import {Track,Vehicle,Driver,DT,clamp,sectorAt,airPulseReady} from './physics.mjs';
import {readVehicle, saveVehicle, readDriver, saveDriver} from './snapshot.mjs';
import {Renderer} from './renderer.mjs';
import {RaceAudio} from './audio.mjs';
import {BOOST_RULES,miniReady,nitroReady} from './boost.mjs';
import {driveHudLayout,hitDriveHud,canvasPoint} from './hud-layout.mjs';
import {ManualInput,MANUAL_KEYS} from './manual-input.mjs';
import {InputFeedback} from './input-feedback.mjs';
import {Race} from './race.mjs';
import {MAX_HP} from './damage.mjs';
import {LAUNCH,INTRO_END,TIMING_START,launchRating} from './launch.mjs';
const $=id=>document.getElementById(id);
const canvas=$('game'),surface=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
const track=new Track(),car=new Vehicle(track),driver=new Driver(track),manual=new ManualInput(),inputFeedback=new InputFeedback();
let lastHudInput=inputFeedback.getState();
function clearInput(){manual.clear();inputFeedback.clear();lastHudInput=inputFeedback.getState();}
const DEFAULT_MUSIC_VOLUME=.65;
const settings={autoDrive:true,quality:'medium',camera:'chase',hud:true,inputHud:true,effects:true,technique:'auto',intensity:.86,drift:true,boost:true,timeScale:1,laps:1,racers:6,volume:.8,musicVolume:DEFAULT_MUSIC_VOLUME};
const nextSeed=()=>Math.floor(Math.random()*4294967296)>>>0;
let race=new Race(track,car,driver).reset(settings.racers,nextSeed(),settings.intensity),cameraFocus=0;
const audio=new RaceAudio($('live-audio'),$('unlock-audio'),settings);
audio.reset(car);
// The capture surface is permanently landscape. Quality affects only internal rendering.
const OUTPUT_WIDTH=1920,OUTPUT_HEIGHT=1080,qualities={low:60,medium:80,high:120};
let renderer=null,phase='ready',paused=true,prepared=false,introTime=0,accumulator=0,last=0,frames=0,fps=0,fpsT=0,lastHud=0,finishedTime=0,error='',raf=0,registered=false;
const options=(items)=>items.map(([label,value])=>({label,value}));
const timeStr=t=>{const min=Math.floor(t/60),sec=Math.floor(t%60),ms=Math.floor(t%1*1000);return String(min).padStart(2,'0')+':'+String(sec).padStart(2,'0')+'.'+String(ms).padStart(3,'0');};
function resize(){if(canvas.width!==OUTPUT_WIDTH)canvas.width=OUTPUT_WIDTH;if(canvas.height!==OUTPUT_HEIGHT)canvas.height=OUTPUT_HEIGHT;if(renderer){const q=qualities[settings.quality];renderer.resize(16*q,9*q);}}
const countdownDigit=time=>time>=LAUNCH.preview&&time<TIMING_START?Math.ceil(TIMING_START-time):time>=INTRO_END?0:null;
const timingActive=()=>phase==='intro'&&!paused&&introTime>=TIMING_START&&introTime<INTRO_END;
function pressLaunch(){if(!timingActive()||settings.autoDrive)return false;const elapsed=last?clamp((performance.now()-last)/1000,0,.25):0;const ok=race.pressLaunch(0,introTime-TIMING_START+elapsed);if(ok)audio.cue('select',.08);return ok;}
function ready(){
 clearInput();race.reset(settings.racers,nextSeed(),settings.intensity);cameraFocus=0;renderer?.reset();audio.reset(car);
 phase='ready';paused=true;prepared=false;introTime=0;accumulator=0;finishedTime=0;syncUI();
}
function launch(){
 audio.unlock();
 if(phase==='finished')ready();
 clearInput();
 if(!settings.autoDrive)canvas.focus({preventScroll:true});
 if(phase==='ready'||prepared){
  prepared=false;phase='intro';introTime=0;accumulator=0;renderer?.camera.reset();
 }else if(paused)audio.cue('resume');
 paused=false;syncUI();
}
function prepareRestart(){ready();prepared=true;render(0);}
function setPause(value){
 clearInput();
 if(!value&&phase==='ready'){launch();return;}
 const next=phase==='finished'||!!value;
 if(next!==paused){audio.unlock();audio.cue(next?'pause':'resume');}
 paused=next;accumulator=0;syncUI();
}
function changeSetting(key,value){
 if(settings[key]===value)return;
 settings[key]=value;
 if(key==='volume'||key==='musicVolume')audio.setLevels(settings);
 else audio.cue('select',.05);
}
function setQuality(v){if(!Object.hasOwn(qualities,v))return;changeSetting('quality',v);resize();syncUI();}
function setCamera(v){if(!['chase','hood','side','orbit'].includes(v))return;changeSetting('camera',v);renderer?.camera.reset();syncUI();}
function setTechnique(v){if(!['auto','ww','cww','wcw'].includes(v))return;changeSetting('technique',v);syncUI();}
function setAutoDrive(v){v=!!v;if(settings.autoDrive===v)return;clearInput();driver.reset();changeSetting('autoDrive',v);if(!v){settings.hud=true;settings.inputHud=true;canvas.focus({preventScroll:true});}syncUI();}
function setValue(k,v){
 if(k==='hud'||k==='inputHud'||k==='boost'||k==='drift')clearInput();
 if(typeof settings[k]==='boolean')v=!!v;
 else if(k==='intensity')v=clamp(Number(v)||0,.35,1);
 else if(k==='timeScale')v=clamp(Number(v)||1,.25,2);
 else if(k==='laps')v=clamp(Math.round(Number(v)||1),1,5);
 else if(k==='racers'){if(phase==='running'||phase==='intro')return;v=clamp(Math.round(Number(v)||1),1,8);if(v!==settings.racers){changeSetting(k,v);ready();}return;}
 else if(k==='volume'||k==='musicVolume')v=clamp(Number(v)||0,0,1);
 changeSetting(k,v);syncUI();
}
function control(id,group,label,kind,read,apply,extra={}){return {id,group,label,kind,...(read?{read}:{}),...(apply?{apply}:{}),...extra};}
const controls=[
 control('start','การแข่งขัน','เริ่ม / แข่งต่อ','action',null,()=>launch(),{disabled:()=>!!error||(!paused&&phase!=='finished')}),
 control('pause','การแข่งขัน','หยุดเวลา','boolean',()=>paused,setPause,{disabled:()=>phase==='finished'||!!error}),
 control('restart','การแข่งขัน','เริ่มใหม่','action',null,()=>{audio.unlock();ready();audio.cue('restart',.06);}),
 control('laps','การแข่งขัน','จำนวนรอบ','number',()=>settings.laps,v=>setValue('laps',v),{min:1,max:5,step:1,disabled:()=>phase==='running'||phase==='intro'}),
 control('racers','การแข่งขัน','จำนวนรถรวม','number',()=>settings.racers,v=>setValue('racers',v),{min:1,max:8,step:1,disabled:()=>phase==='running'||phase==='intro'}),
 control('speed','การแข่งขัน','ความเร็วเวลา','number',()=>settings.timeScale,v=>setValue('timeScale',v),{min:.25,max:2,step:.25}),
 control('autoDrive','รถและบอท','ขับอัตโนมัติ','boolean',()=>settings.autoDrive,setAutoDrive),
 control('intensity','รถและบอท','ความดุดัน','number',()=>Math.round(settings.intensity*100),v=>setValue('intensity',v/100),{min:35,max:100,step:5,disabled:()=>!settings.autoDrive}),
 control('drift','รถและบอท','อนุญาตดริฟต์','boolean',()=>settings.drift,v=>setValue('drift',v)),
 control('nitro','รถและบอท','อนุญาตบูสต์','boolean',()=>settings.boost,v=>setValue('boost',v)),
 control('technique','รถและบอท','เทคนิคบูสต์','select',()=>settings.technique,setTechnique,{options:options([['เลือกตามสนาม','auto'],['เน้น WW','ww'],['เน้น CWW','cww'],['เน้น WCW','wcw']]),disabled:()=>!settings.autoDrive}),
 control('camera','กล้องและภาพ','มุมกล้อง','select',()=>settings.camera,setCamera,{options:options([['ไล่ตาม','chase'],['ฝากระโปรง','hood'],['ด้านข้าง','side'],['โคจร','orbit']])}),
 control('quality','กล้องและภาพ','รายละเอียดภาพ','select',()=>settings.quality,setQuality,{options:options([['ประหยัด','low'],['สมดุล','medium'],['สูง','high']]),lockDuringRecording:true}),
 control('hud','กล้องและภาพ','แสดง HUD','boolean',()=>settings.hud,v=>setValue('hud',v)),
 control('inputHud','กล้องและภาพ','แสดงปุ่มการขับ','boolean',()=>settings.inputHud,v=>setValue('inputHud',v)),
 control('effects','กล้องและภาพ','เอฟเฟกต์','boolean',()=>settings.effects,v=>setValue('effects',v)),
 control('volume','เสียง','ระดับเสียงรวม (%)','number',()=>Math.round(settings.volume*100),v=>setValue('volume',v/100),{min:0,max:100,step:5}),
 control('musicVolume','เสียง','เพลงประกอบ (%)','number',()=>Math.round(settings.musicVolume*100),v=>setValue('musicVolume',v/100),{min:0,max:100,step:5}),
 control('state','สถานะ','สถานะ','status',()=>error?'WebGL error':phase==='running'?(paused?'พัก':'กำลังแข่ง'):phase==='finished'?'จบแล้ว':phase==='intro'?'นับถอยหลัง':'พร้อม'),
 control('telemetry','สถานะ','ข้อมูลรถ','status',()=>Math.round(car.speed*3.6)+' km/h · G'+car.gear+' · '+Math.round(Math.abs(car.slip)*180/Math.PI)+'°'),
 control('boostStatus','สถานะ','ไนตรัส / Mini Boost','status',()=>car.nitroStock+'/2 · '+Math.round(car.boost*100)+'% · W ×'+car.miniCharges),
 control('comboStatus','สถานะ','เทคนิคล่าสุด','status',()=>car.combo||'—'),
 control('frameRate','สถานะ','FPS','status',()=>Math.round(fps)+' fps')
];
function syncUI(){for(const c of controls){const el=$(c.id);if(!el)continue;if(c.kind==='select'||c.kind==='number')el.value=c.read();if(c.kind==='boolean'){el.setAttribute('aria-pressed',String(c.read()));el.textContent=c.read()?'เปิด':'ปิด';}if(c.disabled!==undefined)el.disabled=typeof c.disabled==='function'?!!c.disabled():!!c.disabled;}const start=$('start');if(start)start.textContent=phase==='finished'?'แข่งใหม่':phase==='ready'?'เริ่มทดสอบ':paused?'แข่งต่อ':'กำลังแข่ง';$('mode-status').textContent=error?'ไม่รองรับ WebGL 2':phase==='running'?(paused?'พักการแข่งขัน':'กำลังขับ'):phase==='intro'?'กำลังเตรียมออกตัว':phase==='finished'?'จบการแข่งขัน':'พร้อมออกตัว';}
for(const c of controls){
 const el=$(c.id);
 if(!el||!c.apply)continue;
 if(c.kind==='action')el.addEventListener('click',()=>c.apply());
 else if(c.kind==='boolean')el.addEventListener('click',()=>{
  audio.unlock();c.apply(!c.read());
 });
 else el.addEventListener('change',()=>{
  audio.unlock();c.apply(c.kind==='number'?Number(el.value):el.value);
 });
}
// Capture canvas is also the interactive control surface. Logical hit boxes follow its CSS scale.
function acceptsManual(){return !settings.autoDrive&&!paused&&phase==='running'&&!error;}
canvas.addEventListener('pointerdown',e=>{
 audio.unlock();
 if(timingActive()&&!settings.autoDrive){const p=canvasPoint(e.clientX,e.clientY,canvas.getBoundingClientRect());if(p&&Math.hypot(p.x-480,p.y-355)<=112){e.preventDefault();pressLaunch();}return;}
 if(!settings.hud||!settings.inputHud)return;
 const p=canvasPoint(e.clientX,e.clientY,canvas.getBoundingClientRect()),id=p&&hitDriveHud(p.x,p.y);
 if(!id)return;
 if(!acceptsManual())return;
 e.preventDefault();canvas.focus({preventScroll:true});if(manual.down('p:'+e.pointerId,id))inputFeedback.mark(id);
 try{canvas.setPointerCapture(e.pointerId);}catch{}
},{passive:false});
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>manual.up('p:'+e.pointerId,event!=='pointerup'));
window.addEventListener('pointerup',e=>manual.up('p:'+e.pointerId));
window.addEventListener('pointercancel',e=>manual.up('p:'+e.pointerId,true));
canvas.addEventListener('contextmenu',e=>e.preventDefault());
window.addEventListener('blur',()=>{if(!settings.autoDrive)clearInput();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearInput();});
document.addEventListener('keydown',e=>{
 const edit=e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target?.isContentEditable;
 if(edit||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Enter'&&timingActive()&&!settings.autoDrive){e.preventDefault();if(!e.repeat)pressLaunch();return;}
 if(e.code==='Space'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();if(!e.repeat)setPause(!paused);return;}
 if(e.code==='KeyV'||settings.autoDrive&&e.code==='KeyC'){e.preventDefault();if(!e.repeat){const cams=['chase','hood','side','orbit'];setCamera(cams[(cams.indexOf(settings.camera)+1)%4]);}return;}
 if(acceptsManual()&&MANUAL_KEYS[e.code]){e.preventDefault();if(!e.repeat&&manual.down('k:'+e.code,MANUAL_KEYS[e.code]))inputFeedback.mark(MANUAL_KEYS[e.code]);}
});
document.addEventListener('keyup',e=>manual.up('k:'+e.code));
function snapshot(){
 return {version:5, vehicle:saveVehicle(car), driver:saveDriver(driver), race:race.save(), phase, paused, introTime, finishedTime, settings:{...settings}};
}
function restore(data){
 if(!data || ![1,2,3,4,5].includes(data.version) || !data.settings || !data.vehicle || !data.driver?.command ||
    !['ready','intro','running','finished'].includes(data.phase)) throw Error('Invalid snapshot');
 const st={autoDrive:true,musicVolume:DEFAULT_MUSIC_VOLUME,racers:1,...(data.version===1?{inputHud:true,technique:'auto'}:{}),...data.settings};
 if(!['auto','ww','cww','wcw'].includes(st.technique) || !Object.hasOwn(qualities,st.quality) ||
    !['chase','hood','side','orbit'].includes(st.camera)) throw Error('Invalid display settings');
 for(const k of ['autoDrive','hud','inputHud','effects','drift','boost']) if(typeof st[k]!=='boolean') throw Error('Invalid '+k);
 for(const [k,min,max] of [['intensity',.35,1],['timeScale',.25,2],['laps',1,5],['volume',0,1],['musicVolume',0,1]]){
  if(!Number.isFinite(st[k])||st[k]<min||st[k]>max) throw Error('Invalid '+k);
 }
 if(!Number.isInteger(st.racers)||st.racers<1||st.racers>8)throw Error('Invalid racer count');
 if(!Number.isFinite(data.introTime)||data.introTime<0||data.introTime>INTRO_END+.001||
    !Number.isFinite(data.finishedTime)||data.finishedTime<0) throw Error('Invalid timer');
 const vehicle=readVehicle(data.vehicle,data.version,track);
 const restoredDriver=readDriver(data.driver,data.version,track,st.boost);
 let restored;
 if(data.version>=4){restored=Race.restore(track,data.race,vehicle,restoredDriver,st.boost,data.version);if(restored.entries.length!==st.racers)throw Error('Racer count mismatch');}
 else{st.racers=1;restored=new Race(track);Object.assign(restored.car,vehicle);Object.assign(restored.driver,restoredDriver);restored.time=vehicle.time;if(data.phase==='finished'){restored.player.status='finished';restored.player.finishTime=data.finishedTime;restored.done=true;}}
 clearInput();renderer?.reset();accumulator=0;cameraFocus=0;
 Object.assign(car,restored.car);Object.assign(driver,restored.driver);restored.car=car;restored.driver=driver;restored.player.car=car;restored.player.driver=driver;race=restored;
 for(const k of Object.keys(settings)) settings[k]=st[k];
 phase=data.phase;paused=true;prepared=false;introTime=data.introTime;finishedTime=data.finishedTime;
 if(phase==='running'){
  inputFeedback.observe(driver.command);
  if(car.miniPulse>0)inputFeedback.mark('mini');
  if(car.nitroPulse>0)inputFeedback.mark('nitro');
 }
 audio.reset(car,phase==='intro'?countdownDigit(introTime):null);audio.setLevels(settings);
 resize();syncUI();render(0);
}
function register(){if(registered||!window.SimVerse?.register)return;const reg={canvas,scene:{setHostedUI(enabled){clearInput();document.body.classList.toggle('studio-hosted',!!enabled);},controls},recording:{prepareRestart,launch},snapshot:{schema:'racing.phase01.v3',save:snapshot,restore}};if(audio.ctx&&audio.capture){reg.audioContext=audio.ctx;reg.audioStream=audio.capture.stream;}window.SimVerse.register(reg);registered=true;}
const accent='#62e5ff',white='#f4f7fc';
function text(t,x,y,size,color=white,align='left',weight=700){ctx.font=weight+' '+size+'px system-ui, "DejaVu Sans", sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(String(t),x,y);}
function line(x,y,w,h,col){ctx.fillStyle=col;ctx.fillRect(x,y,w,h);}
function rounded(x,y,w,h,r,col){ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();}
function panel(x,y,w,h){rounded(x,y,w,h,12,'rgba(6,13,26,.64)');}
// Cache static map geometry once. The car dot stays in physical world coordinates on every branch.
const mapBounds=track.roads.flatMap(road=>road.nodes).reduce((box,p)=>({
 left:Math.min(box.left,p.x),right:Math.max(box.right,p.x),top:Math.min(box.top,p.z),bottom:Math.max(box.bottom,p.z)
}),{left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity});
const mapPaths=track.roads.map(road=>{
 const path=new Path2D();path.moveTo(road.nodes[0].x,road.nodes[0].z);
 for(let i=3;i<road.count;i+=3)path.lineTo(road.nodes[i].x,road.nodes[i].z);
 const end=road.nodes.at(-1);path.lineTo(end.x,end.z);
 if(road.closed)path.closePath();
 return {road,path};
});
function minimap(x,y,w,h){
 const b=mapBounds,scale=Math.min(w/(b.right-b.left),h/(b.bottom-b.top));
 ctx.save();
 ctx.translate(x+(w-(b.right-b.left)*scale)/2,y+(h+(b.bottom-b.top)*scale)/2);
 ctx.scale(scale,-scale);ctx.translate(-b.left,-b.top);
 ctx.lineCap='round';ctx.lineJoin='round';
 for(const {road,path} of mapPaths){
  ctx.lineWidth=(road===track?2.1:1.45)/scale;
  ctx.strokeStyle=road===track?'rgba(235,245,255,.68)':road.id===car.roadId?'#fff3c9':'#ffb957';
  ctx.stroke(path);
 }
 for(const e of race.entries){if(e.id===0||e.status==='finished'||e.status==='dnf')continue;ctx.fillStyle=e.color;ctx.beginPath();ctx.arc(e.car.x,e.car.z,2.3/scale,0,Math.PI*2);ctx.fill();}
 ctx.fillStyle=accent;ctx.beginPath();ctx.arc(car.x,car.z,3.5/scale,0,Math.PI*2);ctx.fill();ctx.restore();
}
function drawSpeedLines(w,h){
 // Periphery only; world-space camera motion supplies the principal speed cue.
 if(!settings.effects||phase!=='running'||paused)return;
 const motion=renderer?.motionStats;if(!motion?.active)return;
 const boost=motion.boost,strength=clamp(motion.strength,0,1.2),fast=clamp((car.speed-20)/45,0,1);
 if(strength<.04)return;
 const cx=w*(.5-clamp(car.slip,-.6,.6)*.065),cy=h*.44;
 ctx.save();ctx.lineCap='round';
 for(let i=0;i<42;i++){
  const a=i*2.399963+(i%5)*.061,dx=Math.cos(a),dy=Math.sin(a);
  if(Math.abs(dx)<.53)continue;
  const f=((i*.173+car.progress*(.009+(i%3)*.002))%1+1)%1;
  const x=cx+dx*w*(.24+f*.37),y=cy+dy*h*(.23+f*.44);
  if(x>w*.18&&x<w*.82||x<0||x>w||y<0||y>h)continue;
  const len=(.018+f*.125)*strength*(.7+boost*.42),fade=Math.sin(Math.PI*f)*(.24+boost*.14);
  const tint=i%7===0?'255,199,146':i%5===0?'113,165,255':'197,237,255';
  const x1=x+dx*w*len,y1=y+dy*h*len;
  const g=ctx.createLinearGradient(x,y,x1,y1);g.addColorStop(0,'rgba('+tint+',0)');g.addColorStop(.75,'rgba('+tint+','+(fade*strength*fast)+')');g.addColorStop(1,'rgba('+tint+',0)');
  ctx.strokeStyle=g;ctx.lineWidth=i%6===0?1.65:.80;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x1,y1);ctx.stroke();
 }
 ctx.restore();
}
// Original Nitro Fury cockpit graphics: matte alloy, cut corners, energy rails and compact labels.
const HUD_COLOR={steer:'#86e8ff',drift:'#c6a3ff',mini:'#c6f65d',nitro:'#55d6ff'};
function cutPath(x,y,w,h,k=10){ctx.beginPath();ctx.moveTo(x+k,y);ctx.lineTo(x+w,y);ctx.lineTo(x+w,y+h-k);ctx.lineTo(x+w-k,y+h);ctx.lineTo(x,y+h);ctx.lineTo(x,y+k);ctx.closePath();}
function plate(b,color,ready,pressed,active=false){
 const {x,y,w,h}=b;
 ctx.save();cutPath(x,y,w,h,10);
 ctx.fillStyle=pressed?'rgba(29,45,65,.96)':ready?'rgba(13,24,39,.76)':'rgba(9,17,28,.56)';ctx.fill();
 if(pressed||active){ctx.save();ctx.clip();ctx.globalAlpha=pressed?.57:.12;ctx.fillStyle=color;ctx.fillRect(x,y,w,h);ctx.restore();}
 ctx.strokeStyle=pressed?'#e9faff':ready?'rgba(197,219,235,.48)':'rgba(142,163,182,.23)';ctx.lineWidth=pressed?2.3:1.1;ctx.stroke();
 ctx.fillStyle=pressed||active?color:ready?'rgba(157,194,220,.44)':'rgba(155,172,188,.20)';ctx.fillRect(x+13,y+6,w-19,pressed?6:2);
 ctx.fillStyle=pressed?color:'rgba(155,172,188,.23)';ctx.fillRect(x+5,y+h-20,pressed?4:2,15);
 ctx.restore();
}
function hudCell(x,y,w,h,fill,color){cutPath(x,y,w,h,4);ctx.fillStyle=fill?color:'rgba(157,181,202,.14)';ctx.fill();ctx.strokeStyle=fill?color:'rgba(154,181,202,.31)';ctx.lineWidth=1;ctx.stroke();}
function paddle(b,dir,pressed){
 const color=HUD_COLOR.steer,cx=b.x+b.w/2,cy=b.y+b.h/2;
 plate(b,color,true,pressed);
 // A narrow directional indicator inset into a physical paddle, not a wedge-shaped button.
 ctx.save();ctx.translate(cx,cy-5);ctx.scale(dir,1);ctx.lineCap='square';ctx.lineJoin='miter';ctx.strokeStyle=pressed?'#edfdff':color;ctx.lineWidth=4.5;
 ctx.beginPath();ctx.moveTo(-13,-13);ctx.lineTo(1,0);ctx.lineTo(-13,13);ctx.stroke();
 ctx.beginPath();ctx.moveTo(-1,-13);ctx.lineTo(13,0);ctx.lineTo(-1,13);ctx.stroke();ctx.restore();
 text(dir<0?'LEFT':'RIGHT',cx,b.y+b.h-18,10,pressed?'#fff':'#b9cbdc','center',850);
}
function actionLabel(b,label,color,ready,pressed,active=false){plate(b,color,ready,pressed,active);text(label,b.x+b.w/2,b.y+18,12,ready||pressed||active?'#f1f7ff':'#91a0b2','center',850);}
function drawDriveHUD(w,h){
 const c=car,running=phase==='running',l=driveHudLayout(w,h);
 const pressed=running?inputFeedback.getState():Object.fromEntries(Object.keys(inputFeedback.getState()).map(k=>[k,false]));lastHudInput=pressed;
 paddle(l.left,-1,pressed.left);paddle(l.right,1,pressed.right);
 const wp=pressed.mini,cp=pressed.nitro,dp=pressed.drift;
 const readyW=settings.boost&&(c.airborne?airPulseReady(c):miniReady(c)),readyC=settings.boost&&nitroReady(c);
 const activeW=settings.boost&&(c.miniRemaining>0||c.airRemaining>0),activeC=settings.boost&&c.nitroRemaining>0;
 actionLabel(l.mini,'PULSE',HUD_COLOR.mini,readyW,wp,activeW);
 // Two short thrust bars convey available mini presses; W remains a small combo mnemonic.
 for(let i=0;i<2;i++)hudCell(l.mini.x+15+i*26,l.mini.y+33,22,14,i<c.miniCharges&&settings.boost,HUD_COLOR.mini);
 text('W',l.mini.x+l.mini.w/2,l.mini.y+61,10,readyW||wp?HUD_COLOR.mini:'#8391a3','center',850);
 actionLabel(l.nitro,'NITRO',HUD_COLOR.nitro,readyC,cp,activeC);
 for(let i=0;i<2;i++){const bx=l.nitro.x+17+i*49,by=l.nitro.y+30;hudCell(bx,by,43,22,i<c.nitroStock&&settings.boost,HUD_COLOR.nitro);ctx.fillStyle='rgba(9,27,42,.55)';ctx.fillRect(bx+10,by+4,2,14);ctx.fillRect(bx+17,by+4,2,14);}
 text('C',l.nitro.x+l.nitro.w/2,l.nitro.y+64,10,readyC||cp?HUD_COLOR.nitro:'#8391a3','center',850);
 const d=l.drift;plate(d,HUD_COLOR.drift,settings.drift,dp);
 ctx.save();ctx.translate(d.x+d.w/2,d.y+35);ctx.strokeStyle=dp?'#f5eaff':HUD_COLOR.drift;ctx.lineWidth=4;ctx.lineCap='round';for(const o of [-11,11]){ctx.beginPath();ctx.moveTo(o-17,12);ctx.bezierCurveTo(o+14,6,o-16,-8,o+14,-14);ctx.stroke();}ctx.restore();
 text('DRIFT',d.x+d.w/2,d.y+69,16,dp?'#fff':'#ddd0f1','center',900);
 drawRaceMeter(l,c);

}
function drawRaceMeter(l,c){
 const {x,y}=l.speed,q=l.charge,full=c.nitroStock>=BOOST_RULES.maxStock,f=full?1:clamp(c.boost,0,1);
 ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.shadowColor='#030a14';ctx.shadowBlur=5;
 text(Math.round(c.speed*3.6),x-19,y,27,white,'center',900);text('KM/H',x+43,y+4,10,'#c5d9ea','center',800);ctx.restore();
 const n=20,gap=3,sw=(q.w-gap*(n-1))/n;for(let i=0;i<n;i++){const xx=q.x+i*(sw+gap);ctx.fillStyle='rgba(123,150,172,.30)';ctx.fillRect(xx,q.y,sw,q.h);const fill=clamp(f*n-i,0,1);if(fill>0){ctx.fillStyle=full?HUD_COLOR.mini:HUD_COLOR.nitro;ctx.fillRect(xx,q.y,sw*fill,q.h);}}
}
function drawIntro(w,h){
 if(introTime<LAUNCH.preview){const grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,'rgba(5,10,20,.66)');grad.addColorStop(.38,'rgba(5,10,20,0)');grad.addColorStop(.75,'rgba(5,10,20,0)');grad.addColorStop(1,'rgba(5,10,20,.74)');ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  text('NEON RUSH',w/2,54,36,white,'center',900);text('NIGHT CIRCUIT  ·  2.54 KM',w/2,88,12,accent,'center',750);
  text(race.entries.length+' RACER'+(race.entries.length===1?'':'S')+'  /  '+settings.laps+' LAP'+(settings.laps===1?'':'S'),w/2,h-49,15,white,'center',750);return;}
 if(introTime<TIMING_START){
  text('STARTING GRID',w/2,26,12,accent,'center',800);text(countdownDigit(introTime),w/2,75,58,white,'center',900);
  const v=renderer?.lastView?.vp;if(v){for(const e of race.entries){const c=e.car,x=c.x,y=c.y+2.05,z=c.z,t=v[3]*x+v[7]*y+v[11]*z+v[15];if(t<=0)continue;const sx=(v[0]*x+v[4]*y+v[8]*z+v[12])/t,sy=(v[1]*x+v[5]*y+v[9]*z+v[13])/t;if(Math.abs(sx)>.92||Math.abs(sy)>.80)continue;const px=(sx*.5+.5)*w,py=(.5-sy*.5)*h;ctx.fillStyle='rgba(9,17,30,.76)';ctx.fillRect(px-44,py-11,88,21);text(e.id===0?'YOU':e.name,px,py,11,e.id===0?white:e.color,'center',850);}}
  return;
 }
 const t=clamp(introTime-TIMING_START,0,LAUNCH.window),cx=w/2,cy=355,target=42,radius=Math.max(8,target+(LAUNCH.target-t)*74),pressed=race.player.launchAt!==null;
 const rating=pressed?launchRating(race.player.launchAt):null,color=rating?(rating.label==='PERFECT'?'#73efb6':rating.power>0?'#ffe093':'#ff988b'):'#81e3ff';
 ctx.save();ctx.shadowColor=color;ctx.shadowBlur=pressed?19:8;ctx.lineWidth=3.5;ctx.strokeStyle=color;ctx.beginPath();ctx.arc(cx,cy,pressed?target:radius,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.fillStyle='rgba(10,20,37,.82)';ctx.beginPath();ctx.arc(cx,cy,target-2,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#e8f4ff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(cx,cy,target,0,Math.PI*2);ctx.stroke();ctx.restore();
 text(pressed?rating.label:'START',cx,cy,pressed?11:13,pressed?color:white,'center',900);
 text(pressed?(rating.power?'+'+Math.round(rating.power*100)+'% LAUNCH':'NORMAL LAUNCH'):(settings.autoDrive?'LAUNCH TIMING':'TAP / ENTER'),cx,cy+104,14,color,'center',800);
}
function drawHealth(w){
 const hp=clamp(race.player.hp,0,MAX_HP),f=hp/MAX_HP,x=w/2-77,y=91;
 const color=f>.5?'#71dfa5':f>.25?'#ffc369':'#ff646b';
 ctx.fillStyle='rgba(6,13,23,.76)';ctx.fillRect(x-5,y-12,154+10,25);
 text('HP',x,y-4,10,'#e6edf6','left',800);
 text(Math.ceil(hp)+' / '+MAX_HP,x+154,y-4,10,color,'right',800);
 ctx.fillStyle='rgba(184,203,224,.23)';ctx.fillRect(x,y+4,154,5);
 ctx.fillStyle=color;ctx.fillRect(x,y+4,154*f,5);
}
function drawHud(){const W=canvas.width,H=canvas.height,u=H/540,w=W/u,h=540;ctx.save();ctx.scale(u,u);drawSpeedLines(w,h);
 if(phase==='intro'){drawIntro(w,h);if(paused)text('PAUSED',w/2,h-25,12,white,'center',800);ctx.restore();return;}
 if(settings.hud){
 const margin=30,top=28;
 const grad=ctx.createLinearGradient(0,0,0,106);grad.addColorStop(0,'rgba(3,7,17,.70)');grad.addColorStop(1,'rgba(3,7,17,0)');ctx.fillStyle=grad;ctx.fillRect(0,0,w,106);
 text('NITRO / FURY',margin,top,11,accent,'left',800);text('NEON RUSH',margin,top+19,23,white,'left',850);
 if(race.entries.length>1){const pos=race.rank().findIndex(e=>e.id===0)+1;text('POSITION',w/2,top,10,'#b4c2d1','center',800);text(pos+' / '+race.entries.length,w/2,top+20,24,white,'center',900);}
 text('LAP',w-margin,top,11,'#b4c2d1','right',700);text(Math.min(settings.laps,car.lap+1)+' / '+settings.laps,w-margin,top+23,24,white,'right',800);
 const progress=phase==='finished'?1:clamp(car.progress/(track.length*settings.laps),0,1);line(margin,top+43,w-margin*2,2,'rgba(255,255,255,.22)');line(margin,top+43,(w-margin*2)*progress,2,accent);
 if(phase==='running'){drawHealth(w);minimap(w-144,top+62,108,78);text(timeStr(car.time),margin,top+63,15,'#d4e3ed','left',600);const location=car.roadId==='main'?sectorAt(car.s,track.length).name:track.road(car.roadId).name;
  text(location,margin,top+81,10,accent,'left',750);
  const reward=car.airRemaining>0?'AIR BOOST':car.airborne?(settings.boost&&airPulseReady(car)?'PULSE AT APEX':'AIRBORNE'):car.landingRemaining>0?'LANDING BOOST':car.padRemaining>0?'SPEED PAD':'';
  if(reward)text(reward,margin,top+97,10,'#ffcf88','left',750);
  if(race.player.status==='wrecked')text('CRASHED',w/2,h*.24,31,'#ffb77a','center',900);
  else if(race.player.status==='ghost')text('RESPAWN',w/2,h*.20,15,accent,'center',800);
  else if(race.player.status==='finished')text('WATCHING '+(race.entries[cameraFocus]?.name??''),w/2,h*.19,14,white,'center',800);
  else if(race.player.scrape>1.3)text('WALL SCRAPE',w/2,h*.24,13,'#ffc578','center',800);
  else if(race.player.hp<=25)text('CRITICAL DAMAGE',w/2,h*.24,13,'#ff646b','center',850);
  if(race.time<1.5){const rating=launchRating(race.player.launchAt);text(rating.label+' START',w/2,h*.20,22,rating.power?'#8ff0bc':white,'center',900);}}
 // Keep the world visible through translucent controls, with no opaque side panel.
 if(race.player.status!=='finished'&&race.player.status!=='wrecked'){if(settings.inputHud)drawDriveHUD(w,h);else drawRaceMeter(driveHudLayout(w,h),car);}

 }
 if(phase==='ready'&&!prepared){const y=h*.24;text('NEON RUSH',w/2,y,35,white,'center',900);text(race.entries.length>1?race.entries.length+'-CAR RACE':settings.autoDrive?'AUTONOMOUS RUN':'MANUAL RUN',w/2,y+31,12,accent,'center',750);}
 if(paused&&phase==='running'){const y=h*.16;panel(w/2-74,y,148,35);text('PAUSED',w/2,y+17,13,white,'center',800);}
 if(phase==='finished'){const rank=race.rank(),pw=510,ph=80+rank.length*33,xx=(w-pw)/2,yy=(h-ph)/2;panel(xx,yy,pw,ph);line(xx+18,yy+10,pw-36,2,accent);text('RACE RESULTS',w/2,yy+31,26,white,'center',900);text('DRIVER',xx+74,yy+62,10,'#b7c5d3','left',750);text('TIME',xx+385,yy+62,10,'#b7c5d3','right',750);text('CRASHES',xx+482,yy+62,10,'#b7c5d3','right',750);
  rank.forEach((e,i)=>{const y=yy+80+i*33;if(e.id===0)rounded(xx+12,y-10,pw-24,28,5,'rgba(73,194,231,.14)');text(i+1,xx+34,y+3,15,i===0?'#ffdc83':white,'center',850);text(e.name+(e.id===0?'  · YOU':''),xx+74,y+3,14,e.color,'left',850);text(e.finishTime===null?'DNF':timeStr(e.finishTime),xx+385,y+3,14,white,'right',700);text(e.deaths,xx+481,y+3,14,white,'right',700);});
 }
 ctx.restore();}
function render(dt){if(!renderer||error){ctx.fillStyle='#101827';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.save();ctx.scale(canvas.height/540,canvas.height/540);text('NITRO FURY',480,80,25,white,'center');text('WebGL 2 unavailable',480,116,17,'#ffbfad','center');ctx.restore();return;}
 const focus=phase==='running'&&race.player.status==='finished'?(race.rank().find(e=>['active','ghost'].includes(e.status))??race.player):race.player;
 if(cameraFocus!==focus.id){cameraFocus=focus.id;renderer.camera.reset();renderer.history=null;}
 const mode=phase==='intro'?'chase':phase==='ready'&&!prepared?'orbit':settings.camera;
 renderer.render(focus.car,dt,mode,settings.effects,!paused&&phase==='running',race.entries,phase==='intro'?introTime:null);ctx.drawImage(surface,0,0,canvas.width,canvas.height);drawHud();}
function tick(now){raf=requestAnimationFrame(tick);const elapsed=last?clamp((now-last)/1000,0,.25):1/60,dt=Math.min(elapsed,.05);last=now;frames++;fpsT+=dt;if(fpsT>=.75){fps=frames/fpsT;fpsT=0;frames=0;}
 if(!paused&&!error&&phase==='intro'){
  introTime=Math.min(INTRO_END,introTime+elapsed);
  const digit=countdownDigit(introTime);if(digit!==null)audio.countdown(digit);
  if(introTime>=TIMING_START){for(const e of race.entries)if((e.id!==0||settings.autoDrive)&&e.launchAt===null&&introTime-TIMING_START>=e.plannedLaunch)race.pressLaunch(e.id,e.plannedLaunch);}
  if(introTime>=INTRO_END){race.start(settings.autoDrive);phase='running';accumulator=0;syncUI();}
 }else if(!paused&&!error&&phase==='running'){
  accumulator+=dt*settings.timeScale;
  let steps=0;
  while(accumulator>=DT&&steps<16){
   const cmd=settings.autoDrive?null:manual.command(car,{drift:settings.drift,boost:settings.boost});
   const events=race.step(DT,settings,cmd);
   inputFeedback.observe(driver.command);
   for(const e of events){
    if(e.type==='wreck'){if(e.id===0)clearInput();audio.cue('crash',e.id===0?.20:.09);if(audio.ctx?.state==='running')audio.burst('lowpass',440,.42,e.id===0?.65:.23);}
    else if(e.type==='respawn'&&e.id===0){renderer.camera.reset();renderer.history=null;audio.cue('respawn',.12);}
    else if(e.type==='finish'&&e.id===0)audio.cue('finish',.16);
    else if(e.type==='contact'&&(e.a===0||e.b===0)&&e.impact>2&&audio.ctx?.state==='running')audio.burst('bandpass',700,.10,.24);
   }
   if(race.player.status==='active'||race.player.status==='ghost')audio.step(car,settings.laps,driver.command,!settings.autoDrive);
   renderer.raceEffects(race.entries,events,DT,settings.effects);
   renderer.effects(car,DT,settings.effects&&['active','ghost'].includes(race.player.status));
   accumulator-=DT;steps++;
   if(race.done){finishedTime=race.player.finishTime??race.time;phase='finished';paused=true;clearInput();accumulator=0;syncUI();break;}
  }
 }
 audio.update(car,!paused&&(phase==='intro'||phase==='running'&&['active','ghost'].includes(race.player.status)));
 render(dt);if(!paused&&phase==='running')inputFeedback.presented(dt);
 if(now-lastHud>180){lastHud=now;$('speed-value').textContent=Math.round(car.speed*3.6)+' km/h';$('fps-value').textContent=Math.round(fps)+' fps';$('lap-value').textContent=timeStr(car.time);}
}
resize();try{renderer=new Renderer(surface,track);resize();render(1/60);}catch(e){error=String(e.message||e);console.error(e);$('error-message').textContent='เปิดเกม 3D ไม่สำเร็จ: '+error;$('error-message').hidden=false;render(0);}
surface.addEventListener('webglcontextlost',e=>{e.preventDefault();clearInput();paused=true;error='WebGL context lost';$('error-message').textContent='GPU หยุดทำงาน กรุณาโหลดเกมใหม่';$('error-message').hidden=false;syncUI();});
try{register();}catch(e){console.error('SimVerse registration',e);}
syncUI();raf=requestAnimationFrame(tick);
// Small, read-only diagnostic surface for browser smoke tests and developers.
window.RacingDiagnostics=Object.freeze({getState:()=>({phase,paused,error,introTime,race:{playerHp:race.player.hp,time:race.time,count:race.entries.length,done:race.done,rendered:renderer?.racerDrawCount??0,position:race.rank().findIndex(e=>e.id===0)+1,entries:race.rank().map(e=>({id:e.id,name:e.name,color:e.color,status:e.status,deaths:e.deaths,contacts:e.contacts,finishTime:e.finishTime,grid:e.grid,launchAt:e.launchAt,launchPower:e.launchPower,roadId:e.car.roadId,speed:e.car.speed,progress:e.car.progress}))},car:{speed:car.speed,lap:car.lap,time:car.time,progress:car.progress,slip:car.slip,s:car.s,height:car.y,roadId:car.roadId,roadS:car.roadS,nextGate:car.nextGate,airborne:car.airborne,padHits:car.padHits,cleanLandings:car.cleanLandings,sector:sectorAt(car.s,track.length).id,boost:{charge:car.boost,stock:car.nitroStock,nitroRemaining:car.nitroRemaining,miniRemaining:car.miniRemaining,miniCharges:car.miniCharges,miniWindow:car.miniWindow,miniReady:miniReady(car),nitroReady:nitroReady(car),power:car.boostPower,stage:car.driftStage,sequence:car.comboSequence,combo:car.combo,miniPulse:car.miniPulse,nitroPulse:car.nitroPulse,miniCount:car.miniCount,nitroCount:car.nitroCount,comboWW:car.comboWW,comboCWW:car.comboCWW,comboWCW:car.comboWCW}},input:{...driver.command},hudInput:{...lastHudInput},pendingVisualInput:inputFeedback.getState(),autoDrive:settings.autoDrive,manualInput:manual.getState(),inputHud:settings.inputHud,hudLayout:settings.hud&&settings.inputHud?driveHudLayout(960,540):null,technique:settings.technique,canvas:{width:canvas.width,height:canvas.height},gpu:!!renderer&&!error,registered,fps,world:renderer?{...renderer.worldStats}:null,motion:renderer?{...renderer.motionStats}:null})});
