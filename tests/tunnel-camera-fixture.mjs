// Real race trajectories and an independent triangle oracle for Metro camera tests.
import {Track,DT} from '../game/physics.mjs';
import {Race} from '../game/race.mjs';
import {RaceReplay} from '../game/replay.mjs';
import {StoryDirector} from '../game/story-director.mjs';
import * as currentRenderer from '../game/renderer.mjs';

export const TUNNEL_MODES=['chase','hood','side','orbit','crane','trackside','pair','finish','junction'];
export function captureTunnelRace({seed=3,count=8,intensity=1,grid}={}){
 const track=new Track(),race=new Race(track).reset(count,seed,intensity,grid?{grid}:{}),rules={intensity,drift:true,boost:true,technique:'auto',laps:1};
 const replay=new RaceReplay(track,rules).begin(race),director=new StoryDirector(),frames=[];race.start(true);let shot;
 for(let tick=1;!race.done&&tick<120*120;tick++){
  replay.record(race,race.step(DT,rules));if(tick%2===0)shot=director.update(race,1/60,replay.events.slice(-24),rules);
  if(race.entries.some(e=>e.status==='active'&&e.car.s>1880&&e.car.s<2460))frames.push({tick,time:race.time,shot,entries:race.entries.map(e=>({...e,car:{...e.car}}))});
 }
 return {track,race,rules,frames,seed,count,finalState:JSON.stringify(race.save())};
}
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// Match the actual rendered quad diagonal, but do not call the camera's collision
// implementation: this oracle caught the missing quads in a732876.
export function tunnelTriangles(track){
 const triangles=[],tunnel=track.sectors.find(s=>s.id==='tunnel'),point=(p,o,h)=>[p.x+p.rx*o,p.height+h,p.z+p.rz*o];
 const quad=(a,b,c,d,kind)=>{for(const [x,y,z]of[[a,b,c],[a,c,d]])triangles.push({a:x,e1:sub(y,x),e2:sub(z,x),kind,min:x.map((v,i)=>Math.min(v,y[i],z[i])),max:x.map((v,i)=>Math.max(v,y[i],z[i]))});};
 for(let s=tunnel.start;s<tunnel.end;s+=2){const a=track.at(s),b=track.at(Math.min(s+2,tunnel.end)),wa=a.width/2+.7,wb=b.width/2+.7;
  for(const side of [-1,1])quad(point(a,side*wa,0),point(b,side*wb,0),point(b,side*wb,6.7),point(a,side*wa,6.7),'wall');
  quad(point(a,-wa-.2,6.8),point(b,-wb-.2,6.8),point(b,wb+.2,6.8),point(a,wa+.2,6.8),'roof');
 }
 return triangles;
}
export function tunnelRayHit(eye,target,triangles){
 const lo=eye.map((v,i)=>Math.min(v,target[i])),hi=eye.map((v,i)=>Math.max(v,target[i])),direction=sub(target,eye);
 for(const t of triangles){
  if(t.min.some((v,i)=>v>hi[i]||t.max[i]<lo[i]))continue;
  const h=cross(direction,t.e2),det=dot(t.e1,h);if(Math.abs(det)<1e-9)continue;
  const q=sub(eye,t.a),u=dot(q,h)/det;if(u<0||u>1)continue;
  const r=cross(q,t.e1),v=dot(direction,r)/det;if(v<0||u+v>1)continue;
  const distance=dot(t.e2,r)/det;if(distance>.0001&&distance<.9999)return t.kind;
 }
 return null;
}
export function bodyInFrame(view,car,margin=.995){
 const m=view.vp;
 for(const x of [-1.25,1.25])for(const z of [-2.5,2.5])for(const y of [.02,1.52]){
  const X=car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),Y=car.y+y,Z=car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw),w=m[3]*X+m[7]*Y+m[11]*Z+m[15];
  if(w<=0||Math.abs((m[0]*X+m[4]*Y+m[8]*Z+m[12])/w)>margin||Math.abs((m[1]*X+m[5]*Y+m[9]*Z+m[13])/w)>margin)return false;
 }
 return true;
}
export function traceTunnelCamera(fixture,{mode='pair',ids=[7,3],pattern=[2],aspect=16/9,renderer=currentRenderer,world,collect=false}={}){
 const {track,frames}=fixture;world??=renderer.buildCity(track,'low');const triangles=tunnelTriangles(track),camera=new renderer.Camera(),rig=new renderer.CameraRig();
 const stats={mode,ids,pattern,frames:0,tunnelFrames:0,blocked:0,fixtureBlocked:0,outside:0,unframed:0,declaredOffscreen:0,maxContinuousVerticalSpeed:0,cuts:[],failures:[],samples:[]};
 let key='',anchor,clearCorridor=false,avoidancePreset=null,fixedCameraOffset=null,previous=null,lastTick=null,step=0;
 for(let i=0;i<frames.length;i+=pattern[step++%pattern.length]){
  const frame=frames[i],shot=mode==='director'?frame.shot:{mode,ids},focus=frame.entries.find(e=>e.id===shot.ids[0]),car=focus.car;
  if(shot.ids.some(id=>frame.entries.find(e=>e.id===id).status!=='active')||car.s<1920||car.s>2450)continue;
  const dt=lastTick===null?pattern[0]*DT:(frame.tick-lastTick)*DT;lastTick=frame.tick;
  const broadcast=['pair','junction','finish','trackside'].includes(shot.mode),baseMode=['chase','hood','side','orbit','crane'].includes(shot.mode)?shot.mode:'chase',nextKey=renderer.cameraShotKey?.(shot)??shot.mode+':'+shot.ids.join(',')+':'+(shot.reason??'');
  if(nextKey!==key){key=nextKey;anchor=broadcast?renderer.selectBroadcastAnchor(track,frame.entries,shot):null;clearCorridor=false;avoidancePreset=null;fixedCameraOffset=null;}
  const follow=renderer.frameCamera({...camera.update(car,track,dt,baseMode,aspect),mode:baseMode,ids:shot.ids},frame.entries,aspect);
  const desired=broadcast?renderer.broadcastCamera(track,frame.entries,{...shot,cameraId:anchor.id,clearCorridor,avoidancePreset,fixedCameraOffset},aspect,world.cameraOccluders):follow;
  if(desired.tunnelFraming){clearCorridor=false;avoidancePreset=null;}
  else if(desired.obstructionAvoided){clearCorridor=true;avoidancePreset=desired.avoidancePreset;}
  if(Number.isFinite(desired.fixedCameraOffset))fixedCameraOffset=desired.fixedCameraOffset;
  const view=rig.update(desired,track,frame.entries,dt,aspect,{key,obstacles:world.cameraOccluders}),selected=(view.visibleIds??shot.ids).map(id=>frame.entries.find(e=>e.id===id));
  const relevant=car.s>=2060&&car.s<=2410,record={tick:frame.tick,time:frame.time,station:car.s,mode:shot.mode,ids:shot.ids,visibleIds:view.visibleIds??shot.ids,eye:view.eye,target:view.target,fov:view.fov,cut:view.cameraCut,cutReason:view.cutReason,framingReason:view.framingReason,mounted:!!view.mounted,sceneId:view.sceneId};
  stats.frames++;if(relevant)stats.tunnelFrames++;if(view.offscreenIds?.length)stats.declaredOffscreen++;
  if(view.cameraCut)stats.cuts.push({...record});
  const fail=reason=>{if(stats.failures.length<12)stats.failures.push({...record,reason});};
  if(!view.eye.every(Number.isFinite)||!view.vp.every(Number.isFinite))fail('non-finite');
  if(JSON.stringify(view.ids)!==JSON.stringify(shot.ids))fail('requested-identity-changed');
  if(previous&&!view.cameraCut&&relevant){const speed=Math.abs(view.eye[1]-previous.view.eye[1]-(car.y-previous.carY))/dt;stats.maxContinuousVerticalSpeed=Math.max(stats.maxContinuousVerticalSpeed,speed);}
  if(shot.mode!=='hood')for(const e of selected){
   if(e.status!=='active')continue;
   const obstruction=renderer.racerVisibilityPoints(e.car).some(p=>tunnelRayHit(view.eye,p,triangles));
   if(obstruction){stats.blocked++;fail('tunnel-ray');}
   if(!bodyInFrame(view,e.car)){stats.unframed++;fail('body-clipped');}
  }
  if(relevant&&shot.mode!=='hood'&&renderer.racersObstructed(view.eye,selected,world.cameraOccluders)){stats.fixtureBlocked++;fail('solid-fixture');}
  const q=track.nearest(view.eye[0],view.eye[2],Math.round(car.s/track.step),false,Math.ceil((Math.hypot(view.eye[0]-car.x,view.eye[2]-car.z)+35)/track.step));
  // Moving tunnel booms must remain inside their corridor. A mounted harbor
  // camera can be outside the tube footprint while looking back at Cargo;
  // it still must clear every independent roof/wall ray to its visible cars.
  const overTube=Math.abs(q.offset)<=q.width/2+.65;
  if(q.s>=2120&&q.s<=2335&&(!view.mounted||overTube)&&(!overTube||view.eye[1]>q.height+6.15||view.eye[1]<q.height+.85)){stats.outside++;fail('eye-outside-interior');}
  if(collect)stats.samples.push(record);previous={view,carY:car.y};
 }
 return stats;
}
