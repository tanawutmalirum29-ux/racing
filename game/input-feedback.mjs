// Visual input feedback only. Observe commands at physics rate, then keep short presses
// visible across rendered frames. No dead zone, no changes to vehicle or boost physics.
export const FEEDBACK_ACTIONS=Object.freeze(['left','right','drift','brake','mini','nitro']);
export const FEEDBACK_HOLD=.12;
export const FEEDBACK_FRAMES=2;
export class InputFeedback {
 constructor(){this.clear();}
 clear(){this.remaining=Object.fromEntries(FEEDBACK_ACTIONS.map(k=>[k,0]));this.frames={...this.remaining};}
 mark(action){if(!Object.hasOwn(this.remaining,action))return;this.remaining[action]=FEEDBACK_HOLD;this.frames[action]=FEEDBACK_FRAMES;}
 observe(cmd){if(Number.isFinite(cmd.steer)){if(cmd.steer<0)this.mark('left');else if(cmd.steer>0)this.mark('right');}if(cmd.drift)this.mark('drift');if(Number.isFinite(cmd.brake)&&cmd.brake>0)this.mark('brake');if(cmd.mini)this.mark('mini');if(cmd.boost)this.mark('nitro');}
 isPressed(action){return this.remaining[action]>0||this.frames[action]>0;}
 getState(){return Object.fromEntries(FEEDBACK_ACTIONS.map(k=>[k,this.isPressed(k)]));}
 // Called AFTER a rendered frame, not after each simulation tick.
 presented(dt){const elapsed=Number.isFinite(dt)?Math.max(0,dt):0;for(const k of FEEDBACK_ACTIONS){this.remaining[k]=Math.max(0,this.remaining[k]-elapsed);this.frames[k]=Math.max(0,this.frames[k]-1);}}
}
