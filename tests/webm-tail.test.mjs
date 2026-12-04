import test from 'node:test';
import assert from 'node:assert/strict';
import {planWebmTail,applyWebmTail,normalizeWebmTail,silentSuffix} from '../game/webm-tail.mjs';

const join=(...parts)=>Uint8Array.from(parts.flatMap(p=>Array.from(p)));
const hex=n=>{let s=n.toString(16);if(s.length%2)s='0'+s;return Uint8Array.from(s.match(/../g).map(x=>parseInt(x,16)));};
function element(id,...parts){const body=join(...parts),size=body.length<127?[128+body.length]:[64+(body.length>>8),body.length&255];return join(hex(id),size,body);}
const num=(id,n)=>element(id,hex(n)),text=(id,s)=>element(id,new TextEncoder().encode(s));
const track=(n,type,codec)=>element(0xae,num(0xd7,n),num(0x83,type),text(0x86,codec));
function block(track,time,payload,flags=128){return element(0xa3,[128+track,time>>8,time&255,flags],payload);}
function fixture({end=4000,lastVideo=2000,lace=false,audioCue=false}={}){
 const duration=new Uint8Array(4);new DataView(duration.buffer).setFloat32(0,end+60);
 const cluster=element(0x1f43b675,num(0xe7,0),block(1,0,[20,30]),block(2,0,[24,0]),block(1,lastVideo,[40,50]),block(2,2000,[24,0]),block(2,2060,[24,0]),block(2,end,[24,1],lace?130:128));
 const cues=element(0x1c53bb6b,element(0xbb,element(0xb7,num(0xf7,audioCue?2:1))));
 return element(0x18538067,element(0x1549a966,num(0x2ad7b1,1000000),element(0x4489,duration)),element(0x1654ae6b,track(1,1,'V_VP9'),track(2,2,'A_OPUS')),cluster,cues);
}
const timing={mutedAt:1,minimumMediaTime:2,originalMediaDuration:4.06};
const pcm=(amplitude=0)=>{const a=new Float32Array(5000);a[4500]=amplitude;return {numberOfChannels:2,length:a.length,sampleRate:1000,getChannelData:()=>a};};
test('same-size WebM normalization preserves video and all retained audio bytes, updates duration and ignores Void on repeat',()=>{
 const raw=fixture(),plan=planWebmTail(raw,timing);assert.equal(plan.receipt.status,'planned');assert.equal(plan.receipt.removedPackets,1);
 const output=applyWebmTail(raw,plan);assert.equal(output.length,raw.length);
 const changed=output.reduce((n,v,i)=>n+(v!==raw[i]?1:0),0);assert.ok(changed>0&&changed<16);
 assert.equal(output[plan.removed[0].el.start],0xec);
 assert.equal(planWebmTail(output,timing).receipt.status,'unchanged');
 assert.ok(Math.abs(plan.receipt.outputDuration-2.12)<.001);
});
test('refuses to cut near audible race time, outside mapped coverage, or with source clock mismatch',()=>{
 const raw=fixture();
 for(const t of [{...timing,mutedAt:1.8},{...timing,minimumMediaTime:3},{...timing,originalMediaDuration:6}])assert.equal(planWebmTail(raw,t).receipt.status,'refused');
});
test('refuses audio lacing, non-video cues and malformed or unknown-size data',()=>{
 for(const raw of [fixture({lace:true}),fixture({audioCue:true}),new Uint8Array([0x18,0x53,0x80,0x67,0xff]),new Uint8Array([0])])assert.throws(()=>planWebmTail(raw,timing),/WebM tail/);
});
test('a normal short audio tail is unchanged',()=>assert.equal(planWebmTail(fixture({end:2120}),{...timing,originalMediaDuration:2.18}).receipt.status,'unchanged'));
test('decoded silence is independently required in all channels',async()=>{
 const blob=new Blob([fixture()],{type:'video/webm'});
 const yes=await normalizeWebmTail(blob,timing,{decode:async()=>pcm()});assert.equal(yes.receipt.status,'trimmed');assert.equal(yes.receipt.silenceProof.peak,0);
 const no=await normalizeWebmTail(blob,timing,{decode:async()=>pcm(.01)});assert.equal(no.blob,blob);assert.equal(no.receipt.status,'refused');
 const unavailable=await normalizeWebmTail(blob,timing,{decode:async()=>{throw Error('decoder unavailable');}});assert.equal(unavailable.blob,blob);assert.equal(unavailable.receipt.status,'refused');
 assert.equal(silentSuffix(pcm(),6).silent,false);
});
test('non-WebM output is never rewritten',async()=>{
 const blob=new Blob(['mp4'],{type:'video/mp4'});const result=await normalizeWebmTail(blob,timing);assert.equal(result.blob,blob);assert.equal(result.receipt.status,'unchanged');
});
