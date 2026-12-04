// Chromium's finalized WebM can contain silent audio packets after its last
// delivered video frame. Remove only a verified silent suffix, without changing
// video packets, retained audio, cluster positions or seek offsets.
const ID={segment:0x18538067,info:0x1549a966,tracks:0x1654ae6b,cluster:0x1f43b675,cues:0x1c53bb6b,entry:0xae,number:0xd7,type:0x83,codec:0x86,scale:0x2ad7b1,duration:0x4489,stamp:0xe7,simple:0xa3,group:0xa0,block:0xa1,crc:0xbf,void:0xec,cuePoint:0xbb,cuePositions:0xb7,cueTrack:0xf7};
function fail(message){throw Error('WebM tail: '+message);}
function vint(bytes,pos,end,identifier=false){
 let mask=128,width=1;while(width<=8&&!(bytes[pos]&mask)){mask>>=1;width++;}
 if(width>8||pos+width>end||identifier&&width>4)fail('invalid variable integer');
 let value=BigInt(identifier?bytes[pos]:bytes[pos]&~mask);
 for(let i=1;i<width;i++)value=value*256n+BigInt(bytes[pos+i]);
 const unknown=!identifier&&value===(1n<<BigInt(7*width))-1n;
 if(!unknown&&value>BigInt(Number.MAX_SAFE_INTEGER))fail('oversize variable integer');
 return {value:Number(value),width,unknown};
}
function elements(bytes,start,end){
 const out=[];for(let pos=start;pos<end;){const id=vint(bytes,pos,end,true),size=vint(bytes,pos+id.width,end),data=pos+id.width+size.width;
  if(size.unknown||data+size.value>end)fail('expected finalized finite-size elements');
  out.push({id:id.value,start:pos,data,end:data+size.value});pos=data+size.value;
 }return out;
}
function one(items,id){const matches=items.filter(x=>x.id===id);if(matches.length!==1)fail('missing or repeated element '+id.toString(16));return matches[0];}
function uint(bytes,el){let n=0;for(let i=el.data;i<el.end;i++){n=n*256+bytes[i];if(!Number.isSafeInteger(n))fail('oversize integer');}return n;}
function children(bytes,el){const out=elements(bytes,el.data,el.end);if(out.some(x=>x.id===ID.crc))fail('checksummed elements are not supported');return out;}
function opusDuration(bytes,start,end){
 if(start>=end)fail('empty Opus packet');const toc=bytes[start],config=toc>>3,code=toc&3;
 const frame=config>=16?[2.5,5,10,20][config%4]:config>=12?[10,20][config%2]:[10,20,40,60][config%4];
 const count=code===0?1:code===3?(start+1<end?bytes[start+1]&63:0):2;
 if(count<1||frame*count>120)fail('invalid Opus duration');return frame*count/1000;
}
function replaceWithVoid(bytes,el){
 const total=el.end-el.start;let width=1;
 while(width<=8){const size=total-1-width;if(size>=0&&BigInt(size)<(1n<<BigInt(7*width))-1n){let value=BigInt(size)|(1n<<BigInt(7*width));bytes[el.start]=ID.void;for(let i=width;i>=1;i--){bytes[el.start+i]=Number(value&255n);value>>=8n;}bytes.fill(0,el.start+1+width,el.end);return;}width++;}
 fail('cannot preserve element length');
}
export function planWebmTail(bytes,{mutedAt,minimumMediaTime=0,originalMediaDuration}={}){
 if(!(bytes instanceof Uint8Array)||!Number.isFinite(mutedAt)||mutedAt<0||!Number.isFinite(minimumMediaTime)||minimumMediaTime<0)fail('invalid capture timing');
 const segment=one(elements(bytes,0,bytes.length),ID.segment),parts=children(bytes,segment),info=children(bytes,one(parts,ID.info)),tracks=children(bytes,one(parts,ID.tracks));
 const scale=info.find(x=>x.id===ID.scale),unit=(scale?uint(bytes,scale):1000000)/1e9,duration=one(info,ID.duration),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(!(unit>0)||![4,8].includes(duration.end-duration.data))fail('unsupported timestamp scale or duration');
 const headerDuration=(duration.end-duration.data===4?view.getFloat32(duration.data):view.getFloat64(duration.data))*unit;
 if(!Number.isFinite(headerDuration)||headerDuration<=0)fail('invalid duration');
 const entries=tracks.filter(x=>x.id===ID.entry).map(el=>{const fields=children(bytes,el);return {number:uint(bytes,one(fields,ID.number)),type:uint(bytes,one(fields,ID.type)),codec:new TextDecoder().decode(bytes.subarray(one(fields,ID.codec).data,one(fields,ID.codec).end))};});
 const video=entries.find(e=>e.type===1),audio=entries.find(e=>e.type===2);
 if(entries.length!==2||!video||!audio||audio.codec!=='A_OPUS'||video.number===audio.number)fail('expected a single video and Opus audio track');
 // Audio-only cue positions could reference removed blocks. Chromium writes video cues.
 for(const el of parts.filter(x=>x.id===ID.cues))for(const point of children(bytes,el).filter(x=>x.id===ID.cuePoint))for(const position of children(bytes,point).filter(x=>x.id===ID.cuePositions))if(uint(bytes,one(children(bytes,position),ID.cueTrack))!==video.number)fail('non-video cue position');
 let videoLast=-Infinity,audioEnd=-Infinity;const packets=[];
 for(const cluster of parts.filter(x=>x.id===ID.cluster)){
  const fields=children(bytes,cluster),base=uint(bytes,one(fields,ID.stamp));
  for(const el of fields){if(el.id!==ID.simple&&el.id!==ID.group)continue;
   const block=el.id===ID.simple?el:one(children(bytes,el),ID.block),track=vint(bytes,block.data,block.end),pos=block.data+track.width;
   if(track.unknown||pos+3>block.end)fail('invalid block header');
   const time=(base+view.getInt16(pos))*unit;
   if(track.value===video.number){videoLast=Math.max(videoLast,time);continue;}
   if(track.value!==audio.number||(bytes[pos+2]&6)!==0)fail('unsupported audio track or lacing');
   const end=time+opusDuration(bytes,pos+3,block.end);audioEnd=Math.max(audioEnd,end);packets.push({el,time,end});
  }
 }
 if(!Number.isFinite(videoLast)||!Number.isFinite(audioEnd))fail('missing media packets');
 const gap=audioEnd-videoLast,receipt={status:'unchanged',videoLastTimestamp:videoLast,sourceAudioEnd:audioEnd,sourceHeaderDuration:headerDuration,mutedAt,removedPackets:0};
 if(gap<=.35)return {receipt};
 // The race audio track was disabled before the hold. Never trim audio near
 // that boundary, or beyond what the recording map can substantiate.
 const cutoff=videoLast+.10;
 if(videoLast<mutedAt+.5)return {receipt:{...receipt,status:'refused',reason:'last video is too close to audible race audio'}};
 if(Number.isFinite(originalMediaDuration)&&Math.abs(headerDuration-originalMediaDuration)>1.25)return {receipt:{...receipt,status:'refused',reason:'source duration differs from capture clock'}};
 const removed=packets.filter(p=>p.time>cutoff),kept=packets.filter(p=>p.time<=cutoff);
 if(!removed.length||!kept.length)return {receipt:{...receipt,status:'refused',reason:'no safe audio suffix'}};
 const newDuration=Math.max(videoLast,...kept.map(p=>p.end)),firstRemoved=Math.min(...removed.map(p=>p.time));
 if(newDuration<minimumMediaTime||firstRemoved<mutedAt+.5)return {receipt:{...receipt,status:'refused',reason:'would remove mapped race coverage or audible audio'}};
 return {duration,unit,removed,receipt:{...receipt,status:'planned',removedPackets:removed.length,firstRemovedTimestamp:firstRemoved,outputDuration:newDuration,outputAudioEnd:Math.max(...kept.map(p=>p.end))}};
}
export function applyWebmTail(bytes,plan){
 if(plan?.receipt?.status!=='planned')fail('no safe trim planned');
 const out=bytes.slice(),view=new DataView(out.buffer,out.byteOffset,out.byteLength);
 for(const {el} of plan.removed)replaceWithVoid(out,el);
 const ticks=plan.receipt.outputDuration/plan.unit,el=plan.duration;
 if(el.end-el.data===4)view.setFloat32(el.data,ticks);else view.setFloat64(el.data,ticks);
 return out;
}
export function silentSuffix(buffer,start,{peakLimit=.001,guardSeconds=.1}={}){
 // decodeAudioData returns channel PCM. Begin slightly before the first
 // removed packet to also cover codec delay and timestamp rounding.
 const from=Math.max(0,Math.floor((start-guardSeconds)*buffer.sampleRate));
 if(!Number.isFinite(start)||from>=buffer.length||buffer.numberOfChannels<1)return {silent:false,peak:null};
 let peak=0;for(let c=0;c<buffer.numberOfChannels;c++){const pcm=buffer.getChannelData(c);for(let i=from;i<pcm.length;i++){const v=Math.abs(pcm[i]);if(!Number.isFinite(v))return {silent:false,peak:null};peak=Math.max(peak,v);}}
 return {silent:peak<=peakLimit,peak,fromSeconds:from/buffer.sampleRate};
}
export async function normalizeWebmTail(blob,timing,{decode=async bytes=>{const Context=globalThis.OfflineAudioContext??globalThis.webkitOfflineAudioContext;if(!Context)fail('audio decoder unavailable');return new Context(1,1,48000).decodeAudioData(bytes);}}={}){
 if(!blob.type.startsWith('video/webm'))return {blob,receipt:{status:'unchanged',reason:'non-WebM recording'}};
 try{
  const bytes=new Uint8Array(await blob.arrayBuffer()),plan=planWebmTail(bytes,timing);
  if(plan.receipt.status!=='planned')return {blob,receipt:plan.receipt};
  const pcm=await decode(bytes.slice().buffer),proof=silentSuffix(pcm,plan.receipt.firstRemovedTimestamp);
  if(!proof.silent)return {blob,receipt:{...plan.receipt,status:'refused',reason:'suffix is not verified silent',silenceProof:proof}};
  return {blob:new Blob([applyWebmTail(bytes,plan)],{type:blob.type}),receipt:{...plan.receipt,status:'trimmed',silenceProof:proof}};
 }catch(error){return {blob,receipt:{status:'refused',reason:String(error.message??error)}};}
}
