// Actual WebGL frames, advanced at a fixed 120 Hz simulation / 30 Hz camera.
// The MP4s are silent, offline camera proofs, not native-recording/FPS evidence.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {cpus,platform} from 'node:os';
import {GAME_VERSION} from '../game/version.mjs';

const output=process.env.NITRO_TUNNEL_REVIEW_OUTPUT??'artifacts/text-tunnel/tunnel';
mkdirSync(output,{recursive:true});
const report={schema:'nitro-fury.tunnel-gpu-review.v1',gameVersion:GAME_VERSION,baseline:'a73287620664f81438bd2aa608111fb8acc2f197',
 environment:{cpu:cpus()[0]?.model,platform:platform(),node:process.version,quality:'Low',renderResolution:{width:960,height:540},masterResolution:{width:1920,height:1080}},runs:[],
 limitations:['SwiftShader software WebGL2 on Linux, not a physical iPad/GPU performance measurement.','Camera proof clips contain independently rendered frames at a fixed 30 fps and no audio. Native MediaRecorder/audio remains covered by the production workflow.']};
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
report.environment.browser=browser.version();
try{
 for(const [label,base] of [['before',process.env.NITRO_TEXT_BASELINE_URL??'http://127.0.0.1:8003'],['after',process.env.RACING_BASE_URL??'http://127.0.0.1:8000']]){
  const page=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/tunnel-review.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="th"><meta charset="utf-8"><title>Tunnel camera review</title><canvas id="review"></canvas></html>'}));
  await page.goto(base+'/tunnel-review.html');
  for(const spec of [
   {id:'far-pair',ids:[7,4],mode:'pair',warm:54,from:59,to:61,stills:[59.6666666667,60]},
   {id:'close-pair',ids:[7,3],mode:'crane',warm:60,from:62.5,to:71,stills:[63.3,66.9666666667,69.8666666667]}
  ]){
   const name=`${label}-${spec.id}`,framesDir=`${output}/${name}-frames`;mkdirSync(framesDir,{recursive:true});
   await page.evaluate(async spec=>{
    const [{Track,DT},{Race},{Renderer,racerVisibilityPoints},{drawBroadcast}]=await Promise.all([import('/game/physics.mjs'),import('/game/race.mjs'),import('/game/renderer.mjs'),import('/game/broadcast.mjs')]);
    const track=new Track(),race=new Race(track).reset(8,3,1),rules={intensity:1,drift:true,boost:true,technique:'auto',laps:1};race.start(true);
    // Match the game's actual Low budget: 960x540 WebGL, composited into the
    // unchanged 1920x1080 master. Camera geometry/aspect and every tick remain.
    const surface=document.createElement('canvas'),renderer=new Renderer(surface,track);renderer.setQuality('low');renderer.resize(960,540);
    const canvas=document.querySelector('#review');canvas.width=1920;canvas.height=1080;const ctx=canvas.getContext('2d');
    await document.fonts.ready;
    // Independent intersection geometry from the actual Neon roof/wall dimensions,
    // not renderer.cameraOccluders (whose missing quads caused the regression).
    const triangles=[],point=(p,o,h)=>[p.x+p.rx*o,p.height+h,p.z+p.rz*o];
    const triangle=(a,b,c,kind)=>({a,b,c,kind,min:a.map((v,i)=>Math.min(v,b[i],c[i])),max:a.map((v,i)=>Math.max(v,b[i],c[i]))});
    const quad=(a,b,c,d,kind)=>triangles.push(triangle(a,b,c,kind),triangle(a,c,d,kind));
    for(let s=2120;s<2335;s+=2){const a=track.at(s),b=track.at(Math.min(s+2,2335)),wa=a.width/2+.7,wb=b.width/2+.7;for(const side of [-1,1])quad(point(a,side*wa,0),point(b,side*wb,0),point(b,side*wb,6.7),point(a,side*wa,6.7),'wall');quad(point(a,-wa-.2,6.8),point(b,-wb-.2,6.8),point(b,wb+.2,6.8),point(a,wa+.2,6.8),'roof');}
    const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const hit=(from,to)=>{const lo=from.map((v,i)=>Math.min(v,to[i])),hi=from.map((v,i)=>Math.max(v,to[i])),d=sub(to,from);for(const t of triangles){if(t.min.some((v,i)=>v>hi[i]||t.max[i]<lo[i]))continue;const e1=sub(t.b,t.a),e2=sub(t.c,t.a),h=cross(d,e2),det=dot(e1,h);if(Math.abs(det)<1e-9)continue;const q=sub(from,t.a),u=dot(q,h)/det;if(u<0||u>1)continue;const r=cross(q,e1),v=dot(d,r)/det;if(v<0||u+v>1)continue;const at=dot(e2,r)/det;if(at>.0001&&at<.9999)return t.kind;}return null;};
    const startTick=Math.round(spec.warm/DT),endTick=Math.round(spec.to/DT),recordTick=Math.round(spec.from/DT),stills=spec.stills.map(t=>Math.round(t/DT/4)*4);
    let tick=0,frame=0;while(tick<startTick){race.step(DT,rules);tick++;}
    const shot={mode:spec.mode,ids:spec.ids,reason:'ตรวจปากอุโมงค์ · ติดตามรถที่เลือก'};
    window.__tunnelReview={renderer,step(count){const batch=[];for(let n=0;n<count&&tick<endTick;n++){
     for(let j=0;j<4;j++){race.step(DT,rules);tick++;}
     const primary=race.entries.find(e=>e.id===spec.ids[0]),identity=stills.includes(tick)?JSON.stringify(race.save()):null;
     renderer.render(primary.car,1/30,spec.mode,true,true,race.entries,null,shot);
     const view=renderer.lastView,visibleIds=view.visibleIds??spec.ids,offscreenIds=view.offscreenIds??[],blocked=[];
     for(const id of visibleIds)for(const target of racerVisibilityPoints(race.entries.find(e=>e.id===id).car)){const kind=hit(view.eye,target);if(kind){blocked.push({id,kind});break;}}
     const q=track.nearest(view.eye[0],view.eye[2],primary.car.index,false,80),eyeOutside=q.s>2120&&q.s<2335&&(Math.abs(q.offset)>q.width/2+.65||view.eye[1]>q.height+6.75||view.eye[1]<q.height+.5);
     const metadata={tick,time:race.time,ids:view.ids,visibleIds,offscreenIds,framingReason:view.framingReason??null,eye:view.eye,target:view.target,cut:!!view.cameraCut,cutReason:view.cutReason??null,blocked,eyeOutside,glError:renderer.gl.getError(),cars:spec.ids.map(id=>{const e=race.entries.find(e=>e.id===id);return {id,name:e.name,position:[e.car.x,e.car.y,e.car.z],s:e.car.s,roadId:e.car.roadId};})};
     if(identity!==null)metadata.physicsUnchanged=identity===JSON.stringify(race.save());
     if(tick>=recordTick||stills.includes(tick)){
      ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(surface,0,0,1920,1080);drawBroadcast(ctx,{track,race,settings:{hud:true,inputHud:false,raceNumber:1,laps:1,intensity:1},phase:'running',introTime:10,paused:false,prepared:false,replaying:false,shot,view});
      if(tick>=recordTick){metadata.frame=frame++;metadata.jpeg=canvas.toDataURL('image/jpeg',.9).split(',')[1];}
      if(stills.includes(tick))metadata.png=canvas.toDataURL('image/png').split(',')[1];
     }
     batch.push(metadata);
    }return {batch,done:tick>=endTick,gpu:renderer.gpuInfo,world:renderer.worldStats,triangles:triangles.length};}};
   },spec);
   const run={label,...spec,frames:[],files:[]};report.runs.push(run);
   for(;;){
    const data=await page.evaluate(()=>window.__tunnelReview.step(6));run.gpu=data.gpu;run.world=data.world;run.geometryTriangles=data.triangles;
    for(const frame of data.batch){
     if(frame.jpeg){writeFileSync(`${framesDir}/${String(frame.frame).padStart(5,'0')}.jpg`,Buffer.from(frame.jpeg,'base64'));delete frame.jpeg;}
     if(frame.png){const filename=`${name}-tick${frame.tick}.png`;writeFileSync(`${output}/${filename}`,Buffer.from(frame.png,'base64'));delete frame.png;run.files.push(filename);}
     run.frames.push(frame);
     assert.equal(frame.glError,0,`${name} WebGL error at ${frame.time}`);
     assert.deepEqual(frame.ids,spec.ids,`${name} must preserve the requested pair`);
     if(frame.physicsUnchanged!==undefined)assert.equal(frame.physicsUnchanged,true,'rendering must not alter the race');
    }
    if(data.done)break;
   }
   run.summary={renderedFrames:run.frames.length,videoFrames:run.frames.filter(f=>f.frame!==undefined).length,blockedFrames:run.frames.filter(f=>f.blocked.length).length,eyeOutsideFrames:run.frames.filter(f=>f.eyeOutside).length,cuts:run.frames.filter(f=>f.cut).map(f=>({time:f.time,reason:f.cutReason})),offscreenFrames:run.frames.filter(f=>f.offscreenIds.length).length};
   const mp4=`${name}-camera-proof-silent.mp4`,converted=spawnSync('ffmpeg',['-y','-v','error','-framerate','30','-i',`${framesDir}/%05d.jpg`,'-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',`${output}/${mp4}`],{encoding:'utf8'});
   assert.equal(converted.status,0,converted.stderr);run.files.push(mp4);rmSync(framesDir,{recursive:true});
   if(label==='after'){
    assert.equal(run.summary.blockedFrames,0,`${spec.id}: visible cars must not be behind roof/walls`);
    assert.equal(run.summary.eyeOutsideFrames,0,`${spec.id}: camera must stay in the tunnel corridor`);
    if(spec.id==='far-pair')assert.ok(run.frames.some(f=>f.offscreenIds.includes(4)&&f.visibleIds.includes(7)&&f.framingReason==='tunnel-separated'),'an impossible tunnel pair needs truthful primary/secondary metadata');
   }
   await page.evaluate(()=>{const r=window.__tunnelReview.renderer;r.dispose();r.gl.getExtension('WEBGL_lose_context')?.loseContext();delete window.__tunnelReview;});
   writeFileSync(`${output}/tunnel-review.json`,JSON.stringify(report,null,2));console.log('PASS WebGL tunnel review',name,JSON.stringify(run.summary));
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 const before=report.runs.find(r=>r.label==='before'&&r.id==='far-pair');
 assert.ok(before.summary.blockedFrames>0,'the immutable previous renderer must reproduce the roof/wall visibility defect');
 for(const after of report.runs.filter(r=>r.label==='after')){
  const old=report.runs.find(r=>r.label==='before'&&r.id===after.id);
  assert.deepEqual(after.frames.map(f=>({tick:f.tick,cars:f.cars})),old.frames.map(f=>({tick:f.tick,cars:f.cars})),'before/after must use identical race states');
 }
 report.status='passed';
}catch(error){report.status='failed';report.error=String(error.stack??error);throw error;}
finally{writeFileSync(`${output}/tunnel-review.json`,JSON.stringify(report,null,2));await browser.close();}
