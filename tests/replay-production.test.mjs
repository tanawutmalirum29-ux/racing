import test from 'node:test';
import assert from 'node:assert/strict';
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay,raceRules,buildHighlights} from '../game/replay.mjs';
import {StoryDirector,portraitFraming,cameraStations} from '../game/story-director.mjs';
import {createEpisode,nextEpisodeRace,recordEpisodeResult,episodeStandings,restoreEpisode,compareShortcut} from '../game/production.mjs';

const finish=race=>race.rank().map(e=>[e.id,e.finishTime]);
function runRace(race,rules,observe=()=>{}){while(!race.done&&race.time<180){race.step(DT,rules);observe(race);}assert.ok(race.done);return race;}

test('replay seeking, serialized checkpoints and presentation changes preserve finish ticks',()=>{
 const track=new Track(),rules={intensity:.7,laps:1,drift:true,boost:true,technique:'auto'},race=new Race(track).reset(6,3,.7);race.start();
 const replay=new RaceReplay(track,{rules}).begin(race),director=new StoryDirector();
 runRace(race,rules,r=>{replay.record(r);director.update(r,DT,replay.events.slice(-16));portraitFraming(r.entries,director.shot.ids);});
 const result=finish(race),again=runRace(replay.seek(17.275),rules);assert.deepEqual(finish(again),result);
 const back=RaceReplay.importJSON(track,replay.exportJSON());assert.deepEqual(finish(back.seek(replay.duration)),result);
 assert.ok(back.events.some(e=>e.type==='finish'));assert.ok(back.events.some(e=>e.type==='shortcut_enter'));assert.ok(back.frames.length<Math.ceil(replay.duration/2)+3);
 // Real 0.5.0 seed 3 regression: VENOM spends 3.65 quiet seconds inside the
 // cut, exceeding the generic event gap. Its entry and exit must still be one
 // playable highlight from before the decision through the post-merge outcome.
 const entry=back.events.find(e=>e.type==='shortcut_enter'),exit=back.events.find(e=>e.type==='shortcut_exit'&&e.cars[0]===entry.cars[0]&&e.details.from===entry.details.to&&e.time>entry.time);
 const decision=back.events.findLast(e=>e.type==='route-decision'&&e.cars[0]===entry.cars[0]&&e.details.roadId===entry.details.to&&e.time<entry.time);
 assert.ok(exit.time-entry.time>2.5);
 const journey=back.highlights().find(s=>s.events.includes(entry.id)&&s.events.includes(exit.id));
 assert.ok(journey,'same live seed must retain the full shortcut story');
 assert.deepEqual(journey.cars,entry.cars);assert.equal(journey.details.roadId,entry.details.to);
 assert.ok(journey.start<=decision.time-3+DT);assert.ok(journey.end>=exit.after.time);
 assert.deepEqual(journey.outcome,exit.after);assert.equal(journey.story.entryEvent,entry.id);assert.equal(journey.story.exitEvent,exit.id);
 assert.deepEqual(raceRules({...rules,camera:'orbit',quality:'low',timeScale:2,musicVolume:0}),raceRules(rules));
 assert.throws(()=>RaceReplay.restore(track,{...replay.save(),metadata:{...replay.metadata,gameVersion:'different'}}),/version/);
 assert.throws(()=>RaceReplay.restore(track,{...replay.save(),metadata:{...replay.metadata,trackVersion:999}}),/version/);
});

test('physical passes require the same road; branch projection order changes cannot count',()=>{
 const track=new Track(),race=new Race(track).reset(2,1),replay=new RaceReplay(track).begin(race);
 function place(e,s,road=track){const p=road.at(s);Object.assign(e.car,{x:p.x,z:p.z,y:p.height,roadId:road.id,roadS:s,s:track.station(road,s),progress:track.station(road,s),speed:25,lap:0});}
 function step(){race.time+=DT;replay.record(race,[]);}
 place(race.entries[0],100);place(race.entries[1],108);step();step();
 place(race.entries[0],113);place(race.entries[1],108);step();assert.equal(replay.events.filter(e=>e.type==='overtake').length,1);
 place(race.entries[0],550);place(race.entries[1],5,track.branches[0]);step();
 place(race.entries[0],575);place(race.entries[1],25,track.branches[0]);step();assert.equal(replay.events.filter(e=>e.type==='overtake').length,1);
});

test('continuing a saved race preserves event cooldowns, passing history and complete sector splits',()=>{
 const track=new Track(),rules={intensity:.86,laps:1},race=new Race(track).reset(6,307,.86);race.start();const original=new RaceReplay(track,{rules}).begin(race);
 for(let i=0;i<120*19+1;i++){race.step(DT,rules);original.record(race);}
 const resumed=RaceReplay.importJSON(track,original.exportJSON()),second=resumed.seek(resumed.duration);
 for(let i=0;i<120*18;i++){race.step(DT,rules);original.record(race);second.step(DT,rules);resumed.record(second);}
 assert.deepEqual(second.save(),race.save());assert.deepEqual(resumed.timeline(),original.timeline());
 const invalid=original.save();invalid.observer.previous[0][1].speed+=1;assert.throws(()=>RaceReplay.restore(track,invalid),/pose mismatch/);
 assert.throws(()=>raceRules({boost:'false'}),/rule/);
});

test('a replay begun from a legacy mid-race save exposes its actual available start',()=>{
 const track=new Track(),race=new Race(track).reset(2,7);race.start();for(let i=0;i<120*10;i++)race.step(DT,{laps:1});
 const replay=new RaceReplay(track).begin(race);for(let i=0;i<120*8;i++){race.step(DT,{laps:1});replay.record(race);}
 assert.equal(replay.startTime,10);assert.ok(Math.abs(replay.seek(0).time-10)<1e-8);assert.equal(replay.timeline().startTime,10);assert.ok(replay.highlights().length>0);assert.ok(replay.highlights().every(shot=>shot.start>=10));
});

test('finish stories include a 50 ms battle for positions five and six',()=>{
 const track=new Track(),race=new Race(track).reset(6,307),replay=new RaceReplay(track).begin(race);
 for(let id=0;id<4;id++){race.entries[id].status='finished';race.entries[id].finishTime=DT;}
 race.time=DT;replay.record(race,[]);race.time+=DT;race.entries[4].finishTime=race.time;race.entries[4].status='finished';replay.record(race,[]);
 for(let tick=0;tick<6;tick++){race.time+=DT;if(tick===5){race.entries[5].finishTime=race.time;race.entries[5].status='finished';race.done=true;}replay.record(race,[]);}
 const event=replay.events.find(e=>e.type==='close_finish'&&e.cars.includes(4)&&e.cars.includes(5));assert.ok(event);assert.ok(Math.abs(event.details.gapSeconds-.05)<1e-10);assert.deepEqual(event.details.positions,[5,6]);
 assert.equal(event.sector,track.sectorAt(track.length-.01).id);
 const shot=replay.highlights().find(s=>s.types.includes('close_finish')&&s.relatedCars.includes(5));assert.ok(shot);assert.equal(shot.start,0);
 const director=new StoryDirector();director.lock([4,5]);assert.deepEqual(director.update(race,DT,replay.events).ids,[4,5]);
});

test('shots combine related events with three seconds of context and a held director view',()=>{
 const events=[{id:'a',time:10,type:'shortcut_enter',title:'ทางแยก',cars:[1],sector:'bridge',weight:7},{id:'b',time:11,type:'nitro',title:'ไนโตร',cars:[1],sector:'bridge',weight:4},{id:'c',time:11.5,type:'overtake',title:'แซง',cars:[1,3],sector:'bridge',weight:9}];
 const shots=buildHighlights(events,30);assert.equal(shots.length,1);assert.equal(shots[0].start,7);assert.equal(shots[0].end,15.5);assert.deepEqual(shots[0].cars,[1,3]);
 const race=new Race(new Track()).reset(6,7);race.time=11.5;const director=new StoryDirector(),a=director.update(race,DT,events);race.time+=1;const b=director.update(race,DT,[]);for(const key of ['id','cameraId','mode','startedAt','holdUntil','worldFixed'])assert.deepEqual(b[key],a[key],'a subject badge handoff does not replace the held field view');
 const pairs=portraitFraming([{id:0,car:{x:0,y:0,z:0}},{id:1,car:{x:0,y:0,z:80}}],[0,1]);assert.equal(pairs.layout,'wide');
});

test('shortcut stories pair the exact visit across quiet gaps, competing cars and later laps',()=>{
 const event=(id,time,type,car,details={})=>({id,time,type,title:type,cars:[car],sector:'junction',weight:type==='shortcut_exit'?8:7,details,after:{time:time+3,cars:[{id:car,road:type==='shortcut_exit'?'main':details.to}]}});
 const events=[
  event('decision',10,'route-decision',1,{roadId:'cut-a',choice:'cut'}),
  event('enter-1',13,'shortcut_enter',1,{from:'main',to:'cut-a'}),
  event('enter-2',14,'shortcut_enter',2,{from:'main',to:'cut-a'}),
  event('exit-2',20,'shortcut_exit',2,{from:'cut-a',to:'main'}),
  event('unmatched',25,'shortcut_exit',3,{from:'cut-a',to:'main'}),
  event('exit-1',35,'shortcut_exit',1,{from:'cut-a',to:'main'}),
  event('enter-b',41,'shortcut_enter',1,{from:'main',to:'cut-b'}),
  event('exit-b',44,'shortcut_exit',1,{from:'cut-b',to:'main'}),
  event('enter-next-lap',70,'shortcut_enter',1,{from:'main',to:'cut-a'}),
  event('exit-next-lap',75,'shortcut_exit',1,{from:'cut-a',to:'main'})
 ];
 const shots=buildHighlights(events,90),routes=shots.filter(s=>s.story?.kind==='shortcut');
 assert.equal(routes.length,4);
 const first=routes.find(s=>s.story.entryEvent==='enter-1');
 assert.equal(first.start,7);assert.equal(first.end,39);assert.equal(first.story.exitEvent,'exit-1');assert.deepEqual(first.cars,[1]);assert.deepEqual(first.outcome,events.find(e=>e.id==='exit-1').after);
 assert.ok(!first.events.includes('exit-2'));assert.ok(!first.events.includes('enter-b'));
 const again=routes.find(s=>s.story.entryEvent==='enter-next-lap');assert.equal(again.story.decisionEvent,null);assert.equal(again.start,67);assert.equal(again.end,79);
 assert.ok(shots.some(s=>s.events.includes('unmatched')),'a mid-race archive may have an exit without its entry');
 assert.ok(!routes.some(s=>s.events.includes('unmatched')),'never invent an earlier visit for that exit');
});

test('locked highlight cameras retain junction and finish modes through physics updates',()=>{
 const track=new Track(),rules={laps:1,intensity:.7},race=new Race(track).reset(6,3,.7),control=new Race(track).reset(6,3,.7),director=new StoryDirector();race.start();control.start();
 for(const mode of ['junction','finish']){
  director.lock([4,5],{mode,reason:'ช็อตท้ายขบวน '+mode});
  for(let i=0;i<120*6;i++){
   race.step(DT,rules);control.step(DT,rules);
   const shot=director.update(race,DT,[{id:'competing',time:race.time,type:'overtake',cars:[0,1],weight:99}],rules);
   assert.equal(shot.mode,mode);assert.equal(shot.reason,'ช็อตท้ายขบวน '+mode);assert.deepEqual(shot.ids,[4,5]);assert.equal(shot.locked,true);
  }
 }
 assert.deepEqual(race.save(),control.save());
 director.lock([4,5]);assert.equal(director.update(race).worldFixed,true);assert.equal(director.update(race).locked,false);
 director.lock([4],{mode:'unsupported'});assert.equal(director.update(race).worldFixed,true);
 director.unlock();assert.equal(director.update(race).locked,false);
 director.lock([4,5],{mode:'finish'}).reset().lock([4,5]);assert.equal(director.update(race).worldFixed,true);
});

test('a held field scene survives rank changes without selecting a chase pair or changing physics',()=>{
 const track=new Track(),race=new Race(track).reset(3,3),director=new StoryDirector();race.start();race.time=10;
 // Exercise the held action story between previously used receiving scenes.
 for(const camera of cameraStations(track))director.scenes.add(`${track.trackId}:scene:0:${camera.id}`);
 for(const [id,s] of [100,98,80].entries()){const p=track.at(s);Object.assign(race.entries[id].car,{progress:s,s,roadS:s,x:p.x,y:p.height,z:p.z});}
 const first=director.update(race);assert.ok(first.ids.includes(0));assert.equal(first.worldFixed,true);assert.equal(first.scenic,true);
 race.entries[2].car.progress=120;race.time=11;const unchanged=race.save(),held=director.update(race);
 assert.equal(held.id,first.id);assert.equal(held.cameraId,first.cameraId);assert.equal(held.holdUntil,first.holdUntil);assert.equal(held.reason,first.reason);assert.equal(held.worldFixed,true);assert.deepEqual(race.save(),unchanged);
});

test('duel swaps grids, aggregates two heats and commits each result exactly once',()=>{
 const episode=createEpisode({format:'duel',roster:[0,1],seed:8,number:'test-duel'});
 for(let heat=0;heat<2;heat++){const next=nextEpisodeRace(episode);assert.deepEqual(next.grid,heat===0?[0,1]:[1,0]);const race=new Race(new Track()).reset(2,next.seed,.86,{roster:next.roster,grid:next.grid});race.done=true;race.time=81;
  for(const e of race.entries){e.status='finished';e.finishTime=79+e.id+heat;}
  assert.equal(recordEpisodeResult(episode,race,{key:next.key}),true);assert.equal(recordEpisodeResult(episode,race,{key:next.key}),false);
 }
 assert.equal(nextEpisodeRace(episode),null);const standings=episodeStandings(episode);assert.equal(standings[0].name,'CRIMSON');assert.equal(standings[0].totalSeconds,159);assert.equal(standings[1].totalSeconds,161);
 assert.deepEqual(restoreEpisode(JSON.parse(JSON.stringify(episode))),episode);
 const invalid=JSON.parse(JSON.stringify(episode));invalid.results[1].key=invalid.results[0].key;assert.throws(()=>restoreEpisode(invalid),/duplicate|Invalid/);
});

test('championship resumes before the final track and resists point tampering',()=>{
 const episode=createEpisode({format:'championship',seed:42,roster:[0,1]});
 const first=nextEpisodeRace(episode),race=new Race(new Track()).reset(2,first.seed);race.done=true;race.time=82;race.entries.forEach((e,i)=>{e.status='finished';e.finishTime=80+i;});recordEpisodeResult(episode,race,{key:first.key});
 const back=restoreEpisode(JSON.parse(JSON.stringify(episode)));assert.equal(nextEpisodeRace(back).trackId,'saltline-speedway');assert.equal(episodeStandings(back)[0].points,12);
 const bad=JSON.parse(JSON.stringify(back));bad.results[0].results[0].points=999;assert.throws(()=>restoreEpisode(bad),/standings/);
});

test('shortcut comparisons clone a moving entry state and report congestion separately',()=>{
 const trial=compareShortcut(new Track(),'inside-cut',{seed:3,rules:{intensity:.86},congestion:true});assert.equal(trial.results.length,4);assert.ok(trial.measurement.initialVehicle.speed>10);
 assert.ok(trial.results.every(r=>Number.isFinite(r.seconds)&&Number.isFinite(r.exitKmh)));assert.ok(trial.results.filter(r=>!r.blocked).every(r=>r.valid));assert.equal(trial.comparisons.length,2);
 assert.ok(trial.comparisons.every(r=>typeof r.summary==='string'&&r.summary.includes('กม./ชม.')));
});
