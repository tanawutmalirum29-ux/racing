// Presentation lasts exactly ten seconds; launch skill keeps the same 1.10s window.
export const LAUNCH=Object.freeze({preview:3.9,countdown:5,window:1.10,target:.78,boostTime:1.5});
export const INTRO_END=LAUNCH.preview+LAUNCH.countdown+LAUNCH.window;
export const TIMING_START=LAUNCH.preview+LAUNCH.countdown;
export function launchRating(time){
 if(time==null||!Number.isFinite(time)||time<0||time>LAUNCH.window)return {label:'MISS',power:0};
 const e=Math.abs(time-LAUNCH.target);
 if(e<=.060000001)return {label:'PERFECT',power:.20};
 if(e<=.120000001)return {label:'GREAT',power:.12};
 if(e<=.200000001)return {label:'GOOD',power:.06};
 return {label:time<LAUNCH.target?'EARLY':'LATE',power:0};
}
export function botLaunchTime(random,skill){
 const variance=.045+(1-skill)*.42;
 return Math.max(0,Math.min(LAUNCH.window,LAUNCH.target+(random()+random()-1)*variance));
}
