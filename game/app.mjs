import {Track,Vehicle,Driver,DT,clamp,sectorAt} from './physics.mjs';
import {Renderer} from './renderer.mjs';
import {RaceAudio} from './audio.mjs';
import {BOOST_RULES,BOOST_STATE_KEYS,boostInitial,miniReady,nitroReady,validateBoostSnapshot} from './boost.mjs';
import {driveHudLayout} from './hud-layout.mjs';
const $=id=>document.getElementById(id);
const canvas=$('game'),surface=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
const track=new Track(),car=new Vehicle(track),driver=new Driver(track);
const audio=new RaceAudio($('live-audio'),$('unlock-audio'));
const settings={quality:'medium',camera:'chase',hud:true,inputHud:true,effects:true,technique:'auto',intensity:.86,drift:true,boost:true,timeScale:1,laps:1,volume:.8};
// The capture surface is permanently landscape. Quality affects only internal rendering.
const OUTPUT_WIDTH=1920,OUTPUT_HEIGHT=1080,qualities={low:60,medium:80,high:120};
let renderer=null,phase='ready',paused=true,prepared=false,introTime=0,accumulator=0,last=0,frames=0,fps=0,fpsT=0,lastHud=0,finishedTime=0,error='',raf=0,registered=false;
const options=(items)=>items.map(([label,value])=>({label,value}));
const timeStr=t=>{const min=Math.floor(t/60),sec=Math.floor(t%60),ms=Math.floor(t%1*1000);return String(min).padStart(2,'0')+':'+String(sec).padStart(2,'0')+'.'+String(ms).padStart(3,'0');};
function resize(){if(canvas.width!==OUTPUT_WIDTH)canvas.width=OUTPUT_WIDTH;if(canvas.height!==OUTPUT_HEIGHT)canvas.height=OUTPUT_HEIGHT;if(renderer){const q=qualities[settings.quality];renderer.resize(16*q,9*q);}}
function ready(reset=true){if(reset){car.reset();driver.reset();renderer?.reset();audio.reset();}phase='ready';paused=true;prepared=false;introTime=0;accumulator=0;finishedTime=0;syncUI();}
function launch(){if(phase==='ready'||prepared){prepared=false;phase='intro';introTime=0;paused=false;accumulator=0;renderer?.camera.reset();}else if(phase==='finished'){ready();phase='intro';paused=false;}else{paused=false;}syncUI();}
function prepareRestart(){ready();prepared=true;render(0);}
function setPause(v){paused=!!v;if(!paused&&phase==='ready')launch();if(phase==='finished')paused=true;accumulator=0;syncUI();}
function setQuality(v){if(!Object.hasOwn(qualities,v))return;settings.quality=v;resize();syncUI();}
function setCamera(v){if(!['chase','hood','side','orbit'].includes(v))return;settings.camera=v;renderer?.camera.reset();syncUI();}
function setTechnique(v){if(!['auto','ww','cww','wcw'].includes(v))return;settings.technique=v;syncUI();}
function setValue(k,v){if(typeof settings[k]==='boolean')settings[k]=!!v;else if(k==='intensity')settings[k]=clamp(Number(v)||0,.35,1);else if(k==='timeScale')settings[k]=clamp(Number(v)||1,.25,2);else if(k==='laps')settings[k]=clamp(Math.round(Number(v)||1),1,5);else if(k==='volume')settings[k]=clamp(Number(v)||0,0,1);syncUI();}
function control(id,group,label,kind,read,apply,extra={}){return {id,group,label,kind,...(read?{read}:{}),...(apply?{apply}:{}),...extra};}
const controls=[
 control('start','การแข่งขัน','เริ่ม / แข่งต่อ','action',null,()=>launch(),{disabled:()=>!!error||(!paused&&phase!=='finished')}),
 control('pause','การแข่งขัน','หยุดเวลา','boolean',()=>paused,setPause,{disabled:()=>phase==='finished'||!!error}),
 control('restart','การแข่งขัน','เริ่มใหม่','action',null,()=>ready()),
 control('laps','การแข่งขัน','จำนวนรอบ','number',()=>settings.laps,v=>setValue('laps',v),{min:1,max:5,step:1,disabled:()=>phase==='running'||phase==='intro'}),
 control('speed','การแข่งขัน','ความเร็วเวลา','number',()=>settings.timeScale,v=>setValue('timeScale',v),{min:.25,max:2,step:.25}),
 control('intensity','รถและบอท','ความดุดัน','number',()=>Math.round(settings.intensity*100),v=>setValue('intensity',v/100),{min:35,max:100,step:5}),
 control('drift','รถและบอท','ดริฟต์อัตโนมัติ','boolean',()=>settings.drift,v=>setValue('drift',v)),
 control('nitro','รถและบอท','บูสต์อัตโนมัติ','boolean',()=>settings.boost,v=>setValue('boost',v)),
 control('technique','รถและบอท','เทคนิคบูสต์','select',()=>settings.technique,setTechnique,{options:options([['เลือกตามสนาม','auto'],['เน้น WW','ww'],['เน้น CWW','cww'],['เน้น WCW','wcw']])}),
 control('camera','กล้องและภาพ','มุมกล้อง','select',()=>settings.camera,setCamera,{options:options([['ไล่ตาม','chase'],['ฝากระโปรง','hood'],['ด้านข้าง','side'],['โคจร','orbit']])}),
 control('quality','กล้องและภาพ','รายละเอียดภาพ','select',()=>settings.quality,setQuality,{options:options([['ประหยัด','low'],['สมดุล','medium'],['สูง','high']]),lockDuringRecording:true}),
 control('hud','กล้องและภาพ','แสดง HUD','boolean',()=>settings.hud,v=>setValue('hud',v)),
 control('inputHud','กล้องและภาพ','แสดงปุ่มการขับ','boolean',()=>settings.inputHud,v=>setValue('inputHud',v)),
 control('effects','กล้องและภาพ','เอฟเฟกต์','boolean',()=>settings.effects,v=>setValue('effects',v)),
 control('volume','เสียง','ระดับเสียง (%)','number',()=>Math.round(settings.volume*100),v=>setValue('volume',v/100),{min:0,max:100,step:5}),
 control('state','สถานะ','สถานะ','status',()=>error?'WebGL error':phase==='running'?(paused?'พัก':'กำลังแข่ง'):phase==='finished'?'จบแล้ว':phase==='intro'?'นับถอยหลัง':'พร้อม'),
 control('telemetry','สถานะ','ข้อมูลรถ','status',()=>Math.round(car.speed*3.6)+' km/h · G'+car.gear+' · '+Math.round(Math.abs(car.slip)*180/Math.PI)+'°'),
 control('boostStatus','สถานะ','ไนตรัส / Mini Boost','status',()=>car.nitroStock+'/2 · '+Math.round(car.boost*100)+'% · W ×'+car.miniCharges),
 control('comboStatus','สถานะ','เทคนิคล่าสุด','status',()=>car.combo||'—'),
 control('frameRate','สถานะ','FPS','status',()=>Math.round(fps)+' fps')
];
function syncUI(){for(const c of controls){const el=$(c.id);if(!el)continue;if(c.kind==='select'||c.kind==='number')el.value=c.read();if(c.kind==='boolean'){el.setAttribute('aria-pressed',String(c.read()));el.textContent=c.read()?'เปิด':'ปิด';}if(c.disabled!==undefined)el.disabled=typeof c.disabled==='function'?!!c.disabled():!!c.disabled;}const start=$('start');if(start)start.textContent=phase==='finished'?'แข่งใหม่':phase==='ready'?'เริ่มทดสอบ':paused?'แข่งต่อ':'กำลังแข่ง';$('mode-status').textContent=error?'ไม่รองรับ WebGL 2':phase==='running'?(paused?'พักการแข่งขัน':'กำลังขับ'):phase==='intro'?'กำลังเตรียมออกตัว':phase==='finished'?'จบการแข่งขัน':'พร้อมออกตัว';}
for(const c of controls){const el=$(c.id);if(!el||!c.apply)continue;if(c.kind==='action')el.addEventListener('click',()=>{audio.unlock();c.apply();});else if(c.kind==='boolean')el.addEventListener('click',()=>c.apply(!c.read()));else el.addEventListener('change',()=>c.apply(c.kind==='number'?Number(el.value):el.value));}
canvas.addEventListener('pointerdown',()=>audio.unlock(),{passive:true});
document.addEventListener('keydown',e=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLButtonElement)return;if(e.code==='Space'){e.preventDefault();audio.unlock();setPause(!paused);}if(e.key.toLowerCase()==='c'){const cams=['chase','hood','side','orbit'];setCamera(cams[(cams.indexOf(settings.camera)+1)%4]);}});
function snapshot(){const keys=['x','z','yaw','vx','vz','yawRate','steer','throttle','brake','drift','slip','speed','roll','pitch','ax','ay','rpm','gear','wheelSpin','s','index','progress','lap','lapTime','time','driftTime','maxSlip','maxSpeed','wallHits','wallCooldown','wallImpact','offroad','smoke','driftScore',...BOOST_STATE_KEYS];return {version:2,vehicle:Object.fromEntries(keys.map(k=>[k,car[k]])),phase,paused,introTime,finishedTime,settings:{...settings},driver:{clock:driver.clock,command:{...driver.command}}};}
function restore(data){if(!data||![1,2].includes(data.version)||!data.vehicle||!data.settings||!data.driver?.command||!['ready','intro','running','finished'].includes(data.phase))throw Error('Invalid snapshot');if(data.version===1)data={...data,version:2,vehicle:{...data.vehicle,...boostInitial()},settings:{inputHud:true,technique:'auto',...data.settings},driver:{...data.driver,command:{mini:false,allowBoost:data.settings.boost,targetSpeed:0,...data.driver.command}}};const base=snapshot();const safe={};for(const [k,v] of Object.entries(base.vehicle)){const x=data.vehicle[k];if(typeof x!==typeof v||(typeof x==='number'&&(!Number.isFinite(x)||Math.abs(x)>1e9)))throw Error('Invalid vehicle '+k);safe[k]=x;}if(Math.abs(safe.x)>1000||Math.abs(safe.z)>1000||safe.speed<0||safe.speed>130||safe.index<0||safe.index>=track.count||!Number.isInteger(safe.index)||safe.gear<1||safe.gear>6||safe.boost<0||safe.boost>1||safe.s<0||safe.s>=track.length||safe.time<0||safe.lap<0)throw Error('Vehicle outside bounds');Object.assign(safe,validateBoostSnapshot(safe));const st=data.settings;if(!['auto','ww','cww','wcw'].includes(st.technique)||!Object.hasOwn(qualities,st.quality)||!['chase','hood','side','orbit'].includes(st.camera))throw Error('Invalid display settings');for(const k of ['hud','inputHud','effects','drift','boost'])if(typeof st[k]!=='boolean')throw Error('Invalid '+k);for(const [k,min,max] of [['intensity',.35,1],['timeScale',.25,2],['laps',1,5],['volume',0,1]])if(!Number.isFinite(st[k])||st[k]<min||st[k]>max)throw Error('Invalid '+k);if(!Number.isFinite(data.introTime)||data.introTime<0||data.introTime>5||!Number.isFinite(data.finishedTime)||data.finishedTime<0||!Number.isFinite(data.driver.clock)||data.driver.clock<0||data.driver.clock>.1)throw Error('Invalid timer');const cmd={};for(const [k,v] of Object.entries(base.driver.command)){const x=data.driver.command[k];if(typeof x!==typeof v||(typeof x==='number'&&(!Number.isFinite(x)||Math.abs(x)>(k==='targetSpeed'?100:2))))throw Error('Invalid driver');cmd[k]=x;}
 ready();Object.assign(car,safe);for(const k of Object.keys(settings))settings[k]=st[k];driver.clock=data.driver.clock;driver.command=cmd;phase=data.phase;paused=true;prepared=false;introTime=data.introTime;finishedTime=data.finishedTime;resize();syncUI();render(0);}
function register(){if(registered||!window.SimVerse?.register)return;const reg={canvas,scene:{setHostedUI(enabled){document.body.classList.toggle('studio-hosted',!!enabled);},controls},recording:{prepareRestart,launch},snapshot:{schema:'racing.phase01.v2',save:snapshot,restore}};if(audio.ctx&&audio.capture){reg.audioContext=audio.ctx;reg.audioStream=audio.capture.stream;}window.SimVerse.register(reg);registered=true;}
const accent='#62e5ff',white='#f4f7fc';
function text(t,x,y,size,color=white,align='left',weight=700){ctx.font=weight+' '+size+'px system-ui, sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(String(t),x,y);}
function line(x,y,w,h,col){ctx.fillStyle=col;ctx.fillRect(x,y,w,h);}
function rounded(x,y,w,h,r,col){ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();}
function panel(x,y,w,h){rounded(x,y,w,h,12,'rgba(6,13,26,.64)');}
function minimap(x,y,w,h){const ns=track.nodes;let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;for(const p of ns){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z);}const s=Math.min(w/(maxX-minX),h/(maxZ-minZ)),ox=x+(w-(maxX-minX)*s)/2,oy=y+(h-(maxZ-minZ)*s)/2;const px=p=>ox+(p.x-minX)*s,py=p=>oy+(p.z-minZ)*s;ctx.beginPath();for(let i=0;i<=ns.length;i+=5){const p=ns[i%ns.length];i?ctx.lineTo(px(p),py(p)):ctx.moveTo(px(p),py(p));}ctx.closePath();ctx.lineWidth=3;ctx.strokeStyle='rgba(235,245,255,.60)';ctx.stroke();ctx.fillStyle=accent;ctx.beginPath();ctx.arc(px(car),py(car),4.5,0,Math.PI*2);ctx.fill();}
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
// Game-style input monitor. These are read-only representations of actual driver commands.
function wedgeKey(box,dir,pressed){
 const {x,y,w,h}=box,cx=x+w/2,cy=y+h/2;
 ctx.save();ctx.translate(cx,cy);ctx.scale(dir,1);
 const g=ctx.createLinearGradient(-w*.5,0,w*.5,0);g.addColorStop(0,pressed?'rgba(45,147,230,.54)':'rgba(58,105,161,.16)');g.addColorStop(1,pressed?'rgba(95,221,255,.88)':'rgba(66,160,235,.39)');
 ctx.beginPath();ctx.moveTo(-w*.42,-h*.46);ctx.quadraticCurveTo(-w*.29,-h*.49,-w*.17,-h*.36);ctx.lineTo(w*.45,-h*.07);ctx.quadraticCurveTo(w*.56,0,w*.45,h*.07);ctx.lineTo(-w*.17,h*.36);ctx.quadraticCurveTo(-w*.29,h*.49,-w*.42,h*.46);ctx.quadraticCurveTo(-w*.32,0,-w*.42,-h*.46);ctx.closePath();
 ctx.fillStyle=g;ctx.fill();ctx.strokeStyle=pressed?'rgba(216,250,255,.82)':'rgba(118,195,245,.32)';ctx.lineWidth=1.7;ctx.stroke();
 ctx.beginPath();ctx.moveTo(-10,-23);ctx.lineTo(14,0);ctx.lineTo(-10,23);ctx.lineTo(-19,20);ctx.lineTo(1,0);ctx.lineTo(-19,-20);ctx.closePath();ctx.fillStyle=pressed?'#ffffff':'rgba(223,242,255,.82)';ctx.shadowColor='#56b9ff';ctx.shadowBlur=pressed?10:3;ctx.fill();ctx.restore();
}
function circleKey(box,{ready=false,pressed=false,active=false,color='blue',kind='boost'}={}){
 const x=box.x+box.w/2,y=box.y+box.h/2,r=box.w/2-2,orange=color==='orange',visible=ready||pressed||active,bright=pressed?1:active?.86:ready?.72:.22;
 ctx.save();ctx.translate(x,y);
 if(visible){ctx.shadowColor=orange?'#ffad3c':'#3bcaff';ctx.shadowBlur=pressed?19:active?12:5;}
 const outer=ctx.createRadialGradient(-r*.22,-r*.35,r*.08,0,0,r);outer.addColorStop(0,orange?'rgba(255,221,119,'+bright+')':'rgba(133,228,255,'+bright+')');outer.addColorStop(.55,orange?'rgba(224,112,21,'+bright+')':'rgba(32,112,178,'+bright+')');outer.addColorStop(1,orange?'rgba(105,47,18,'+bright+')':'rgba(8,40,75,'+bright+')');
 ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fillStyle=visible?outer:'rgba(9,25,43,.25)';ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle=orange?(pressed?'#fff4bd':'rgba(255,202,106,.95)'):(visible?'rgba(180,239,255,.86)':'rgba(166,207,229,.40)');ctx.lineWidth=pressed?3.4:1.8;ctx.stroke();
 if(visible){ctx.beginPath();ctx.arc(0,0,r-5,0,Math.PI*2);ctx.strokeStyle=orange?'rgba(255,243,187,.48)':'rgba(154,223,255,.42)';ctx.lineWidth=1.5;ctx.stroke();}
 if(kind==='drift'){
  ctx.beginPath();ctx.arc(0,1,r*.70,.12,2.72);ctx.lineWidth=5;ctx.strokeStyle=pressed?'#fff5ce':'#ffc767';ctx.stroke();ctx.beginPath();ctx.moveTo(r*.58,r*.36);ctx.lineTo(r*.77,r*.20);ctx.lineTo(r*.67,r*.60);ctx.closePath();ctx.fillStyle='#ffe39b';ctx.fill();
  ctx.save();ctx.transform(1,0,-.15,1,0,0);ctx.font='italic 900 '+Math.round(r*.54)+'px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=3;ctx.strokeStyle='#6f3519';ctx.strokeText('DRIFT',1,-3);ctx.fillStyle='#fff9e5';ctx.fillText('DRIFT',1,-3);ctx.restore();
 }else if(kind==='brake'){
  ctx.fillStyle=visible?'#e1f8ff':'rgba(196,228,241,.53)';ctx.beginPath();ctx.roundRect(-11,-15,22,30,5);ctx.fill();ctx.fillStyle='#22628a';for(let i=-6;i<=6;i+=6){ctx.beginPath();ctx.roundRect(i-1,-10,2.5,18,1);ctx.fill();}
 }else{
  const z=r*.60;ctx.scale(z/20,z/20);ctx.beginPath();ctx.moveTo(1,-25);ctx.bezierCurveTo(18,-13,9,-4,19,0);ctx.bezierCurveTo(24,15,12,23,0,23);ctx.bezierCurveTo(-15,23,-23,13,-19,1);ctx.bezierCurveTo(-16,-7,-8,-9,-10,-18);ctx.bezierCurveTo(-1,-14,3,-10,1,-25);ctx.closePath();ctx.fillStyle=visible?'rgba(231,250,255,.96)':'rgba(148,205,231,.30)';ctx.fill();
  if(visible){ctx.beginPath();ctx.moveTo(1,-3);ctx.bezierCurveTo(8,6,11,15,1,17);ctx.bezierCurveTo(-8,18,-10,8,1,-3);ctx.fillStyle=orange?'#ffb34e':'#3b9fe7';ctx.fill();}
 }
 ctx.restore();
}
function drawDriveHUD(w,h){
 const c=car,cmd=driver.command,running=phase==='running',steer=running?cmd.steer:0,l=driveHudLayout(w,h);
 const warm='#ffbf65',blue='#68d7ff',violet='#d4adff';
 wedgeKey(l.left,-1,steer<-.035);wedgeKey(l.right,1,steer>.035);
 const wp=running&&c.miniPulse>0&&settings.boost,cp=running&&c.nitroPulse>0&&settings.boost,dp=running&&cmd.drift&&settings.drift;
 const readyW=settings.boost&&miniReady(c),activeW=settings.boost&&c.miniRemaining>0;
 circleKey(l.mini,{ready:readyW,pressed:wp,active:activeW,color:'blue'});
 // Two independent nitro stock slots. A flash marks the tank actually consumed.
 for(let j=0;j<2;j++){const ready=settings.boost&&j<c.nitroStock,pressed=cp&&j===c.nitroStock;circleKey(j===0?l.nitro:l.nitro2,{ready,pressed,color:'blue'});}
 circleKey(l.drift,{ready:settings.drift,pressed:dp,color:'orange',kind:'drift'});
 circleKey(l.brake,{ready:true,pressed:running&&c.brake>.12,kind:'brake'});
 drawRaceMeter(l,c);
 // Combo banner at the top, away from the vehicle silhouette; reflects actual accepted presses.
 if(c.comboBanner>0&&running){const color=c.combo==='BEST CWW'?violet:c.combo==='NITRO'?blue:c.combo==='MINI BOOST'||c.combo==='WW'?warm:blue;
  const fade=clamp(c.comboBanner/.30,0,1);ctx.save();ctx.globalAlpha=fade;const cx=w*.5;
  rounded(cx-104,91,208,39,10,'rgba(6,14,25,.72)');line(cx-67,94,134,2,color);
  text(c.combo,cx,106,17,color,'center',900);const seq=c.comboDisplaySequence;
  if(seq){const sx=cx-(seq.length*18-4)/2;for(let i=0;i<seq.length;i++){const k=seq[i];rounded(sx+i*18,117,14,11,3,k==='C'?'#235480':'#80532c');text(k,sx+i*18+7,122.5,8,'#f4fbff','center',900);}}
  ctx.restore();
 }
}
function drawRaceMeter(l,c){
 const {x,y}=l.speed,q=l.charge,full=c.nitroStock>=BOOST_RULES.maxStock,f=full?1:clamp(c.boost,0,1);
 ctx.save();ctx.translate(x,y);ctx.transform(1,0,-.15,1,0,0);
 rounded(-80,-12,160,24,5,'rgba(5,16,29,.40)');text(Math.round(c.speed*3.6),-13,0,24,white,'center',900);text('km/h',47,3,12,'#e0edf7','center',750);ctx.restore();
 ctx.save();ctx.translate(q.x,q.y);ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(q.w-12,0);ctx.lineTo(q.w,q.h);ctx.lineTo(0,q.h);ctx.closePath();ctx.fillStyle='rgba(8,20,34,.60)';ctx.fill();ctx.clip();
 const g=ctx.createLinearGradient(0,0,q.w,0);g.addColorStop(0,'#1971d4');g.addColorStop(.65,'#42c7ff');g.addColorStop(1,'#a7f5ff');ctx.fillStyle=g;ctx.fillRect(0,0,q.w*f,q.h);ctx.fillStyle='rgba(255,255,255,.21)';ctx.fillRect(0,1,q.w*f,4);ctx.restore();
}
function drawHud(){const W=canvas.width,H=canvas.height,u=H/540,w=W/u,h=540;ctx.save();ctx.scale(u,u);drawSpeedLines(w,h);
 if(settings.hud){
 const margin=30,top=28;
 const grad=ctx.createLinearGradient(0,0,0,106);grad.addColorStop(0,'rgba(3,7,17,.70)');grad.addColorStop(1,'rgba(3,7,17,0)');ctx.fillStyle=grad;ctx.fillRect(0,0,w,106);
 text('NITRO / FURY',margin,top,11,accent,'left',800);text('NEON RUSH',margin,top+19,23,white,'left',850);
 text('LAP',w-margin,top,11,'#b4c2d1','right',700);text(Math.min(settings.laps,car.lap+1)+' / '+settings.laps,w-margin,top+23,24,white,'right',800);
 const progress=phase==='finished'?1:clamp(car.progress/(track.length*settings.laps),0,1);line(margin,top+43,w-margin*2,2,'rgba(255,255,255,.22)');line(margin,top+43,(w-margin*2)*progress,2,accent);
 if(phase==='running'){minimap(w-144,top+62,108,78);text(timeStr(car.time),margin,top+63,15,'#d4e3ed','left',600);text(sectorAt(car.s,track.length).name,margin,top+81,10,accent,'left',750);}
 // Keep the world visible through translucent controls, with no opaque side panel.
 if(settings.inputHud)drawDriveHUD(w,h);else{const l=driveHudLayout(w,h);drawRaceMeter(l,car);if(car.comboBanner>0)text(car.combo,margin,h-40,18,accent,'left',850);}

 }
 if(phase==='ready'&&!prepared){const y=h*.24;text('NEON RUSH',w/2,y,35,white,'center',900);text('AUTONOMOUS TEST RUN',w/2,y+31,12,accent,'center',750);}
 if(phase==='intro'){const n=Math.ceil(3-introTime);const word=n>0?String(n):'GO';text(word,w/2,h*.32,n>0?80:58,n>0?white:accent,'center',900);}
 if(paused&&phase==='running'){const y=car.comboBanner>0&&settings.hud&&settings.inputHud?138:h*.16;panel(w/2-74,y,148,35);text('PAUSED',w/2,y+17,13,white,'center',800);}
 if(phase==='finished'){const pw=450,ph=186,xx=(w-pw)/2,yy=h*.21;panel(xx,yy,pw,ph);line(xx+20,yy+13,pw-40,2,accent);text('TEST COMPLETE',w/2,yy+37,28,white,'center',850);text('NEON RUSH  /  '+settings.laps+' LAP'+(settings.laps>1?'S':''),w/2,yy+65,12,accent,'center',700);text(timeStr(finishedTime),w/2,yy+100,31,white,'center',800);text(Math.round(car.maxSpeed*3.6)+' KM/H TOP SPEED  ·  '+car.wallHits+' IMPACTS',w/2,yy+133,12,'#c4d4df','center',700);text(Math.round(car.driftTime)+'S DRIFT TIME',w/2,yy+156,11,'#c4d4df','center',700);}
 ctx.restore();}
function render(dt){if(!renderer||error){ctx.fillStyle='#101827';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.save();ctx.scale(canvas.height/540,canvas.height/540);text('NITRO FURY',480,80,25,white,'center');text('WebGL 2 unavailable',480,116,17,'#ffbfad','center');ctx.restore();return;}
 const mode=phase==='ready'&&!prepared?'orbit':phase==='intro'&&introTime<1.25?'orbit':settings.camera;renderer.render(car,dt,mode,settings.effects,!paused&&phase==='running');ctx.drawImage(surface,0,0,canvas.width,canvas.height);drawHud();}
function tick(now){raf=requestAnimationFrame(tick);const dt=last?clamp((now-last)/1000,0,.05):1/60;last=now;frames++;fpsT+=dt;if(fpsT>=.75){fps=frames/fpsT;fpsT=0;frames=0;}
 if(!paused&&!error){if(phase==='intro'){introTime+=dt;if(introTime>=3.45){phase='running';accumulator=0;syncUI();}}else if(phase==='running'){accumulator+=dt*settings.timeScale;let steps=0;while(accumulator>=DT&&steps<16){const cmd=driver.update(car,DT,{intensity:settings.intensity,drift:settings.drift,boost:settings.boost,technique:settings.technique});car.step(cmd,DT);renderer.effects(car,DT,settings.effects);accumulator-=DT;steps++;if(car.lap>=settings.laps){finishedTime=car.time;phase='finished';paused=true;accumulator=0;syncUI();break;}}}}
 render(dt);audio.update(car,(!paused&&(phase==='running'||phase==='intro')),settings.volume);
 if(now-lastHud>180){lastHud=now;$('speed-value').textContent=Math.round(car.speed*3.6)+' km/h';$('fps-value').textContent=Math.round(fps)+' fps';$('lap-value').textContent=timeStr(car.time);}
}
resize();try{renderer=new Renderer(surface,track);resize();render(1/60);}catch(e){error=String(e.message||e);console.error(e);$('error-message').textContent='เปิดเกม 3D ไม่สำเร็จ: '+error;$('error-message').hidden=false;render(0);}
surface.addEventListener('webglcontextlost',e=>{e.preventDefault();paused=true;error='WebGL context lost';$('error-message').textContent='GPU หยุดทำงาน กรุณาโหลดเกมใหม่';$('error-message').hidden=false;syncUI();});
try{register();}catch(e){console.error('SimVerse registration',e);}
syncUI();raf=requestAnimationFrame(tick);
// Small, read-only diagnostic surface for browser smoke tests and developers.
window.RacingDiagnostics=Object.freeze({getState:()=>({phase,paused,error,car:{speed:car.speed,lap:car.lap,time:car.time,progress:car.progress,slip:car.slip,s:car.s,height:track.at(car.s).height,sector:sectorAt(car.s,track.length).id,boost:{charge:car.boost,stock:car.nitroStock,nitroRemaining:car.nitroRemaining,miniRemaining:car.miniRemaining,miniCharges:car.miniCharges,miniWindow:car.miniWindow,miniReady:miniReady(car),nitroReady:nitroReady(car),power:car.boostPower,stage:car.driftStage,sequence:car.comboSequence,combo:car.combo,miniPulse:car.miniPulse,nitroPulse:car.nitroPulse,miniCount:car.miniCount,nitroCount:car.nitroCount,comboWW:car.comboWW,comboCWW:car.comboCWW,comboWCW:car.comboWCW}},input:{...driver.command},inputHud:settings.inputHud,hudLayout:settings.hud&&settings.inputHud?driveHudLayout(960,540):null,technique:settings.technique,canvas:{width:canvas.width,height:canvas.height},gpu:!!renderer&&!error,registered,fps,world:renderer?{...renderer.worldStats}:null,motion:renderer?{...renderer.motionStats}:null})});
