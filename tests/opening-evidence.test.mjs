import test from 'node:test';
import assert from 'node:assert/strict';
import {openingEvidenceCandidate,reviewOpeningEvidence,OPENING_EVIDENCE} from './opening-evidence.mjs';
const stage=t=>t<1.2?'course-corner':t<2.4?'course-feature':t<3.6?'course-descent':t<4.8?'course-shortcut':t<7?'grid':'focus';
const trace=times=>times.map((introTime,index)=>({index,phase:'intro',raceTime:0,introTime,camera:{introStage:stage(introTime)}}));
function collect(frames){
 const evidence={};for(const frame of frames){const slot=openingEvidenceCandidate(frame,evidence);if(slot)evidence[slot.key]={frameIndex:frame.index,raceTime:frame.raceTime,introTime:frame.introTime};}return evidence;
}
test('live opening evidence retains sparse genuine observations of all four course shots and both grid halves',()=>{
 const frames=trace([0,0,0,0,.3076,1.6076,2.6076,3.1744,3.9076,4.5076,5.1576,5.7576,6.2575,6.8575,7.4075,7.9908,8.4574,8.9074,9.3908,9.7408]);
 const evidence=collect(frames),review=reviewOpeningEvidence(frames,evidence);
 assert.equal(review.matched,true);assert.equal(evidence['opening-course-corner'].introTime,.3076);assert.equal(review.observations[0].preferred,false);
 assert.equal(review.observations[1].preferred,true);assert.equal(review.observations.length,7);
 for(const observation of review.observations)assert.equal(observation.observedTime,frames[observation.frameIndex].introTime);
});
test('dense observations preserve the original preferred timestamps and bound the GPU copies',()=>{
 const frames=trace(Array.from({length:600},(_,i)=>i/60)),evidence={},counts={};
 for(const frame of frames){const slot=openingEvidenceCandidate(frame,evidence);if(slot){counts[slot.key]=(counts[slot.key]??0)+1;evidence[slot.key]={frameIndex:frame.index,raceTime:0,introTime:frame.introTime};}}
 const review=reviewOpeningEvidence(frames,evidence);assert.equal(review.matched,true);
 assert.ok(review.observations.every(o=>o.preferred&&o.observedTime-o.target<=1/60+1e-8));
 assert.ok(Object.entries(counts).every(([key,count])=>count<=(key==='opening-course-corner'?3:2)));
});
test('opening proof rejects a skipped stage, missing grid half, wrong frame or reverse camera cut',()=>{
 for(const times of [[.6,2.8,4.0,5.0,6.3,7.6],[.6,1.6,2.8,4.0,5.0,7.6],[.6,1.6,2.8,4.0,6.3,7.6]]){const frames=trace(times);assert.equal(reviewOpeningEvidence(frames,collect(frames)).matched,false);}
 const frames=trace([.6,1.6,2.8,4.0,5.0,6.3,7.5]),evidence=collect(frames);
 assert.equal(reviewOpeningEvidence(frames,evidence).matched,true);
 assert.equal(reviewOpeningEvidence(frames,{...evidence,'opening-grid-rear':evidence['opening-grid-front']}).matched,false);
 const reordered=trace([.6,1.6,.8,2.8,4.0,5.0,6.3,7.5]);assert.equal(reviewOpeningEvidence(reordered,collect(reordered)).matched,false);
 const advancing=trace([.6,1.6,2.8,4.0,5.0,6.3,7.5]);advancing[0].raceTime=.01;assert.equal(reviewOpeningEvidence(advancing,collect(advancing)).matched,false);
});
