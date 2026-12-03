// HP is independent of the 120 Hz solver's audio cooldown and iteration count.
export const MAX_HP=100;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function impactDamage(speed,wall=false){
 const v=Math.max(0,speed-(wall?1.4:.9));
 return Math.min(MAX_HP,(wall?.38:.22)*v*v);
}
export function wallDamage(samples,presses,dt){
 let damage=0,pin=0,rate=0;
 for(const w of samples){
  damage=Math.max(damage,impactDamage(w.normalSpeed,true));
  let pressure=0;
  for(const p of presses)pressure=Math.max(pressure,Math.max(0,p.x*w.nx+p.z*w.nz)*p.strength);
  pin=Math.max(pin,pressure);
  // A stationary car brushing a wall is harmless; sustained compression is not.
  const rubbing=w.tangentSpeed>.6?Math.min(48,6+1.45*w.tangentSpeed+4*Math.min(2,w.normalSpeed)):0;
  rate=Math.max(rate,rubbing+42*pressure);
 }
 return {amount:damage+rate*dt,pin};
}
export function rubbingRate(slide,depth){
 return slide>.5?Math.min(10,.25+.38*slide+2.5*clamp(depth,0,1)):0;
}
