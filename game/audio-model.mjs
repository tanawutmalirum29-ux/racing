// Pure, deterministic acoustic controls. These never feed back into the simulation.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,Number.isFinite(x)?x:a));
export const AUDIO_PRESETS=Object.freeze({
  race:Object.freeze({musicVolume:0,engineVolume:1,fieldVolume:.8}),
  commentary:Object.freeze({musicVolume:0,engineVolume:.55,fieldVolume:.35}),
  music:Object.freeze({musicVolume:.32,engineVolume:1,fieldVolume:.65})
});
export function audioSpatial(car,view,focus=false){
  const eye=view?.eye??[car.x,car.y+2,car.z-7],target=view?.target??[car.x,car.y+1,car.z+12];
  const dx=car.x-eye[0],dy=car.y+.55-eye[1],dz=car.z-eye[2],distance=Math.hypot(dx,dy,dz);
  const fx=target[0]-eye[0],fz=target[2]-eye[2],length=Math.hypot(fx,fz)||1;
  const lateral=(dx*fz-dz*fx)/length;
  const radial=((car.vx??0)*dx+(car.vz??0)*dz)/Math.max(3,distance);
  return {distance,pan:clamp(lateral/Math.max(6,distance*.65),-1,1),
    gain:clamp(1/(1+(distance/20)**1.55),0,1)*(focus?1:.87),
    doppler:clamp(343/(343+radial),.84,1.18)};
}
export function audioVehicle(car,sector={},spatial={doppler:1}){
  const speed=clamp(car.speed,0,100),throttle=clamp(car.throttle,0,1),brake=clamp(car.brake,0,1);
  const slip=car.airborne?0:clamp(Math.abs(car.slip??0)*3.4-.09,0,1)*clamp(speed/18,0,1);
  const boost=clamp(Math.max(car.boostPower??0,car.padRemaining>0?.45:0,car.airRemaining>0||car.landingRemaining>0?.58:0),0,1.3);
  const surface=car.offroad?'shoulder':sector.surface??'asphalt';
  const tunnel=sector.id==='tunnel'||sector.ambience==='tunnel';
  const cliff=sector.ambience==='cliff'||sector.ambience==='rock';
  return {frequency:clamp(car.rpm??1000,700,9000)/30*spatial.doppler,
    engineLevel:.13+.24*throttle,engineCutoff:180+(car.rpm??1000)*.095+throttle*470,
    slip,tireHz:(surface==='salt'?960:surface==='stone'?1220:surface==='concrete'?1820:1550)+speed*9-brake*360,
    rumble:surface==='shoulder'?.62:surface==='salt'?.10:surface==='stone'?.18:surface==='concrete'?.035:.015,
    wind:(speed/75)**1.5,boost,reflection:tunnel?.40:cliff?.18:0,delay:tunnel?.096:.044};
}
export function normalizeAudioFleet(spatials){
  // A bounded equal-power fleet bus keeps an eight-car pack below a solo peak.
  return 1/Math.max(1,Math.sqrt(spatials.reduce((sum,s)=>sum+s.gain*s.gain,0)));
}
