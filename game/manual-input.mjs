// Manual input uses the exact same Vehicle.step / boost rules as the autonomous driver.
// Sources are independent (multi-touch + keyboard). Burst taps survive a down/up between frames.
const VALID=new Set(['left','right','drift','brake','mini','nitro']);
const BURST=new Set(['mini','nitro']);
const cl=(x,a,b)=>Math.max(a,Math.min(b,x));
export const MANUAL_KEYS=Object.freeze({ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ShiftLeft:'drift',ShiftRight:'drift',ArrowDown:'brake',KeyS:'brake',KeyW:'mini',KeyC:'nitro',KeyX:'nitro'});
export class ManualInput {
 constructor(){this.held=new Map();this.clear();}
 clear(){this.held.clear();this.pending={mini:0,nitro:0};this.pulse={mini:false,nitro:false};this.unseen=new Set();this.taps=new Set();}
 down(source,action){if(!VALID.has(action)||this.held.has(source))return false;this.held.set(source,action);if(BURST.has(action))this.pending[action]=Math.min(2,this.pending[action]+1);else this.unseen.add(source);return true;}
 up(source,cancel=false){const action=this.held.get(source);if(action&&!cancel&&this.unseen.has(source))this.taps.add(action);this.unseen.delete(source);this.held.delete(source);}
 isHeld(action){return [...this.held.values()].includes(action);}
 nextPulse(action){if(this.pulse[action]){this.pulse[action]=false;return false;}if(this.pending[action]>0){this.pending[action]--;this.pulse[action]=true;return true;}return false;}
 getState(){return {left:this.isHeld('left'),right:this.isHeld('right'),drift:this.isHeld('drift'),brake:this.isHeld('brake'),mini:this.isHeld('mini'),nitro:this.isHeld('nitro'),pending:{...this.pending}};}
 command(car,options={}){
  const requested=action=>this.isHeld(action)||this.taps.has(action);
  const left=requested('left'),right=requested('right'),dir=Number(right)-Number(left),drift=options.drift!==false&&requested('drift'),brake=requested('brake');
  // A press/release entirely between physics ticks still receives one real step.
  this.unseen.clear();this.taps.clear();
  // Speed-sensitive steering and stability torque. No track following or hidden steering input.
  const speed=Math.max(0,car.speed),maxSteer=cl(.48/(1+speed*.055),.085,.48);
  const steer=dir*maxSteer*(drift?1.12:1),yawLimit=Math.min(1.55,(drift?19:15)/Math.max(10,speed));
  const yawRate=cl(speed*Math.tan(steer)/2.56,-yawLimit,yawLimit);
  const mini=this.nextPulse('mini'),nitro=this.nextPulse('nitro'),allowBoost=options.boost!==false;
  return {steer,throttle:brake?0:1,brake:brake?.94:0,drift,yawRate,boost:allowBoost&&nitro,mini:allowBoost&&mini,allowBoost,targetSpeed:88};
 }
}
