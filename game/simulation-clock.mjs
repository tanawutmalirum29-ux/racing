import {DT} from './physics.mjs';

// A slow renderer must not slow the race. Keep the 120 Hz simulation steps and
// catch up every visible frame gap. A slow GPU is not an inactive tab.
// Only callers explicitly handling a suspended page may discard wall time.
export const MAX_FRAME_WALL_SECONDS=2;
export function framePhysicsBudget(accumulator,wallSeconds,timeScale=1,{active=true}={}){
 const wall=Math.max(0,Number.isFinite(wallSeconds)?wallSeconds:0);
 const acceptedWallSeconds=active?wall:Math.min(wall,MAX_FRAME_WALL_SECONDS);
 const available=accumulator+acceptedWallSeconds*timeScale;
 const steps=Math.floor((available+1e-10)/DT);
 return {steps,remainder:Math.max(0,available-steps*DT),acceptedWallSeconds,droppedWallSeconds:wall-acceptedWallSeconds};
}
