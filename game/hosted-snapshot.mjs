// SimVerse SDK v10 limits scene snapshots to 512 KiB, 50,000 JSON nodes and
// 32 levels. Full production archives remain available via standalone export.
const MAX_BYTES=512*1024,MAX_NODES=50000,MAX_DEPTH=32;
export function fitsHostedSnapshot(value){
 try{
  const json=JSON.stringify(value);if(!json||json.length>MAX_BYTES||new TextEncoder().encode(json).byteLength>MAX_BYTES)return false;
  const root=JSON.parse(json);if(!root||typeof root!=='object')return false;
  const stack=[{v:root,depth:0}];let nodes=0;
  while(stack.length){const {v,depth}=stack.pop();if(++nodes>MAX_NODES||depth>MAX_DEPTH||typeof v==='number'&&!Number.isFinite(v))return false;
   if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k)||nodes+stack.length>=MAX_NODES)return false;stack.push({v:x,depth:depth+1});}
  }return true;
 }catch{return false;}
}
const histories=['decisions','routes','drifts','nitro'];
function clearTelemetryHistory(telemetry){if(!telemetry)return false;let removed=false;for(const key of histories)if(Array.isArray(telemetry[key])&&telemetry[key].length){telemetry[key]=[];removed=true;}return removed;}
export function compactHostedSnapshot(snapshot,{replayWasOmitted=false}={}){
 if(!replayWasOmitted&&fitsHostedSnapshot(snapshot))return snapshot;
 const out=structuredClone(snapshot),producer=out.producer;
 if(!producer)throw Error('Invalid producer snapshot');
 const historyOmitted=replayWasOmitted||!!out.replay, savedLive=!!producer.replaying;
 // A replay preview cannot continue deterministically without its archive.
 // Preserve the underlying official race/results instead of creating a new
 // scoring heat from the preview. The full archive is a separate download.
 if(savedLive){const live=producer.live;if(!live)throw Error('Export the full replay before saving this preview in Studio');
  Object.assign(out,{race:live.race,vehicle:live.vehicle,driver:live.driver,phase:live.phase,finishedTime:live.finishedTime,paused:true});
 }
 out.replay=null;producer.replaying=false;producer.replaySelection=null;producer.live=null;
 out.hostedSnapshot={historyOmitted,savedLive,telemetryHistoryOmitted:false};
 if(fitsHostedSnapshot(out))return out;
 // Telemetry lists are append-only narrative evidence, not physics inputs.
 // Keep accumulated scalar counters, all vehicle/driver state, scores and
 // sector splits, and only omit verbose detail if the host limit requires it.
 let omitted=false;
 for(const entry of out.race?.entries??[])omitted=clearTelemetryHistory(entry.telemetry)||omitted;
 for(const heat of producer.episode?.results??[])for(const result of heat.results??[])omitted=clearTelemetryHistory(result.telemetry)||omitted;
 out.hostedSnapshot.telemetryHistoryOmitted=omitted;
 if(!fitsHostedSnapshot(out))throw Error('Scene exceeds SimVerse snapshot limits; export the full game save instead');
 return out;
}
