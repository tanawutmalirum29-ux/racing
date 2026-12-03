import test from 'node:test';
import assert from 'node:assert/strict';
import {audioSpatial,audioVehicle,normalizeAudioFleet,AUDIO_PRESETS} from '../game/audio-model.mjs';
import {RaceAudio} from '../game/audio.mjs';
import {Track,Vehicle} from '../game/physics.mjs';

test('listener-relative stereo and Doppler distinguish approach, pass and departure',()=>{
 const view={eye:[0,2,0],target:[0,2,20]};
 const left=audioSpatial({x:-8,y:0,z:12,vx:0,vz:-40},view),right=audioSpatial({x:8,y:0,z:12,vx:0,vz:-40},view);
 assert.ok(left.pan<-.3&&right.pan>.3);
 assert.ok(right.doppler>1);
 const depart=audioSpatial({x:8,y:0,z:12,vx:0,vz:40},view);
 assert.ok(depart.doppler<1);
 assert.ok(audioSpatial({x:0,y:0,z:6},view).gain>audioSpatial({x:0,y:0,z:90},view).gain*5);
});
test('eight nearby racers share a bounded equal-power bus',()=>{
 const cars=Array.from({length:8},(_,i)=>audioSpatial({x:(i%2)*4-2,y:0,z:4+Math.floor(i/2)*4},{eye:[0,2,0],target:[0,1,30]}));
 const scale=normalizeAudioFleet(cars);
 assert.ok(scale<.6);
 assert.ok(cars.reduce((n,c)=>n+(c.gain*scale)**2,0)<=1+1e-12);
 assert.equal(normalizeAudioFleet([]),1);
});
test('engine load, real tire slip, surface and acoustic regions control the mix separately',()=>{
 const car={speed:40,rpm:5000,throttle:1,brake:0,slip:.22,boostPower:0};
 const full=audioVehicle(car),lift=audioVehicle({...car,throttle:0}),air=audioVehicle({...car,airborne:true});
 assert.ok(full.engineLevel>lift.engineLevel*2);assert.ok(full.engineCutoff>lift.engineCutoff);
 assert.ok(full.slip>0);assert.equal(air.slip,0);
 assert.ok(audioVehicle({...car,offroad:true}).rumble>full.rumble);
 assert.ok(audioVehicle(car,{id:'tunnel'}).reflection>audioVehicle(car,{ambience:'cliff'}).reflection);
 assert.equal(AUDIO_PRESETS.race.musicVolume,0);assert.equal(AUDIO_PRESETS.commentary.musicVolume,0);
 assert.ok(AUDIO_PRESETS.commentary.engineVolume<AUDIO_PRESETS.race.engineVolume);
});
test('all-car event baselines remain quiet after replay reset and emit each new event once',()=>{
 const track=new Track(),entries=Array.from({length:3},(_,id)=>({id,car:new Vehicle(track),driver:{command:{allowBoost:true}},status:'active'}));
 const audio=Object.create(RaceAudio.prototype),heard=[];
 Object.assign(audio,{ctx:{state:'running',currentTime:0},previous:{},previousFleet:new Map(),driving:false,voices:new Set(),fleet:new Map(),
  cue:name=>heard.push([audio.eventEmitter?.id,name]),tone:()=>heard.push([audio.eventEmitter?.id,'tone']),burst:()=>heard.push([audio.eventEmitter?.id,'burst'])});
 audio.resetRace(entries);audio.stepRace(entries);assert.deepEqual(heard,[]);
 entries[2].car.nitroCount++;audio.stepRace(entries);audio.stepRace(entries);
 assert.deepEqual(heard.splice(0),[[2,'tone'],[2,'burst']]);
 entries[1].car.miniCount=7;audio.resetRace(entries);audio.stepRace(entries);assert.deepEqual(heard,[]);
 entries[0].car.airborne=true;audio.stepRace(entries);entries[0].car.airborne=false;audio.stepRace(entries);
 assert.deepEqual(heard.splice(0),[[0,'tone'],[0,'burst']]);
 audio.stepRace(entries,[{type:'contact',a:1,b:2,impact:1}]);
 assert.deepEqual(heard,[[1,'tone']]);
});
test('reset reaches exact zero and inactive frames cannot prolong the silence ramp',()=>{
 // Model the public AudioParam timeline, including target curves that continue indefinitely.
 class Param{
  constructor(value){this.value=value;this.events=[];}
  cancelAndHoldAtTime(time){const value=this.at(time);this.events=this.events.filter(e=>e.time<time);this.events.push({type:'set',time,value});}
  linearRampToValueAtTime(value,time){this.events.push({type:'ramp',time,value});}
  setTargetAtTime(value,time,tau){this.events.push({type:'target',time,value,tau});}
  at(time){let value=this.value,at=0;for(const e of this.events){if(e.type==='ramp'){if(time<e.time)return value+(e.value-value)*(time-at)/(e.time-at);value=e.value;at=e.time;}else{if(time<e.time)break;if(e.type==='target'){value=e.value+(value-e.value)*Math.exp(-(time-e.time)/e.tau);at=time;}else{value=e.value;at=e.time;}}}return value;}
 }
 const parameters=Array.from({length:18},()=>new Param(.4));
 const audio=Object.create(RaceAudio.prototype);
 Object.assign(audio,{ctx:{state:'running',currentTime:0},driving:false,previous:{},voices:new Set(),fleetActive:true,
  fleet:new Map(Array.from({length:8},(_,id)=>[id,{engine:{gain:parameters[id*2]},field:{gain:parameters[id*2+1]}}])),
  vehicleGain:{gain:parameters[16]},ambientGain:{gain:parameters[17]},mixStats:{clippedSamples:0},
  analyser:{getFloatTimeDomainData:buffer=>buffer.fill(0)},analysisBuffer:new Float32Array(32)});
 const entry={id:0,car:new Vehicle(new Track())};
 audio.resetRace([entry]);const scheduled=parameters.map(p=>p.events.length);
 for(const time of [.001,.01,.1,.35,1]){audio.ctx.currentTime=time;audio.updateRace([],false,null,entry.car.track);}
 for(const [i,p] of parameters.entries()){
  assert.equal(p.at(.026),0,'race and ambience buses must be zero after 25ms');
  assert.equal(p.at(.35),0,'muted state remains exactly zero');
  assert.equal(p.events.length,scheduled[i],'inactive update must not replace the reset automation');
 }
 assert.equal(audio.fleet.size,8);assert.equal(audio.mixStats.rms,0);
});
