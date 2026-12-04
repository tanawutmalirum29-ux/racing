// This director reads race state only. Camera choices never feed the simulation.
const active=e=>e.status==='active'||e.status==='ghost';
const LOCK_MODES=new Set(['chase','pair','junction','finish','side','trackside']);
export const OPENING_HOLD_SECONDS=3;
export const FINISH_APPROACH_METRES=190;
// The city block and the ridge's final bend hide the earlier approach from
// their fixed finish mounts. Saltline's open run-in can be established sooner.
export function finishApproachMetres(track){return 120;}
const minimumStoryHold=2.5;
const within=(entry,range,lap)=>active(entry)&&entry.car.lap===lap&&entry.car.s>=range.start&&entry.car.s<=range.end;
const sceneKey=(track,anchor,lap)=>`${track.trackId}:scene:${lap}:${anchor.id}`;

// These are presentation stations only: adding a camera never edits a road,
// checkpoint, saved course version or racing line. The original landmark
// stations now have neighbours so a long road is not one distant panorama.
const cameraNetworks=new WeakMap();
export function cameraStations(track){
 if(cameraNetworks.has(track))return cameraNetworks.get(track);
 const originals=(track.cameras??[]).map(camera=>({...camera}));
 const additions=track.trackId==='neon-rush'?[150,365,490,795,940,1245,1370,1735,1900,2160,2380]:
  track.trackId==='saltline-speedway'?[240,410,565,895,1005,1290,1650,1960,2115,2300,2420]:[310,610,745,1040,1160,1460,1580,1860,1960];
 const stations=[...originals,...additions.map(station=>{const sector=track.sectorAt(station),p=track.at(station),tunnel=sector.id==='tunnel';return {id:`relay-${Math.round(station)}`,sectorId:sector.id,station,offset:tunnel?0:-(p.width/2+4),height:tunnel?4.2:7,lookAhead:-24,hold:3.8,kind:'trackside',relay:true};})].sort((a,b)=>a.station-b.station);
 for(let i=0;i<stations.length;i++){
  const a=stations[i];if(a.kind==='finish')continue;
  const previous=stations[i-1]?.station??0,next=stations[i+1]?.station??track.length;
  a.coverageStart=Math.max(0,(previous+a.station)/2-20);
  a.coverageEnd=Math.min(track.length,(a.station+next)/2+20);
 }
 cameraNetworks.set(track,stations);return stations;
}

// One shared presentation range for a mounted camera and the director that
// calls it. Stations, including branch projections, come from the same course.
// The opening uses its continuous travelling camera; all other scenic views
// are scheduled when the pack is actually near the feature, not on a timer.
export function scenicCameraPlan(track,anchor){
 const scheduled=cameraStations(track).find(camera=>camera.id===anchor.id)??anchor;
 if(anchor.kind!=='finish'&&Number.isFinite(scheduled.coverageStart))return {start:scheduled.coverageStart,end:scheduled.coverageEnd};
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
 reset(){this.shot={ids:[0],mode:'chase',reason:'ออกตัว',startedAt:0,holdUntil:0};this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.used=new Map();this.scenes=new Set();this.finishSession=null;this.sequence=0;this.observation=null;this.lastCutAt=-Infinity;return this;}
 observe(view,race){this.observation={sceneId:view.sceneId,time:race.time,readableIds:view.readableIds??view.sceneVisibleIds??[],visibleIds:view.sceneVisibleIds??[],maximumBodyWidth:view.maximumBodyWidth??1};if(view.cameraCut)this.lastCutAt=race.time;return this;}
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
  if(!this.finishSession)this.finishSession={id:`${race.track.trackId}:finish:${laps}`,mode:'finish',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:scenicCameraPlan(race.track,anchor),scenic:true,finishSession:true,coverageFollow:true,startedAt:race.time,holdUntil:Number.MAX_SAFE_INTEGER,reason:'เส้นชัย',locked:false,livePositions:false};
  const remaining=rank.filter(active);
  if(finished.length&&remaining.length&&!approaching.length&&race.time-finished[0].finishTime>1.2){
   // A distant final racer still deserves a real shot. Preserve every recent
   // crossing first, then hand back to the surveyed camera covering that car;
   // return to the line as soon as the next arrival enters its approach.
   const lead=remaining[0],station=lead.car.s,choices=cameraStations(race.track).filter(camera=>camera.kind!=='finish').map(camera=>({camera,range:scenicCameraPlan(race.track,camera)})).filter(({range})=>station>=range.start&&station<=range.end);
   const receive=choices.sort((a,b)=>Math.abs(a.camera.station-station)-Math.abs(b.camera.station-station))[0];
   if(receive){const {camera,range}=receive,local=remaining.filter(entry=>within(entry,range,lead.car.lap));this.shot={...this.finishSession,id:`${this.finishSession.id}:await:${camera.id}`,mode:camera.kind==='fork'?'junction':'trackside',cameraId:camera.id,zoneId:camera.sectorId,sceneRange:range,sceneLap:lead.car.lap,finishSession:false,awaitingFinal:true,ids:sceneIds(local.length?local:[lead]),pendingIds:remaining.map(entry=>entry.id),finishedIds:finished.map(entry=>entry.id).reverse(),reason:'สู่เส้นชัย'};return this.frame(race);}
  }
  const recent=finished.find(entry=>race.time-entry.finishTime<=1.25);
  let ids;
  if(approaching.length)ids=recent?[recent.id,approaching[0].id]:approaching.slice(0,2).map(entry=>entry.id);
  else ids=finished.slice(0,2).reverse().map(entry=>entry.id);
  if(!ids.length)ids=this.shot.ids;
  const pending=rank.filter(active),lastFinisher=finished[0],postFinishSeconds=race.presentation?.postFinishSeconds??race.postFinishSeconds??0;
  this.shot={...this.finishSession,ids,pendingIds:pending.map(entry=>entry.id),finishedIds:finished.map(entry=>entry.id).reverse(),finishFocusId:pending.length===1?pending[0].id:null,presentationTime:race.presentationTime??race.time+postFinishSeconds,lastFinishTime:lastFinisher?.finishTime??null};
  return this.frame(race);
 }
 nextScene(race,rank,lookAheadSeconds=0){
  const choices=[];
  for(const anchor of cameraStations(race.track)){
   if(anchor.kind==='finish')continue;
   const range=scenicCameraPlan(race.track,anchor),entries=rank.filter(entry=>active(entry)&&entry.car.s>=range.start-Math.max(0,entry.car.speed)*lookAheadSeconds&&entry.car.s<=range.end);
   for(const first of entries){
    if(first.car.lap===0&&anchor.id===race.track.cameras?.[0]?.id)continue;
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
  // Let a genuine obstruction recovery settle before calling the next
  // camera; otherwise two individually valid cuts can look like a flicker.
  if(!this.shot.scenic&&this.shot.id&&now-this.lastCutAt<.55)return this.frame(race);
  // A mount hands the action to its neighbour as the pack travels, instead of
  // extending a wide shot until every distant tail car exits a whole district.
  const currentObservation=this.observation&&this.observation.sceneId===this.shot.id&&now-this.observation.time<.6?this.observation:null;
  if(this.shot.scenic&&currentObservation?.visibleIds.length&&now-this.lastCutAt<.55){
   const passing=rank.filter(entry=>within(entry,this.shot.sceneRange,this.shot.sceneLap));
   if(passing.length){this.shot={...this.shot,ids:sceneIds(passing,this.shot.ids)};return this.frame(race);}
  }
  const staleView=currentObservation&&(!currentObservation.readableIds.length||currentObservation.maximumBodyWidth<.022);
  const leader=rank.find(active),leaving=this.shot.scenic&&leader&&leader.car.lap===this.shot.sceneLap&&(leader.car.s>this.shot.sceneRange.end-28||scene&&leader.car.s>=Math.max(this.shot.sceneRange.start+45,scene.range.start+3));
  if(this.shot.scenic&&(staleView||leaving)&&now-this.shot.startedAt>.85)this.shot.holdUntil=now;
  if(this.shot.scenic&&now<this.shot.holdUntil){
   const passing=rank.filter(entry=>within(entry,this.shot.sceneRange,this.shot.sceneLap));
   if(passing.length){this.shot={...this.shot,ids:sceneIds(passing,this.shot.ids)};return this.frame(race);}
  }else if(now<this.shot.holdUntil&&(!scene||now-this.shot.startedAt<minimumStoryHold))return this.frame(race);
  if(scene){
   const {id,anchor,range,lap,entries}=scene;this.scenes.add(id);
   this.shot={id,ids:sceneIds(entries),mode:anchor.kind==='fork'?'junction':'trackside',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:range,sceneLap:lap,scenic:true,coverageFollow:true,reason:race.track.sectors.find(sector=>sector.id===anchor.sectorId)?.name??'กล้องประจำสนาม',livePositions:false,startedAt:now,holdUntil:now+Math.max(2,Math.min(4.5,anchor.hold??3.8)),locked:false};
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
 trackFinish(race,a,b,laps=1){return Math.min(a.s,b.s)>race.track.length-finishApproachMetres(race.track)&&Math.min(a.lap,b.lap)+1>=laps;}
}

// Frame both vehicles for close action; preserve the whole view for a distant split.
export function portraitFraming(entries,ids=[0]){
 const selected=ids.map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(selected.length<2)return {layout:'follow',ids:selected.map(e=>e.id),safe:{left:.12,right:.88,top:.12,bottom:.82}};
 const [a,b]=selected,distance=Math.hypot(a.car.x-b.car.x,a.car.z-b.car.z),height=Math.abs(a.car.y-b.car.y);
 return {layout:distance>22||height>5?'wide':'pair',ids:selected.map(e=>e.id),distance,safe:{left:.12,right:.88,top:.12,bottom:.82}};
}
