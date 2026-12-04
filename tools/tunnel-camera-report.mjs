// Reproduce the render-only Metro audit from an actual, unmodified S+ race.
// node tools/tunnel-camera-report.mjs [output.json]
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus,platform} from 'node:os';
import {execFileSync} from 'node:child_process';
import {GAME_VERSION} from '../game/version.mjs';
import {buildCity} from '../game/renderer.mjs';
import {captureTunnelRace,traceTunnelCamera,TUNNEL_MODES} from '../tests/tunnel-camera-fixture.mjs';

const output=process.argv[2]??'docs/verification/tunnel-camera-0.5.1.json',started=performance.now();
const fixture=captureTunnelRace(),world=buildCity(fixture.track,'low'),traces=[];
const hash=content=>createHash('sha256').update(content).digest('hex');
const cameraFiles=['game/renderer.mjs','game/story-director.mjs','tests/tunnel-camera-fixture.mjs','tests/tunnel-camera.test.mjs','tests/mounted-camera.test.mjs'];
const physicsFiles=['game/physics.mjs','game/race.mjs','game/tracks.mjs','game/neon-rush.mjs','game/road-network.mjs','game/boost.mjs','game/collision.mjs','game/damage.mjs','game/launch.mjs','game/snapshot.mjs','game/legacy-neon-rush.mjs'];
function run(group,options){const result=traceTunnelCamera(fixture,{...options,world});traces.push({group,...result});}
for(const mode of TUNNEL_MODES)run('close-pair-60Hz',{mode,ids:[7,3]});
for(let id=0;id<8;id++)for(const mode of TUNNEL_MODES)run('all-drivers-15Hz',{mode,ids:[id],pattern:[8]});
for(const ids of [[7,4],[0,5]])for(const mode of TUNNEL_MODES)run('separated-pair-variable',{mode,ids,pattern:[2,5,1,16,3,7,30]});
for(const mode of [...TUNNEL_MODES,'director'])run('close-pair-variable-and-director',{mode,ids:[7,3],pattern:[2,5,1,16,3,7,30]});
const sum=field=>traces.reduce((v,t)=>v+t[field],0),insideCuts=t=>t.cuts.filter(c=>c.station>=2120&&c.station<=2335);
const movingClosePairs=traces.filter(t=>t.group==='close-pair-60Hz'&&t.mode!=='finish');
const baselinePath='docs/verification/tunnel-camera-before-a732876.json';
const before=existsSync(baselinePath)?JSON.parse(readFileSync(baselinePath)):null;
const report={schema:'nitro-fury.tunnel-camera-audit.v1',gameVersion:GAME_VERSION,
 source:{baselineCommit:'a73287620664f81438bd2aa608111fb8acc2f197',cameraSha256:Object.fromEntries(cameraFiles.map(f=>[f,hash(readFileSync(f))])),physicsSha256:Object.fromEntries(physicsFiles.map(f=>[f,hash(readFileSync(f))])),physicsIdenticalToBaseline:physicsFiles.every(f=>hash(readFileSync(f))===hash(execFileSync('git',['show',`a73287620664f81438bd2aa608111fb8acc2f197:${f}`])))},
 environment:{cpu:cpus()[0]?.model,platform:platform(),node:process.version,quality:'Low geometry; visibility surfaces separately tested identical at Medium/High'},
 setup:{trackId:'neon-rush',trackVersion:fixture.track.version,count:8,seed:3,rules:fixture.rules,physicsHz:120,cameraHz:[60,15],unevenPhysicsTicksPerRender:[2,5,1,16,3,7,30],warmup:'Begin each selected trajectory at focus station1920m; evaluate until2450m while all requested cars remain active.',tunnel:{entry:2120,exit:2335},safetyWindow:[2060,2410]},
 geometry:{independentRoofWallTriangles:648,wallQuads:216,roofQuads:108,ceilingBeams:22,portalHeaders:2,visibilityBodySamples:13},
 before:before?{artifact:baselinePath,scope:'Earlier actual60Hz gallery,36 trajectories, retains full focus-window counts. Its last few frames may include a finished secondary; current checks exclude inactive cars. The final GPU before/after comparisons use identical ticks and active cars.',trajectories:before.results.length,blockedFrames:before.results.reduce((v,t)=>v+t.obstructed,0),examples:before.results.filter(t=>t.mode==='pair').map(t=>({mode:t.mode,ids:t.ids,frames:t.frames,blockedFrames:t.obstructed,eyeOutsideFrames:t.eyeOutside,cuts:t.cuts.length,first:t.first[0]}))}:null,
 after:{trajectories:traces.length,frames:sum('frames'),tunnelAndPortalFrames:sum('tunnelFrames'),roofWallObstructions:sum('blocked'),solidFixtureObstructions:sum('fixtureBlocked'),outsideEyes:sum('outside'),clippedBodies:sum('unframed'),explicitOffscreenFrames:sum('declaredOffscreen'),explicitSecondaryOffscreenFrames:traces.filter(t=>t.mode!=='finish'&&t.mode!=='director').reduce((n,t)=>n+t.declaredOffscreen,0),fixedFinishOffscreenFrames:traces.filter(t=>t.mode==='finish').reduce((n,t)=>n+t.declaredOffscreen,0),directorRequestedOffscreenFrames:traces.filter(t=>t.mode==='director').reduce((n,t)=>n+t.declaredOffscreen,0),maxContinuousRelativeVerticalSpeedMps:Math.max(...traces.map(t=>t.maxContinuousVerticalSpeed)),physicsStateUnchanged:JSON.stringify(fixture.race.save())===fixture.finalState,closePairHiddenFrames:movingClosePairs.reduce((v,t)=>v+t.declaredOffscreen,0),closePairMovingModeCount:movingClosePairs.length,closePairTunnelCuts:movingClosePairs.reduce((v,t)=>v+insideCuts(t).length,0),sameShotMinimumCutSeparationSeconds:Math.min(...traces.filter(t=>t.mode!=='director').flatMap(t=>insideCuts(t).slice(1).map((c,i)=>c.time-insideCuts(t)[i].time)))},
 intentionalBehavior:{separatedPair:'Keep requested IDs/ranks and audio focus unchanged. Render a legal primary view with visibleIds/offscreenIds/framingReason=tunnel-separated; hold the composition until both cars leave the portal area.',restrictedBoom:'If a side/orbit interpolation would enter concrete, cut once to a legal corridor and hold it instead of retrying the obstructed angle each frame.',fixedFinish:'Finish is now a world-mounted line camera in automatic and manual modes. It intentionally reports requested racers still in Metro as off-screen; it must not teleport into the tunnel. closePairHiddenFrames covers the eight moving modes only, with fixedFinishOffscreenFrames reported separately.',mountedScenic:'Exterior mounted Harbor views are allowed outside the physical tube footprint and must still clear independent roof/wall rays to every declared visible actor. Auto HUD binding selects actual sceneVisibleIds; this numerical audit additionally retains requested off-screen identities as diagnostic metadata.',hood:'First-person view: test the actual camera interior position, not visibility of its own complete exterior body.'},
 limitations:['These are real race trajectories with numerical camera/geometry verification, not measured GPU frame rates.','The independent triangle oracle covers walls/roof; separate checks cover actual world occluders, beams and portal geometry.','GPU before/after frames and silent30fps camera-proof clips are produced separately by tests/browser-tunnel-review.mjs.','This audit uses seed3 and the eight-car maximum-skill field. It does not claim every possible seed, manual camera switch instant, physical iPad/Safari build, or installed SimVerse recording host has been exercised.'],
 elapsedMs:performance.now()-started,traces};
if(!Number.isFinite(report.after.sameShotMinimumCutSeparationSeconds))report.after.sameShotMinimumCutSeparationSeconds=null;
report.status=traces.every(t=>!t.failures.length)&&report.source.physicsIdenticalToBaseline&&report.after.physicsStateUnchanged?'passed':'failed';
writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,output,...report.after,elapsedMs:report.elapsedMs},null,2));if(report.status!=='passed')process.exitCode=1;
