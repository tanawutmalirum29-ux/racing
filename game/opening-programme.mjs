// Four short, local establishing shots precede the grid. Distant locations
// are separate edits, never camera flights through the city. The final three
// seconds belong to one stationary countdown/launch composition.
export const OPENING_MAP_SHOTS=Object.freeze([
 Object.freeze({stage:'course-corner',start:0,end:1.2}),
 Object.freeze({stage:'course-feature',start:1.2,end:2.4}),
 Object.freeze({stage:'course-descent',start:2.4,end:3.6}),
 Object.freeze({stage:'course-shortcut',start:3.6,end:4.8})
]);
export const OPENING_GRID_START=4.8;
export const OPENING_COUNTDOWN_START=7;
export const OPENING_STAGES=Object.freeze([...OPENING_MAP_SHOTS.map(shot=>shot.stage),'grid','focus']);
export function openingStageAt(time){return OPENING_MAP_SHOTS.find(shot=>time<shot.end)?.stage??(time<OPENING_COUNTDOWN_START?'grid':'focus');}

// The introduction is a displayed programme, not competitive race time. A
// stalled renderer may lengthen its wall duration, but cannot delete a whole
// 1.2-second location or either 1.1-second grid half. Normal cadence retains
// the ten-second schedule. Leave the final result unclamped so the caller can
// transfer its small boundary remainder into the first real racing tick.
export const MAX_OPENING_FRAME_SECONDS=1;
export function advanceOpeningTime(time,wallSeconds){
 const elapsed=Math.max(0,Number.isFinite(wallSeconds)?wallSeconds:0);
 return time+Math.min(elapsed,MAX_OPENING_FRAME_SECONDS);
}
