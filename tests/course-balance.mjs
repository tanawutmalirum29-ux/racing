// Paired rolling starts; use the production driver, tyres, walls and 120 Hz integrator.
import {pathToFileURL} from 'node:url';
import {Track, Vehicle, Driver, DT} from '../game/physics.mjs';
import {ManualInput} from '../game/manual-input.mjs';

export function compareRoutes(track, road) {
  const initial=new Vehicle(track), approach=new Driver(track);
  const options={intensity:1, technique:'ww'};
  approach.chooseCut=()=>false;
  while(initial.s<road.entry-100 && initial.time<100) initial.step(approach.update(initial,DT,options));
  const results=[];
  for(const nitro of [false,true]) for(const mistake of [false,true]) for(const cut of [false,true]){
    const car=Object.assign(new Vehicle(track),initial), driver=new Driver(track), manual=new ManualInput();
    driver.chooseCut=()=>cut;
    car.nitroStock=Number(nitro);
    let pressed=false, errorTime=-1, usedRoad=false;
    const start=car.time, hits=car.wallHits, charges=car.nitroCount;
    // Identical entry position, velocities and stock for each main/cut pair.
    while(car.s<road.exit+35 && car.time-start<35){
      let cmd={...driver.update(car,DT,options), mini:false, boost:false};
      if(nitro && !pressed && car.s>=road.entry-8){cmd.boost=true; pressed=true;}
      if(mistake && errorTime<0 && car.s>=(road.entry+road.exit)/2){
        errorTime=car.time;
        manual.down('steer',road.side>0?'left':'right');
      }
      if(errorTime>=0 && car.time-errorTime<1.05) cmd=manual.command(car);
      car.step(cmd);
      if(car.roadId===road.id) usedRoad=true;
    }
    if(car.s<road.exit+35 || usedRoad!==cut || car.nitroCount-charges!==Number(nitro)) throw Error('Invalid trial '+JSON.stringify({road:road.id,nitro,mistake,cut,usedRoad,s:car.s,spent:car.nitroCount-charges}));
    results.push({road:road.id,nitro,mistake,cut,seconds:car.time-start,exitKmh:car.speed*3.6,hits:car.wallHits-hits});
  }
  return results;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const track=new Track();
  for(const road of track.branches) console.table(compareRoutes(track,road).map(r=>({...r,seconds:+r.seconds.toFixed(2),exitKmh:+r.exitKmh.toFixed(1)})));
}
