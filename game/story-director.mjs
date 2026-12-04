// This director reads race state only. Camera choices never feed the simulation.
const active=e=>e.status==='active'||e.status==='ghost';
const LOCK_MODES=new Set(['chase','pair','junction','finish','side','trackside']);
export const OPENING_HOLD_SECONDS=3;
export function openingShot(race,focusIds=[]){
 const grid=[...race.entries].sort((a,b)=>a.grid-b.grid||a.id-b.id);
 const selected=[...new Set(focusIds)].filter(id=>race.entries.some(e=>e.id===id)).slice(0,2);
 const ids=selected.length?selected:[grid[0]?.id??0,...(grid[1]?[grid[1].id]:[])];
 return {ids,mode:'chase',reason:'ออกตัว · สู้กันตั้งแต่กริด',holdUntil:OPENING_HOLD_SECONDS,opening:true,locked:selected.length>0};
}
export class StoryDirector {
 constructor(){this.reset();}
 reset(){this.shot={ids:[0],mode:'chase',reason:'ออกตัว',holdUntil:0};this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.lastEvent=-1;this.lastPair='';this.used=new Map();return this;}
 lock(ids,{mode,reason}={}){this.locked=[...new Set(ids)].filter(Number.isInteger).slice(0,2);this.lockedMode=LOCK_MODES.has(mode)?mode:null;this.lockedReason=typeof reason==='string'&&reason.trim()?reason:'ล็อกช็อต';return this;}
 unlock(){this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.shot.holdUntil=0;return this;}
 frame(race){
  const rank=race.rank(),positions=this.shot.ids.map(id=>rank.findIndex(e=>e.id===id)+1).filter(p=>p>0).sort((a,b)=>a-b);
  // The camera keeps its original story key while the viewer sees current ranks.
  return {...this.shot,displayReason:this.shot.livePositions?'ดวลอันดับ '+positions.join('–'):this.shot.reason};
 }
 update(race,dt=0,events=[],rules={}){
  const available=this.locked?.filter(id=>race.entries.some(e=>e.id===id));
  if(available?.length){this.shot={...this.shot,ids:available,mode:this.lockedMode??(available.length>1?'pair':'chase'),reason:this.lockedReason,livePositions:false,locked:true};return this.frame(race);}
  const now=race.time;
  if(now<OPENING_HOLD_SECONDS){this.shot=openingShot(race);return this.frame(race);}
  if(now<this.shot.holdUntil&&this.shot.ids.some(id=>active(race.entries.find(e=>e.id===id)??{})))return this.frame(race);
  const rank=race.rank(),candidates=[];
  for(const event of events){
   if(now-event.time>5||event.time>now+.02)continue;
   const ids=event.cars?.filter(id=>race.entries.some(e=>e.id===id));if(!ids?.length)continue;
   const isFork=event.type.includes('shortcut')||event.type==='route-decision',finish=event.type==='close_finish'||event.type==='finish';
   candidates.push({ids:ids.slice(0,2),score:(event.weight??4)+Math.max(0,4-(now-event.time)),mode:finish?'finish':isFork?'junction':ids.length>1?'pair':event.type==='jump'?'side':'chase',reason:event.title??event.type,eventId:event.id,hold:isFork?8:finish?6:5});
  }
  const racing=rank.filter(active);
  for(let i=0;i<racing.length;i++)for(let j=i+1;j<racing.length;j++){
   const a=racing[i],b=racing[j],gap=Math.abs(a.car.progress-b.car.progress),distance=Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z);
   if(gap>65||distance>90||Math.abs(a.car.y-b.car.y)>8)continue;
   const pair=[a.id,b.id].sort((x,y)=>x-y).join(':'),recency=Math.max(0,8-(now-(this.used.get(pair)??-100)))*.4;
   const finish=this.trackFinish(race,a.car,b.car,rules.laps??1),score=5+Math.max(0,5-gap/8)+(finish?5:0)-recency;
   candidates.push({ids:[a.id,b.id],score,mode:finish?'finish':a.car.roadId!==b.car.roadId?'junction':'pair',reason:finish?'คู่ชิงอันดับเข้าเส้นชัย':'ดวลอันดับ '+(rank.indexOf(a)+1)+'–'+(rank.indexOf(b)+1),livePositions:!finish,hold:finish?7:6});
  }
  if(!candidates.length){const focus=racing[0]??rank[0];candidates.push({ids:[focus?.id??0],score:1,mode:'chase',reason:racing.length?'เร่งหาอันดับ':'ผลการแข่งขัน',hold:5});}
  candidates.sort((a,b)=>b.score-a.score||a.ids[0]-b.ids[0]);const choice=candidates[0];
  this.shot={ids:choice.ids,mode:choice.mode,reason:choice.reason,livePositions:!!choice.livePositions,holdUntil:now+choice.hold,locked:false};
  this.used.set([...choice.ids].sort((a,b)=>a-b).join(':'),now);return this.frame(race);
 }
 trackFinish(race,a,b,laps=1){return Math.min(a.s,b.s)>race.track.length-190&&Math.max(a.lap,b.lap)+1>=laps;}
}

// Frame both vehicles for close action; preserve the whole view for a distant split.
export function portraitFraming(entries,ids=[0]){
 const selected=ids.map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(selected.length<2)return {layout:'follow',ids:selected.map(e=>e.id),safe:{left:.12,right:.88,top:.12,bottom:.82}};
 const [a,b]=selected,distance=Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z),height=Math.abs(a.car.y-b.car.y);
 return {layout:distance>22||height>5?'wide':'pair',ids:selected.map(e=>e.id),distance,safe:{left:.12,right:.88,top:.12,bottom:.82}};
}
