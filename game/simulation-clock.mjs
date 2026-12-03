import {DT} from './physics.mjs';

// A slow renderer must not slow the race. Keep the 120 Hz simulation steps and
// catch up ordinary frame gaps; an inactive tab's long suspension is explicit.
export const MAX_FRAME_WALL_SECONDS=2;
export function framePhysicsBudget(accumulator,wallSeconds,timeScale=1){
 const wall=Math.max(0,Number.isFinite(wallSeconds)?wallSeconds:0);
 const acceptedWallSeconds=Math.min(wall,MAX_FRAME_WALL_SECONDS);
 const available=accumulator+acceptedWallSeconds*timeScale;
 const steps=Math.floor((available+1e-10)/DT);
 return {steps,remainder:Math.max(0,available-steps*DT),acceptedWallSeconds,droppedWallSeconds:wall-acceptedWallSeconds};
}
