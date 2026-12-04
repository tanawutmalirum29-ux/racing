import {Vehicle,Driver,DT,clamp} from './physics.mjs';
import {saveVehicle,saveDriver} from './snapshot.mjs';

export const FINISH_RUNOUT_VERSION='shared-physics-2';
export const FINISH_HOLD_SECONDS=2.4;

// Classification keeps the exact crossing state. This view alone integrates
// the subsequent coast with the same Vehicle model, without entering racing
// traffic, contacts, telemetry, checkpoints, points or replay event detection.
// Use ONE returned view for the camera, renderer, HUD, map and continuous audio.
// Never use it as the input to Race.step(), RaceReplay.record() or episode APIs.
const cache=new WeakMap();
const CONTROL=Object.freeze({intensity:.7,style:'technical',drift:false,boost:false,technique:'auto'});

function coastCommand(state){
 const elapsed=state.tick*DT;
 const planned=state.driver.command;
 // A common gradual braking policy preserves momentum across the line. The
 // model still owns throttle smoothing, weight transfer, tyres and road contact.
 state.driver.command={...planned,throttle:0,brake:.12+.58*clamp((elapsed-.3)/1.5,0,1),
  drift:false,boost:false,mini:false,allowBoost:false,launchPower:0};
 return state.driver.command;
}

function makeRunout(entry,track,signature){
 const car=Object.assign(new Vehicle(track),saveVehicle(entry.car));
 const driver=new Driver(track);
 // Classified cars follow the main circuit, keeping their crossing lane. All
 // identities use this controller; no racing style or skill changes the coast.
 driver.routeFor=vehicle=>distance=>track.at(vehicle.s+distance);
 const lane=track.nearest(car.x,car.z,car.index).offset;
 const options={...CONTROL,traffic:{offset:lane}};
 driver.clock=1/30;
 driver.update(car,0,options);
 const state={track,sourceCar:entry.car,sourceDriver:entry.driver,signature,car,driver,options,tick:0};
 coastCommand(state);
 return state;
}

function finishedEntry(entry,race,presentationTime){
 if(entry.status!=='finished'||!Number.isFinite(entry.finishTime))return entry;
 const target=Math.max(0,Math.round((presentationTime-entry.finishTime)/DT));
 // A restored state can replace fields without replacing its object. Checking
 // the immutable crossing source also invalidates that kind of stale cache.
 const signature=JSON.stringify([entry.finishTime,saveVehicle(entry.car),saveDriver(entry.driver)]);
 let state=cache.get(entry);
 if(!state||state.track!==race.track||state.sourceCar!==entry.car||state.sourceDriver!==entry.driver||
    state.signature!==signature||target<state.tick){
  state=makeRunout(entry,race.track,signature);cache.set(entry,state);
 }
 while(state.tick<target){
  state.driver.update(state.car,DT,state.options);
  state.car.step(coastCommand(state),DT);
  state.tick++;
 }
 return {...entry,car:state.car,driver:state.driver,finishRunout:true,finishRunoutElapsed:state.tick*DT};
}

/**
 * Deterministic, render-rate-independent presentation facade for a Race.
 * Active entries keep identity. Finished entries expose a derived Vehicle and
 * Driver; finishTime/status/rank and the original objects remain untouched.
 * Seeking backwards resets the per-entry WeakMap cache. New/restored entries
 * naturally get new caches, and old races can be garbage collected.
 */
export function finishRunoutView(race,{postFinishSeconds=0}={}){
 if(!Number.isFinite(race.time))throw Error('Invalid finish runout race time');
 if(!Number.isFinite(postFinishSeconds)||postFinishSeconds<0||postFinishSeconds>FINISH_HOLD_SECONDS)throw Error('Invalid post-finish presentation time');
 if(!race.entries.some(entry=>entry.status==='finished'&&Number.isFinite(entry.finishTime)))return race;
 // The last arrival also needs time to cross visibly. Advance only the derived
 // coast after classification; the official clock, replay and points stay fixed.
 const presentationTime=race.time+(race.done?postFinishSeconds:0);
 const entries=race.entries.map(entry=>finishedEntry(entry,race,presentationTime));
 const bySource=new Map(race.entries.map((entry,i)=>[entry,entries[i]]));
 const player=bySource.get(race.player)??entries[0];
 return {...race,entries,player,car:player.car,driver:player.driver,
  rank:()=>race.rank().map(entry=>bySource.get(entry)),presentationTime,finishRunoutVersion:FINISH_RUNOUT_VERSION};
}
