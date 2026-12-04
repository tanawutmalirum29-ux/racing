import test from 'node:test';
import assert from 'node:assert/strict';
import {Track, Vehicle, Driver, DT} from '../game/physics.mjs';
import {ManualInput} from '../game/manual-input.mjs';
import {Camera} from '../game/renderer.mjs';
import {SPEED_PADS,ISLAND,JUMP} from '../game/neon-rush.mjs';
import {saveVehicle,saveDriver,readVehicle,readDriver} from '../game/snapshot.mjs';
import {compareRoutes} from './course-balance.mjs';

const track=new Track();
function rolling(s,offset=0,speed=24) {
  const car=new Vehicle(track),p=track.at(s);
  Object.assign(car,{x:p.x+p.rx*offset,z:p.z+p.rz*offset,y:p.height,yaw:p.yaw,
    vx:speed*Math.sin(p.yaw),vz:speed*Math.cos(p.yaw),speed,s,roadS:s,index:Math.round(s/track.step),
    nextGate:track.gates.findIndex(gate=>s<gate)});
  return car;
}
const coast={steer:0,yawRate:0,throttle:0,brake:0,drift:false,mini:false,boost:false};

test('three open ribbons meet the main grade and have distinct, walled interiors',()=>{
  assert.ok(track.length>=2400 && track.length<=2800);
  assert.equal(track.branches.length,3);
  assert.equal(SPEED_PADS.length,6);
  for(const road of track.branches){
    assert.ok(road.length<road.exit-road.entry);
    assert.ok(road.width>=6.5 && road.width<8);
    for(const [s,station] of [[0,road.entry],[road.length,road.exit]]){
      const a=road.at(s),b=track.at(station);
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z,a.height-b.height)<1e-6);
    }
    assert.ok(road.nodes.some((p,i)=>track.openEdge(road,i,1)));
    const middle=road.nodes.findIndex(p=>track.nearest(p.x,p.z,0,true).distance>15);
    assert.ok(middle>0);
    assert.equal(track.openEdge(road,middle,1),false);
    assert.equal(track.openEdge(road,middle,-1),false);
    const p=road.node(middle);
    assert.equal(track.nearestRoad(p.x,p.z).roadId,road.id);
    const car={roadId:'main',index:0};
    assert.equal(track.locate(car,p.x,p.z).roadId,'main');
  }
});

test('manual steering at each mouth physically selects a different road from the same rolling start',()=>{
  for(const road of track.branches){
    const turn=road.side>0?'right':'left';
    for(const action of ['left','right']){
      const car=rolling(road.entry-2,0,18),input=new ManualInput();
      input.down(1,action);
      const visited=new Set();
      for(let i=0;i<160;i++){car.step(input.command(car));visited.add(car.roadId);}
      assert.equal(visited.has(road.id),action===turn,road.id+' '+action);
    }
  }
});

test('speed pads require footprint contact, add thrust and fire once per validated lap',()=>{
  const pad=SPEED_PADS[0],on=rolling(pad.start-1,pad.offset),off=rolling(pad.start-1);
  for(let i=0;i<60;i++){on.step(coast);off.step(coast);}
  assert.equal(on.padHits,1);
  assert.equal(off.padHits,0);
  assert.ok(on.speed>off.speed+3);
  assert.equal(on.boost,0);
  assert.equal(on.nitroStock,0);
  const again=rolling(pad.start-1,pad.offset);
  Object.assign(again,{padMask:on.padMask,padHits:on.padHits});
  for(let i=0;i<60;i++)again.step(coast);
  assert.equal(again.padHits,1);
  const backwards=rolling(pad.start+pad.length+1,pad.offset,-18);
  for(let i=0;i<90;i++)backwards.step(coast);
  assert.equal(backwards.padHits,0);
  const gate=rolling(track.length-.1,0,24);
  gate.padMask=63;gate.step(coast);
  assert.equal(gate.lap,1);assert.equal(gate.padMask,0);
});

test('tunnel nose costs speed and both flanking lanes remain passable',()=>{
  for(const offset of [-4,0,4]){
    const car=rolling(ISLAND.start-1,offset,24);
    for(let i=0;i<42;i++)car.step(coast);
    assert.equal(car.wallHits,Number(offset===0));
    if(offset===0) assert.ok(car.speed<20 && Math.abs(track.nearest(car.x,car.z,car.index).offset)>1);
  }
});

test('forward gate planes require ordered physical crossings and reverse crossings undo gate credit',()=>{
  const car=new Vehicle(track);
  function cross(index,dir,offset=0,step=.3){
    const s=track.gates[index],before=track.at(s-dir*step),after=track.at(s+dir*step);
    car.x=after.x+after.rx*offset;car.z=after.z+after.rz*offset;car.s=after.s;
    track.updateProgress(car,before.x+before.rx*offset,before.z+before.rz*offset,1);
  }
  const finish=track.gates.length-1;
  cross(finish,1);cross(1,1);cross(0,-1);cross(0,1,30);cross(0,1,10,45);
  assert.equal(car.lap,0);assert.equal(car.nextGate,0);
  cross(0,1);assert.equal(car.nextGate,1);
  cross(0,-1);assert.equal(car.nextGate,0);
  for(let i=0;i<=finish;i++)cross(i,1);
  assert.equal(car.lap,1);assert.equal(car.nextGate,0);
  cross(finish,-1);cross(finish,1);assert.equal(car.lap,1);
});

test('bridge ramp has a ground-level bypass, ballistic flight, a single apex pulse and an aligned landing reward',()=>{
  const launched=rolling(JUMP.start-1,JUMP.offset,43),bypass=rolling(JUMP.start-1,-3,43);
  while(!launched.airborne && launched.s<JUMP.end+4){launched.step(coast);bypass.step(coast);}
  assert.equal(launched.jumps,1);assert.equal(bypass.jumps,0);assert.ok(launched.vy>4);
  const missed=Object.assign(new Vehicle(track),saveVehicle(launched));
  missed.yaw+=.7;
  let clearance=0;
  for(let i=0;i<360;i++){
    const pulse=Math.abs(launched.vy)<2.9 && i%2===0;
    launched.step({...coast,mini:pulse});missed.step(coast);bypass.step(coast);
    clearance=Math.max(clearance,launched.y-track.at(launched.s).height);
    if(!launched.airborne && !missed.airborne)break;
  }
  assert.ok(clearance>2);assert.equal(launched.airBoosts,1);assert.equal(launched.miniCount,0);
  assert.equal(launched.cleanLandings,1);assert.ok(launched.landingRemaining>0);
  assert.equal(missed.cleanLandings,0);assert.equal(missed.landingRemaining,0);
  assert.equal(bypass.jumps,0);
});

test('intensity changes route decisions and all cuts reward clean runs with or without nitro',()=>{
  for(const [intensity,expected] of [[.35,0],[.70,1],[1,3]]){
    const car=new Vehicle(track),driver=new Driver(track),visited=new Set();
    while(car.lap===0 && car.time<85){
      car.step(driver.update(car,DT,{intensity}));
      if(car.roadId!=='main')visited.add(car.roadId);
    }
    assert.equal(visited.size,expected);assert.equal(car.wallHits,0);
    assert.equal(car.lap,1);assert.ok(car.time>=65 && car.time<=85);
  }
  for(const road of track.branches){
    const results=compareRoutes(track,road);
    for(const nitro of [false,true]){
      const [main,cut,missedMain,missedCut]=results.filter(r=>r.nitro===nitro);
      const gain=main.seconds-cut.seconds;
      assert.ok(gain>=.3 && gain<=1.2,road.id+' '+gain);
      assert.equal(cut.hits+main.hits,0);
      // Wider mouths allow a late recovery to retain part of the shortcut gain,
      // but the steering mistake must cost real time against its own clean line.
      assert.ok(missedCut.seconds>cut.seconds+.4 && missedMain.seconds>main.seconds+.4);
    }
  }
});

test('branch, pad and airborne saves resume the same fixed steps, including fork decisions',()=>{
  const car=new Vehicle(track),driver=new Driver(track),seen=new Set();
  for(let i=0;i<85/DT && car.lap===0;i++){
    car.step(driver.update(car,DT));
    const key=car.airborne?'air':car.padRemaining>0?'pad':car.roadId;
    if(key==='main'||seen.has(key))continue;
    seen.add(key);
    const saved=saveVehicle(car),controls=saveDriver(driver);
    const copy=Object.assign(new Vehicle(track),readVehicle(saved,3,track));
    const pilot=Object.assign(new Driver(track),readDriver(controls,3,track,true));
    for(let j=0;j<180;j++){car.step(driver.update(car,DT));copy.step(pilot.update(copy,DT));}
    assert.deepEqual(saveVehicle(copy),saveVehicle(car));
    assert.deepEqual(saveDriver(pilot),saveDriver(driver));
    assert.throws(()=>readVehicle({...saved,roadId:'other'},3,track));
    assert.throws(()=>readVehicle({...saved,nextGate:99},3,track));
    assert.throws(()=>readVehicle({...saved,padMask:64},3,track));
  }
  assert.deepEqual(seen,new Set(['pad','air',...track.branches.map(r=>r.id)]));
});

test('v1 and v2 snapshots migrate lap fraction and velocity onto the widened main circuit',()=>{
  const old=saveVehicle(rolling(500));
  const length=2374.216909554419,fraction=.53;
  Object.assign(old,{s:length*fraction,index:699,lap:2,progress:length*(2+fraction),nitroStock:1});
  for(const version of [1,2]){
    const upgraded=readVehicle(old,version,track),p=track.at(upgraded.s);
    assert.equal(upgraded.roadId,'main');assert.equal(upgraded.lap,2);assert.equal(upgraded.padMask,0);
    assert.ok(Math.abs(upgraded.s-track.length*fraction)<1e-8);
    assert.ok(Math.hypot(upgraded.x-p.x,upgraded.z-p.z)<1e-8);
    assert.equal(upgraded.nitroStock,version===1?0:1);
    assert.equal(upgraded.nextGate,track.gates.findIndex(gate=>gate>upgraded.s));
    assert.equal(upgraded.airborne,false);
  }
});

test('the right-hand road edge projects to the right of the hood and chase cameras',()=>{
  const car=new Vehicle(track),p=track.ahead(car,18);
  for(const mode of ['chase','hood']){
    const {vp}=new Camera().update(car,track,1/60,mode);
    const screenX=offset=>{
      const x=p.x+p.rx*offset,z=p.z+p.rz*offset,y=p.height;
      return (vp[0]*x+vp[4]*y+vp[8]*z+vp[12])/(vp[3]*x+vp[7]*y+vp[11]*z+vp[15]);
    };
    assert.ok(screenX(3)>screenX(-3));
  }
});
