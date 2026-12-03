// Balanced arcade damage, evaluated once per pair per 120 Hz step.
export const MAX_HP=100;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function impactDamage(speed,wall=false){
 const v=Math.max(0,speed-(wall?2:1.4));
 // Ordinary impacts wear the car down instead of causing sudden full-health deaths.
 return Math.min(wall?38:28,(wall?.095:.055)*v*v);
}
export function wallDamage(samples,presses,dt){
 let damage=0,pin=0,rate=0;
 for(const w of samples){
  damage=Math.max(damage,impactDamage(w.normalSpeed,true));
  let pressure=0;
  for(const p of presses)pressure=Math.max(pressure,Math.max(0,p.x*w.nx+p.z*w.nz)*p.strength);
  pin=Math.max(pin,pressure);
  const rubbing=w.tangentSpeed>.6?Math.min(9,1+.20*w.tangentSpeed+.65*Math.min(2,w.normalSpeed)):0;
  // Compression from a rival is the primary danger; solo wall scraping is mild.
  const crushing=46*pressure*(.5+.5*clamp(w.tangentSpeed/12,0,1));
  rate=Math.max(rate,rubbing+crushing);
 }
 return {amount:damage+rate*dt,pin};
}
export function rubbingRate(slide,depth){
 return slide>.5?Math.min(2.5,.12+.09*slide+.45*clamp(depth,0,1)):0;
}
