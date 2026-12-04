// Evidence is selected from genuine live compositor frames, never by seeking
// or inserting a pose. A target is a preference, not a frame-rate requirement.
// Keep the first valid observation as a fallback, then replace it only once
// when a preferred sample arrives (plus a positive-time sample for shot one).
export const OPENING_EVIDENCE=Object.freeze([
 Object.freeze({key:'opening-course-corner',stage:'course-corner',start:0,end:1.2,target:.4}),
 Object.freeze({key:'opening-course-feature',stage:'course-feature',start:1.2,end:2.4,target:1.6}),
 Object.freeze({key:'opening-course-descent',stage:'course-descent',start:2.4,end:3.6,target:2.8}),
 Object.freeze({key:'opening-course-shortcut',stage:'course-shortcut',start:3.6,end:4.8,target:4.0}),
 Object.freeze({key:'opening-grid-front',stage:'grid',start:4.8,end:5.9,target:5.0}),
 Object.freeze({key:'opening-grid-rear',stage:'grid',start:5.9,end:7,target:6.3}),
 Object.freeze({key:'opening-countdown',stage:'focus',start:7,end:10,target:7.5})
]);
export function openingEvidenceSlot(frame){
 if(frame.phase!=='intro'||frame.raceTime!==0||!Number.isFinite(frame.introTime))return null;
 return OPENING_EVIDENCE.find(slot=>frame.camera?.introStage===slot.stage&&frame.introTime>=slot.start&&frame.introTime<slot.end)??null;
}
export function openingEvidenceCandidate(frame,keyframes){
 const slot=openingEvidenceSlot(frame);if(!slot)return null;
 const existing=keyframes[slot.key];
 if(!existing||existing.introTime<slot.target&&frame.introTime>=slot.target||
    slot.start===0&&existing.introTime===0&&frame.introTime>0)return slot;
 return null;
}
export function reviewOpeningEvidence(frames,keyframes){
 const intro=frames.filter(frame=>frame.phase==='intro');
 // Require the actual order of distinct stage transitions, not simply a Set
 // (which could hide a camera returning to an earlier shot).
 const stages=intro.map(frame=>frame.camera?.introStage).filter((stage,i,all)=>i===0||stage!==all[i-1]);
 const expected=['course-corner','course-feature','course-descent','course-shortcut','grid','focus'];
 const observations=OPENING_EVIDENCE.map(slot=>{
  const evidence=keyframes[slot.key],frame=evidence&&frames[evidence.frameIndex];
  const valid=!!frame&&frame.index===evidence.frameIndex&&openingEvidenceSlot(frame)?.key===slot.key&&frame.introTime===evidence.introTime&&frame.raceTime===evidence.raceTime;
  return {key:slot.key,stage:slot.stage,target:slot.target,observedTime:frame?.introTime??null,frameIndex:frame?.index??null,preferred:valid&&frame.introTime>=slot.target,valid};
 });
 const ordered=observations.every((observation,i)=>i===0||observation.frameIndex>observations[i-1].frameIndex);
 return {stages,observations,matched:intro.length>0&&intro.every(frame=>frame.raceTime===0&&openingEvidenceSlot(frame))&&JSON.stringify(stages)===JSON.stringify(expected)&&observations.every(o=>o.valid)&&ordered};
}
