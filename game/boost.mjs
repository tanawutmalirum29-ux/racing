// Independent, deterministic input-driven boost mechanic. All timers use simulation seconds.
// Tuned for Nitro Fury, not copied game constants. No entitlement can be issued by the AI directly.
export const BOOST_RULES=Object.freeze({maxStock:2,miniDuration:.64,nitroDuration:3,miniWindow:1.95,bestMin:.55,bestMax:.85,exitGrace:.92,chargeRate:.55});
const B=BOOST_RULES,cl=(v,a,b)=>Math.max(a,Math.min(b,v)),dec=(v,dt)=>Math.max(0,v-dt);
export function boostInitial(){return {
 boost:0,boosting:false,nitroStock:0,nitroRemaining:0,miniRemaining:0,miniCharges:0,miniWindow:0,driftActive:false,driftAge:0,driftValid:0,driftCharge:0,exitGrace:0,driftCooldown:0,comboSequence:'',comboDisplaySequence:'',combo:'',comboBanner:0,comboAge:0,firstMiniAt:-100,lastMiniAt:-100,nitroAt:-100,comboQuality:0,boostPower:0,boostForce:0,lastMiniInput:false,lastNitroInput:false,miniPulse:0,nitroPulse:0,chargePulse:0,driftCount:0,miniCount:0,nitroCount:0,comboWW:0,comboCW:0,comboCWW:0,comboWCW:0,comboBest:0,earnedStock:0,wastedMini:0,driftStage:'GRIP'
};}
export const BOOST_STATE_KEYS=Object.freeze(Object.keys(boostInitial()));
export function miniReady(c){return c.miniCharges>0&&c.miniWindow>0&&!c.driftActive;}
export function nitroReady(c){return c.nitroStock>0;}
function publish(c,label){c.combo=label;c.comboDisplaySequence=c.comboSequence;c.comboBanner=1.75;c.comboAge=0;if(label==='WW')c.comboWW++;if(label==='CW')c.comboCW++;if(label==='CWW'||label==='BEST CWW')c.comboCWW++;if(label==='WCW')c.comboWCW++;if(label==='BEST CWW')c.comboBest++;}
function clearMini(c){c.wastedMini+=c.miniCharges;c.miniCharges=0;c.miniWindow=0;c.comboSequence='';c.firstMiniAt=-100;c.comboQuality=0;}
function grant(c){clearMini(c);c.miniCharges=c.driftValid>=.38&&c.driftCharge>=.085?2:1;c.miniWindow=B.miniWindow;c.driftCount++;c.driftCooldown=.42;c.comboSequence=c.nitroRemaining>0&&c.time-c.nitroAt<.40?'C':'';c.driftStage='EXIT';}
export function updateBoost(c,cmd,dt,env){
 const speed=env.speed,slip=Math.abs(env.slip),safe=env.safe,holding=!!cmd.drift&&speed>14,enabled=cmd.allowBoost!==false;
 for(const k of ['nitroRemaining','miniRemaining','miniWindow','exitGrace','driftCooldown','comboBanner','miniPulse','nitroPulse','chargePulse'])c[k]=dec(c[k],dt);
 c.comboAge+=dt;
 if(c.miniWindow<=0&&c.miniCharges>0)clearMini(c);
 if(holding&&!c.driftActive&&c.driftCooldown<=0){c.driftActive=true;c.driftAge=0;c.driftValid=0;c.driftCharge=0;c.exitGrace=0;clearMini(c);c.driftStage='ENTRY';}
 if(c.driftActive&&holding){c.driftAge+=dt;if(safe&&speed>16&&slip>.075&&slip<.67){const quality=cl((slip-.055)/.16,0,1)*cl(speed/44,.28,1.15);const earned=B.chargeRate*quality*dt;c.driftValid+=dt;c.driftCharge+=earned;c.driftStage=c.driftValid>.14?'DRIFT':'ENTRY';if(c.nitroStock<B.maxStock){c.boost+=earned;while(c.boost>=1&&c.nitroStock<B.maxStock){c.boost-=1;c.nitroStock++;c.earnedStock++;c.chargePulse=.55;}if(c.nitroStock===B.maxStock)c.boost=Math.min(c.boost,.999);}}}
 if(c.driftActive&&!holding){c.driftActive=false;if(c.driftValid>=.23&&c.driftCharge>=.045&&safe)c.exitGrace=B.exitGrace;else c.driftStage='GRIP';}
 if(c.exitGrace>0&&!holding){c.driftStage='RECOVER';if(safe&&slip<.32&&env.headingError<.47){grant(c);c.exitGrace=0;}}
 if(!holding&&!c.driftActive&&c.exitGrace<=0)c.driftStage=c.miniCharges>0?'EXIT':'GRIP';
 if(!safe){c.exitGrace=0;c.driftValid=0;c.driftCharge=0;if(c.miniCharges>0)clearMini(c);}
 const nitroEdge=!!cmd.boost&&!c.lastNitroInput,miniEdge=!!cmd.mini&&!c.lastMiniInput;c.lastNitroInput=!!cmd.boost;c.lastMiniInput=!!cmd.mini;
 if(!enabled){c.nitroRemaining=0;c.miniRemaining=0;}else if(safe&&speed>12){
  if(nitroEdge&&nitroReady(c)){c.nitroStock--;c.nitroRemaining=Math.max(c.nitroRemaining,B.nitroDuration);c.nitroAt=c.time;c.nitroCount++;c.nitroPulse=.19;if(c.miniWindow>0&&c.miniCharges>0){if(c.comboSequence==='W'){c.comboSequence='WC';}else if(c.comboSequence==='')c.comboSequence='C';else c.comboSequence='C';}else{c.comboSequence='C';publish(c,'NITRO');}}
  if(miniEdge&&!holding&&miniReady(c)){const prev=c.comboSequence,delay=c.time-c.firstMiniAt;c.miniCharges--;c.miniRemaining=Math.max(c.miniRemaining,B.miniDuration);c.lastMiniAt=c.time;c.miniCount++;c.miniPulse=.19;
   if(prev==='C'){c.comboSequence='CW';c.firstMiniAt=c.time;publish(c,'CW');}
   else if(prev==='CW'){c.comboSequence='CWW';const best=delay>=B.bestMin-1e-6&&delay<=B.bestMax+1e-6&&c.nitroRemaining>0;c.comboQuality=best?1:.5;publish(c,best?'BEST CWW':'CWW');}
   else if(prev==='WC'){c.comboSequence='WCW';c.comboQuality=.65;if(c.nitroRemaining>0)c.nitroRemaining+=.42;publish(c,'WCW');}
   else if(prev==='W'){c.comboSequence='WW';publish(c,'WW');}
   else{c.comboSequence='W';c.firstMiniAt=c.time;publish(c,'MINI BOOST');}
  }
 }
 // Reserve energy is never consumed continuously. Boost output is bounded; a wall can cancel the current burst.
 const n=c.nitroRemaining>0?1:0,m=c.miniRemaining>0?1:0;
 const comboExtra=n&&m&&c.comboSequence==='CWW'?c.comboQuality:0;
 c.boostPower=cl(n*.83+m*.39+comboExtra*.15,0,1.35);
 const limit=n?88:76;
 c.boostForce=(n*9400+m*5600+comboExtra*3100)*cl((limit-speed)/17,0,1);
 c.boosting=n+m>0;
}
export function interruptBoost(c){c.nitroRemaining=0;c.miniRemaining=0;c.exitGrace=0;c.driftActive=false;c.driftValid=0;c.driftCharge=0;c.boost=Math.max(0,c.boost-.18);clearMini(c);c.boostPower=0;c.boostForce=0;c.boosting=false;c.driftCooldown=.7;c.driftStage='GRIP';}
export function validateBoostSnapshot(data){const base=boostInitial(),out={};for(const [k,v] of Object.entries(base)){const x=data?.[k];if(typeof x!==typeof v||typeof x==='number'&&(!Number.isFinite(x)||Math.abs(x)>1e7))throw Error('Invalid boost state '+k);out[k]=x;}if(out.boost<0||out.boost>1||!Number.isInteger(out.nitroStock)||out.nitroStock<0||out.nitroStock>B.maxStock||!Number.isInteger(out.miniCharges)||out.miniCharges<0||out.miniCharges>2||out.nitroRemaining<0||out.nitroRemaining>3.5||out.miniRemaining<0||out.miniRemaining>B.miniDuration+.001||out.miniWindow<0||out.miniWindow>B.miniWindow+.001||!['','C','CW','CWW','W','WW','WC','WCW'].includes(out.comboSequence)||!['','C','CW','CWW','W','WW','WC','WCW'].includes(out.comboDisplaySequence)||!['','NITRO','MINI BOOST','WW','CW','CWW','BEST CWW','WCW'].includes(out.combo)||!['GRIP','ENTRY','DRIFT','RECOVER','EXIT'].includes(out.driftStage))throw Error('Boost state outside bounds');for(const [k,max] of [['boostPower',1.35],['boostForce',19000],['comboQuality',1],['miniPulse',.20],['nitroPulse',.20],['chargePulse',.56],['exitGrace',.93],['driftCooldown',.71],['comboBanner',1.76]])if(out[k]<0||out[k]>max+.001)throw Error('Invalid '+k);for(const k of ['driftCount','miniCount','nitroCount','comboWW','comboCW','comboCWW','comboWCW','comboBest','earnedStock','wastedMini'])if(out[k]<0||!Number.isInteger(out[k]))throw Error('Invalid '+k);return out;}
// Decide inputs from legal opportunities and the available exit/braking distance.
// No combo label or resource is granted by the driver.
export function planBoost(c,ctx,mode='auto'){
 const {enabled,canDrift,drift,room,straight,shortRoom,headingError,offset}=ctx;
 if(!enabled||c.speed<15||drift||Math.abs(offset)>5.2||headingError>.48)return {boost:false,mini:false};
 // The AI deliberately waits for good timing, not a cooldown. Fresh presses are legal whenever stock exists.
 const ready=miniReady(c),nitro=nitroReady(c)&&c.nitroRemaining<=0,seq=c.comboSequence,delay=c.time-c.firstMiniAt,active=c.nitroRemaining>0;
 if(c.miniCharges>0&&c.miniWindow>0){
  if(seq==='CW'||seq==='WC'||seq==='W'){if(seq==='W'&&nitro&&room&&mode!=='ww'&&mode!=='cww'&&delay>=.18&&delay<=.42)return {boost:true,mini:false};if(ready&&delay>=.61&&shortRoom)return {boost:false,mini:true};return {boost:false,mini:false};}
  if(seq==='C'&&active){return {boost:false,mini:ready&&shortRoom&&c.time-c.nitroAt>=.115};}
  if(nitro&&room&&mode!=='ww'&&mode!=='wcw'&&c.miniCharges===2&&(mode==='cww'||straight>49))return {boost:true,mini:false};
  if(ready&&shortRoom)return {boost:false,mini:true};
 }
 if(nitro&&room&&straight>170&&mode!=='ww'&&!c.exitGrace&&!c.miniCharges&&(!canDrift||straight>165||c.nitroStock===B.maxStock))return {boost:true,mini:false};
 return {boost:false,mini:false};
}
