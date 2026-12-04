// This director reads race state only. Camera choices never feed the simulation.
import {scenarioBeat} from './scenarios.mjs';
const active=e=>e.status==='active'||e.status==='ghost';
const LOCK_MODES=new Set(['chase','pair','junction','finish','side','trackside']);
export const OPENING_HOLD_SECONDS=3;
export const FINISH_APPROACH_METRES=190;
// The city block and the ridge's final bend hide the earlier approach from
// their fixed finish mounts. Saltline's open run-in can be established sooner.
export function finishApproachMetres(track){return 120;}
export const MINIMUM_FIELD_HOLD_SECONDS=3;
export const NORMAL_FIELD_HOLD_SECONDS=4.8;
// Fixed physics steps can leave a nominal deadline a few trillionths short.
// Do not add a whole render frame to every hold and accumulate cadence drift.
const beforeTime=(time,deadline)=>time+1e-10<deadline;
// Held optics authored against the actual episode's road, gantries and cars.
// Low rails pass below the signs; no reactive lift or zoom interrupts a duel.
const RACE_ONE_RAILS=Object.freeze({
 'launch-duel':{behind:16,height:3,offset:-5,fov:58},
 'brake-counter':{behind:-17,height:4,offset:4,fov:56},
 'sky-merge':{behind:18,height:3.5,offset:-4,fov:56},
 'bridge-attack':{behind:-16,height:3.5,offset:-4,fov:58},
 'descent-fight':{behind:21,height:5,offset:0,fov:58},
 'harbor-pressure':{behind:-18,height:3.5,offset:-4,fov:58},
 'cargo-gamble':{behind:21,height:3,offset:2.5,fov:58},
 'final-sprint':{behind:-18,height:5,offset:5,fov:58}
});
// End a travelling insert where its next road camera can receive a full
// readable passage. The jump needs a little more air; the cargo insert gives
// the approach camera time to establish the two routes before the tunnel.
const RACE_ONE_SHOT_SECONDS=Object.freeze({'launch-duel':6,'brake-counter':3.6,'sky-merge':4.5,'bridge-attack':4.2,'harbor-pressure':3.6,'cargo-gamble':4});
const trackingDuration=(race,beat)=>race.scenario?.version===1?({'bridge-attack':5.2,'cargo-gamble':3}[beat.id]??NORMAL_FIELD_HOLD_SECONDS):(RACE_ONE_SHOT_SECONDS[beat.id]??NORMAL_FIELD_HOLD_SECONDS);
// Hold the bridge exit while the trailing cars land. Its next useful wide
// view is the hairpin; a brief intermediate crest shot only makes them tiny.
const minimumFieldHold=(race,shot)=>{
 if(race.scenario?.id==='race-one'){
  if(shot.cameraId==='relay-1245')return 4.4;
  // Let the whole pack leave the covered section. A redundant portal shot
  // would consume the final duel's screen time just before its actual pass.
  if(race.scenario.version>=2&&shot.cameraId==='tunnel-duel')return 4.8;
 }
 return MINIMUM_FIELD_HOLD_SECONDS;
};
const within=(entry,range,lap)=>active(entry)&&entry.car.lap===lap&&entry.car.s>=range.start&&entry.car.s<=range.end;
const sceneKey=(track,anchor,lap)=>`${track.trackId}:scene:${lap}:${anchor.id}`;

// These are presentation stations only: adding a camera never edits a road,
// checkpoint, saved course version or racing line. The original landmark
// stations now have neighbours so a long road is not one distant panorama.
const cameraNetworks=new WeakMap();
export function cameraStations(track){
 if(cameraNetworks.has(track))return cameraNetworks.get(track);
 const originals=(track.cameras??[]).map(camera=>({...camera}));
 const additions=track.trackId==='neon-rush'?[150,365,490,795,940,1245,1370,1645,1735,1900,2045,2160,2310,2380]:
  track.trackId==='saltline-speedway'?[240,410,565,895,1005,1290,1650,1960,2115,2300,2420]:[310,610,745,1040,1160,1460,1580,1860,1960];
 const stations=[...originals,...additions.map(station=>{const sector=track.sectorAt(station),p=track.at(station),tunnel=sector.id==='tunnel';return {id:`relay-${Math.round(station)}`,sectorId:sector.id,station,offset:tunnel?0:-(p.width/2+4),height:tunnel?4.2:7,lookAhead:-24,hold:3.8,kind:'trackside',relay:true};})].sort((a,b)=>a.station-b.station);
 for(let i=0;i<stations.length;i++){
  const a=stations[i];if(a.kind==='finish')continue;
  const previous=stations[i-1]?.station??0,next=stations[i+1]?.station??track.length;
  a.coverageStart=Math.max(0,(previous+a.station)/2-65);
  a.coverageEnd=Math.min(track.length,(a.station+next)/2+65);
 }
 if(track.trackId==='neon-rush'){
  // Curved streets and the covered Metro need distinct sightline corridors.
  // Extending a lens across both sides of a bend creates an empty view through
  // walls; these are physical road intervals, independent of today's racers.
  const corridors={'launch-grid':[0,185],'relay-150':[95,356],'ramp-pads':[130,400],'relay-365':[300,490],'relay-490':[410,605],'sky-choice':[575,735],'relay-795':[680,905],'relay-940':[845,1040],'bridge-jump':[1000,1220],'relay-1245':[1205,1380],'relay-1370':[1290,1465],'hairpin-merge':[1410,1635],'relay-1645':[1600,1715],'relay-1735':[1685,1820],'relay-1900':[1760,1995],'relay-2045':[1970,2080],'cargo-result':[2040,2150],'relay-2160':[2100,2210],'tunnel-duel':[2180,2300],'relay-2310':[2270,2370],'relay-2380':[2345,2455]};
  for(const camera of stations)if(corridors[camera.id])[camera.coverageStart,camera.coverageEnd]=corridors[camera.id];
  const optics={
   'relay-150':{station:340,offset:-8,height:8,target:[65,10,-255],fov:13},
   'relay-365':{eye:[75,40,-263.6],target:[223.10486883261842,26,-250.2520674451181],fov:16},
   'relay-490':{eye:[247.076546404857,57.55535647004329,-63.53602922361419],target:[290.34206285687685,28.28553888367959,-195.71984640919868],fov:28},
   'sky-choice':{station:650,offset:-40,height:42,target:[284.0610368310647,28.443524998850464,-68.6852962380814],fov:50.7},
   'relay-795':{eye:[260.3070635681295,49.5349110944977,-81.66201281142028],target:[302.031667900241,28.532308333113114,59.971091437575296],fov:32.47},
   'relay-940':{eye:[295.3979668120855,57.65994512819679,56.96625254490387],target:[296.6842937139108,28.430214281257957,187.9898152678876],fov:35},
   'relay-1245':{station:1180,offset:-8,height:14,target:[-12.108546459962263,22.380477379077302,254.43274381094534],fov:15},
   'relay-1645':{station:1550,offset:8,height:56,target:[-79.43266586334201,5.399426287489575,181.87408248327102],fov:40.2},
   'relay-1735':{station:1630,offset:-24,height:56,target:[-126.84358708157991,1.4516899829878362,129.78970065635363],fov:33.43}
  };
  for(const camera of stations)if(optics[camera.id])camera.optics=optics[camera.id];
  const lenses={'ramp-pads':.92,'bridge-jump':.82,'hairpin-merge':.8,'relay-1900':.8};
  for(const camera of stations)if(lenses[camera.id])camera.lensScale=lenses[camera.id];
 }
 if(track.trackId==='saltline-speedway')for(const camera of stations){
  if(camera.id==='service-choice'){camera.coverageStart=1430;camera.coverageEnd=1600;}
  const lenses={'relay-240':.72,'relay-1290':.74,'service-choice':.65};
  if(lenses[camera.id])camera.lensScale=lenses[camera.id];
 }
 if(track.trackId==='terrace-switchback')for(const camera of stations){
  if(camera.id==='relay-310'){
   const aim=track.at(250);camera.coverageStart=165;camera.coverageEnd=354;
   camera.optics={station:360,offset:0,height:14,target:[aim.x,aim.height+.9,aim.z],fov:13};
  }
  if(camera.id==='brake-one'){
   camera.coverageStart=300;
   // Receive the U-bend from its outside tower. The former shallow view
   // looked across the inner rock/pine island and hid the racing surface.
   camera.optics={station:400,offset:40,height:50,target:[215,36,-155],fov:38};
  }
  // Preserve these approved field views when newly registered pine crowns
  // change a survey's score. Their visible roadway remains clear; occluded
  // individual cars are still excluded by the exact scenery triangles.
  if(camera.id==='relay-1460')camera.optics={eye:[-98.96656638032157,9.995828512969918,105.76721072209254],target:[82.50600822193161,9.489386235805341,103.14517533383525],fov:12};
  if(camera.id==='relay-1860')camera.optics={eye:[-255.89164420066874,22.799999999999997,-191.17107951438442],target:[-234.15713042923326,1.8967547611260698,7.205453399453596],fov:0.33923399891989586*180/Math.PI};
  if(camera.id==='lookout-wide'){camera.coverageStart=1600;camera.coverageEnd=1785;}
  const lenses={'relay-745':.78,'two-lines':.78};
  if(lenses[camera.id])camera.lensScale=lenses[camera.id];
 }
 cameraNetworks.set(track,stations);return stations;
}

// One shared presentation range for a mounted camera and the director that
// calls it. Stations, including branch projections, come from the same course.
// A camera observes this fixed piece of roadway. Passing cars never change
// its eye, target or lens; the director receives the next useful road view.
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
 return {id:`${race.track.trackId}:opening`,ids,mode:'trackside',cameraId:anchor?.id,zoneId:anchor?.sectorId,sceneRange:{start:0,end:185},sceneLap:0,scenic:true,worldFixed:true,reason:'ออกตัว',startedAt:0,holdUntil:OPENING_HOLD_SECONDS,opening:true,locked:selected.length>0};
}
export class StoryDirector {
 constructor(){this.reset();}
 reset(){this.shot={ids:[0],mode:'trackside',reason:'ออกตัว',startedAt:0,holdUntil:0};this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.preferenceChanged=false;this.used=new Map();this.scenes=new Set();this.trackingBeats=new Set();this.lastTrackingEnd=-Infinity;this.finishSession=null;this.sequence=0;this.observation=null;this.lastCutAt=-Infinity;return this;}
 observe(view,race){this.observation={sceneId:view.sceneId,time:race.time,readableIds:view.readableIds??view.sceneVisibleIds??[],visibleIds:view.sceneVisibleIds??[],maximumBodyWidth:view.maximumBodyWidth??1};if(view.cameraCut)this.lastCutAt=race.time;return this;}
 lock(ids,{mode,reason}={}){const next=[...new Set(ids)].filter(Number.isInteger).slice(0,2),nextMode=LOCK_MODES.has(mode)?mode:null;this.preferenceChanged=!nextMode&&(this.lockedMode!==nextMode||next.join(':')!==this.locked?.join(':'));this.locked=next;this.lockedMode=nextMode;this.lockedReason=typeof reason==='string'&&reason.trim()?reason:'ล็อกช็อต';return this;}
 unlock(){this.locked=null;this.lockedMode=null;this.lockedReason='ล็อกช็อต';this.preferenceChanged=true;this.shot.holdUntil=0;return this;}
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
  // The authored final duel remains on its rail until the line receiver is
  // ready. A short run-in still shows every crossing before the parked field.
  const approach=race.scenario?.id==='race-one'?(race.scenario.version>=2?28:35):finishApproachMetres(race.track);
  const approaching=rank.filter(entry=>active(entry)&&entry.car.lap+1>=laps&&entry.car.s>=race.track.length-approach);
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
   const range=scenicCameraPlan(race.track,anchor),receive=range.start+(this.shot.opening?0:Math.min(30,(range.end-range.start)*.15)),entries=rank.filter(entry=>active(entry)&&entry.car.s>=receive-Math.max(0,entry.car.speed)*lookAheadSeconds&&entry.car.s<=range.end);
   for(const first of entries){
    if(first.car.lap===0&&anchor.id===race.track.cameras?.[0]?.id)continue;
    const id=sceneKey(race.track,anchor,first.car.lap);if(this.scenes.has(id))continue;
    const selected=entries.filter(entry=>entry.car.lap===first.car.lap);
    if(this.shot.scenic&&!this.shot.opening&&first.car.lap===this.shot.sceneLap&&range.end<=this.shot.sceneRange.end+1)continue;
    choices.push({id,anchor,range,lap:first.car.lap,entries:selected,preferred:Number(first.id===this.locked?.[0]),progress:first.car.progress});break;
   }
  }
  return choices.sort((a,b)=>b.preferred-a.preferred||b.progress-a.progress||b.range.end-a.range.end)[0]??null;
 }
 authoredTracking(race,rank){
  if(!race.scenario)return null;
  const now=race.time,beat=scenarioBeat(race),tunnel=race.track.sectors.find(sector=>sector.id==='tunnel');
  const exitClearance=(this.shot.beatId??beat?.id)==='final-sprint'?25:100;
  const clearRoad=entries=>entries.length&&entries.every(entry=>active(entry)&&(!tunnel||entry.car.s<tunnel.start-115||entry.car.s>tunnel.end+exitClearance));
  if(this.shot.cinematicTracking){
   const entries=this.shot.ids.map(id=>race.entries.find(entry=>entry.id===id)).filter(Boolean);
   const observed=this.observation?.sceneId===this.shot.id&&now-this.observation.time<.6?this.observation:null;
   const readable=!observed||observed.readableIds.length>0;
   // The moving camera explains one duel, then returns to a road receiver.
   // It is not a persistent lock on the winner or an endlessly orbiting car.
   if(clearRoad(entries)&&readable&&beforeTime(now,this.shot.holdUntil))return this.frame(race);
   this.lastTrackingEnd=now;this.shot={ids:entries.map(entry=>entry.id),mode:'trackside',startedAt:now,holdUntil:0};this.observation=null;return null;
  }
  // The tunnel receiver may hold trailing cars longer, but the final duel
  // receives directly once both leaders clear the roof and the shot has
  // had its normal minimum dwell. Waiting for its extended field hold can
  // insert an empty portal shot and spend the whole remaining run-in there.
  const fieldHold=beat?.id==='final-sprint'&&this.shot.cameraId==='tunnel-duel'?MINIMUM_FIELD_HOLD_SECONDS:minimumFieldHold(race,this.shot);
  if(!beat||!['side','pair','chase'].includes(beat.camera)||this.trackingBeats.has(beat.id)||beforeTime(now-this.lastTrackingEnd,MINIMUM_FIELD_HOLD_SECONDS)||beforeTime(now-(this.shot.startedAt??0),fieldHold))return null;
  // The jump is GOLDEN's close-up. The adjacent fixed bridge shot explains
  // the other route; stretching one moving lens across both hid the jump.
  const featured=beat.id==='bridge-attack'?beat.ids.slice(0,1):beat.ids;
  const entries=featured.map(id=>race.entries.find(entry=>entry.racerId===id||entry.id===id)).filter(Boolean);
  if(!clearRoad(entries)||entries.some(entry=>entry.car.roadId!==entries[0].car.roadId))return null;
  const spread=entries.length>1?Math.hypot(entries[0].car.x-entries[1].car.x,entries[0].car.z-entries[1].car.z):0;
  if(spread>25||entries.some(entry=>Math.abs(entry.car.y-entries[0].car.y)>6))return null;
  this.trackingBeats.add(beat.id);
  const ids=entries.map(entry=>entry.id);
  this.shot={id:`${race.track.trackId}:story:${beat.id}`,cameraId:`follow-${beat.id}`,beatId:beat.id,ids,mode:beat.camera,cinematicTracking:true,trackingOptics:{...RACE_ONE_RAILS[beat.id]},actionCue:{title:beat.title,ids:[...ids],beatId:beat.id},scenic:false,worldFixed:false,reason:beat.title,livePositions:false,startedAt:now,holdUntil:now+trackingDuration(race,beat),locked:false};
  return this.frame(race);
 }
 update(race,dt=0,events=[],rules={}){
  const available=this.locked?.filter(id=>race.entries.some(e=>e.id===id));
  if(available?.length&&this.lockedMode){const mode=this.lockedMode;this.shot={id:`locked:${mode}:${available.join(':')}`,ids:available,mode,reason:this.lockedReason,livePositions:false,locked:true};return this.frame(race);}
  const now=race.time;
  if(now<OPENING_HOLD_SECONDS){this.shot=openingShot(race,available??[]);const anchor=race.track.cameras?.find(camera=>camera.id===this.shot.cameraId);if(anchor)this.scenes.add(sceneKey(race.track,anchor,0));this.preferenceChanged=false;return this.frame(race);}
  if(this.preferenceChanged){this.scenes.clear();this.shot={ids:available??[],mode:'trackside',startedAt:now,holdUntil:0};this.observation=null;this.preferenceChanged=false;}
  // The countdown and launch use one installed start camera. The first
  // director update continues that exact view instead of adding a chase shot.
  if(!this.shot.id&&now<OPENING_HOLD_SECONDS+MINIMUM_FIELD_HOLD_SECONDS)this.shot=openingShot(race,available??[]);
  const official= race.rank(),preferred=official.find(entry=>entry.id===available?.[0]&&active(entry)),rank=preferred?[preferred,...official.filter(entry=>entry!==preferred)]:official;
  const ending=this.finish(race,rules,rank);if(ending)return ending;
  const tracking=this.authoredTracking(race,rank);if(tracking)return tracking;
  const scene=this.nextScene(race,rank);
  const currentObservation=this.observation&&this.observation.sceneId===this.shot.id&&now-this.observation.time<.6?this.observation:null;
  const elapsed=now-(this.shot.startedAt??0),passing=this.shot.scenic?rank.filter(entry=>within(entry,this.shot.sceneRange,this.shot.sceneLap)):[];
  const leader=rank.find(active),leaving=this.shot.scenic&&leader&&leader.car.lap===this.shot.sceneLap&&leader.car.s>this.shot.sceneRange.end-24;
  const empty=currentObservation&&!(race.scenario?currentObservation.readableIds:currentObservation.visibleIds).length;
  const lineSoon=leader&&leader.car.lap+1>=(rules.laps??1)&&leader.car.s>=race.track.length-finishApproachMetres(race.track)-Math.max(0,leader.car.speed)*MINIMUM_FIELD_HOLD_SECONDS;
  if(this.shot.scenic&&(currentObservation?.visibleIds.length||!currentObservation)&&lineSoon){
   const visible=passing.length?passing:currentObservation?rank.filter(e=>currentObservation.visibleIds.includes(e.id)):rank.filter(active);
   this.shot={...this.shot,ids:sceneIds(visible,this.shot.ids)};return this.frame(race);
  }
  // Normal programme beats last about five seconds. A clear receiving shot
  // may arrive earlier at the end of a road interval, but never as a stream
  // of sub-second corrections to keep a moving car centred.
  // A fresh replay seek can join an installation just as its last car leaves.
  // Its minimum on-air hold must not retain an observed empty road when the
  // next fixed installation is ready to receive the field.
  if(this.shot.scenic&&passing.length&&(!scene||beforeTime(elapsed,minimumFieldHold(race,this.shot))&&!empty||!this.shot.opening&&beforeTime(elapsed,NORMAL_FIELD_HOLD_SECONDS)&&!leaving&&!empty)){
   this.shot={...this.shot,ids:sceneIds(passing,available?.length?available:this.shot.ids)};return this.frame(race);
  }
  if(scene){
   const {id,anchor,range,lap,entries}=scene;this.scenes.add(id);
   this.shot={id,ids:sceneIds(entries,available??[]),preferredIds:available??[],mode:anchor.kind==='fork'?'junction':'trackside',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:range,sceneLap:lap,scenic:true,worldFixed:true,reason:race.track.sectors.find(sector=>sector.id===anchor.sectorId)?.name??'กล้องประจำสนาม',livePositions:false,startedAt:now,holdUntil:now+NORMAL_FIELD_HOLD_SECONDS,locked:false};
   return this.frame(race);
  }
  // No event-scored chase fallback: a replay seek or a widely spread field
  // still receives an installed camera on its actual road section.
  if(this.shot.scenic&&passing.length){this.shot={...this.shot,ids:sceneIds(passing,this.shot.ids)};return this.frame(race);}
  const focus=rank.find(active)??rank[0],anchor=cameraStations(race.track).filter(a=>a.kind!=='finish').sort((a,b)=>Math.abs(a.station-focus.car.s)-Math.abs(b.station-focus.car.s))[0];
  const range=scenicCameraPlan(race.track,anchor),id=sceneKey(race.track,anchor,focus.car.lap);
  this.scenes.add(id);this.shot={id,ids:[focus.id],mode:'trackside',cameraId:anchor.id,zoneId:anchor.sectorId,sceneRange:range,sceneLap:focus.car.lap,scenic:true,worldFixed:true,reason:'กล้องประจำสนาม',startedAt:now,holdUntil:now+NORMAL_FIELD_HOLD_SECONDS,locked:false};return this.frame(race);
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
