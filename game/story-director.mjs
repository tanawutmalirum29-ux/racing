// This director reads race state only. Camera choices never feed the simulation.
const active=e=>e.status==='active'||e.status==='ghost';
const LOCK_MODES=new Set(['chase','pair','junction','finish','side','trackside']);
export const OPENING_HOLD_SECONDS=3;
export const FINISH_APPROACH_METRES=190;
// The city block and the ridge's final bend hide the earlier approach from
// their fixed finish mounts. Saltline's open run-in can be established sooner.
export function finishApproachMetres(track){return track.trackId==='neon-rush'||track.trackId==='terrace-switchback'?120:FINISH_APPROACH_METRES;}
const minimumStoryHold=2.5;
const within=(entry,range,lap)=>active(entry)&&entry.car.lap===lap&&entry.car.s>=range.start&&entry.car.s<=range.end;
const sceneKey=(track,anchor,lap)=>`${track.trackId}:scene:${lap}:${anchor.id}`;

// One shared presentation range for a mounted camera and the director that
// calls it. Stations, including branch projections, come from the same course.
// The opening uses its continuous travelling camera; all other scenic views
// are scheduled when the pack is actually near the feature, not on a timer.
export function scenicCameraPlan(track,anchor){
 const sector=track.sectors.find(sector=>sector.id===anchor.sectorId)??{start:0,end:track.length};
 let start=anchor.station-105,end=anchor.station+105;
 if(anchor.kind==='fork'){
  const branch=[...track.branches].sort((a,b)=>Math.abs((a.entry+a.exit)/2-anchor.station)-Math.abs((b.entry+b.exit)/2-anchor.station))[0];
  if(branch&&Math.abs((branch.entry+branch.exit)/2-anchor.station)<250){start=branch.entry-55;end=branch.exit+55;}
 }
 if(track.jump&&track.jump.start>=sector.start&&track.jump.start<sector.end)end=Math.max(end,track.jump.end+170);
 if(anchor.kind==='finish')return {start:track.length-finishApproachMetres(track),end:track.length+(track.trackId==='neon-rush'?90:45)};
 return {start:Math.max(sector.start,start),end:Math.min(track.length,sector.end,end)};
}

function sceneIds(entries,preferred=[]){
 if(!entries.length)return [];
 const first=entries.find(entry=>entry.id===preferred[0])??entries[0];
 const others=entries.filter(entry=>entry!==first&&Math.hypot(entry.car.x-first.car.x,entry.car.z-first.car.z)<170&&Math.abs(entry.car.y-first.car.y)<18);
 // A fork or jump is explained by the other route/level in the same scene.
 // Subject labels may change as the pack passes; the camera identity does not.
 others.sort((a,b)=>Number(b.car.roadId!==first.car.roadId)-Number(a.car.roadId!==first.car.roadId)||Number(!!b.car.airborne!==!!first.car.airborne)-Number(!!a.car.airborne!==!!first.car.airborne)||Number(b.id===preferred[1])-Number(a.id===preferred[1])||Math.abs(a.car.progress-first.car.progress)-Math.abs(b.car.progress-first.car.progress)||a.id-b.id);
 return [first.id,...(others[0]?[others[0].id]:[])];
}

export function openingShot(race,focusIds=[]){
 const grid=[...race.entries].sort((a,b)=>a.grid-b.grid||a.id-b.id);
 const selected=[...new Set(focusIds)].filter(id=>race.entries.some(e=>e.id===id)).slice(0,2);
 const ids=selected.length?selected:[grid[0]?.id??0,...(grid[1]?[grid[1].id]:[])];
 const anchor=race.track.cameras?.find(camera=>camera.sectorId===race.track.sectors[0]?.id);
 return {id:`${race.track.trackId}:opening:${ids.join(':')}`,ids,mode:'chase',cameraId:anchor?.id,zoneId:anchor?.sectorId,scenic:false,reason:'ออกตัว · สู้กันตั้งแต่กริด',startedAt:0,holdUntil:OPENING_HOLD_SECONDS,opening:true,locked:selected.length>0};
}
export class StoryDirector {
 constructor(){this.reset();}
 reset(){this.shot={ids:[0],mode:'chase',reason:'ออกตัว',startedAt:0,holdUntil:0};this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.used=new Map();this.scenes=new Set();this.finishSession=null;this.sequence=0;return this;}
 lock(ids,{mode,reason}={}){this.locked=[...new Set(ids)].filter(Number.isInteger).slice(0,2);this.lockedMode=LOCK_MODES.has(mode)?mode:null;this.lockedReason=typeof reason==='string'&&reason.trim()?reason:'ล็อกช็อต';return this;}
 unlock(){this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.shot.holdUntil=0;return this;}
 frame(race){
  const rank=race.rank(),positions=this.shot.ids.map(id=>rank.findIndex(e=>e.id===id)+1).filter(p=>p>0).sort((a,b)=>a-b);
  // The camera keeps its original story key while the viewer sees current ranks.
  const finished=race.entries.filter(entry=>entry.status==='finished').length;
  return {...this.shot,displayReason:this.shot.finishSession?`เส้นชัย · เข้าแล้ว ${finished} / ${race.entries.length} คัน`:this.shot.livePositions?'ดวลอันดับ '+positions.join('–'):this.shot.reason};
 }
 finish(race,rules,rank){
  const laps=rules.laps??1,anchor=race.track.cameras?.find(camera=>camera.kind==='finish');
  if(!anchor)return null;
  const finished=rank.filter(entry=>entry.status==='finished'&&Number.isFinite(entry.finishTime)).sort((a,b)=>b.finishTime-a.finishTime||b.id-a.id);
  const approaching=rank.filter(entry=>active(entry)&&entry.car.lap+1>=laps&&entry.car.s>=race.track.length-finishApproachMetres(race.track));
  if(!this.finishSession&&!approaching.length&&!finished.length)return null;
  if(!this.finishSession)this.finishSession={id:`${race.track.trackId}:finish:${laps}`,mode:'finish',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:scenicCameraPlan(race.track,anchor),scenic:true,finishSession:true,startedAt:race.time,holdUntil:Number.MAX_SAFE_INTEGER,reason:'เส้นชัย · รับรถครบทุกอันดับ',locked:false,livePositions:false};
  const recent=finished.find(entry=>race.time-entry.finishTime<=1.25);
  let ids;
  if(approaching.length)ids=recent?[recent.id,approaching[0].id]:approaching.slice(0,2).map(entry=>entry.id);
  else ids=finished.slice(0,2).reverse().map(entry=>entry.id);
  if(!ids.length)ids=this.shot.ids;
  this.shot={...this.finishSession,ids,pendingIds:rank.filter(active).map(entry=>entry.id),finishedIds:finished.map(entry=>entry.id).reverse()};
  return this.frame(race);
 }
 nextScene(race,rank,lookAheadSeconds=0){
  const choices=[];
  for(const anchor of race.track.cameras??[]){
   if(anchor.kind==='finish')continue;
   const range=scenicCameraPlan(race.track,anchor),entries=rank.filter(entry=>active(entry)&&entry.car.s>=range.start-Math.max(0,entry.car.speed)*lookAheadSeconds&&entry.car.s<=range.end);
   for(const first of entries){
    if(first.car.lap===0&&anchor.sectorId===race.track.sectors[0]?.id)continue; // The opening already owns the first-lap grid view, including after a seek.
    const id=sceneKey(race.track,anchor,first.car.lap);if(this.scenes.has(id))continue;
    const selected=entries.filter(entry=>entry.car.lap===first.car.lap);
    choices.push({id,anchor,range,lap:first.car.lap,entries:selected,progress:first.car.progress});break;
   }
  }
  return choices.sort((a,b)=>b.progress-a.progress||a.anchor.station-b.anchor.station)[0]??null;
 }
 update(race,dt=0,events=[],rules={}){
  const available=this.locked?.filter(id=>race.entries.some(e=>e.id===id));
  if(available?.length){const mode=this.lockedMode??(available.length>1?'pair':'chase');this.shot={id:`locked:${mode}:${available.join(':')}`,ids:available,mode,reason:this.lockedReason,livePositions:false,locked:true};return this.frame(race);}
  const now=race.time;
  if(now<OPENING_HOLD_SECONDS){this.shot=openingShot(race);const anchor=race.track.cameras?.find(camera=>camera.id===this.shot.cameraId);if(anchor)this.scenes.add(sceneKey(race.track,anchor,0));return this.frame(race);}
  // The app renders the opening directly. Its first director update therefore
  // inherits that same grid story instead of inserting an unrelated close-up.
  if(!this.shot.id&&now<OPENING_HOLD_SECONDS+minimumStoryHold)this.shot=openingShot(race);
  const rank=race.rank(),ending=this.finish(race,rules,rank);if(ending)return ending;
  const scene=this.nextScene(race,rank);
  if(this.shot.scenic){
   const jumpZone=race.track.jump&&race.track.sectorAt(race.track.jump.start).id===this.shot.zoneId;
   const outcome=this.shot.mode==='junction'?'shortcut_exit':jumpZone?'landing':null;
   const outcomes=events.filter(event=>event.type===outcome&&event.sector===this.shot.zoneId&&event.time>=this.shot.startedAt&&event.time<=now);
   if(outcomes.length){const anchor=race.track.cameras.find(camera=>camera.id===this.shot.cameraId),limit=this.shot.startedAt+Math.max(4,Math.min(10,anchor?.hold??6))+3,grace=outcome==='landing'?.7:2.5;this.shot.holdUntil=Math.max(this.shot.holdUntil,Math.min(limit,Math.max(...outcomes.map(event=>event.time))+grace));}
  }
  if(this.shot.scenic&&now<this.shot.holdUntil){
   const passing=rank.filter(entry=>within(entry,this.shot.sceneRange,this.shot.sceneLap));
   if(passing.length){this.shot={...this.shot,ids:sceneIds(passing,this.shot.ids)};return this.frame(race);}
  }else if(now<this.shot.holdUntil&&(!scene||now-this.shot.startedAt<minimumStoryHold))return this.frame(race);
  if(scene){
   const {id,anchor,range,lap,entries}=scene;this.scenes.add(id);
   this.shot={id,ids:sceneIds(entries),mode:anchor.kind==='fork'?'junction':'trackside',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:range,sceneLap:lap,scenic:true,reason:race.track.sectors.find(sector=>sector.id===anchor.sectorId)?.name??'กล้องประจำสนาม',livePositions:false,startedAt:now,holdUntil:now+Math.max(4,Math.min(10,anchor.hold??6)),locked:false};
   return this.frame(race);
  }
  // Avoid inserting a fresh five-second close-up just before the leaders reach
  // the next feature. Keep the current story until the mounted view becomes
  // useful; otherwise the first jump or braking decision can already be over.
  if(!this.shot.scenic&&this.shot.id&&now-this.shot.startedAt>=minimumStoryHold&&this.shot.ids.some(id=>active(race.entries.find(entry=>entry.id===id)??{}))&&this.nextScene(race,rank,1.25)){
   this.shot={...this.shot,holdUntil:now+.25};return this.frame(race);
  }
  const candidates=[];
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
  this.shot={id:`${race.track.trackId}:action:${++this.sequence}`,ids:choice.ids,mode:choice.mode,reason:choice.reason,livePositions:!!choice.livePositions,startedAt:now,holdUntil:now+choice.hold,locked:false};
  this.used.set([...choice.ids].sort((a,b)=>a-b).join(':'),now);return this.frame(race);
 }
 trackFinish(race,a,b,laps=1){return Math.min(a.s,b.s)>race.track.length-FINISH_APPROACH_METRES&&Math.min(a.lap,b.lap)+1>=laps;}
}

// Frame both vehicles for close action; preserve the whole view for a distant split.
export function portraitFraming(entries,ids=[0]){
 const selected=ids.map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(selected.length<2)return {layout:'follow',ids:selected.map(e=>e.id),safe:{left:.12,right:.88,top:.12,bottom:.82}};
 const [a,b]=selected,distance=Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z),height=Math.abs(a.car.y-b.car.y);
 return {layout:distance>22||height>5?'wide':'pair',ids:selected.map(e=>e.id),distance,safe:{left:.12,right:.88,top:.12,bottom:.82}};
}
