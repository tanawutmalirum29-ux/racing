import {SPEED_PADS as NEON_PADS, ISLAND as NEON_ISLAND, islandWidth, JUMP as NEON_JUMP, rampProfile, SECTORS as NEON_SECTORS} from './neon-rush.mjs';
import {clamp,lerp,wrap,smooth,seeded,TAU,sectorAt} from './physics.mjs';
import {INTRO_END} from './launch.mjs';
import {OPENING_MAP_SHOTS,OPENING_GRID_START,OPENING_COUNTDOWN_START} from './opening-programme.mjs';
import {cityLayout,footprintsOverlap} from './city-layout.mjs';
import {renderCityStreets,renderCityArchitecture,renderCityPublicRealm,renderCityBackground} from './city-scenery.mjs';
import {FINISH_PARKING,finishParkingBay,finishParkingBounds} from './finish-parking.mjs';
import {scenicCameraPlan,cameraStations} from './story-director.mjs';
import {emitContactSparks,groundBodyPose,landingAmplitude} from './contact-effects.mjs';
import {bodyDamageUniforms} from './body-damage.mjs';

const V=(x=0,y=0,z=0)=>[x,y,z],sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,t)=>a.map(v=>v*t),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/(Math.hypot(...a)||1));
const I=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
function matrix(a,b){const m=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)m[c*4+r]+=a[k*4+r]*b[c*4+k];return m;}
// Inverse of a column-major projective matrix; pivoting avoids unstable small divisors.
export function inverseMatrix(m){const a=Array.from({length:4},(_,r)=>Array.from({length:8},(_,c)=>c<4?m[c*4+r]:Number(c-4===r)));for(let i=0;i<4;i++){let j=i;for(let k=i+1;k<4;k++)if(Math.abs(a[k][i])>Math.abs(a[j][i]))j=k;if(Math.abs(a[j][i])<1e-10)return null;[a[i],a[j]]=[a[j],a[i]];const div=a[i][i];for(let k=0;k<8;k++)a[i][k]/=div;for(let r=0;r<4;r++)if(r!==i){const d=a[r][i];for(let k=0;k<8;k++)a[r][k]-=d*a[i][k];}}const out=new Float32Array(16);for(let r=0;r<4;r++)for(let c=0;c<4;c++)out[c*4+r]=a[r][c+4];return out;}
export function motionState(speed,boost,accel,mode){const fast=clamp((speed-9)/54,0,1),b=clamp(boost,0,1),a=clamp(accel/10,0,1);const factor=mode==='orbit'?.60:mode==='side'?.84:mode==='hood'?1.13:1;return {fast,boost:b,strength:clamp((Math.pow(fast,.75)*.92+b*.40+a*fast*.10)*factor,0,1.35)};}
function transform(x,y,z,yaw=0,pitch=0,roll=0){const a=I();a[12]=x;a[13]=y;a[14]=z;const b=I(),c=I(),d=I();b[0]=b[10]=Math.cos(yaw);b[2]=-Math.sin(yaw);b[8]=Math.sin(yaw);c[5]=c[10]=Math.cos(pitch);c[6]=Math.sin(pitch);c[9]=-Math.sin(pitch);d[0]=d[5]=Math.cos(roll);d[1]=Math.sin(roll);d[4]=-Math.sin(roll);return matrix(matrix(matrix(a,b),c),d);}
function perspective(fov,aspect,near=.12,far=900){const f=1/Math.tan(fov/2),q=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*q,-1,0,0,2*far*near*q,0]);}
// In the vehicle frame +Z is forward and +X is screen right.
function lookAt(eye,target){const f=norm(sub(target,eye)),r=norm(cross([0,1,0],f)),u=cross(f,r);return new Float32Array([r[0],u[0],-f[0],0,r[1],u[1],-f[1],0,r[2],u[2],-f[2],0,-dot(r,eye),-dot(u,eye),dot(f,eye),1]);}
function color(h){return [((h>>16)&255)/255,((h>>8)&255)/255,(h&255)/255];}
const M=(hex,metal=0,em=0)=>({c:color(hex),metal,em});
const paint=M(0xac242b,.73),paintLight=M(0xc73c38,.76),paintDark=M(0x831a24,.68),carbon=M(0x151c27,.38),rubber=M(0x20212a,.04),rim=M(0xb4c6d3,.95),glass=M(0x203a49,2.8),trim=M(0x091019,.45),whiteLight=M(0xd9f7ff,.15,2.8),redLight=M(0xff263c,.15,2.2);
export const QUALITY=Object.freeze({
 low:Object.freeze({particles:160,skids:120,drawDistance:360,bloom:false,worldDetail:0}),
 medium:Object.freeze({particles:420,skids:280,drawDistance:620,bloom:true,worldDetail:1}),
 high:Object.freeze({particles:760,skids:430,drawDistance:1050,bloom:true,worldDetail:2})
});
const region=(track,s)=>track.sectorAt?.(s)??sectorAt(s,track.length);
const trackRamp=(track,s,o)=>track.rampProfile?.(s,o)??rampProfile(s,o);
class Mesh {
 constructor(){this.a=[];this.cameraOccluders=[];this.roadsideFixtures=[];}
 vertex(p,n,m){this.a.push(...p,...n,...m.c,m.metal,m.em);}
 tri(a,b,c,m,n=null){n=n||norm(cross(sub(b,a),sub(c,a)));if(Math.hypot(...n)<.1)return;this.vertex(a,n,m);this.vertex(b,n,m);this.vertex(c,n,m);}
 quad(a,b,c,d,m,n=null){this.tri(a,b,c,m,n);this.tri(a,c,d,m,n);}
 box(x,y,z,w,h,d,m,yaw=0){const P=(a,b,c)=>[x+a*Math.cos(yaw)+c*Math.sin(yaw),y+b,z-a*Math.sin(yaw)+c*Math.cos(yaw)];const a=P(-w/2,-h/2,-d/2),b=P(w/2,-h/2,-d/2),c=P(w/2,-h/2,d/2),e=P(-w/2,-h/2,d/2),f=P(-w/2,h/2,-d/2),g=P(w/2,h/2,-d/2),i=P(w/2,h/2,d/2),j=P(-w/2,h/2,d/2);this.quad(f,j,i,g,m);this.quad(a,b,c,e,m);this.quad(a,f,g,b,m);this.quad(e,c,i,j,m);this.quad(a,e,j,f,m);this.quad(b,g,i,c,m);if(h>1.3&&Math.max(w,d)>.5)this.cameraOccluders.push({center:[x,y,z],half:[w/2,h/2,d/2],yaw});}
 // Tube along X, with continuous smooth normals. The profile gives x and radius.
 lathe(profile,m,steps=32){for(let k=0;k<profile.length-1;k++){const [x0,r0]=profile[k],[x1,r1]=profile[k+1];const dn=norm([r0-r1,x1-x0,0]);for(let j=0;j<steps;j++){const a=j*TAU/steps,b=(j+1)*TAU/steps;const p=(x,r,t)=>[x,Math.cos(t)*r,Math.sin(t)*r],n=t=>[dn[0],dn[1]*Math.cos(t),dn[1]*Math.sin(t)];const p0=p(x0,r0,a),p1=p(x1,r1,a),p2=p(x1,r1,b),p3=p(x0,r0,b);for(const [v,t] of [[p0,a],[p1,a],[p2,b],[p0,a],[p2,b],[p3,b]])this.vertex(v,n(t),m);}}}
 disk(x,r,m,sign=1,steps=32){for(let j=0;j<steps;j++){const a=j*TAU/steps,b=(j+1)*TAU/steps;this.tri([x,0,0],[x,r*Math.cos(a),r*Math.sin(a)],[x,r*Math.cos(b),r*Math.sin(b)],m,[sign,0,0]);}}
}
function loft(mesh,sections,materials,closed=true){for(let i=0;i<sections.length-1;i++){const a=sections[i],b=sections[i+1];for(let j=0;j<a.length-(closed?0:1);j++){const k=(j+1)%a.length;mesh.quad(a[j],b[j],b[k],a[k],materials[j%materials.length]);}}if(closed){const a=sections[0],b=sections[sections.length-1];for(let j=1;j<a.length-1;j++){mesh.tri(a[0],a[j],a[j+1],materials[0],[0,0,-1]);mesh.tri(b[0],b[j+1],b[j],materials[0],[0,0,1]);}}}
// Longitudinal stations give half-width, fender height and deck height in metres.
const shellStations = [
 [-2.27,.89,.71,.66],[-2.10,1.03,.79,.73],[-1.72,1.10,.88,.765],
 [-1.30,1.135,.92,.77],[-.84,1.05,.83,.745],[-.36,.985,.725,.72],
 [.28,.98,.71,.71],[.78,1.035,.80,.73],[1.27,1.115,.895,.755],
 [1.60,1.08,.80,.69],[1.92,1.015,.65,.55],[2.15,.93,.52,.465],[2.26,.81,.465,.425]
];
function shellDimensions(z) {
 let i=0;
 while(i<shellStations.length-2&&z>shellStations[i+1][0])i++;
 const a=shellStations[i], b=shellStations[i+1], t=clamp((z-a[0])/(b[0]-a[0]),0,1);
 return [lerp(a[1],b[1],t),lerp(a[2],b[2],t),lerp(a[3],b[3],t)];
}
// u runs from the left fender (-1) to the right fender (+1).
function skin(u,z,lift=0) {
 const [width,shoulder,deck]=shellDimensions(z), a=Math.abs(u);
 const f=clamp((a-.37)/.51,0,1), edge=clamp((a-.87)/.13,0,1);
 const hood=clamp((z-.89)/.29,0,1)*clamp((2.20-z)/.30,0,1);
 const channel=.035*hood*Math.exp(-(((a-.53)/.095)**2));
 const y=lerp(deck,shoulder,f*f*(3-2*f))+.018*(1-a*a)-.052*edge*edge-channel;
 const corner=clamp((Math.abs(z)-1.77)/.49,0,1)*a**3;
 return [width*u,y+lift,z-Math.sign(z)*.15*corner];
}
function skinNormal(u,z) {
 return norm(cross(sub(skin(u,z+.004),skin(u,z-.004)),sub(skin(u+.004,z),skin(u-.004,z))));
}
function buildShell(body) {
 const rows=[], flanks=[], widths=[-1,-.94,-.87,-.75,-.62,-.46,-.27,0,.27,.46,.62,.75,.87,.94,1];
 for(let i=0;i<=72;i++){
  const z=lerp(-2.27,2.26,i/72);
  const row=widths.map(u=>({p:skin(u,z),n:skinNormal(u,z)}));
  let sill=.228;
  for(const axle of [-1.30,1.27]){
   const dz=z-axle;
   if(Math.abs(dz)<.415)sill=Math.max(sill,.355+Math.sqrt(.415**2-dz*dz));
  }
  const side=s=>{
   const [x,y,d]=skin(s,z);
   return [[x,y,d],[x*.996,lerp(sill,y,.64),d],[x*.964,sill,d],
           [s*.69,sill-.012,d],[s*.67,.204,z]];
  };
  rows.push(row);
  flanks.push([...side(1),...side(-1).reverse()]);
 }
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1], b=rows[i];
  for(let j=0;j<widths.length-1;j++){
   for(const v of [a[j],b[j],b[j+1],a[j],b[j+1],a[j+1]])body.vertex(v.p,v.n,paint);
  }
 }
 loft(body,flanks,[paint,paintDark,carbon,trim,carbon,trim,carbon,paintDark,paint],false);
 for(const i of [0,rows.length-1]){
  const outline=[...rows[i].map(v=>v.p),...flanks[i].slice(1,-1)];
  const z=shellStations[i===0?0:shellStations.length-1][0], n=[0,0,Math.sign(z)];
  for(let j=0;j<outline.length;j++)body.tri([0,.38,z],outline[j],outline[(j+1)%outline.length],paintDark,n);
 }
}
const canopySections=[
  [-1.49,.60,.45,.777,.807],[-1.15,.71,.49,.767,.945],[-.79,.748,.53,.751,1.146],
  [-.52,.754,.548,.735,1.268],[-.28,.748,.553,.727,1.304],[.24,.736,.546,.721,1.294],
  [.44,.725,.54,.724,1.249],[.80,.696,.545,.735,1.045],[1.12,.625,.53,.753,.798]
];
// The lettering follows the crowned roof, instead of sitting inside its highest 4 cm.
export function roofPoint(x,z,lift=0){
 let station=z,width=.55,height=1.3,crown=0;
 for(let iteration=0;iteration<4;iteration++){
  let i=0;while(i<canopySections.length-2&&station>canopySections[i+1][0])i++;
  const a=canopySections[i],b=canopySections[i+1],t=clamp((station-a[0])/(b[0]-a[0]),0,1);
  width=lerp(a[2],b[2],t);height=lerp(a[4],b[4],t);crown=.041*(1-(x/width)**2);station=z-Math.sign(z)*crown*.77;
 }
 return [x,height+crown+lift,z];
}
function buildCanopy(body) {
 // Narrow roof rails separate the raked screens from the side glazing.
 const sections=canopySections;
 const roofFractions=[-1,-.72,-.38,0,.38,.72,1];
 const roofPoint=(i,u)=>{
  const [z,,r,,h]=sections[i],crown=.041*(1-u*u);
  return [r*u,h+crown,z+Math.sign(z)*crown*.77];
 };
 const roofRows=sections.map((_,i)=>roofFractions.map(u=>{
  const along=sub(roofPoint(Math.min(i+1,sections.length-1),u),roofPoint(Math.max(0,i-1),u));
  const across=sub(roofPoint(i,u+.01),roofPoint(i,u-.01));
  return {p:roofPoint(i,u),n:norm(cross(along,across))};
 }));
 for(let i=1;i<sections.length;i++){
  const top=i>=4&&i<=6?carbon:glass;
  const a=roofRows[i-1],b=roofRows[i];
  for(let j=0;j<a.length-1;j++){
   for(const v of [a[j],b[j],b[j+1],a[j],b[j+1],a[j+1]])body.vertex(v.p,v.n,top);
  }
  for(const s of [-1,1]){
   const rail=([z,w,r,base,roof])=>[[s*w,base,z],[s*(w-.009),lerp(base,roof,.10),z],
    [s*(r+.039),lerp(base,roof,.88),z],[s*r,roof,z]];
   const from=rail(sections[i-1]),to=rail(sections[i]);
   loft(body,s<0?[from,to]:[to,from],[trim,glass,paint],false);
  }
 }
 for(const s of [-1,1]){
  beam(body,[s*.749,.757,-.277],[s*.581,1.261,-.32],.047,.022,trim);
  // Rear buttresses taper from the roof into the outside of the engine cover.
  const rib=[[-1.75,.79,.865,.041],[-1.39,.72,.917,.083],[-.95,.65,1.077,.080],[-.58,.565,1.245,.047]];
  const rings=rib.map(([z,x,y,w])=>[[s*(x-w),y-.017,z],[s*x,y+.014,z],[s*(x+w),y-.023,z],[s*x,y-.087,z]]);
  loft(body,rings,[paint,paint,paintDark,paintDark]);
  beam(body,[s*.672,.836,.62],[s*.904,.878,.55],.045,.038,carbon);
  const mirror=[[-.145,.092],[-.08,.13],[.04,.122],[.115,.06]].map(([d,w])=>[
   [s*(.953-w),.866,.57+d],[s*(.953-w*.75),.932,.57+d],
   [s*(.953+w*.73),.94,.57+d],[s*(.953+w),.881,.57+d]]);
  loft(body,mirror,[paintDark,paint,paintDark,carbon]);
  body.quad([s*.883,.88,.422],[s*.891,.924,.422],[s*1.017,.926,.422],[s*1.036,.879,.422],glass,[0,0,-1]);
 }
}
function lampRibbon(mesh,points,height,material,normal) {
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dy=[0,height/2,0];
  mesh.quad(sub(a,dy),sub(b,dy),add(b,dy),add(a,dy),material,normal);
 }
}
function buildBodywork(body,brakeLights) {
 const graphite=M(0x29313a,.62), running=M(0xeb1929,.14,.95), stop=M(0xff3034,.08,2.5);
 const patch=(mesh,points,material,lift=.012)=>{
  const [u,z]=points[0];
  mesh.quad(...points.map(([a,d])=>skin(a,d,lift)),material,skinNormal(u,z));
 };
 // The louvered engine cover follows the rear deck between the raised fenders.
 for(const s of [-1,1]){
  for(const [z0,z1,w0,w1] of [[-2.12,-1.85,.45,.55],[-1.85,-1.53,.55,.60],[-1.53,-1.37,.60,.56]]){
   patch(body,[[0,z0],[s*w0,z0],[s*w1,z1],[0,z1]],graphite,.021);
  }
  for(let j=0;j<5;j++){
   const z=-2.04+j*.134, w=.414+j*.023;
   patch(body,[[s*.045,z],[s*w,z+.042],[s*w,z+.092],[s*.045,z+.048]],trim,.036);
   beam(body,skin(s*.045,z+.052,.042),skin(s*w,z+.096,.042),.033,.021,graphite);
  }
  // Bonnet ducts and the swept headlight pods sit directly on the curved skin.
  patch(body,[[s*.31,1.09],[s*.56,1.16],[s*.55,1.55],[s*.37,1.41]],trim,.022);
  for(let j=0;j<3;j++){
   const z=1.17+j*.082;
   patch(body,[[s*.38,z],[s*.535,z+.047],[s*.535,z+.064],[s*.39,z+.02]],graphite,.030);
  }
  patch(body,[[s*.52,2.24],[s*.93,2.17],[s*.986,1.74],[s*.78,1.905]],trim,.026);
  patch(body,[[s*.56,2.205],[s*.915,2.142],[s*.918,2.088],[s*.60,2.157]],whiteLight,.045);
  patch(body,[[s*.915,2.142],[s*.963,1.83],[s*.924,1.89],[s*.883,2.105]],whiteLight,.045);
  const side=(z,y,offset=.009)=>[s*(shellDimensions(z)[0]*.994+offset),y,z];
  const n=[s,0,0];
  const handle=side(.02,.637,.014);
  body.box(...handle,.018,.026,.123,graphite);
  body.quad(side(-.81,.698),side(-.58,.363),side(-.28,.385),side(-.015,.581),trim,n);
  body.tri(side(-.015,.581),side(-.81,.698),side(-.46,.548,.024),graphite,n);
  beam(body,side(-.74,.331),side(.77,.287),.091,.073,carbon);
  beam(body,side(-.75,.362,.022),side(.48,.327,.024),.024,.015,paintLight);
  // A tapered lip connects the central splitter and its upturned corner.
  const splitter=[[0,.232,2.33],[s*.66,.229,2.32],[s*.935,.247,2.18],[s*1.018,.274,1.90]];
  for(let j=1;j<splitter.length;j++)beam(body,splitter[j-1],splitter[j],.133,.048,carbon);
  const front=[0,0,1];
  body.quad([s*.032,.267,2.275],[s*.58,.275,2.25],[s*.675,.41,2.218],[s*.17,.377,2.277],trim,front);
  body.quad([s*.682,.30,2.218],[s*.884,.332,2.14],[s*.92,.435,2.097],[s*.738,.424,2.195],trim,front);
  // A dark, full-width tail panel carries two hooked red blades.
  const tail=[[s*.018,.564,-2.283],[s*.43,.573,-2.292],[s*.76,.618,-2.252],[s*.956,.666,-2.164],[s*1.015,.683,-2.055]];
  lampRibbon(body,tail,.164,trim,[0,0,-1]);
  const blade=tail.map(([x,y,z])=>[x,y+.030,z-.014]);
  lampRibbon(body,blade,.033,running,[0,0,-1]);
  const hook=[[s*.59,.543,-2.297],[s*.78,.565,-2.263],[s*.956,.65,-2.181]];
  lampRibbon(body,hook,.030,running,[0,0,-1]);
  lampRibbon(brakeLights,blade.slice(1).map(([x,y,z])=>[x,y,z-.008]),.047,stop,[0,0,-1]);
  // Metallic exhaust rolled lips share their centres with the existing nitro plumes.
  const pipe=(r,a,z)=>[s*.68+r*Math.cos(a),.28+.73*r*Math.sin(a),z];
  for(let j=0;j<20;j++){
   const a=TAU*j/20,b=TAU*(j+1)/20;
   body.quad(pipe(.108,a,-2.18),pipe(.101,a,-2.319),pipe(.101,b,-2.319),pipe(.108,b,-2.18),graphite);
   body.quad(pipe(.101,a,-2.319),pipe(.078,a,-2.319),pipe(.078,b,-2.319),pipe(.101,b,-2.319),rim,[0,0,-1]);
   body.tri([s*.68,.28,-2.311],pipe(.078,a,-2.312),pipe(.078,b,-2.312),trim,[0,0,-1]);
  }
 }
 const valance=[[-.90,-2.166,.345,.265],[-.76,-2.253,.397,.239],[-.50,-2.308,.426,.207],
                [0,-2.317,.442,.193],[.50,-2.308,.426,.207],[.76,-2.253,.397,.239],[.90,-2.166,.345,.265]];
 for(let i=1;i<valance.length;i++){
  const [ax,az,at,ab]=valance[i-1],[bx,bz,bt,bb]=valance[i];
  body.quad([ax,at,az],[bx,bt,bz],[bx,bb,bz-.013],[ax,ab,az-.013],carbon,[0,0,-1]);
 }
 for(const x of [-.46,-.23,0,.23,.46]){
  const fin=s=>[[x+s*.018,.26,-2.01],[x+s*.018,.275,-2.348],[x+s*.018,.156,-2.365],[x+s*.018,.20,-2.01]];
  const a=fin(-1),b=fin(1);
  body.quad(...a,graphite,[-1,0,0]);body.quad(...b,graphite,[1,0,0]);
  body.quad(a[1],b[1],b[2],a[2],graphite,[0,0,-1]);
 }
 // The centre stop lamp is visible above the dark grille under braking.
 body.box(0,.463,-2.286,.31,.044,.014,trim);
 brakeLights.box(0,.463,-2.298,.26,.026,.012,stop);
}
function buildWing(body) {
 for(const s of [-1,1]){
  beam(body,[s*.49,.759,-1.81],[s*.57,.983,-2.057],.068,.106,carbon);
  const sections=[[0,.999,-2.035,.345],[.54,.999,-2.06,.334],[.91,1.028,-2.101,.285],[1.085,1.063,-2.143,.229]];
  const rings=sections.map(([x,y,z,chord])=>[[s*x,y,z+chord*.53],[s*x,y+.035,z+chord*.19],
   [s*x,y+.048,z-chord*.49],[s*x,y+.015,z-chord*.49],[s*x,y-.018,z+chord*.15]]);
  // The airfoil is built across X; normals face up on its crown on either side.
  for(let j=1;j<rings.length;j++)for(let k=0;k<5;k++){
   const next=(k+1)%5,a=rings[j-1],b=rings[j];
   const face=[a[k],b[k],b[next],a[next]];
   body.quad(...(s===1?face:face.reverse()),k===2?paintDark:carbon);
  }
  const end=[[s*1.075,1.132,-2.273],[s*1.075,1.103,-2.002],[s*1.075,1.005,-1.976],[s*1.075,.989,-2.237]];
  body.quad(...end,paintDark,[s,0,0]);
  beam(body,end[0],end[1],.028,.019,paintLight);
 }
}
function buildWheels(wheels,hubs) {
 const barrel=M(0x20262c,.67), rotor=M(0x647078,.73), alloy=M(0x80939d,.88), caliper=M(0xd96324,.44);
 wheels.lathe([[-.145,.266],[-.153,.310],[-.134,.343],[-.099,.357],[-.069,.36],[-.046,.36],[-.041,.353],[-.033,.353],[-.028,.36],
               [.028,.36],[.033,.353],[.041,.353],[.046,.36],[.069,.36],
               [.099,.357],[.134,.343],[.153,.310],[.145,.266]],rubber,40);
 wheels.lathe([[-.151,.262],[-.153,.276],[-.142,.280],[.142,.280],[.153,.276],[.151,.262]],alloy,40);
 for(const s of [-1,1]){
  const n=[s,0,0], point=(x,r,a)=>[s*x,r*Math.cos(a),r*Math.sin(a)];
  wheels.disk(s*.096,.262,barrel,s);wheels.disk(s*.111,.207,rotor,s);
  wheels.disk(s*.115,.111,barrel,s);
  for(let j=0;j<5;j++){
   const a=j*TAU/5;
   wheels.quad(point(.163,.062,a-.33),point(.149,.161,a-.20),point(.15,.174,a+.16),point(.163,.062,a+.34),alloy,n);
   for(const branch of [-1,1]){
    const tip=a+branch*.33;
    wheels.quad(point(.15,.143,a+branch*.02),point(.157,.265,tip-.055),
                point(.157,.266,tip+.055),point(.15,.171,a+branch*.16),rim,n);
   }
  }
  wheels.disk(s*.168,.068,alloy,s);wheels.disk(s*.17,.041,barrel,s);
  hubs.box(s*.129,.032,-.162,.022,.151,.078,caliper);
 }
}
export function buildCar(){
 const body=new Mesh(),wheels=new Mesh(),hubs=new Mesh(),shadow=new Mesh(),flame=new Mesh(),brakeLights=new Mesh();
 buildShell(body);
 buildCanopy(body);
 buildBodywork(body,brakeLights);
 buildWing(body);
 buildWheels(wheels,hubs);
 for(let j=0;j<40;j++){const a=j*TAU/40,b=(j+1)*TAU/40;shadow.tri([0,0,0],[1.3*Math.cos(a),0,2.63*Math.sin(a)],[1.3*Math.cos(b),0,2.63*Math.sin(b)],M(0x03060a),[0,1,0]);}
 // Exhaust plume; taper toward the back.
 for(const s of [-1,1])for(let j=0;j<14;j++){const a=j*TAU/14,b=(j+1)*TAU/14;const ring=(r,t,z)=>[s*.68+r*Math.cos(t),.28+r*.68*Math.sin(t),z];flame.quad(ring(.075,a,-2.31),ring(.13,a,-2.73),ring(.13,b,-2.73),ring(.075,b,-2.31),M(0xa6ecff,.03,2.9));flame.quad(ring(.13,a,-2.73),ring(.07,a,-3.22),ring(.07,b,-3.22),ring(.13,b,-2.73),M(0x35aaff,.08,2.6));flame.tri(ring(.07,a,-3.22),ring(.07,b,-3.22),[s*.68,.28,-3.94],M(0x5464ff,.08,1.7));}
 return {body,wheels,hubs,shadow,flame,brakeLights};
}
// Render-only pulses follow actual gear/load changes. Time is race time, so
// pausing and replay seeking cannot invent a new burst from a display frame.
export function exhaustVisual(car,previous=null){
 const time=car.time??0,valid=previous&&time>=previous.time&&time-previous.time<.5;
 let until=valid?previous.until:0;
 if(valid&&car.speed>16){
  const shift=car.gear>previous.gear&&previous.throttle>.58;
  const lift=previous.throttle>.65&&car.throttle<.42&&(car.rpm??0)>4200;
  if(shift||lift)until=time+(shift?.16:.21);
 }
 const mini=car.miniRemaining>0,nitro=car.nitroRemaining>0,combo=mini&&nitro;
 const boost=!!car.boosting,burst=!boost&&until>time;
 const scale=boost?(combo?.80:nitro?.64:.40)+.025*Math.sin(time*32):burst?.14+.07*Math.sin((until-time)*55)**2:0;
 return {time,gear:car.gear,throttle:car.throttle,until,scale,mode:boost?(combo?2:mini&&!nitro?1:0):3,kind:boost?'boost':burst?'combustion':'off'};
}
export function headlightRig(entries,eye,maxLights=4){
 const candidates=entries.filter(e=>!['wrecked','dnf'].includes(e.status)).map(e=>({car:e.car,id:e.id,distance:Math.hypot(e.car.x-eye[0],e.car.y-eye[1],e.car.z-eye[2])}));
 candidates.sort((a,b)=>a.distance-b.distance||a.id-b.id);
 const chosen=candidates.slice(0,Math.max(0,Math.min(4,maxLights))),positions=[],directions=[];
 for(const {car} of chosen){const s=Math.sin(car.yaw),c=Math.cos(car.yaw);positions.push(car.x+s*2.17,car.y+.48,car.z+c*2.17);directions.push(s,0,c);}
 while(positions.length<12){positions.push(0,-1e5,0);directions.push(0,0,1);}
 return {positions,directions,ids:chosen.map(e=>e.id),count:chosen.length};
}
// Mesh lettering and broad contrasting panels survive mobile downsampling; no font/CDN assets.
export function buildLivery(number=11,style='balanced'){
 const m=new Mesh(),ink=M(0x0a1019,.10),paper=M(0xf5f4e8,.08,.12),accent=M(0xe2f7ff,.18,.08);
 const lettering=(text,origin,right,up,scale,material,normal,project=p=>p)=>{
  const width=(text.length*6-1)*scale;
  for(let k=0;k<text.length;k++)for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(glyphs[text[k]]?.[y][x]==='1'){
   const X=-width/2+(k*6+x)*scale,Y=(6-y)*scale;
   const p=(a,b)=>project(add(origin,add(mul(right,a),mul(up,b))));
   m.quad(p(X,Y),p(X+scale*.92,Y),p(X+scale*.92,Y+scale*.92),p(X,Y+scale*.92),material,normal);
  }
 };
 const label=String(number).padStart(2,'0');
 for(const side of [-1,1]){
  const x=side*1.037,n=[side,0,0],z=.06;
  m.quad([x,.37,z-.47],[x,.37,z+.47],[x,.79,z+.47],[x,.79,z-.47],paper,n);
  lettering(label,[x+side*.003,.405,z],[0,0,side],[0,1,0],.049,ink,n);
  // Distinct flank motif: diagonal attack stripe, twin technical bars, or drift slash.
  const bars=style==='technical'?2:style==='aggressive'?3:1;
  for(let i=0;i<bars;i++){
   const zz=-.67-i*.15,slant=style==='drifter'?.34:style==='aggressive'?.20:.055;
   m.quad([x,.38,zz],[x,.38,zz-.09],[x,.76,zz-.09+slant],[x,.76,zz+slant],accent,n);
  }
 }
 for(let i=0;i<8;i++)for(let j=0;j<6;j++){
  const x=-.48+i*.12,z=-.24+j*.10,p=(x,z)=>roofPoint(x,z,.006);
  m.quad(p(x,z),p(x+.12,z),p(x+.12,z+.10),p(x,z+.10),ink,[0,1,0]);
 }
 lettering(label,[0,0,-.21],[1,0,0],[0,0,1],.076,paper,[0,1,0],p=>roofPoint(p[0],p[2],.010));
 const hoodStripe=(a,b)=>{
  for(let z=.93;z<2.02;z+=.12)m.quad(skin(a,z,.015),skin(a,Math.min(2.02,z+.12),.015),skin(b,Math.min(2.02,z+.12),.015),skin(b,z,.015),accent,[0,1,0]);
 };
 if(style==='technical'){hoodStripe(-.24,-.12);hoodStripe(.12,.24);}
 else if(style==='aggressive'){hoodStripe(-.48,-.33);hoodStripe(.33,.48);}
 else if(style==='drifter'){hoodStripe(-.19,.19);hoodStripe(.47,.54);}
 else if(style==='strategist'){hoodStripe(-.47,-.43);hoodStripe(.43,.47);}
 else hoodStripe(-.10,.10);
 return m;
}
function groundPoint(p,o,h=0){return [p.x+p.rx*o,p.height+h,p.z+p.rz*o];}
// Check an oriented footprint against every road, including shortcut
// mouths. A prop must not become an invisible narrowing when a course is widened.
export function roadsideClearance(track,{x,z,width,depth,yaw=0},margin=.8){
 let clearance=Infinity;
 const c=Math.cos(yaw),s=Math.sin(yaw);
 for(const a of [-.5,0,.5])for(const b of [-.5,0,.5]){
  const X=x+a*width*c+b*depth*s,Z=z-a*width*s+b*depth*c,p=track.nearestRoad(X,Z);
  clearance=Math.min(clearance,p.distance-p.width/2);
 }
 return {clear:clearance>=margin,clearance};
}
function fixture(m,track,p,offset,width,height,depth,mat,kind='street-fixture',base=0){
 const q=groundPoint(p,offset,base+height/2),bounds={x:q[0],z:q[2],width,depth,yaw:p.yaw};
 if(footprintsOverlap(bounds,finishParkingBounds(track),.7))return false;
 if(m.cityLayout?.buildings.some(building=>footprintsOverlap(bounds,building.footprint,.5)))return false;
 const result=roadsideClearance(track,bounds);
 if(!result.clear)return false;
 m.box(...q,width,height,depth,mat,p.yaw);
 m.roadsideFixtures.push({...bounds,kind,clearance:result.clearance});return true;
}
function finishGrid(m,track){
 const a=track.at(0),b=track.at(1),c=track.at(2),width=a.width-1.2,tiles=Math.max(12,Math.round(width));
 for(let j=0;j<tiles;j++){
  const l=-width/2+j*width/tiles,r=l+width/tiles;
  strip(m,a,b,l,r,.036,j%2?trim:whiteLight);strip(m,b,c,l,r,.036,j%2?whiteLight:trim);
 }
 // Four rows, two wide: each driver's starting box has the same physical space.
 for(let row=0;row<4;row++)for(const side of [-1,1]){
  const s=5+row*6.8-2.4,p=track.at(s),q=track.at(s+4.8),offset=side*2.15,ink=M(0xd9e4e8,.08,.25);
  strip(m,p,q,offset-1.45,offset-1.36,.030,ink);strip(m,p,q,offset+1.36,offset+1.45,.030,ink);
  strip(m,p,track.at(s+.10),offset-1.45,offset+1.45,.030,ink);
 }
}
function cornerFurniture(m,track,quality){
 const details=QUALITY[quality]?.worldDetail??2;
 for(const sector of track.sectors??[]){
  const middle=(sector.start+Math.min(sector.end,track.length))/2,p=track.at(middle);
  if(Math.abs(p.curve)<.008&& !/switchback|chicane|ramp-down/.test(sector.id))continue;
  for(const distance of [120,80,40]){
   const q=track.at(Math.max(24,sector.start-distance)),side=-Math.sign(p.curve||1),o=side*(q.width/2+1.45);
   if(!fixture(m,track,q,o,1.1,1.7,.22,M(0x122332,.14),'braking-board'))continue;
   signText(m,q,String(distance),o,.52,.095,M(0xf4ead5,.08,.55),-.14);
   if(details>0)fixture(m,track,q,o,1.12,.12,.25,M(0xf3b24d,.1,.9),'braking-board-cap',1.7);
  }
 }
}
function strip(m,a,b,l,r,h,mat,endL=l,endR=r){
 const left=groundPoint(a,l,h),right=groundPoint(a,r,h),nextLeft=groundPoint(b,endL,h),nextRight=groundPoint(b,endR,h);
 const n=norm(cross(sub(nextLeft,left),sub(right,left)));
 m.quad(left,nextLeft,nextRight,right,mat,n[1]<0?mul(n,-1):n);
}
const roadNormal=p=>norm([-p.grade*Math.sin(p.yaw),1,-p.grade*Math.cos(p.yaw)]);
function beam(m,a,b,width,depth,mat){const dir=norm(sub(b,a)),right=norm(cross(dir,Math.abs(dir[1])>.95?[1,0,0]:[0,1,0])),up=norm(cross(right,dir));const ring=p=>[add(p,add(mul(right,-width/2),mul(up,-depth/2))),add(p,add(mul(right,width/2),mul(up,-depth/2))),add(p,add(mul(right,width/2),mul(up,depth/2))),add(p,add(mul(right,-width/2),mul(up,depth/2)))];const u=ring(a),v=ring(b);for(let i=0;i<4;i++)m.quad(u[i],v[i],v[(i+1)%4],u[(i+1)%4],mat);m.quad(...u,mat);m.quad(...v,mat);}
function cameraQuad(mesh,vertices,kind,station){
 const [a,b,c,d]=vertices;
 const box={kind,station,vertices,min:a.map((v,i)=>Math.min(v,b[i],c[i],d[i])),max:a.map((v,i)=>Math.max(v,b[i],c[i],d[i])),triangles:[[a,b,c],[a,c,d]].map(([a,b,c])=>({a,e1:sub(b,a),e2:sub(c,a)}))};
 if(kind==='road-surface'||kind==='road-ramp'){
  // Group the pavement triangles behind one inexpensive broad-phase bound
  // per small road tile instead of scanning thousands of strips for every
  // body. Main roads use full-width node quads; fork mouths and ramp tops
  // reuse their rendered triangles. The cache is built with the world.
  mesh.cameraRoadTiles??=new Map();
  const key=`${kind}:${Math.floor((a[0]+b[0]+c[0]+d[0])/96)}:${Math.floor((a[2]+b[2]+c[2]+d[2])/96)}`,tile=mesh.cameraRoadTiles.get(key);
  if(tile){for(let axis=0;axis<3;axis++){tile.min[axis]=Math.min(tile.min[axis],box.min[axis]);tile.max[axis]=Math.max(tile.max[axis],box.max[axis]);}tile.triangles.push(...box.triangles);return;}
  mesh.cameraRoadTiles.set(key,box);
 }
 mesh.cameraOccluders.push(box);
}
const glyphs={A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],I:['11111','00100','00100','00100','00100','00100','11111'],J:['00111','00010','00010','00010','00010','10010','01100'],K:['10001','10010','10100','11000','10100','10010','10001'],L:['10000','10000','10000','10000','10000','10000','11111'],M:['10001','11011','10101','10101','10001','10001','10001'],N:['10001','11001','10101','10011','10001','10001','10001'],O:['01110','10001','10001','10001','10001','10001','01110'],P:['11110','10001','10001','11110','10000','10000','10000'],Q:['01110','10001','10001','10001','10101','10010','01101'],R:['11110','10001','10001','11110','10100','10010','10001'],S:['01111','10000','10000','01110','00001','00001','11110'],T:['11111','00100','00100','00100','00100','00100','00100'],U:['10001','10001','10001','10001','10001','10001','01110'],V:['10001','10001','10001','10001','10001','01010','00100'],W:['10001','10001','10001','10101','10101','10101','01010'],X:['10001','10001','01010','00100','01010','10001','10001'],Y:['10001','10001','01010','00100','00100','00100','00100'],Z:['11111','00001','00010','00100','01000','10000','11111'],'0':['01110','10001','10011','10101','11001','10001','01110'],'1':['00100','01100','00100','00100','00100','00100','01110'],'2':['01110','10001','00001','00010','00100','01000','11111'],'3':['11110','00001','00001','01110','00001','00001','11110'],'4':['00010','00110','01010','10010','11111','00010','00010'],'5':['11111','10000','10000','11110','00001','00001','11110'],'6':['01110','10000','10000','11110','10001','10001','01110'],'7':['11111','00001','00010','00100','01000','01000','01000'],'8':['01110','10001','10001','01110','10001','10001','01110'],'9':['01110','10001','10001','01111','00001','00001','01110']};
function signText(m,p,text,center,height,scale,mat,face=-.24){const w=(text.length*6-1)*scale;const normFace=[-Math.sin(p.yaw),0,-Math.cos(p.yaw)];const P=(x,y)=>[p.x+p.rx*x+Math.sin(p.yaw)*face,p.height+y,p.z+p.rz*x+Math.cos(p.yaw)*face];for(let k=0;k<text.length;k++){const g=glyphs[text[k]];if(!g)continue;for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(g[y][x]==='1'){const xx=center-w/2+(k*6+x)*scale,yy=height+(6-y)*scale;m.quad(P(xx,yy),P(xx+scale*.89,yy),P(xx+scale*.89,yy+scale*.89),P(xx,yy+scale*.89),mat,normFace);}}}
const WATER_X0=104,WATER_X1=204,WATER_Z=77;
const isWater=(x,z,margin=0)=>x>WATER_X0-margin&&x<WATER_X1+margin&&z>WATER_Z-margin;
const lightPalette=[M(0x72d9ff,.1,2.25),M(0xffba76,.1,1.95),M(0xf573c1,.1,1.72)];
export function lampAt(track,i,side,road=track){
 const p=road.node(i),tunnel=road===track && region(track,p.s).id==='tunnel',step=tunnel?5:11;
 const anchor=Math.round(i/step)*step,q=road.node(anchor),warm=!tunnel && Math.floor(anchor/step)%4===1;
 const daylight=track.environment?.theme&&track.environment.theme!=='neon';
 return {p:q,position:groundPoint(q,side*(q.width/2-.65),tunnel?5.85:q.height>4?5.6:6.1),color:daylight?[.52,.48,.40]:warm?[1,.58,.28]:[.27,.75,1],tunnel};
}
function asphaltMaterial(p,i,o,tunnel){
 const step=tunnel?5:11, d=Math.abs(i-Math.round(i/step)*step)*1.8;
 const lateral=Math.abs(o)-(p.width/2-1.5), light=Math.exp(-d*d/(tunnel?45:96)-lateral*lateral/14);
 const warm=!tunnel && Math.floor(Math.round(i/step))%4===1;
 const base=tunnel?[.075,.105,.145]:[.078,.101,.137],col=warm?[.35,.19,.07]:[.065,.245,.36];
 // Broad polished wheel paths and a darker centre separate usable lanes at speed.
 const wheelPath=Math.exp(-(((Math.abs(o)-p.width*.17)/1.15)**2)),seam=Math.exp(-((o/.24)**2));
 return {c:base.map((v,k)=>(v+light*col[k])*(1+wheelPath*.10-seam*.10)),metal:-1,em:0};
}
function litRoadStrip(m,road,i,l,r,tunnel){
 const a=road.node(i),b=road.node(i+1),n0=roadNormal(a),n1=roadNormal(b);
 for(const [p,j,n,f] of [[a,i,n0,l],[b,i+1,n1,l],[b,i+1,n1,r],[a,i,n0,l],[b,i+1,n1,r],[a,i,n0,r]]){
  const offset=f*p.width/2;
  m.vertex(groundPoint(p,offset),n,asphaltMaterial(p,j,offset,tunnel));
 }
}
// Intersect the actual polygon edges used by the road mesh, including their varying widths.
function roadEdge(road,index,side){
 const i=Math.floor(index),t=index-i,a=road.node(i),b=road.node(i+1);
 const pa=groundPoint(a,side*a.width/2),pb=groundPoint(b,side*b.width/2);
 return pa.map((v,k)=>lerp(v,pb[k],t));
}
function edgeCrossings(main,cut,side){
 const hits=[],first=Math.floor(cut.entry/main.step)-8,last=Math.ceil(cut.exit/main.step)+8;
 const cross2=(ax,az,bx,bz)=>ax*bz-az*bx;
 for(let i=0;i<cut.count-1;i++){
  const a=roadEdge(cut,i,side),b=roadEdge(cut,i+1,side),dx=b[0]-a[0],dz=b[2]-a[2];
  for(let j=first;j<last;j++){
   const c=roadEdge(main,j,cut.side),d=roadEdge(main,j+1,cut.side),ex=d[0]-c[0],ez=d[2]-c[2];
   const den=cross2(dx,dz,ex,ez);
   if(Math.abs(den)<1e-9)continue;
   const x=c[0]-a[0],z=c[2]-a[2],t=cross2(x,z,ex,ez)/den,u=cross2(x,z,dx,dz)/den;
   if(t>=0 && t<=1 && u>=0 && u<=1)hits.push({cut:i+t,main:j+u});
  }
 }
 return hits;
}
function edgeSamples(from,to){
 const values=[from];
 for(let i=Math.floor(from)+1;i<to;i++)values.push(i);
 values.push(to);
 return values;
}
function addJunction(m,main,cut,under){
 const outer=edgeCrossings(main,cut,cut.side),inner=edgeCrossings(main,cut,-cut.side);
 if(outer.length<2||inner.length<2)throw Error(`Track ${main.trackId}: ${cut.id} needs two clear pavement mouths on each edge`);
 const enter=outer[0],split=inner[0],join=inner.at(-1),leave=outer.at(-1);
 const daylight=main.environment?.theme&&main.environment.theme!=='neon';
 const asphalt=daylight?M(cut.surface==='salt'?0x777365:cut.surface==='stone'?0x696a60:0x434a4c,-1):cut.id==='cargo-alley'?M(0x36313d,-1):M(0x304759,-1);
 function mainVertex(index,station){
  const i=Math.floor(index),t=index-i,a=main.node(i),b=main.node(i+1);
  const ma=daylight?M(main.environment.theme==='salt'?0x434a4c:0x39413d,-1):asphaltMaterial(a,i,cut.side*a.width/2,false),mb=daylight?ma:asphaltMaterial(b,i+1,cut.side*b.width/2,false);
  return {station,pos:roadEdge(main,index,cut.side),normal:norm(roadNormal(a).map((v,k)=>lerp(v,roadNormal(b)[k],t))),
          mat:{...ma,c:ma.c.map((v,k)=>lerp(v,mb.c[k],t))}};
 }
 function cutEdge(side,from,to){
  return edgeSamples(from.cut,to.cut).map(index=>{
   if(index===from.cut)return mainVertex(from.main,index);
   if(index===to.cut)return mainVertex(to.main,index);
   const p=cut.node(index),pos=roadEdge(cut,index,side);
   const q=main.nearest(pos[0],pos[2],Math.round(p.courseS/main.step));
   const seam=mainVertex(q.s/main.step,index),blend=clamp((q.distance-q.width/2)/8,0,1);
   pos[1]=lerp(seam.pos[1],pos[1],blend);
   return {station:index,pos,normal:roadNormal(p),mat:{...asphalt,c:asphalt.c.map((v,k)=>lerp(seam.mat.c[k],v,blend))}};
  });
 }
 function sharedEdge(from,to){
  return edgeSamples(from.main,to.main).map(index=>mainVertex(index,lerp(from.cut,to.cut,(index-from.main)/(to.main-from.main))));
 }
 // The inner boundary follows the main asphalt edge at each mouth. Reusing every
 // main-edge vertex here makes the new pavement meet it without overlapping faces.
 const outside=cutEdge(cut.side,enter,leave);
 const inside=[...sharedEdge(enter,split).slice(0,-1),...cutEdge(-cut.side,split,join),...sharedEdge(join,leave).slice(1)];
 function triangle(a,b,c){
  if(Math.abs((b.pos[0]-a.pos[0])*(c.pos[2]-a.pos[2])-(b.pos[2]-a.pos[2])*(c.pos[0]-a.pos[0]))<1e-8)return;
  for(const v of [a,b,c])m.vertex(v.pos,v.normal,v.mat);
  // The camera must see the same sloping fork mouths as the renderer. A
  // centerline height test cannot represent this blended, shared pavement.
  cameraQuad(m,[a.pos,b.pos,c.pos,c.pos],'road-surface',a.station*cut.step);
  if(a.pos[1]>1.6)m.tri(...[a,b,c].map(v=>[v.pos[0],v.pos[1]-1.25,v.pos[2]]),under,[0,-1,0]);
 }
 let i=0,j=0;
 while(i+1<outside.length || j+1<inside.length){
  if((outside[i+1]?.station??Infinity)<=(inside[j+1]?.station??Infinity)){
   triangle(outside[i],inside[j],outside[i+1]);i++;
  }else{
   triangle(outside[i],inside[j],inside[j+1]);j++;
  }
 }
 return {mainRoad:main,cut,enter,split,join,leave};
}
// Visible wall intervals share endpoints with the pavement. This also clips the
// curb, reflectors and vertical deck faces that would otherwise span the opening.
function exposedEdges(road,index,side,junctions){
 let spans=[[index,index+1]];
 if(road.closed&&side===FINISH_PARKING.side){
  const lo=FINISH_PARKING.start/road.step,hi=FINISH_PARKING.entryEnd/road.step;
  spans=spans.flatMap(([a,b])=>[[a,Math.min(b,lo)],[Math.max(a,hi),b]].filter(([x,y])=>x<y));
 }
 for(const {cut,enter,split,join,leave} of junctions){
  if(road===cut){
   const [a,b]=side===cut.side?[enter.cut,leave.cut]:[split.cut,join.cut];
   return [[Math.max(index,a),Math.min(index+1,b)]].filter(([lo,hi])=>lo<hi);
  }
  if(!road.closed || side!==cut.side)continue;
  for(const [lo,hi] of [[enter.main,split.main],[join.main,leave.main]]){
   if(index+1<=lo || index>=hi)continue;
   spans=spans.flatMap(([a,b])=>[[a,Math.min(b,lo)],[Math.max(a,hi),b]].filter(([x,y])=>x<y));
  }
 }
 return spans;
}
function edgeFrame(road,index,side,junctions){
 if(Number.isInteger(index))return road.node(index);
 const p=road.at(index*road.step),edge=roadEdge(road,index,side);
 const junction=junctions.find(j=>j.cut===road);
 if(junction){
  const hit=[junction.enter,junction.split,junction.join,junction.leave].find(h=>h.cut===index);
  if(hit)edge[1]=roadEdge(junction.mainRoad,hit.main,road.side)[1];
 }
 const offset=side*p.width/2;
 return {...p,x:edge[0]-p.rx*offset,z:edge[2]-p.rz*offset,height:edge[1]};
}
function finishApron(mesh,track){
 const {start,end,outerWidth,count,bayLength,bayWidth}=FINISH_PARKING;
 const surface=M(0x3c4852,-1),base=M(0x43515d,.10),ink=M(0xe2e3d4,.08,.16),rail=M(0x869a9f,.28),night=track.environment?.theme==='neon'||!track.environment?.theme,light=M(night?0x86d8e8:0xe1b876,.08,night?.82:.15);
 const stations=[start];for(let i=Math.ceil(start/track.step);i*track.step<end;i++)stations.push(i*track.step);stations.push(end);
 for(let i=0;i<stations.length-1;i++){
  const a=track.at(stations[i]),b=track.at(stations[i+1]),innerA=a.width/2-.15,innerB=b.width/2-.15,outerA=a.width/2+outerWidth,outerB=b.width/2+outerWidth;
  strip(mesh,a,b,innerA,outerA,.014,surface,innerB,outerB);
  strip(mesh,a,b,innerA,outerA,-.42,base,innerB,outerB);
  mesh.quad(groundPoint(a,outerA,-.42),groundPoint(b,outerB,-.42),groundPoint(b,outerB,.58),groundPoint(a,outerA,.58),base);
  strip(mesh,a,b,outerA-.11,outerA+.11,.58,rail,outerB-.11,outerB+.11);
  if(i%8<4)strip(mesh,a,b,outerA-.24,outerA-.15,.043,light,outerB-.24,outerB-.15);
  if(i%16===0){const p=groundPoint(a,outerA-.16,.72);mesh.box(...p,.16,.28,.16,light,a.yaw);}
  if(i%14===0&&a.height>3){
   const terrain=night?-.25:track.environment?.theme==='salt'?-.45:a.height-8.5,top=a.height-.48,height=top-terrain,offset=a.width/2+outerWidth*.64;
   if(height>2){
    const p=groundPoint(a,offset,0);mesh.box(p[0],terrain+height/2,p[2],1.3,height,1.55,base,a.yaw);
    mesh.box(...groundPoint(a,a.width/2+outerWidth*.52,-.68),outerWidth*.96,.42,1.7,base,a.yaw);
   }
  }
 }
 const endPoint=track.at(end),innerEnd=endPoint.width/2+.10,outerEnd=endPoint.width/2+outerWidth;
 mesh.quad(groundPoint(endPoint,innerEnd,-.42),groundPoint(endPoint,outerEnd,-.42),groundPoint(endPoint,outerEnd,.58),groundPoint(endPoint,innerEnd,.58),base);
 strip(mesh,track.at(end-.16),endPoint,innerEnd,outerEnd-.12,.035,ink);
 const bays=[];
 for(let index=0;index<count;index++){
  const bay=finishParkingBay(track,index),a=track.at(bay.station-bayLength/2),b=track.at(bay.station+bayLength/2),l=bay.offset-bayWidth/2,r=bay.offset+bayWidth/2;
  strip(mesh,a,b,l,l+.08,.035,ink);strip(mesh,a,b,r-.08,r,.035,ink);
  strip(mesh,a,track.at(a.s+.08),l,r,.035,ink);strip(mesh,track.at(b.s-.08),b,l,r,.035,ink);
  bays.push(bay);
 }
 // The service lane continues past every berth. Finished cars can pull aside
 // without obstructing an arriving racer or parking in another car's footprint.
 for(let s=42;s<96;s+=18){const a=track.at(s),b=track.at(s+3.2),middle=a.width/2+2.2;for(const side of [-1,1])beam(mesh,groundPoint(a,middle+side*.6,.05),groundPoint(b,middle,.05),.13,.035,ink);}
 mesh.parkingApron={...finishParkingBounds(track),start,end,bays,entryEnd:FINISH_PARKING.entryEnd};
}
function signGantry(m,track,s,title,subtitle='RACE CIRCUIT'){
 const p=track.at(s),w=Math.max(14,p.width+2),dark=M(0x123248,.18),text=M(0xf0f6e9,.1,.35),orange=M(0xffb752,.12,.75);
 for(const side of [-1,1])m.box(...groundPoint(p,side*w/2,4.2),.42,8.4,.42,dark,p.yaw);
 m.box(...groundPoint(p,0,7.5),w,1.7,.42,dark,p.yaw);
 m.box(...groundPoint(p,0,8.4),w,.10,.5,orange,p.yaw);
 signText(m,p,title.toUpperCase(),0,7.30,Math.min(.15,12/(title.length*6)),text);
 signText(m,p,subtitle,0,6.78,.085,text);
}
function mound(m,x,y,z,r,h,mat,segments=12,occlusionKind=null){
 const triangles=[];
 for(let j=0;j<segments;j++){const a=j*TAU/segments,b=(j+1)*TAU/segments;
  const u=[x+r*Math.cos(a),y,z+r*Math.sin(a)],v=[x,y+h,z],w=[x+r*Math.cos(b),y,z+r*Math.sin(b)];
  m.tri(u,v,w,mat);if(occlusionKind)triangles.push({a:u,e1:sub(v,u),e2:sub(w,u)});
 }
 // Tapered rocks and pine crowns can hide the road without their trunks
 // intersecting a sightline. Reuse the actual side triangles, retaining the
 // open spaces between peaks instead of filling the entire grove with a box.
 if(occlusionKind)m.cameraOccluders.push({kind:occlusionKind,min:[x-r,y,z-r],max:[x+r,y+h,z+r],triangles});
}
function ruralLandmark(m,track,landmark){
 const p=track.at(landmark.station),q=groundPoint(p,landmark.offset,0),h=landmark.height??20,s=landmark.scale??1;
 const stone=M(0x7d8178,.12),pine=M(0x24493e,.04),wood=M(0x665744,.08),white=M(0xeeeade,.1),orange=M(0xd96329,.35),steel=M(0x3d4d54,.65);
 if(landmark.kind==='salt'){
  mound(m,q[0],.0,q[2],14*s,h,white,14);mound(m,q[0]+18*s,.0,q[2]-9*s,9*s,h*.6,M(0xd2dad6,.08),12);
 }else if(landmark.kind==='pump'){
  m.box(q[0],p.height+4,q[2],12,8,15,white,p.yaw);m.box(q[0],p.height+h*.56,q[2],5.8,h,5.8,orange,p.yaw);
  m.box(q[0],p.height+h+1,q[2],8,2,8,steel,p.yaw);
  for(let j=0;j<4;j++){const yy=p.height+6+j*4;m.box(q[0],yy,q[2],6.1,.24,6.1,steel,p.yaw);}
  const pos=groundPoint(p,landmark.offset,0);for(const a of [-1,1])beam(m,[pos[0]+a*4,p.height+1,pos[2]],[pos[0]+a*4,p.height+h+1,pos[2]],.25,.3,steel);
 }else if(landmark.kind==='lookout'){
  for(const a of [-1,1])for(const b of [-1,1])beam(m,[q[0]+a*4,p.height-3,q[2]+b*4],[q[0]+a*3,p.height+h,q[2]+b*3],.65,.65,wood);
  m.box(q[0],p.height+h,q[2],12,.6,12,wood);m.box(q[0],p.height+h+2.6,q[2],10,4.6,10,M(0x6c8b8c,2.8));
  mound(m,q[0],p.height+h+5,q[2],10,4,steel,4);
  for(const a of [-1,1]){beam(m,[q[0]+a*4,p.height+4,q[2]-4],[q[0]-a*4,p.height+12,q[2]-4],.28,.28,wood);}
 }else if(landmark.kind==='pine'){
  for(let j=0;j<5;j++){const x=q[0]+Math.sin(j*2.4)*11,z=q[2]+Math.cos(j*2.4)*11,y=p.height-3,height=h*(.7+j*.08);
   if(footprintsOverlap({x,z,width:height*.70,depth:height*.70},finishParkingBounds(track),1))continue;
   const clearance=track.nearestRoad(x,z);if(clearance.distance<clearance.width/2+height*.32+2)continue;
   m.box(x,y+height*.4,z,.8,height*.8,.8,wood);
   for(let k=0;k<3;k++)mound(m,x,y+height*(.23+k*.19),z,height*(.32-k*.055),height*.48,pine,7,'rural-pine');
  }
 }else if(landmark.kind==='stone'){
  for(let j=0;j<5;j++){
   // Keep the two tail peaks inside this hairpin's island. Their original
   // global-X spacing put the last cone across the inner driving lane.
   const inset=track.trackId==='terrace-switchback'&&landmark.station===430?(j===4?9.3:j===3?.5:0):0;
   mound(m,q[0]+j*8-16-inset,p.height-5,q[2]+Math.sin(j)*5,10,h*(.7+j*.06),stone,7,'rural-stone');
  }
 }
}
// Both new circuits use the same road ribbons and open junction geometry as physics.
function buildRuralWorld(track,quality='high'){
 const m=new Mesh(),detail=QUALITY[quality]?.worldDetail??2,salt=track.environment?.theme==='salt';
 const ground=M(salt?0xd4d9cc:0x516154),asphalt=M(salt?0x434a4c:0x39413d,-1),edge=M(0xf0edcc,.1,.1),barrier=M(0x657378,.18),under=M(0x57605b,.10),gold=M(0xffb957,.1,.8);
 if(salt){
  m.box(0,-.95,0,1700,1,1300,ground);
  for(let x=-680;x<680;x+=110)for(let z=-500;z<500;z+=90){
   if([[x,z],[x-47,z-36],[x+47,z+36],[x-47,z+36],[x+47,z-36]].some(([a,b])=>track.nearestRoad(a,b).distance<23))continue;
   m.box(x,-.37,z,96,.12,74,M(0x719fa9,-2));
   for(const side of [-1,1]){m.box(x+side*49,-.16,z,2.8,.3,77,M(0xe2e2cc));m.box(x,-.16,z+side*38,101,.3,2.8,M(0xe2e2cc));}
  }
 }else{
  // Ground stays below every road; short retaining faces reveal the terrace levels.
  const H=(x,z)=>{const p=track.nearestRoad(x,z);return p.height-5-Math.min(30,p.distance*.27);};
  const step=detail===0?50:32;
  for(let x=-560;x<560;x+=step)for(let z=-460;z<460;z+=step){
   m.quad([x,H(x,z),z],[x,H(x,z+step),z+step],[x+step,H(x+step,z+step),z+step],[x+step,H(x+step,z),z],ground);
  }
 }
 const junctions=track.branches.map(cut=>addJunction(m,track,cut,under));
 for(const road of track.roads){
  for(let i=0;i<(road.closed?road.count:road.count-1);i++){
   const a=road.node(i),b=road.node(i+1),wa=a.width/2,wb=b.width/2;
   if(road===track){
    strip(m,a,b,-wa,wa,0,asphalt,-wb,wb);
    cameraQuad(m,[groundPoint(a,-wa),groundPoint(b,-wb),groundPoint(b,wb),groundPoint(a,wa)],'road-surface',a.s);
   }
   for(const side of [-1,1])for(const [start,end] of exposedEdges(road,i,side,junctions)){
    const a=edgeFrame(road,start,side,junctions),b=edgeFrame(road,end,side,junctions),x=side*a.width/2,y=side*b.width/2;
    const turn=Math.abs(a.curve)>.008,kerb=turn?.58:.24;
    strip(m,a,b,x-side*kerb-.08,x+.08*side,.025,i%4<2?edge:M(salt?0xd17232:0xb04a3c,.08),y-side*kerb-.08,y+.08*side);
    const h=salt?.62:.8;
    m.quad(groundPoint(a,x,0),groundPoint(b,y,0),groundPoint(b,y,h),groundPoint(a,x,h),barrier);
    strip(m,a,b,x-.11,x+.11,h,edge,y-.11,y+.11);
    if(!salt){
     m.quad(groundPoint(a,x,-5),groundPoint(b,y,-5),groundPoint(b,y,0),groundPoint(a,x,0),M(0x787c70,.12));
     if(detail>0&&i%3===0)for(const h of [-4,-2])beam(m,groundPoint(a,x+side*.015,h),groundPoint(b,y+side*.015,h),.045,.04,M(0x535e53,.06));
    }
    if(i%18===0&&Math.abs(a.curve)>.008&&side===-Math.sign(a.curve)){
     m.box(...groundPoint(a,x+side*.3,1.5),1.15,.75,.16,M(0x182c33),a.yaw);
     for(const dy of [-.22,.22])beam(m,groundPoint(a,x+side*.53,1.5+dy),groundPoint(a,x+side*.08,1.5),.11,.12,gold);
    }
   }
   if(road===track&&i%7<3)for(const side of [-1,1])strip(m,a,b,side*wa*.32-.07,side*wa*.32+.07,.018,edge,side*wb*.32-.07,side*wb*.32+.07);
  }
 }
 for(const pad of track.pads??[]){
  const l=pad.offset-pad.width/2,r=pad.offset+pad.width/2;
  for(let d=0;d<pad.length;d+=2){const a=track.at(pad.start+d),b=track.at(pad.start+Math.min(pad.length,d+2));strip(m,a,b,l,r,.04,M(0x176d6d,.18,.15));}
  for(let d=2;d<pad.length-2;d+=4){const a=track.at(pad.start+d),b=track.at(pad.start+d+2);for(const o of [l+.2,r-.2])beam(m,groundPoint(a,o,.075),groundPoint(b,pad.offset,.075),.28,.04,M(0x9fffd1,.1,1.1));}
 }
 signGantry(m,track,0,track.name,salt?'SALTLINE FINAL SPRINT':'RIDGE CIRCUIT');
 for(const cut of track.branches){signGantry(m,track,cut.entry-70,cut.name,cut.side>0?'NARROW ROUTE RIGHT':'NARROW ROUTE LEFT');signGantry(m,track,cut.exit+38,'MERGE SPEED','EXIT DECIDES');}
 for(const landmark of track.landmarks??[])ruralLandmark(m,track,landmark);
 if(!salt){
  for(let i=0;i<track.count;i+=detail===0?72:detail===1?45:28){const p=track.node(i),offset=(i%2?1:-1)*(p.width/2+14);const q=groundPoint(p,offset,0);if(track.nearestRoad(q[0],q[2]).distance<12)continue;ruralLandmark(m,track,{kind:'pine',station:p.s,offset,height:10+(i%7),scale:1});}
 }else if(detail>0){
  for(const s of [290,920,2020]){const p=track.at(s);for(const side of [-1,1]){
   const o=side*(p.width/2+1.8);if(fixture(m,track,p,o,.14,4.8,.14,M(0x798b8a,.5),'windsock')){
    const q=groundPoint(p,o,4.5);beam(m,q,add(q,[2.1,-.28,.3]),.36,.34,M(0xe88b35,.05));
   }
  }}
 }
 finishGrid(m,track);cornerFurniture(m,track,quality);finishApron(m,track);
 return m;
}
export function buildCity(track,quality='high'){
 if(track.environment?.theme&&track.environment.theme!=='neon')return buildRuralWorld(track,quality);
 const detailLevel=QUALITY[quality]?.worldDetail??2;
 const SPEED_PADS=track.pads??NEON_PADS,ISLAND=track.island??NEON_ISLAND,JUMP=track.jump??NEON_JUMP,SECTORS=track.sectors??NEON_SECTORS;
 const m=new Mesh(),sidewalk=M(0x46515b,.05),curbA=M(0xd8e0e8,.05),curbB=M(0x8d2038,.12),lane=M(0xc1ccdb,.1,.2),edge=M(0x99deed,.1,.55),wall=M(0x556270,.18),rail=M(0x99a8b5,.55),steel=M(0x405264,.45),concrete=M(0x3a4451,.08),deck=M(0x29323e,.12),under=M(0x202934,.1),ground=M(0x303942),asphalt=M(0x222a37,-1),cyan=M(0x39d9f8,.1,1.8),pink=M(0xf356a9,.12,1.8),gold=M(0xffb957,.1,1.65),signGreen=M(0x104358,.15,.17),signWhite=M(0xccefff,.1,1.2);
 // River cut through the ground plane. No elevated road is drawn on the ground.
 const land=(x0,x1,z0,z1)=>m.box((x0+x1)/2,-.8,(z0+z1)/2,x1-x0,1.15,z1-z0,ground);
 land(-1120,WATER_X0,-1120,1120);land(WATER_X1,1120,-1120,1120);land(WATER_X0,WATER_X1,-1120,WATER_Z);
 m.box((WATER_X0+WATER_X1)/2,-1.58,(WATER_Z+1120)/2,WATER_X1-WATER_X0,.14,1120-WATER_Z,M(0x204c63,-2,.025));
 for(const x of [WATER_X0,WATER_X1]){m.box(x,-.9,(1120+WATER_Z)/2,1.4,1.3,1120-WATER_Z,concrete);m.box(x,.0,(1120+WATER_Z)/2,.8,.14,1120-WATER_Z,rail);}
 const layout=cityLayout(track);m.cityLayout=layout;renderCityStreets(m,layout,quality);
 // Build the same variable-width ribbons and junction mouths used by the tyres.
 const junctions=track.branches.map(cut=>addJunction(m,track,cut,under));
 for(const road of track.roads){
  const main=road===track, count=road.closed ? road.count : road.count-1;
  for(let i=0;i<count;i++){
   const a=road.node(i),b=road.node(i+1),wa=a.width/2,wb=b.width/2;
   const raised=a.height>1.6, tunnel=main && region(track,a.s).id==='tunnel';
   if(main){
    for(let j=0;j<8;j++)litRoadStrip(m,road,i,-1+j/4,-.75+j/4,tunnel);
    cameraQuad(m,[groundPoint(a,-wa),groundPoint(b,-wb),groundPoint(b,wb),groundPoint(a,wa)],'road-surface',a.s);
   }
   if(raised && main)strip(m,a,b,-wa,wa,-1.25,under,-wb,wb);
   for(const side of [-1,1])for(const [start,end] of exposedEdges(road,i,side,junctions)){
    const a=edgeFrame(road,start,side,junctions),b=edgeFrame(road,end,side,junctions),wa=a.width/2,wb=b.width/2;
    if(raised)m.quad(groundPoint(a,side*wa,-1.25),groundPoint(b,side*wb,-1.25),
                     groundPoint(b,side*wb,0),groundPoint(a,side*wa,0),deck);
    const edgeA=side*wa,edgeB=side*wb;
    const stripe=(inset,width,h,mat)=>strip(m,a,b,edgeA-side*inset-width/2,edgeA-side*inset+width/2,h,mat,
                                                      edgeB-side*inset-width/2,edgeB-side*inset+width/2);
    stripe(-.23,.46,.06,sidewalk);
    stripe(Math.abs(a.curve)>.008?.28:.14,Math.abs(a.curve)>.008?.56:.28,.035,i%4<2?curbA:curbB);
    stripe(.58,.10,.026,main?edge:gold);
    if(i%3===0) stripe(.36,.13,.042,signWhite);
    const H=raised?.96:.72;
    m.quad(groundPoint(a,edgeA,0),groundPoint(b,edgeB,0),groundPoint(b,edgeB,H),groundPoint(a,edgeA,H),wall,[a.rx*-side,0,a.rz*-side]);
    stripe(-.12,.24,H,rail);
    if(i%3===0){
     const o=edgeA-side*.035;
     m.quad(groundPoint(a,o,.30),groundPoint(b,edgeB-side*.035,.30),groundPoint(b,edgeB-side*.035,.48),groundPoint(a,o,.48),main?cyan:gold);
    }
    if(i%11===0&&!tunnel&&start===i&&end===i+1){
     const lamp=lampAt(track,i,side,road),y=lamp.position[1]-a.height,o=edgeA+side*.55;
     const foot=groundPoint(a,o,.2),elbow=groundPoint(a,o,y+.15),tip=groundPoint(a,edgeA-side*.65,y+.15);
     beam(m,foot,elbow,.14,.14,steel);beam(m,elbow,tip,.13,.13,steel);
     // These thin beams do not use Mesh.box's broad-solid registration. They
     // still cover a car's nose/windscreen from a trackside camera, so give the
     // director the same geometry rather than treating the shoulder as empty.
     m.cameraOccluders.push(
      {segment:[foot,elbow],radius:Math.SQRT2*.07,kind:'street-lamp-pole',roadId:road.id,station:a.s,side},
      {segment:[elbow,tip],radius:Math.SQRT2*.065,kind:'street-lamp-arm',roadId:road.id,station:a.s,side}
     );
     m.box(...lamp.position,.66,.15,.62,lightPalette[Math.floor(i/11)%4===1?1:0],a.yaw);
    }
    if(main && start===i && end===i+1 && i%16===0 && Math.abs(a.curve)>.009 && side===-Math.sign(a.curve)){
     // Reflective chevrons on the outside point into the turn.
     const o=edgeA+side*.40;
     m.box(...groundPoint(a,o,1.52),1.08,.62,.13,trim,a.yaw);
     const tip=groundPoint(a,o-side*.23,1.52);
     for(const h of [1.32,1.72]) beam(m,groundPoint(a,o+side*.14,h),tip,.09,.15,gold);
    }
   }
   if(main && i%6<3) for(const f of [-.33,.33]) strip(m,a,b,wa*f-.075,wa*f+.075,.018,lane,wb*f-.075,wb*f+.075);
   if(raised && i%19===0 && a.height>3.2){
    const H=a.height-1.3,foot=isWater(a.x,a.z)?-2.5:-.25;
    m.box(a.x,(H+foot)/2,a.z,main?2.7:1.45,H-foot,2.3,concrete,a.yaw);
    m.box(a.x,H-.15,a.z,a.width-.5,.75,2.5,concrete,a.yaw);
   }
  }
 }

 // Directional luminous inlays occupy only the physical footprint of each pad.
 const padBase=M(0x11586b,.27,.34),padLine=M(0x74ffea,.1,2.35);
 for(const pad of SPEED_PADS){
  const l=pad.offset-pad.width/2,r=pad.offset+pad.width/2;
  for(let d=0;d<pad.length;d+=2){
   const a=track.at(pad.start+d),b=track.at(pad.start+Math.min(d+2,pad.length));
   strip(m,a,b,l,r,.045,padBase);
   strip(m,a,b,l,l+.10,.060,padLine);strip(m,a,b,r-.10,r,.060,padLine);
  }
  for(let d=1;d<pad.length-2;d+=4){
   const tail=track.at(pad.start+d),nose=track.at(pad.start+d+2),back=track.at(pad.start+d+1.35);
   for(const x of [l+.18,r-.18])m.quad(groundPoint(tail,x,.068),groundPoint(nose,pad.offset,.068),groundPoint(back,pad.offset,.068),groundPoint(track.at(pad.start+d-.65),x,.068),padLine,[0,1,0]);
  }
 }
 // Open bypass alongside the bridge kicker. The mesh and launch share a height profile.
 for(let s=JUMP.start;s<JUMP.end;s++){
  const a=track.at(s),b=track.at(s+1),w=JUMP.halfWidth;
  for(const [left,right] of [[-w,-w+.7],[-w+.7,w-.7],[w-.7,w]]){
   const point=(p,o)=>groundPoint(p,JUMP.offset+o,.045+rampProfile(p.s,JUMP.offset+o));
   m.quad(point(a,left),point(b,left),point(b,right),point(a,right),
          Math.abs(left)===w || right===w ? gold : s%5===0 ? lane : deck,[0,1,0]);
   cameraQuad(m,[point(a,left),point(b,left),point(b,right),point(a,right)],'road-ramp',s);
  }
 }
 const lip=track.at(JUMP.end);
 for(const [l,r] of [[-2.7,-2],[-2,2],[2,2.7]]){
  const top=o=>groundPoint(lip,JUMP.offset+o,.045+rampProfile(JUMP.end,JUMP.offset+o));
  m.quad(groundPoint(lip,JUMP.offset+l,.03),groundPoint(lip,JUMP.offset+r,.03),top(r),top(l),wall);
 }
 // A tapered, raised refuge divides the wider tunnel bay into two legal lanes.
 for(let s=ISLAND.start;s<ISLAND.end;s++){
  const a=track.at(s),b=track.at(s+1),wa=islandWidth(s),wb=islandWidth(s+1);
  strip(m,a,b,-wa,wa,.48,s%4<2?gold:deck,-wb,wb);
  for(const side of [-1,1])m.quad(groundPoint(a,side*wa,0),groundPoint(b,side*wb,0),groundPoint(b,side*wb,.48),groundPoint(a,side*wa,.48),concrete);
 }
 // The freight alley runs between real container stacks. Keep their entire footprint off both routes.
 const cargo=track.road('cargo-alley');
 for(let s=10;s<cargo.length-5;s+=9){
  const p=cargo.at(s);
  for(const side of [-1,1]){
   const offset=side*(p.width/2+2.4),pos=groundPoint(p,offset,0);
   const near=track.nearest(pos[0],pos[2],0,true);
   if(near.distance<near.width/2+5.9)continue;
   for(let level=0;level<(side>0?2:1);level++){
    const h=1.35+level*2.65;
    m.box(...groundPoint(p,offset,h),2.6,2.65,7.6,side>0?M(0x804e47,.25):M(0x315773,.25),p.yaw);
    for(const dz of [-3.42,-2,-.6,.8,2.2,3.42]){
     const rib=groundPoint(p,offset-side*1.32,h);
     m.box(rib[0]+Math.sin(p.yaw)*dz,rib[1],rib[2]+Math.cos(p.yaw)*dz,.09,2.50,.09,rail,p.yaw);
    }
   }
  }
 }
 // Overhead signs: real geometric lettering in the world, not HUD overlays.
 function gantry(s,label,subLabel,mat=cyan){const p=track.at(s),post=p.width/2+.85;for(const side of [-1,1]){
   m.box(...groundPoint(p,side*post,4.2),.42,8.2,.42,steel,p.yaw);
   m.box(...groundPoint(p,side*post,2.7),.07,4.4,.46,mat,p.yaw);}
  m.box(...groundPoint(p,0,8.1),post*2+.8,.38,.50,steel,p.yaw);m.box(...groundPoint(p,0,7.0),12.6,2.0,.42,signGreen,p.yaw);
  m.box(...groundPoint(p,0,8.03),12.8,.065,.48,mat,p.yaw);signText(m,p,label,0,7.11,.132,signWhite,-.23);signText(m,p,subLabel,0,6.32,.078,signWhite,-.23);
  for(const side of [-1,1]){m.box(...groundPoint(p,side*7.65,7.04),1.6,1.32,.4,deck,p.yaw);signText(m,p,'01',side*7.65,6.75,.075,mat,-.23);}
 }
 finishGrid(m,track);cornerFurniture(m,track,quality);finishApron(m,track);
 gantry(0,'NITRO FURY','NEON RUSH - ELITE GRID');gantry(135,'SKYLINE RAMP','SPLIT PADS');
 gantry(991,'AURORA BRIDGE','RAMP RIGHT',pink);gantry(1348,'DESCENT','BRAKE FOR HAIRPIN',gold);
 gantry(2109,'METRO TUNNEL','DIVIDED LANES',gold);gantry(2340,'FINAL RUSH','DOWNTOWN');
 for(const road of track.branches)gantry(road.entry-35,road.name,road.side>0?'CUT RIGHT':'CUT LEFT',gold);
 // A second sign is readable before braking begins, including from the director's wide shot.
 for(const road of track.branches)signGantry(m,track,road.entry-85,road.name,road.side>0?'PLAN RIGHT AT FORK':'PLAN LEFT AT FORK');
 // Cable-stayed Aurora Bridge. Cross-beams remain above the full road clearance.
 for(const at of [1040,1190]){const p=track.at(at);const top=36,half=p.width/2;
  for(const side of [-1,1]){const base=groundPoint(p,side*(half+2.3),-2),q=groundPoint(p,side*(half+1.3),top);beam(m,base,q,1.45,1.55,concrete);beam(m,groundPoint(p,side*(half+2.04),2),groundPoint(p,side*(half+1.28),top),.13,.18,pink);
   for(const dir of [-1,1])for(let j=0;j<7;j++){const end=track.at(at+dir*(14+j*11)),a=groundPoint(p,side*(half+1.35),top-2-j*2.2),b=groundPoint(end,side*(end.width/2+.65),1.15);beam(m,a,b,.12,.12,M(0x788d9c,.48,.05));m.cameraOccluders.push({segment:[a,b],radius:.09});}
  }
  beam(m,groundPoint(p,-half-1.5,23),groundPoint(p,half+1.5,23),.85,.85,steel);beam(m,groundPoint(p,-half-1.3,35),groundPoint(p,half+1.3,35),1.12,1.0,concrete);
 }
 // Harbor cranes are a recognizable silhouette long before the cargo decision.
 for(const landmark of (track.landmarks??[]).filter(l=>l.kind==='crane')){
  const p=track.at(landmark.station),q=groundPoint(p,landmark.offset,0),h=landmark.height;
  const crane=M(0xc47a37,.48,.08);
  for(const side of [-1,1])beam(m,[q[0]+side*5,p.height,q[2]],[q[0]+side*3,p.height+h,q[2]],1.1,1.1,crane);
  beam(m,[q[0]-21,p.height+h,q[2]],[q[0]+25,p.height+h,q[2]],1.3,1.7,crane);
  beam(m,[q[0]-20,p.height+h,q[2]],[q[0],p.height+h+9,q[2]],.22,.22,rail);
  beam(m,[q[0]+24,p.height+h,q[2]],[q[0],p.height+h+9,q[2]],.22,.22,rail);
  beam(m,[q[0]+18,p.height+h,q[2]],[q[0]+18,p.height+h-21,q[2]],.09,.09,rail);
 }
 // Background traffic now follows the connected local street network. The old
 // two floating rectangular expressways had unconnected, abruptly cut ends.
 // Metro's walls and ceiling follow each width sample, including the wider
 // divided bay. Fixtures never cut across the new outside passing lane.
 const tunnel=SECTORS.find(sector=>sector.id==='tunnel');
 for(let s=tunnel.start;s<tunnel.end;s+=2){
  const a=track.at(s),b=track.at(Math.min(s+2,tunnel.end)),wa=a.width/2+.7,wb=b.width/2+.7;
  for(const side of [-1,1]){
   const wall=[groundPoint(a,side*wa,0),groundPoint(b,side*wb,0),groundPoint(b,side*wb,6.7),groundPoint(a,side*wa,6.7)];
   m.quad(...wall,M(0x3a4857,.08),[a.rx*-side,0,a.rz*-side]);cameraQuad(m,wall,'tunnel-wall',s);
   strip(m,a,b,side*(wa-.05)-.04,side*(wa-.05)+.04,2.0,side<0?cyan:gold,side*(wb-.05)-.04,side*(wb-.05)+.04);
   strip(m,a,b,side*(wa-2.8)-.085,side*(wa-2.8)+.085,5.85,whiteLight,side*(wb-2.8)-.085,side*(wb-2.8)+.085);
  }
  strip(m,a,b,-wa-.2,wa+.2,6.8,M(0x202a37,.08),-wb-.2,wb+.2);
  cameraQuad(m,[groundPoint(a,-wa-.2,6.8),groundPoint(b,-wb-.2,6.8),groundPoint(b,wb+.2,6.8),groundPoint(a,wa+.2,6.8)],'tunnel-roof',s);
  if(Math.round(s-tunnel.start)%10===0){
   for(const side of [-1,1]){
    beam(m,groundPoint(a,side*(wa-.14),.05),groundPoint(a,side*(wa-.14),6.7),.24,.33,steel);
    const o=side*(wa-.2),q=track.at(s+.32);
    m.quad(groundPoint(a,o,1.12),groundPoint(q,o,1.12),groundPoint(q,o,3.65),groundPoint(a,o,3.65),side<0?M(0x3fc9ff,.08,1.35):M(0xffc17f,.08,1.1),[a.rx*-side,0,a.rz*-side]);
   }
   beam(m,groundPoint(a,-wa,6.48),groundPoint(a,wa,6.48),.35,.34,steel);
   m.cameraOccluders.push({kind:'tunnel-beam',station:s,segment:[groundPoint(a,-wa,6.48),groundPoint(a,wa,6.48)],radius:.25});
   for(const side of [-1,1])m.box(...groundPoint(a,side*a.width*.24,6.27),3.6,.10,.30,whiteLight,a.yaw);
  }
 }
 for(const ss of [tunnel.start,tunnel.end]){
  const p=track.at(ss),half=p.width/2;
  for(const side of [-1,1])m.box(...groundPoint(p,side*(half+1.2),3.4),1.05,7.0,1.5,concrete,p.yaw);
  m.box(...groundPoint(p,0,7.05),p.width+3,1,1.6,concrete,p.yaw);
  m.cameraOccluders.push({kind:'tunnel-portal',station:ss,center:groundPoint(p,0,7.05),half:[(p.width+3)/2,.5,.8],yaw:p.yaw});
 }
 renderCityArchitecture(m,track,quality,layout);
 renderCityPublicRealm(m,track,layout);
 // Neon district storefronts, road-adjacent pylons and bollards.
 for(let i=20;i<track.count;i+=18){const p=track.node(i);if(p.height>2||track.links[i]||region(track,p.s).id==='tunnel')continue;const side=i%36===20?1:-1,o=side*(p.width/2+3.5);
  if(fixture(m,track,p,o,.44,4.6,.70,steel,'district-pylon'))fixture(m,track,p,o,.60,1.4,.80,i%54===20?pink:cyan,'district-pylon-sign',3.2);
  if(detailLevel>0)for(let j=0;j<3;j++)fixture(m,track,p,side*(p.width/2+1.7+j*.34),.11,.65,.11,i%2?gold:rail,'bollard');
 }
 // A proper race venue at the opening straight: pit glazing, a lit canopy and
 // raised spectator terraces, all checked against every nearby road ribbon.
 for(const [station,side] of [[44,-1],[96,-1],[2478,1]]){
  const p=track.at(station),o=side*(p.width/2+10.5),width=12,depth=37;
  if(!fixture(m,track,p,o,width,5.2,depth,M(0x273b50,.32),'pit-building'))continue;
  fixture(m,track,p,o,width+.6,.35,depth+.6,M(0x697d8e,.54),'pit-roof',5.2);
  const face=o-side*(width/2+.035),lit=M(0x6796b0,2.8,.06),rim=M(0xacc4d0,.38);
  for(let bay=-2;bay<=2;bay++){
   const q=track.at(station+bay*6),pos=groundPoint(q,face,2.35);
   m.box(...pos,.10,3.5,4.8,lit,p.yaw);m.box(...groundPoint(q,face,4.35),.14,.18,5.6,rim,p.yaw);
  }
  for(const sideZ of [-1,1]){
   const q=track.at(station+sideZ*18.6);
   fixture(m,track,q,o,width,.10,.25,cyan,'pit-canopy-light',5.55);
  }
 }
 renderCityBackground(m,layout);
 return m;
}

const scarShaderSource=`
#ifdef BODY_DAMAGE
uniform highp int uScarCount;uniform highp vec4 uScars[10],uScarNormals[10];
float scarPatch(vec3 p,vec3 normal,vec4 scar,vec3 direction){
 vec3 delta=p-scar.xyz;
 vec2 plane=abs(direction.x)>.5?delta.zy:abs(direction.z)>.5?delta.xy:delta.xz;
 vec2 radius=vec2(.52+.65*scar.w,abs(direction.y)>.5?.65:.12+.18*scar.w);
 float face=smoothstep(.05,.4,dot(normal,direction));
 return face*(1.-smoothstep(.09,.34,abs(dot(delta,direction))))*(1.-smoothstep(.45,1.,length(plane/radius)));
}
#endif
`;
const vertexSource=`#version 300 es
#define BODY_DAMAGE
layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNorm;layout(location=2) in vec3 aColor;layout(location=3) in vec2 aMat;
uniform mat4 uVP,uModel;out vec3 vP,vN,vC,vObjectPos;out vec2 vM;
#ifdef BODY_DAMAGE
out vec3 vObjectNorm;
#endif
${scarShaderSource}
void main(){vec3 position=aPos;
#ifdef BODY_DAMAGE
 for(int i=0;i<10;i++){if(i>=uScarCount)break;float dent=scarPatch(aPos,aNorm,uScars[i],uScarNormals[i].xyz)*uScarNormals[i].w;position-=uScarNormals[i].xyz*dent*.16;}
 vObjectNorm=aNorm;
#endif
 vObjectPos=aPos;vec4 p=uModel*vec4(position,1.);vP=p.xyz;vN=normalize(mat3(uModel)*aNorm);vC=aColor;vM=aMat;gl_Position=uVP*p;}
`;
// Share the actual sky pixels with the overview's terminal atmospheric fade.
// Matching the gradient removes the distant ground's hard far-plane edge.
const skyColorSource=`vec3 skyColor(vec2 uv){vec3 c=mix(uSkyHorizon,uSkyTop,smoothstep(.04,.95,uv.y));float glow=exp(-pow((uv.x-.66)*3.,2.)-pow((uv.y-.48)*6.,2.));c+=mix(vec3(.055,.020,.055),vec3(.25,.19,.07),uDay)*glow;float cloud=sin(uv.x*8.+sin(uv.y*14.))*sin(uv.y*23.+uv.x*6.);c+=mix(vec3(.018,.024,.045),vec3(.06),uDay)*max(0.,cloud)*smoothstep(.38,.65,uv.y);return c;}`;
const fragSource=`#version 300 es
#define BODY_DAMAGE
precision highp float;
in vec3 vP,vN,vC,vObjectPos;in vec2 vM;
#ifdef BODY_DAMAGE
in vec3 vObjectNorm;
#endif
uniform vec3 uEye,uCarTint,uSun,uFog,uKey;
uniform float uAlpha,uLocal,uFlameMode,uDamage,uDay,uAmbient;
uniform vec2 uSize;uniform vec3 uSkyTop,uSkyHorizon;uniform float uOverviewFade;
uniform vec3 uLights[4],uTints[4],uHeadlights[4],uHeadDirs[4];uniform int uHeadCount;out vec4 outColor;
${skyColorSource}
${scarShaderSource}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
 vec3 n=normalize(vN),v=normalize(uEye-vP),l=normalize(uSun);
 float nd=max(dot(n,l),0.),metal=clamp(vM.x,0.,1.);
 float sky=uAmbient+(.23+.12*uDay)*max(n.y,0.);
 float isGlass=step(1.5,vM.x),fres=pow(1.-max(dot(n,v),0.),3.);
 bool isPaint=uLocal>.5&&vM.x>.65&&vM.x<1.&&vM.y<.1&&vC.r>vC.g*1.8&&vC.r>vC.b*1.55;
 vec3 baseColor=vC;
 if(isPaint&&length(uCarTint)>.1)baseColor=uCarTint*(.65+.45*vC.r);
 if(isPaint&&uDamage>0.){float scuff=step(.78-uDamage*.30,hash(floor(vObjectPos.xz*vec2(18.,4.)+vObjectPos.y*3.)));baseColor=mix(baseColor,vec3(.10,.11,.13),uDamage*(.32+.38*scuff));metal*=1.-uDamage*.50;}
#ifdef BODY_DAMAGE
 float scar=0.,dent=0.;for(int i=0;i<10;i++){if(i>=uScarCount)break;float mask=scarPatch(vObjectPos,normalize(vObjectNorm),uScars[i],uScarNormals[i].xyz);scar=max(scar,mask*sqrt(uScars[i].w));dent=max(dent,mask*uScarNormals[i].w);}
 if(scar>.005&&isGlass<.5&&vM.y<.3){
  float rake=vObjectPos.y*73.+sin(vObjectPos.z*10.+vObjectPos.x*7.)*1.7+sin(vObjectPos.z*27.)*.55;
  float streak=smoothstep(.70,.96,sin(rake)*.5+.5),chip=hash(floor(vObjectPos.zy*vec2(14.,28.)));
  float breakup=smoothstep(.18,.65,hash(floor(vObjectPos.zy*vec2(11.,9.))));
  float exposed=scar*(streak*breakup*.82+smoothstep(.86,.98,chip)*.36);
  baseColor=mix(baseColor,vec3(.07,.085,.105),scar*(.36+.27*breakup));
  baseColor=mix(baseColor,isPaint?vec3(.63,.69,.73):vec3(.28,.30,.33),exposed*.84);metal=mix(metal,.86,exposed);
  n=normalize(n+vec3(sin(rake)*.16,dent*.28,cos(rake)*.10)*scar);
 }
#endif
 vec3 c=baseColor*(sky+nd*(.48+.12*uDay))*mix(vec3(1.),uKey,.22);
 vec3 refl=reflect(-v,n);
 float band=pow(max(0.,sin(refl.x*6.+refl.z*3.+1.4)),9.);
 float spec=pow(max(dot(n,normalize(l+v)),0.),mix(20.,95.,metal));
 float side=pow(max(dot(n,normalize(vec3(.72,.22,-.63)+v)),0.),48.);
 float gloss=metal<.10?.028:.10+metal*.54;
 c+=mix(vec3(.24,.44,.75),uFog,.6*uDay)*(fres*.15+band*metal*.13)+spec*uKey*gloss;
 if(isPaint){float coat=pow(max(dot(n,normalize(l+v)),0.),145.);float flake=hash(floor(vObjectPos.xz*160.));float aa=clamp(1.-length(fwidth(vObjectPos.xz*140.)),0.,1.);c+=vec3(.88,.96,1.)*(coat*(.31+flake*.13*aa)+side*.23);}
 if(isGlass>.5){c=mix(baseColor*.42,mix(uFog,vec3(.85,.94,1.),max(refl.y,0.)),.22+fres*.55);c+=spec*.7+band*.12;}
 if(uLocal>.5&&vM.x>.25&&vM.x<.44&&length(vC)<.22){float weave=sin(vObjectPos.x*145.+vObjectPos.z*118.)*sin(vObjectPos.x*118.-vObjectPos.z*145.);float aa=clamp(1.-length(fwidth(vObjectPos.xz*75.)),0.,1.);c*=1.+weave*.075*aa;}
 if(vM.x<-.5){
  vec2 grainUV=vP.xz*32.;float aa=clamp(1.-length(fwidth(grainUV))*.65,0.,1.);float grain=mix(.5,hash(floor(grainUV)),aa);
  float streak=pow(max(0.,sin(vP.x*.29+vP.z*.13)),9.);float sheen=.28+.72*fres;
  c=vC*(.75+grain*.22)*(.94+.06*sin(vP.x*.55+vP.z*.4))+vC*streak*sheen*.27+vec3(.016,.037,.068)*fres;
  if(vM.x< -1.5){float ripple=sin(vP.x*1.1+vP.z*.46)*.5+.5;c=vC*(.53+.42*ripple)+mix(vec3(.04,.08,.14),uFog,.5*uDay)*fres;}
  // Bounded projected pools on the pavement: no extra geometry pass or broad
  // full-scene shadow light. Height falloff prevents lighting another road deck.
  if(uDay<.5&&n.y>.5)for(int i=0;i<4;i++){
   if(i>=uHeadCount)break;
   vec3 d=vP-uHeadlights[i];float forward=dot(d.xz,uHeadDirs[i].xz),lateral=abs(d.x*uHeadDirs[i].z-d.z*uHeadDirs[i].x);
   if(forward<=0.||forward>=36.)continue;
   float cone=(1.-smoothstep(.8+forward*.13,1.8+forward*.22,lateral))*smoothstep(0.,2.,forward)*(1.-smoothstep(18.,36.,forward));
   float level=exp(-abs(d.y+.48)*.9)*clamp(-d.y+.1,0.,1.);
   c+=vec3(.65,.79,.93)*cone*level*(.19+.18*fres);
  }
 }else if(uLocal>.5){
  for(int i=0;i<4;i++){vec3 d=uLights[i]-vP;float dist=length(d);vec3 ld=d/max(dist,.1);float attenuation=1./(1.+dist*dist*.038);float diff=max(dot(n,ld),0.);float sh=pow(max(dot(n,normalize(ld+v)),0.),mix(20.,83.,metal));c+=uTints[i]*attenuation*(baseColor*diff*.75+sh*(.03+metal*.38));}
 }
 c+=baseColor*vM.y;
 if(uFlameMode>.5){float e=max(c.r,max(c.g,c.b));vec3 tint=uFlameMode>2.5?vec3(1.,.31,.055):uFlameMode<1.5?vec3(1.,.49,.12):vec3(.69,.43,1.);c=mix(c,e*tint,.86);}
 float dist=length(uEye-vP),fog=1.-exp(-dist*mix(.0026,.0013,uDay));
 // At night the distant landscape shares the blue atmospheric horizon. The
 // former near-road fog colour made its ridges read as an opaque black wall.
 // Preserve the full near-city contrast and the existing daylight palette.
 vec3 atmosphere=mix(uFog,vec3(.12,.14,.205),(1.-uDay)*smoothstep(400.,900.,dist));
 c=mix(c,atmosphere,clamp(fog,0.,.94));c=c/(1.+c*.26);
 // The high establishing camera can see the ground meet farClip=1500.
 // Finish the fade before that plane; ordinary race contrast stays unchanged.
 if(uOverviewFade>.5)c=mix(c,skyColor(gl_FragCoord.xy/uSize),smoothstep(1150.,1480.,1./gl_FragCoord.w));
 outColor=vec4(c,uLocal>.5?.06:uAlpha);
}`;
// Buildings, asphalt and skid meshes cannot acquire body damage. Compile that
// entire path out of their shader, preserving the same lighting expressions.
const worldVertexSource=vertexSource.replace('#define BODY_DAMAGE\n','');
const worldFragSource=fragSource.replace('#define BODY_DAMAGE\n','');
const skyVS='#version 300 es\nout vec2 vUV;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUV=p;gl_Position=vec4(p*2.-1.,0.,1.);}';
const skyFS=`#version 300 es
precision highp float;uniform vec2 uSize;uniform vec3 uSkyTop,uSkyHorizon;uniform float uDay;out vec4 col;
${skyColorSource}
void main(){col=vec4(skyColor(gl_FragCoord.xy/uSize),1.);}`;
const extractFS='#version 300 es\nprecision mediump float;in vec2 vUV;uniform sampler2D uTex,uDepth;uniform vec2 uPixel;uniform float uDay;out vec4 col;void main(){vec3 c=(texture(uTex,vUV+uPixel*vec2(-1.,-1.)).rgb+texture(uTex,vUV+uPixel*vec2(1.,-1.)).rgb+texture(uTex,vUV+uPixel*vec2(-1.,1.)).rgb+texture(uTex,vUV+uPixel*vec2(1.,1.)).rgb)*.25;float b=max(c.r,max(c.g,c.b));float sky=uDay>.5&&texture(uDepth,vUV).r>.99997?0.:1.;col=vec4(c*smoothstep(mix(.47,.86,uDay),mix(.83,.99,uDay),b)*mix(.90,.16,uDay)*sky,1.);}';
const blurFS='#version 300 es\nprecision mediump float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uStep;out vec4 col;void main(){vec3 c=texture(uTex,vUV).rgb*.227027;c+=(texture(uTex,vUV+uStep*1.384615).rgb+texture(uTex,vUV-uStep*1.384615).rgb)*.316216;c+=(texture(uTex,vUV+uStep*3.230769).rgb+texture(uTex,vUV-uStep*3.230769).rgb)*.070270;col=vec4(c,1.);}';
// Depth-reprojected camera motion blur. It uses actual previous/current camera matrices.
// Scene alpha marks the player car (0.06); reject car pixels and taps so it stays sharp.
const compositeFS='#version 300 es\nprecision highp float;in vec2 vUV;uniform sampler2D uScene,uGlow,uDepth;uniform mat4 uInvVP,uPrevVP;uniform float uMotion,uBoost,uShutter,uHistory,uBloom,uDay;uniform int uSamples;out vec4 col;'+
 'void main(){vec4 base=texture(uScene,vUV);vec2 d=vUV-vec2(.5,.55);float edge=smoothstep(.11,.50,abs(d.x)+.11*abs(d.y));float depth=texture(uDepth,vUV).r;vec2 vel=vec2(0.);if(uHistory>.5&&uMotion>.005&&depth<.99997&&base.a>.55){vec4 world=uInvVP*vec4(vUV*2.-1.,depth*2.-1.,1.);if(abs(world.w)>.000001){vec4 old=uPrevVP*vec4(world.xyz/world.w,1.);if(old.w>.06)vel=vUV-(old.xy/old.w*.5+.5);}}'+
 'vec2 direction=vel*uShutter*(.30+.70*edge)*uMotion;float len=length(direction);float maxLen=.022+.10*edge+.03*uBoost;if(len>maxLen)direction*=maxLen/max(len,.00001);vec3 c=base.rgb;float weight=1.;if(base.a>.55&&length(direction)>.00065){for(int i=1;i<=7;i++){if(i>uSamples)break;float t=float(i)/float(max(1,uSamples));vec2 uv=clamp(vUV-direction*t,vec2(.001),vec2(.999));vec4 q=texture(uScene,uv);float w=(1.-t*.65)*smoothstep(.48,.92,q.a);c+=q.rgb*w;weight+=w;}c/=weight;}'+
 'vec3 glow=uBloom>.5?texture(uGlow,vUV).rgb:vec3(0.);float fringe=uBoost*uMotion*edge*.0023;vec2 delta=normalize(d+vec2(.00001))*fringe;if(uBloom>.5){glow.r=mix(glow.r,texture(uGlow,clamp(vUV+delta,0.,1.)).r,.65*uBoost);glow.b=mix(glow.b,texture(uGlow,clamp(vUV-delta,0.,1.)).b,.65*uBoost);}float vignette=1.-(.095+.10*uBoost*uMotion)*pow(length((vUV-.5)*vec2(1.1,.85)),1.7);vec3 headroom=mix(vec3(1.),max(vec3(0.),vec3(1.)-c),uDay);c=(c+glow*(.70+.35*uBoost)*headroom)*vignette;col=vec4(clamp(c,0.,1.),1.);}';
const particleVS=`#version 300 es
layout(location=0) in vec3 aPos;layout(location=1) in vec4 aData;layout(location=2) in vec3 aVelocity;
uniform mat4 uVP;uniform vec2 uSize;out mediump vec4 vData;out mediump vec2 vDirection;out mediump float vWidth;
void main(){
 gl_Position=uVP*vec4(aPos,1.);float size=aData.x*uSize.y/max(gl_Position.w,1.);
 vDirection=vec2(1.,0.);vWidth=.1;
 if(aData.z>.5&&aData.z<1.5){
  vec4 tail=uVP*vec4(aPos-aVelocity*.065,1.);
  vec2 travel=(gl_Position.xy/max(gl_Position.w,.1)-tail.xy/max(tail.w,.1))*.5*uSize;
  float lengthPx=length(travel);if(lengthPx>.01)vDirection=travel/lengthPx;
  gl_PointSize=clamp(max(lengthPx,8.),8.,58.);vWidth=clamp(size*.62,1.1,3.2)/gl_PointSize;
 }else if(aData.z>1.5&&aData.z<2.5)gl_PointSize=clamp(size,10.,60.);
 else if(aData.z>2.5&&aData.z<3.5)gl_PointSize=clamp(size,3.,10.);
 else gl_PointSize=clamp(size,1.,110.);
 vData=aData;
}`;
const particleFS=`#version 300 es
precision mediump float;in vec4 vData;in vec2 vDirection;in float vWidth;out vec4 col;
void main(){
 vec2 p=vec2(gl_PointCoord.x-.5,.5-gl_PointCoord.y);
 if(vData.z>1.5&&vData.z<2.5){
  float d=length(p)*2.,a=pow(max(0.,1.-d*d),2.3)*vData.y;if(a<.004)discard;
  col=vec4(mix(vec3(1.,.28,.025),vec3(1.,.96,.73),pow(max(0.,1.-d),2.)),a);return;
 }
 if(vData.z>2.5&&vData.z<3.5){
  float edge=abs(p.x)+abs(p.y*.78);if(edge>.43)discard;
  col=vec4(mix(vec3(.14,.16,.18),vec3(.72,.68,.52),smoothstep(.14,.40,edge)),vData.y);return;
 }
 if(vData.z>.5&&vData.z<1.5){
  float along=dot(p,vDirection),across=dot(p,vec2(-vDirection.y,vDirection.x));
  float a=(1.-smoothstep(.35,.49,abs(along)))*(1.-smoothstep(vWidth*.25,vWidth,abs(across)))*vData.y;
  if(a<.004)discard;
  vec3 c=mix(vec3(1.,.19,.018),vec3(1.,.95,.65),clamp(vData.y*(1.-abs(along)),0.,1.));col=vec4(c,a);return;
 }
 float d=length(p)*2.,a=pow(max(0.,1.-d*d),1.9)*vData.y;if(a<.004)discard;
 vec3 c=vec3(.67,.73,.83);
 if(vData.z>3.5)c=vec3(.46,.40,.32);
 if(vData.w>.05){vec3 tint=vData.w<.5?vec3(1.,.50,.14):vData.w<.9?vec3(.38,.78,1.):vec3(.73,.46,1.);c=mix(c,tint,.92);}
 col=vec4(c,a);
}`;
function program(gl,vs,fs){const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};const p=gl.createProgram(),v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs);gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
function upload(gl,mesh){const vao=gl.createVertexArray(),buf=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,mesh.a instanceof Float32Array?mesh.a:new Float32Array(mesh.a),gl.STATIC_DRAW);for(const [i,n,o] of [[0,3,0],[1,3,12],[2,3,24],[3,2,36]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,44,o);}gl.bindVertexArray(null);return {vao,buf,count:mesh.a.length/11};}
// Build GPU chunks once, then frustum-cull entire districts and road sections.
export function splitWorld(mesh,cell=112){const src=mesh.a,groups=new Map(),ids=new Uint32Array(src.length/33),chunks=[];for(let i=0,k=0;i<src.length;i+=33,k++){const x=(src[i]+src[i+11]+src[i+22])/3,z=(src[i+2]+src[i+13]+src[i+24])/3,background=!!mesh.backgroundRange&&i>=mesh.backgroundRange.start&&i<mesh.backgroundRange.end,grid=background?cell*3:cell,key=(background?'background:':'')+Math.floor(x/grid)+','+Math.floor(z/grid);let g=groups.get(key);if(!g){g={id:chunks.length,count:0,cursor:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],background,drawDistance:background?mesh.backgroundRange.drawDistance:undefined};groups.set(key,g);chunks.push(g);}g.count+=33;ids[k]=g.id;}
 for(const g of chunks)g.a=new Float32Array(g.count);
 for(let i=0,k=0;i<src.length;i+=33,k++){const g=chunks[ids[k]];for(let j=0;j<33;j++)g.a[g.cursor+j]=src[i+j];g.cursor+=33;for(let v=0;v<3;v++)for(let j=0;j<3;j++){const n=src[i+11*v+j];g.min[j]=Math.min(g.min[j],n);g.max[j]=Math.max(g.max[j],n);}}
 return chunks.map(g=>({a:g.a,center:g.min.map((v,i)=>(v+g.max[i])/2),half:g.min.map((v,i)=>(g.max[i]-v)/2),background:g.background,drawDistance:g.drawDistance}));
}
function frustumPlanes(m){return [0,1,2].flatMap(row=>[-1,1].map(sign=>[m[3]+sign*m[row],m[7]+sign*m[row+4],m[11]+sign*m[row+8],m[15]+sign*m[row+12]]));}
export function boundsVisible(planes,center,half){for(const [a,b,c,d] of planes)if(a*center[0]+b*center[1]+c*center[2]+d+Math.abs(a)*half[0]+Math.abs(b)*half[1]+Math.abs(c)*half[2]<0)return false;return true;}
// Road-aware framing: cameras sample the grade under themselves, not just under the car.
export function carPose(car,p,visual=true){const relative=wrap(p.yaw-car.yaw);return {pitch:-Math.atan(p.grade*Math.cos(relative))-(visual?car.pitch:0),roll:Math.atan(p.grade*Math.sin(relative))-(visual?car.roll:0)};}
export function tunnelExposure(track,s){
 const tunnel=(track.sectors??NEON_SECTORS).find(x=>x.id==='tunnel');
 if(!tunnel)return 0;
 const p=(s%track.length+track.length)%track.length;
 const edge=Math.min(p-tunnel.start,tunnel.end-p);
 return clamp((edge+24)/42,0,1);
}
// Lower a moving boom before the tunnel portal, then lift only after its rearward
// eye has cleared the roof. The ceiling must never clamp a high shot in one frame.
export function cameraTunnelBlend(track,station){
 const tunnel=(track.sectors??[]).find(s=>s.id==='tunnel');if(!tunnel)return 0;
 const s=(station%track.length+track.length)%track.length;
 return Math.min(cinematicEase((s-(tunnel.start-150))/100),1-cinematicEase((s-tunnel.end)/90));
}
export function selectBroadcastAnchor(track,entries,shot={}){
 const focus=entries.find(e=>e.id===(shot.ids?.[0]??0))??entries[0];
 const cameras=cameraStations(track),s=focus?.car.s??0;
 if(shot.cameraId){const exact=cameras.find(c=>c.id===shot.cameraId);if(exact)return exact;}
 const sector=region(track,s).id;
 const candidates=shot.mode==='finish'?cameras.filter(c=>c.kind==='finish'):
  shot.mode==='junction'?cameras.filter(c=>c.kind==='fork'&&c.sectorId===sector):cameras.filter(c=>c.sectorId===sector);
 const list=candidates.length?candidates:cameras;
 const distance=c=>Math.min(Math.abs(c.station-s),track.length-Math.abs(c.station-s));
 return [...list].sort((a,b)=>distance(a)-distance(b))[0]??{id:'fallback',station:s,offset:-20,height:8,lookAhead:0};
}
// Broad solid geometry is enough to reject a camera looking through a city block.
// Keep this render-only; neither camera quality nor visibility affects the race.
export function cameraObstructed(eye,target,obstacles=[]){
 const lo=eye.map((v,i)=>Math.min(v,target[i])),hi=eye.map((v,i)=>Math.max(v,target[i]));
 for(const box of obstacles){
  if(box.triangles){
   if(box.min.some((v,i)=>v>hi[i]||box.max[i]<lo[i]))continue;
   const direction=sub(target,eye);
   for(const {a,e1,e2} of box.triangles){
    const h=cross(direction,e2),det=dot(e1,h);if(Math.abs(det)<1e-9)continue;
    const from=sub(eye,a),u=dot(from,h)/det;if(u<0||u>1)continue;
    const q=cross(from,e1),v=dot(direction,q)/det;if(v<0||u+v>1)continue;
    const distance=dot(e2,q)/det;if(distance>.0001&&distance<.9999)return true;
   }
   continue;
  }
  if(box.segment){
   const [a,b]=box.segment,radius=box.radius+.22;
   if(a.some((v,i)=>Math.max(v,b[i])+radius<lo[i]||Math.min(v,b[i])-radius>hi[i]))continue;
   const u=sub(target,eye),v=sub(b,a),r=sub(eye,a),uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),ur=dot(u,r),vr=dot(v,r),denominator=uu*vv-uv*uv;
   let along=denominator>1e-8?clamp((uv*vr-ur*vv)/denominator,0,1):0,across=vv>1e-8?(uv*along+vr)/vv:0;
   if(across<0){across=0;along=clamp(-ur/Math.max(uu,1e-8),0,1);}else if(across>1){across=1;along=clamp((uv-ur)/Math.max(uu,1e-8),0,1);}
   const separation=sub(add(eye,mul(u,along)),add(a,mul(v,across)));
   if(Math.hypot(...separation)<box.radius+.22)return true;
   continue;
  }
  const radius=box.half[0]+box.half[2]+.24;
  if(box.center[0]+radius<lo[0]||box.center[0]-radius>hi[0]||box.center[2]+radius<lo[2]||box.center[2]-radius>hi[2]||box.center[1]+box.half[1]+.12<lo[1]||box.center[1]-box.half[1]-.12>hi[1])continue;
  const c=Math.cos(box.yaw??0),s=Math.sin(box.yaw??0),local=p=>{const x=p[0]-box.center[0],z=p[2]-box.center[2];return [x*c-z*s,p[1]-box.center[1],x*s+z*c];};
  const a=local(eye),b=local(target);let near=.005,far=.995;
  for(let axis=0;axis<3&&near<=far;axis++){
   const delta=b[axis]-a[axis],h=box.half[axis]+.12;
   if(Math.abs(delta)<1e-7){if(a[axis]<-h||a[axis]>h)near=2;continue;}
   const t0=(-h-a[axis])/delta,t1=(h-a[axis])/delta;
   near=Math.max(near,Math.min(t0,t1));far=Math.min(far,Math.max(t0,t1));
  }
  if(near<=far)return true;
 }
 return false;
}
export function racerVisibilityPoints(car){
 const point=(x,y,z)=>[car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),car.y+y,car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)];
 return [...[-.95,0,.95].flatMap(x=>[-1.9,0,1.9].map(z=>point(x,.78,z))),...[-.45,.45].flatMap(x=>[-.5,.5].map(z=>point(x,1.16,z)))];
}
function raysObstructed(eye,targets,obstacles){
 // Reject distant districts once for the whole body, before its thirteen rays.
 const lo=eye.slice(),hi=eye.slice();for(const p of targets)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}
 const nearby=obstacles.filter(o=>{
  if(o.triangles)return !o.min.some((v,i)=>v>hi[i]||o.max[i]<lo[i]);
  if(o.segment){const [a,b]=o.segment,r=o.radius+.22;return !a.some((v,i)=>Math.max(v,b[i])+r<lo[i]||Math.min(v,b[i])-r>hi[i]);}
  const radius=o.half[0]+o.half[2]+.24;
  return o.center[0]+radius>=lo[0]&&o.center[0]-radius<=hi[0]&&o.center[2]+radius>=lo[2]&&o.center[2]-radius<=hi[2]&&o.center[1]+o.half[1]+.12>=lo[1]&&o.center[1]-o.half[1]-.12<=hi[1];
 });
 return targets.some(target=>cameraObstructed(eye,target,nearby));
}
export function racersObstructed(eye,entries,obstacles=[]){return raysObstructed(eye,entries.flatMap(e=>racerVisibilityPoints(e.car)),obstacles);}
// Mounted cameras belong to a place, not to whichever racer currently owns a
// lower-third badge. Their authored coverage is solved once from road geometry.
const sceneMounts=new WeakMap();
const receiverMounts=new WeakMap();
function sceneBodyPoints(car){return [-1.3,1.3].flatMap(x=>[-2.6,2.6].flatMap(z=>[-.12,1.72].map(y=>[car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),car.y+y,car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)])));}
function pointsInFrame(view,points,margin=.96){
 const m=view.vp;
 return points.every(([x,y,z])=>{const w=m[3]*x+m[7]*y+m[11]*z+m[15];return w>.1&&Math.abs((m[0]*x+m[4]*y+m[8]*z+m[12])/w)<margin&&Math.abs((m[1]*x+m[5]*y+m[9]*z+m[13])/w)<margin;});
}
export function sceneVisibility(view,entries,obstacles=[]){
 const requested=view.ids??[],sceneVisibleIds=entries.filter(e=>e.status!=='wrecked'&&e.status!=='dnf'&&(e.status!=='finished'||e.finishRunout||requested.includes(e.id))&&Math.hypot(e.car.x-view.eye[0],e.car.z-view.eye[2])<=360&&pointsInFrame(view,sceneBodyPoints(e.car))&&!racersObstructed(view.eye,[e],obstacles)).map(e=>e.id);
 const visibleIds=requested.filter(id=>sceneVisibleIds.includes(id)),offscreenIds=requested.filter(id=>!sceneVisibleIds.includes(id));
 const widths=entries.filter(e=>sceneVisibleIds.includes(e.id)).map(e=>{const xs=sceneBodyPoints(e.car).map(([x,y,z])=>{const m=view.vp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return (m[0]*x+m[4]*y+m[8]*z+m[12])/w;});return {id:e.id,width:(Math.max(...xs)-Math.min(...xs))/2};});
 return {...view,sceneVisibleIds,visibleIds,offscreenIds,readableIds:widths.filter(item=>item.width>=.025).map(item=>item.id),maximumBodyWidth:Math.max(0,...widths.map(item=>item.width)),framingReason:offscreenIds.length?'scene-camera':undefined};
}
function sceneLens(eye,target,points,aspect,minDegrees=24){
 const forward=norm(sub(target,eye)),right=norm(cross([0,1,0],forward)),up=cross(forward,right);let tangent=Math.tan(minDegrees*Math.PI/360);
 for(const point of points){const offset=sub(point,eye),depth=dot(offset,forward);if(depth<=2)return Infinity;tangent=Math.max(tangent,Math.abs(dot(offset,right))/(depth*aspect*.87),Math.abs(dot(offset,up))/(depth*.80));}
 return 2*Math.atan(tangent);
}
function sceneMount(track,anchor,range,aspect,obstacles){
 if(anchor.optics){
  const preset=anchor.optics,station=preset.station??anchor.station,eye=preset.eye?.slice()??groundPoint(track.at(station),preset.offset,preset.height),base=preset.fov*Math.PI/180;
  return {eye,target:preset.target.slice(),fov:2*Math.atan(Math.tan(base/2)*Math.max(1,(16/9)/aspect)),sceneStation:station,sceneRange:range,coverage:1,mountPreset:`authored-${anchor.id}`};
 }
 let cached=sceneMounts.get(track);if(!cached){cached=new Map();sceneMounts.set(track,cached);}
 const key=[anchor.id,range.start,range.end,aspect].join(':');const previous=cached.get(key);if(previous?.obstacles===obstacles)return previous.mount;
 const points=[],centers=[],stations=[],bodies=[];
 for(let s=range.start;s<=range.end+.01;s+=Math.max(8,(range.end-range.start)/16))stations.push(Math.min(s,range.end));
 if(stations.at(-1)<range.end-.01)stations.push(range.end);
 for(const s of stations){
  const routes=[track.at(s),...track.branches.filter(b=>s>=b.entry&&s<=b.exit).map(b=>b.at(b.length*(s-b.entry)/(b.exit-b.entry)))];
  for(const p of routes){centers.push(groundPoint(p,0,.9));for(const side of [-1,1])for(const height of [.1,1.8])points.push(groundPoint(p,side*Math.min(5,p.width*.3),height));
   for(const side of [-1,0,1]){const lane=side*Math.min(4.5,p.width*.24);bodies.push({car:{x:p.x+p.rx*lane,y:p.height,z:p.z+p.rz*lane,yaw:p.yaw}});}
  }
 }
 const target=centers.reduce((v,p)=>add(v,p),[0,0,0]).map(v=>v/centers.length),tunnel=anchor.sectorId==='tunnel',candidates=[];
 const addCandidate=(station,offset,height)=>{const p=track.at(station),eye=groundPoint(p,offset,height);if(tunnel&&(Math.abs(offset)>p.width/2-.8||height>5.2||height<1.2))return;
  if(cameraObstructed(eye,eye,obstacles))return;
  // The first Express lamp arm sweeps across both arriving lanes from a low
  // outside mount. Reserve clearance for the full approach, not just its
  // sampled centerline; this is a fixed tower view of the two route mouths.
  if(track.trackId==='neon-rush'&&anchor.id==='sky-choice'&&height<12)return;
  const fov=sceneLens(eye,target,points,aspect,12);if(!Number.isFinite(fov)||fov>78*Math.PI/180)return;candidates.push({eye,target,fov,sceneStation:(station%track.length+track.length)%track.length});};
 addCandidate(anchor.station,anchor.offset,anchor.height);
 // A forward-facing straightaway view receives the pack; a high outside
 // turn view shows the two routes together. Every option remains one fixed
 // optical position for the complete scene, regardless of badge handoffs.
 for(const station of [range.end+55,range.end+24,range.end-12,anchor.station,range.start-24,range.start-55]){
  const p=track.at(station),side=Math.sign(anchor.offset||1);
  for(const offset of tunnel?[0,-p.width*.25,p.width*.25]:[side*(p.width/2-1.4),-side*(p.width/2-1.4),side*(p.width/2+8),side*40,side*65,-side*40,0])
   for(const height of tunnel?[3.2,4.8]:[5,8,14,22,30])addCandidate(station,offset,height);
 }
 let best=null,score=-Infinity;
 for(const candidate of candidates){
  const clear=centers.reduce((n,p)=>n+Number(!cameraObstructed(candidate.eye,p,obstacles)),0),distance=Math.hypot(...sub(candidate.eye,target));
  const direction=dot(norm(sub(candidate.target,candidate.eye)),[Math.sin(track.at(anchor.station).yaw),0,Math.cos(track.at(anchor.station).yaw)]);
  const value=clear/centers.length*1000-candidate.fov*20-distance*.08-(candidate.eye[1]-track.at(candidate.sceneStation).height)*.10-Math.max(0,direction)*16;
  candidate.surveyScore=value;candidate.coverage=clear/centers.length;
 }
 // Survey real body envelopes across the road lanes, not just a centerline
 // that can miss a lamp arm or a facade edge. This runs only when loading the
 // world; no per-frame racer pose may alter the selected physical camera.
 for(const candidate of candidates.sort((a,b)=>b.surveyScore-a.surveyScore).slice(0,18)){
  const view=projectView(candidate,aspect),m=view.vp;let clear=0,readable=0;
  for(const body of bodies){
   const corners=sceneBodyPoints(body.car);if(!pointsInFrame(view,corners,.98)||racersObstructed(candidate.eye,[body],obstacles))continue;
   clear++;const xs=corners.map(([x,y,z])=>{const w=m[3]*x+m[7]*y+m[11]*z+m[15];return (m[0]*x+m[4]*y+m[8]*z+m[12])/w;});
   readable+=Math.min(1,(Math.max(...xs)-Math.min(...xs))/.05);
  }
  const value=(clear+readable*.22)/bodies.length*1000+candidate.surveyScore*.035;
  if(value>score){score=value;best={...candidate,coverage:clear/bodies.length};}
 }
 if(!best){const p=track.at(anchor.station),eye=groundPoint(p,clamp(anchor.offset,-p.width/2+1.5,p.width/2-1.5),tunnel?3.2:anchor.height);best={eye,target:groundPoint(track.at(anchor.station+anchor.lookAhead),0,.9),fov:64*Math.PI/180,sceneStation:anchor.station,coverage:0};}
 const mount={...best,fov:best.fov*(anchor.lensScale??1),sceneRange:range};cached.set(key,{obstacles,mount});return mount;
}
// Installed start bridge: the final three countdown seconds and the opening
// acceleration share this exact world-space pose. Neither the current grid
// order nor a selected driver changes its orientation or optical scale.
export function launchCamera(track,aspect=16/9){
 // The optical centre is before the 135 m sign. Looking back through that
 // sign hid the accelerating pack even though the parked grid was visible.
 const ridge=track.trackId==='terrace-switchback',station=ridge?175:125,p=track.at(station),target=groundPoint(track.at(ridge?70:50),0,.9),eye=groundPoint(p,ridge?-8:0,ridge?12:6),points=[];
 for(const s of ridge?[0,25,60,95,125]:[0,25,50,75,100])for(const side of [-5,5])for(const height of [.1,1.8])points.push(groundPoint(track.at(s),side,height));
 return projectView({eye,target,fov:sceneLens(eye,target,points,aspect,18),nearClip:1,sceneStation:station,sceneRange:{start:0,end:185},mounted:true,worldFixed:true,mountPreset:'start-bridge'},aspect);
}
function receivingGroup(entries,range,shot){
 const local=entries.filter(e=>(e.status==='active'||e.status==='ghost')&&e.car.s>=range.start-18&&e.car.s<=range.end+18&&(!Number.isInteger(shot.sceneLap)||e.car.lap===shot.sceneLap)).sort((a,b)=>b.car.progress-a.car.progress||a.id-b.id),first=local[0];
 return first?local.filter(e=>first.car.progress-e.car.progress<38&&Math.hypot(first.car.x-e.car.x,first.car.z-e.car.z)<62):[];
}
function receiverMount(track,anchor,range,aspect,obstacles,entries,shot){
 const group=receivingGroup(entries,range,shot);if(!group.length)return sceneMount(track,anchor,range,aspect,obstacles);
 if(track.trackId==='neon-rush'&&anchor.id==='hairpin-merge'){
  // Surveyed against the full main/inside-cut trajectories at 60 Hz: the
  // inboard tower clears both lamp rows and retains >10 m horizontal stand-off
  // through the bend. Its optical position never changes with branch choice.
  const station=1490,p=track.at(station),aim=track.at(1530);
  return {eye:groundPoint(p,-8,36),target:groundPoint(aim,0,.9),fov:36*Math.PI/180,sceneStation:station,sceneRange:range,coverage:1,mountPreset:'hairpin-inboard-tower'};
 }
 const first=group[0],clock=first.car.time??0,key=`${shot.id}:${aspect}`,source=entries[0]?.car;
 let cache=receiverMounts.get(track);if(!cache){cache=new Map();receiverMounts.set(track,cache);}
 let previous=cache.get(key);if(previous&&(previous.source!==source||previous.obstacles!==obstacles||clock<previous.clock))previous=null;
 if(previous){
  const candidate=panMountedScene(previous.mount,track,entries,shot,aspect,obstacles),view=sceneVisibility(projectView({...candidate,ids:group.map(e=>e.id)},aspect),group,obstacles);
  const settled=candidate.fov<72*Math.PI/180&&Math.hypot(first.car.x-candidate.eye[0],first.car.z-candidate.eye[2])>=8&&view.readableIds.length;
  const briefHold=clock-previous.selectedAt<.65&&candidate.fov<78*Math.PI/180&&view.sceneVisibleIds.length&&view.maximumBodyWidth>=.02;
  if(settled||briefHold){previous.clock=clock;return candidate;}
 }
 // Every candidate is surveyed from immutable station coordinates. Select a
 // real receiving position once; only obstruction/exit can hand it to another
 // surveyed mount. The complete incoming body and its next road segment count.
 const locations=[range.start-20,range.start+20,(range.start+range.end)/2,range.end-20,range.end+20,anchor.station],candidates=[];
 // The downhill hairpin's close shoulders sit behind the outside lamp row.
 // These three surveyed towers deliberately look over that corridor; a low
 // shoulder can be clear now and hidden by one pole a tenth-second later.
 const tower=track.trackId==='neon-rush'&&['relay-1370','hairpin-merge','cargo-result'].includes(anchor.id);
 const road=track.road(first.car.roadId),lane=road.nearest(first.car.x,first.car.z,first.car.index).offset;
 const predictions=[.3,.7,1.1].map(seconds=>{const future=road.at(first.car.roadS+Math.max(9,Math.min(60,first.car.speed*seconds)));return {...first.car,x:future.x+future.rx*lane,y:future.height,z:future.z+future.rz*lane,yaw:future.yaw};});
 for(let index=0;index<locations.length;index++){
  const station=locations[index],p=track.at(station),tunnel=track.sectorAt((station%track.length+track.length)%track.length).id==='tunnel';
  for(const offset of tunnel?[0,-p.width*.27,p.width*.27]:[0,-p.width*.35,p.width*.35,-p.width/2-10,p.width/2+10])for(const height of tunnel?[3.2,4.8]:tower?[20,28,36]:[8,13,20]){
   if(!tunnel&&Math.abs(offset)<p.width/2&&height<13)continue;
   const eye=groundPoint(p,offset,height),distance=Math.hypot(eye[0]-first.car.x,eye[2]-first.car.z);
   if(distance<16||distance>185||racersObstructed(eye,[first],obstacles))continue;
   const visible=group.filter(e=>!racersObstructed(eye,[e],obstacles));
   const target=visible.reduce((sum,e)=>add(sum,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/visible.length),fov=sceneLens(eye,target,visible.flatMap(e=>sceneBodyPoints(e.car)),aspect,18);
   if(!Number.isFinite(fov)||fov>72*Math.PI/180)continue;
   const predictive=predictions.reduce((sum,car)=>{const futureDistance=Math.hypot(car.x-eye[0],car.z-eye[2]),futureTarget=[car.x,car.y+.85,car.z],futureLens=sceneLens(eye,futureTarget,sceneBodyPoints(car),aspect,18);return sum+Number(futureDistance>=12&&futureLens<62*Math.PI/180&&!racersObstructed(eye,[{car}],obstacles));},0),score=visible.length*8+predictive*35-distance*.055-height*.10-fov*4;
   candidates.push({score,eye,target,fov,sceneStation:(station%track.length+track.length)%track.length,sceneRange:range,coverage:visible.length/group.length,mountPreset:`${index}:${offset}:${height}`});
  }
 }
 candidates.sort((a,b)=>b.score-a.score);
 const mount=candidates[0]??previous?.mount??sceneMount(track,anchor,range,aspect,obstacles);
 cache.set(key,{mount,source,obstacles,clock,selectedAt:clock});return mount;
}
function panMountedScene(mount,track,entries,shot,aspect,obstacles){
 const range=mount.sceneRange,finish=!!shot.finishSession;
 if(finish){
  const pending=entries.filter(e=>e.status==='active'||e.status==='ghost'),finished=entries.filter(e=>e.status==='finished').sort((a,b)=>b.finishTime-a.finishTime||a.id-b.id);
  const elapsed=finished.length?Math.max(0,(shot.presentationTime??finished[0].finishTime)-finished[0].finishTime):0;
  let target=mount.target,phase='line';
  if(pending.length){
   const incoming=pending.filter(e=>e.car.s>track.length-150).sort((a,b)=>b.car.progress-a.car.progress);
   if(incoming.length){const progress=cinematicEase((incoming[0].car.s-(track.length-120))/120);target=groundPoint(track.at(lerp(track.length-60,track.length+12,progress)),0,.9);phase=pending.length===1?'last-arrival':'arrivals';}
  }else if(finished.length){
   const last=finished[0],t=cinematicEase((elapsed-(mount.mountPreset==='finish-parking'?1.2:0))/2.4),follow=[last.car.x,last.car.y+.9,last.car.z];
   // Keep the line readable through the actual last crossing, then lead the
   // final car into the runout before widening towards the parked field.
   const lineAim=mount.mountPreset==='finish-parking'?follow:groundPoint(track.at(8),0,.9);target=lineAim.map((v,i)=>lerp(v,follow[i],t));phase=elapsed<3.6?'last-runout':'parked';
   if(elapsed>3.6){const parked=finished.reduce((p,e)=>add(p,[e.car.x,e.car.y+.9,e.car.z]),[0,0,0]).map(v=>v/finished.length),reveal=cinematicEase((elapsed-3.6)/2);target=target.map((v,i)=>lerp(v,parked[i],reveal));}
  }
  const relevant=entries.filter(e=>(e.status==='active'||e.status==='ghost')?e.car.s>=track.length-125:e.status==='finished'&&((pending.length>0&&(shot.presentationTime??e.finishTime)-e.finishTime<1.2)||!pending.length&&(elapsed<3.6?e===finished[0]:true)));
  if(track.trackId==='neon-rush'&&mount.mountPreset==='finish-crossing'){
   const leader=pending.filter(e=>e.car.s>=track.length-120).sort((a,b)=>b.car.progress-a.car.progress)[0],reveal=finished.length?1:cinematicEase(((leader?.car.s??track.length)-(track.length-120))/120);
   // A calibrated line lens retains complete bodies on both sides of every
   // crossing, including sparse recorder frames. Only its five-metre aim pan
   // introduces the line; the apron receives a separate camera after 1.2s.
   return {...mount,target:groundPoint(track.at(lerp(40,45,reveal)),0,.85),fov:22*Math.PI/180,panMounted:true,panIds:[],finishPhase:phase,finishStage:'crossing'};
  }
  const points=relevant.flatMap(e=>sceneBodyPoints(e.car));
  const base=mount.mountPreset==='finish-parking'?(elapsed<3.6?12:24):track.trackId==='terrace-switchback'?22:track.trackId==='neon-rush'?22:11;
  const needed=points.length?sceneLens(mount.eye,target,points,aspect,base):base*Math.PI/180;
  return {...mount,target,fov:Math.max(base*Math.PI/180,Math.min(78*Math.PI/180,Number.isFinite(needed)?needed:mount.fov)),panMounted:true,panIds:relevant.map(e=>e.id),finishPhase:phase,finishStage:pending.length||elapsed<1.2?'crossing':'parking'};
 }
 const inRange=receivingGroup(entries,range,shot),first=inRange[0];if(!first)return mount;
 // Aim at a group in this physical camera's coverage, never at a HUD ID. The
 // same pose results after replay seek, reordering entries or changing badges.
 const group=inRange;
 const visible=group.filter(e=>!racersObstructed(mount.eye,[e],obstacles));
 const pool=visible.length?visible:group,aimed=[pool[0]];
 for(const entry of pool.slice(1))if(aimed.length<3&&Math.hypot(entry.car.x-aimed[0].car.x,entry.car.z-aimed[0].car.z)<24)aimed.push(entry);
 let target=aimed.reduce((p,e)=>add(p,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/aimed.length);
 while(aimed.length>1&&sceneLens(mount.eye,target,aimed.flatMap(e=>sceneBodyPoints(e.car)),aspect,18)>62*Math.PI/180){aimed.pop();target=aimed.reduce((p,e)=>add(p,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/aimed.length);}
 const points=aimed.flatMap(e=>sceneBodyPoints(e.car));
 const needed=sceneLens(mount.eye,target,points,aspect,18);
 if(!Number.isFinite(needed)||needed>76*Math.PI/180)return mount;
 const distance=Math.hypot(...sub(mount.eye,target)),contextLens=2*Math.atan(12/Math.max(2,distance*aspect));
 return {...mount,target,fov:Math.max(19*Math.PI/180,contextLens,needed),panMounted:true,panIds:aimed.map(e=>e.id)};
}
export function mountedCamera(track,entries,shot={},aspect=16/9,obstacles=[]){
 const anchor=selectBroadcastAnchor(track,entries,shot),range=shot.sceneRange??scenicCameraPlan(track,anchor),finish=shot.finishSession||anchor.kind==='finish';let mount;
 const finalTime=Math.max(-Infinity,...entries.filter(e=>e.status==='finished'&&Number.isFinite(e.finishTime)).map(e=>e.finishTime)),allArrived=entries.every(e=>e.status!=='active'&&e.status!=='ghost'),parking=finish&&shot.coverageFollow&&allArrived&&(shot.presentationTime??finalTime)-finalTime>=1.2;
 if(parking){
  const station=FINISH_PARKING.firstBay+42,p=track.at(station),aim=track.at(FINISH_PARKING.firstBay-70);
  mount={eye:groundPoint(p,20,track.trackId==='terrace-switchback'?20:10),target:groundPoint(aim,0,.9),fov:32*Math.PI/180,sceneStation:station,sceneRange:range,coverage:1,mountPreset:'finish-parking'};
 }else if(finish&&shot.coverageFollow&&track.trackId==='neon-rush'){
  const station=115,p=track.at(station),aim=track.at(45);
  mount={eye:groundPoint(p,-6,6),target:groundPoint(aim,0,.85),fov:22*Math.PI/180,sceneStation:station,sceneRange:range,coverage:1,mountPreset:'finish-crossing'};
 }else if(finish&&shot.coverageFollow&&track.trackId==='saltline-speedway'){
  const station=210,p=track.at(station),aim=track.at(40);
  mount={eye:groundPoint(p,-Math.min(10,p.width/2-2),9),target:groundPoint(aim,0,.9),fov:14*Math.PI/180,sceneStation:station,sceneRange:range,coverage:1,mountPreset:'finish-crossing'};
 }else if(finish&&track.trackId==='neon-rush'){
  // The final straight continues into Downtown after the classification line.
  // The former eye at +56 m could be overtaken by a 250 km/h finisher before
  // the next real video frame; increasing FOV cannot see behind the camera.
  // This surveyed, elevated mount covers the approach and the entire first
  // 1.1 s of runout without depending on rank, selected IDs or render cadence.
  const station=115,p=track.at(station),aim=track.at(45);
  const eye=groundPoint(p,-6,6),target=groundPoint(aim,0,.85),base=22*Math.PI/180;
  mount={eye,target,fov:Math.min(90*Math.PI/180,2*Math.atan(Math.tan(base/2)*Math.max(1,(16/9)/aspect))),sceneStation:station,sceneRange:range,coverage:1};
 }else if(finish){
  const ridge=track.trackId==='terrace-switchback',salt=track.trackId==='saltline-speedway',station=ridge?16:56;
  const p=track.at(station),aim=track.at(track.length-(ridge?50:38)),eye=groundPoint(p,ridge?40:-Math.min(8,p.width/2-2),ridge?14:4.6),target=groundPoint(aim,0,.85);
  // The lens opens once for the line, using the leading car's race progress.
  // Later finishers and HUD rank changes cannot zoom it back in or rotate it.
  const finished=entries.some(e=>e.status==='finished'),leader=[...entries].sort((a,b)=>b.car.progress-a.car.progress)[0]?.car.s??0;
  const reveal=finished?1:cinematicEase((leader-(track.length-120))/105),base=(ridge?58:lerp(salt?32:17,38,reveal))*Math.PI/180;
  mount={eye,target,fov:Math.min(90*Math.PI/180,2*Math.atan(Math.tan(base/2)*Math.max(1,(16/9)/aspect))),sceneStation:station,sceneRange:range,coverage:1};
 }else mount=shot.opening?launchCamera(track,aspect):sceneMount(track,anchor,range,aspect,obstacles);
 if(finish&&shot.coverageFollow&&!mount.panMounted)mount=panMountedScene(mount,track,entries,shot,aspect,obstacles);
 const view=projectView({...mount,nearClip:finish?undefined:1,mode:shot.mode??'trackside',ids:[...(shot.ids??[])],mounted:true,worldFixed:!finish,sceneId:shot.scenic&&shot.id?shot.id:`${track.trackId}:${anchor.id}`,cameraId:anchor.id,zoneId:shot.zoneId??anchor.sectorId,finishSession:!!finish,clearCorridor:false,obstructionAvoided:false,obstructed:false},aspect);
 return sceneVisibility(view,entries,obstacles);
}
export function cameraShotKey(shot,mode='chase'){
 if((shot?.mode??mode)==='finish'&&!shot?.scenic)return `mounted-finish:${shot?.cameraId??'finish-line'}`;
 return shot?.id??`${shot?.mode??mode}:${(shot?.ids??[]).join(',')}:${shot?.reason??''}`;
}
function nearCameraTunnel(track,entries){
 const tunnel=track.sectors?.find(s=>s.id==='tunnel');
 return tunnel&&entries.some(e=>e.car.s>=tunnel.start-110&&e.car.s<=tunnel.end+100)?tunnel:null;
}
function tunnelEyeClear(track,eye,entries){
 const tunnel=nearCameraTunnel(track,entries);if(!tunnel)return true;
 const focus=entries[0].car,distance=Math.hypot(eye[0]-focus.x,eye[2]-focus.z),q=track.nearest(eye[0],eye[2],Math.round(focus.s/track.step),false,Math.ceil((distance+35)/track.step));
 if(eye[1]<q.height+.85)return false;
 // Use the eye's own station: a rearward boom may still be beneath the roof
 // after the leading car has left it, or already be inside before that car.
 if(q.s>=tunnel.start-.8&&q.s<=tunnel.end+.8&&(Math.abs(q.offset)>q.width/2-.65||eye[1]>q.height+5.65))return false;
 const blend=Math.max(...entries.map(e=>cameraTunnelBlend(track,e.car.s)));
 return eye[1]<=q.height+lerp(40,5.25,blend);
}
function tunnelFrame(view,track,entries,aspect,obstacles,forcePrimary=false,preset=null,forceCorridor=false){
 const requested=(view.ids??[]).map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(!requested.length||!nearCameraTunnel(track,requested)||view.mode==='hood')return view;
 const ids=requested.map(e=>e.id),focus=requested[0].car;
 const legal=(v,selected)=>tunnelEyeClear(track,v.eye,selected)&&!racersObstructed(v.eye,selected,obstacles);
 const fit=(candidate,selected)=>{
  if(selected.length>1&&['chase','side','orbit','crane'].includes(view.mode)){
   const center=selected.reduce((v,e)=>add(v,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/selected.length),offset=sub(candidate.eye,center),radius=Math.hypot(...offset),spread=Math.max(...selected.map(e=>Math.hypot(e.car.x-center[0],e.car.z-center[2]))),minimum=13+spread*.75;
   // A single-car boom directly over the following car repeatedly ran out of
   // framing room as the gap grew. Reserve a real two-car boom before easing.
   if(radius<minimum)candidate={...candidate,eye:add(center,mul(offset,minimum/Math.max(radius,.1)))};
  }
  return frameCamera({...view,...candidate,ids:selected.map(e=>e.id),visibleIds:undefined,offscreenIds:undefined},entries,aspect,{recenter:false,margin:.88});
 };
 const extent=Math.max(...requested.map(e=>e.car.s))-Math.min(...requested.map(e=>e.car.s));
 const first=Math.min(...requested.map(e=>e.car.s)),last=Math.max(...requested.map(e=>e.car.s));
 const result=(candidate,selected,saved)=>({...candidate,ids,tunnelFraming:true,tunnelPreset:saved,obstructed:!legal(candidate,selected),obstructionAvoided:true,...(selected.length<requested.length?{visibleIds:[ids[0]],offscreenIds:ids.slice(1),framingReason:'tunnel-separated'}:{})});
 const fromPreset=(saved,selected)=>{
  const road=track.road(focus.roadId),q=saved.scope==='primary'?track.sample(road,focus.roadS-saved.behind):track.at((saved.anchor==='first'?first:saved.anchor==='last'?last:(first+last)/2)+saved.shift);
  const offset=saved.offset==='lane'?clamp(road.nearest(focus.x,focus.z,focus.index,false,8).offset,-q.width/2+2,q.width/2-2):saved.offset;
  const target=selected.reduce((v,e)=>add(v,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/selected.length);
  return fit({eye:groundPoint(q,offset,saved.height),target,fov:68*Math.PI/180},selected);
 };
 // A pair on opposite sides of a bend cannot be shown through concrete. A
 // legal primary view keeps both requested identities and declares the other
 // car off screen; the rig holds that composition until both leave the tunnel.
 const separated=requested.length>1&&(forcePrimary||extent>80);
 if(preset&&(!separated||preset.scope==='primary')){
  const selected=preset.scope==='primary'?[requested[0]]:requested,candidate=fromPreset(preset,selected);
  if(legal(candidate,selected))return result(candidate,selected,preset);
 }
 const fitted=fit(view,requested);
 if(!separated&&!preset&&!forceCorridor&&legal(fitted,requested))return {...fitted,ids,tunnelFraming:true,tunnelPreset:null,obstructed:false};
 if(!separated&&requested.length>1){
  for(const [anchor,shift]of[['first',-13],['first',-8],['last',13],['center',-22]])for(const height of [3.3,5.1])for(const offset of [0,-3,3]){
   const saved={scope:'pair',anchor,shift,height,offset},candidate=fromPreset(saved,requested);
   if(legal(candidate,requested))return result(candidate,requested,saved);
  }
 }
 const selected=[requested[0]],road=track.road(focus.roadId),p=road.nearest(focus.x,focus.z,focus.index,false,8),target=[focus.x,focus.y+.82,focus.z];
 let chosen=null,saved=null;
 for(const behind of [9,14,-10,5]){
  const q=track.sample(road,focus.roadS-behind),lane=clamp(p.offset,-q.width/2+2,q.width/2-2);
  for(const height of [2.7,4.8,1.8]){
   for(const offset of [lane,0,-3,3]){
    const candidate=fit({eye:groundPoint(q,offset,height),target,fov:64*Math.PI/180},selected);
    if(legal(candidate,selected)){chosen=candidate;saved={scope:'primary',behind,height,offset:offset===lane?'lane':offset};break;}
   }
   if(chosen)break;
  }
  if(chosen)break;
 }
 chosen??=fit({eye:groundPoint(track.sample(road,focus.roadS-7),p.offset,3.4),target,fov:70*Math.PI/180},selected);
 return result(chosen,selected,saved);
}
// An editorial rail follows the road and the chosen battle, not a driver's
// instantaneous yaw, tyre slip or boost. One lens and boom preset are held
// for the shot; the tangent spans 120 metres of roadway so a tight bend
// does not whip the viewing direction around an otherwise calm rig.
export function cinematicTrackingCamera(track,entries,shot={},aspect=16/9,obstacles=[]){
 const selected=(shot.ids??[]).map(id=>entries.find(entry=>entry.id===id)).filter(Boolean);
 if(!selected.length)throw Error('Tracking shot needs a real racer');
 const focus=selected[0].car,road=track.road(focus.roadId),station=selected.reduce((sum,e)=>sum+(e.car.roadId===focus.roadId?e.car.roadS:focus.roadS),0)/selected.length;
 const a=road.at(station-58),b=road.at(station+62),forward=norm([b.x-a.x,0,b.z-a.z]),right=[forward[2],0,-forward[0]],center=selected.reduce((sum,e)=>add(sum,[e.car.x,e.car.y+.8,e.car.z]),[0,0,0]).map(value=>value/selected.length);
 const mode=shot.mode??'pair',fov=(shot.trackingOptics?.fov??(mode==='side'?56:mode==='chase'?50:58))*Math.PI/180;
 const initial=mode==='side'?{behind:21,height:7.5,offset:7.5}:mode==='chase'?{behind:23,height:6.5,offset:1.8}:{behind:27,height:9,offset:3.5};
 const make=preset=>{
  let eye=add(center,add(mul(forward,-preset.behind),add(mul(right,preset.offset),[0,preset.height,0])));
  const surface=road.nearest(eye[0],eye[2],Math.round(station/road.step),false,Math.ceil((Math.abs(preset.behind)+28)/road.step)),limit=surface.width/2-1.4;
  if(Math.abs(surface.offset)>limit){eye[0]-=surface.rx*Math.sign(surface.offset)*(Math.abs(surface.offset)-limit);eye[2]-=surface.rz*Math.sign(surface.offset)*(Math.abs(surface.offset)-limit);}
  eye[1]=Math.max(eye[1],surface.height+3.5);
  return projectView({eye,target:center,fov,nearClip:1},aspect);
 };
 const presets=(shot.trackingOptics?[shot.trackingOptics]:[shot.avoidancePreset??initial,initial,{behind:29,height:12,offset:2},{behind:35,height:18,offset:0},{behind:43,height:25,offset:0}]).map(preset=>({...preset,offset:preset.offset??initial.offset}));
 const legal=view=>selected.every(entry=>pointsInFrame(view,sceneBodyPoints(entry.car),.92))&&!racersObstructed(view.eye,selected,obstacles);
 let chosen=null,preset=null;
 for(const option of presets){const view=make(option);if(legal(view)){chosen=view;preset=option;break;}}
 if(!chosen){preset=presets.at(-1);chosen=make(preset);}
 return sceneVisibility({...chosen,mode,ids:selected.map(entry=>entry.id),sceneId:shot.id,cameraId:shot.cameraId??`follow-${mode}`,cinematicTracking:true,mounted:false,worldFixed:false,obstructionAvoided:true,avoidancePreset:{...preset},clearCorridor:false},entries,obstacles);
}
export function broadcastCamera(track,entries,shot={},aspect=16/9,obstacles=[]){
 if(shot.cinematicTracking)return cinematicTrackingCamera(track,entries,shot,aspect,obstacles);
 if(shot.scenic||shot.mode==='finish')return mountedCamera(track,entries,shot,aspect,obstacles);
 const selected=(shot.ids??[]).map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(!selected.length&&entries[0])selected.push(entries[0]);
 if(!selected.length)throw Error('Broadcast camera needs a racer');
 let center=selected.reduce((a,e)=>add(a,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(x=>x/selected.length);
 const focus=selected[0].car,road=track.road(focus.roadId),p=road.at(focus.roadS),tunnel=region(track,focus.s).id==='tunnel',tunnelBlend=cameraTunnelBlend(track,focus.s);
 const anchor=selectBroadcastAnchor(track,entries,shot),anchorPoint=track.at(anchor.station);
 let eye,mode=shot.mode??'pair',corridor=false,obstructionAvoided=false,avoidancePreset=shot.avoidancePreset??null,fixedCameraOffset=shot.fixedCameraOffset??null;
 const framedPoints=selected.map(e=>[e.car.x,e.car.y+.85,e.car.z]);
 const dynamic=mode==='pair';
 if(dynamic){
  const spread=Math.max(...selected.map(e=>Math.hypot(e.car.x-center[0],e.car.z-center[2]))),distance=14+spread*.9;
  const station=road.nearest(center[0],center[2],Math.round(focus.roadS/road.step),false,Math.ceil((spread+30)/road.step)).s,back=road.at(station-distance);
  // Stay within the road corridor. Outside cable anchors must not pass through the pair.
  eye=groundPoint(back,lerp(Math.min(2.4,back.width*.16),0,tunnelBlend),0);eye[1]=Math.max(back.height,center[1])+lerp(7+spread*.22,2,tunnelBlend);
 }else if(mode==='junction'&&track.environment?.theme==='neon'){
  // A fixed long lens from the far side of a block hid the entire Sky Link approach.
  // Travel over the current ribbon and include the alternative ribbon as it comes into view.
  const branch=track.branches.find(b=>b.id===focus.roadId)??track.branches.reduce((best,b)=>Math.abs((b.entry+b.exit)/2-anchor.station)<Math.abs((best.entry+best.exit)/2-anchor.station)?b:best,track.branches[0]);
  if(branch&&focus.s>=branch.entry-45&&focus.s<=branch.exit+45){
   const s=clamp(focus.s,branch.entry,branch.exit),a=track.at(s),b=branch.at(branch.length*(s-branch.entry)/(branch.exit-branch.entry));
   framedPoints.push([a.x,a.height+.7,a.z],[b.x,b.height+.7,b.z]);
   center=framedPoints.reduce((sum,p)=>add(sum,p),[0,0,0]).map(v=>v/framedPoints.length);
  }
  const back=road.at(focus.roadS-22),spread=Math.max(...framedPoints.map(p=>Math.hypot(p[0]-center[0],p[2]-center[2])));
  eye=groundPoint(back,-Math.sign(branch?.side??1)*Math.min(2.4,back.width*.2),0);eye[1]=Math.max(back.height,center[1])+13+spread*.24;corridor=true;
 }else{
  // Fixed trackside and finish eyes stay inside the lamp-pole line.
  const offset=['finish','trackside'].includes(mode)?clamp(mode==='trackside'&&Number.isFinite(fixedCameraOffset)?fixedCameraOffset:anchor.offset,-anchorPoint.width/2+1.6,anchorPoint.width/2-1.6):anchor.offset;
  if(mode==='trackside')fixedCameraOffset=offset;
  eye=groundPoint(anchorPoint,offset,mode==='finish'?Math.max(6,anchor.height):anchor.height);
 }
 if(nearCameraTunnel(track,selected)){
  let fov=lerp(54,68,tunnelBlend)*Math.PI/180;
  if(mode==='finish'){
   const distance=Math.hypot(...sub(eye,center)),spread=Math.max(...selected.map(e=>Math.hypot(e.car.x-center[0],e.car.z-center[2])));
   fov=clamp(2*Math.atan((11+spread*.6)/Math.max(1,distance)),14*Math.PI/180,54*Math.PI/180);
  }
  return tunnelFrame({eye,target:center,fov,mode,ids:selected.map(e=>e.id),cameraId:anchor.id,clearCorridor:false,obstructionAvoided:false,avoidancePreset:null,fixedCameraOffset},track,entries,aspect,obstacles);
 }
 const visibilityPoints=[center,...selected.flatMap(e=>racerVisibilityPoints(e.car))];
 const blocked=candidate=>raysObstructed(candidate,visibilityPoints,obstacles);
 // Reserve clear sightlines ahead of a moving boom. Waiting until a gantry
 // intersects today's ray produced alternating low/high safety cuts.
 const futureFocus=road.at(focus.roadS+Math.max(0,focus.speed)*.8),travel=[futureFocus.x-p.x,futureFocus.height-p.height,futureFocus.z-p.z];
 const futurePoints=selected.map(e=>{const r=track.road(e.car.roadId),a=r.at(e.car.roadS),b=r.at(e.car.roadS+Math.max(0,e.car.speed)*.8);return [e.car.x+b.x-a.x,e.car.y+.8+b.height-a.height,e.car.z+b.z-a.z];});
 const blockedAhead=candidate=>[.0625,.15,.3125,.625,1].some(f=>futurePoints.some((target,i)=>{const c=selected[i].car,current=[c.x,c.y+.8,c.z];return cameraObstructed(add(candidate,mul(travel,f)),current.map((v,k)=>lerp(v,target[k],f)),obstacles);}));
 if(mode==='trackside'&&!shot.clearCorridor&&blocked(eye)){
  // A fixed roadside view can use the other shoulder of the same camera station
  // instead of climbing into a drone shot to escape a lamp along the inside bend.
  const limit=anchorPoint.width/2-1.6,offsets=[-fixedCameraOffset,-Math.sign(fixedCameraOffset||1)*limit*.5,0,fixedCameraOffset*.5];
  const clear=offsets.map(offset=>({offset,eye:groundPoint(anchorPoint,offset,anchor.height)})).find(candidate=>!blocked(candidate.eye));
  if(clear){eye=clear.eye;fixedCameraOffset=clear.offset;}
 }
 if(shot.clearCorridor||blocked(eye)||dynamic&&blockedAhead(eye)){
  // Hold the fallback for the shot once selected; pan with the racers instead of cutting
  // back and forth when a building edge crosses the optical axis.
  corridor=true;obstructionAvoided=true;const candidates=[];
  const candidate=(behind,height)=>{const a=road.at(focus.roadS-behind),e=groundPoint(a,0,0);e[1]=Math.max(a.height,center[1])+lerp(height,Math.min(height,2),tunnelBlend);return {eye:e,behind,height};};
  if(avoidancePreset&&Number.isFinite(avoidancePreset.behind)&&Number.isFinite(avoidancePreset.height))candidates.push(candidate(avoidancePreset.behind,avoidancePreset.height));
  for(const behind of [24,15,-12,0])for(const height of mode==='pair'?[4.8,8,12,20,32]:[12,20,32])if(height>=(avoidancePreset?.height??0))candidates.push(candidate(behind,height));
  const chosen=candidates.find(c=>!blocked(c.eye)&&!blockedAhead(c.eye))??candidates.find(c=>!blocked(c.eye));
  eye=chosen?.eye??[focus.x,Math.max(focus.y,center[1])+36,focus.z];avoidancePreset=chosen?{behind:chosen.behind,height:chosen.height}:null;
 }
 const nearest=track.nearestRoad(eye[0],eye[2]);
 eye[1]=Math.max(eye[1],nearest.height+(tunnel?1.5:2.2));
 if(tunnel)eye[1]=Math.min(eye[1],p.height+5.4);
 let fov=lerp(54,68,tunnelBlend)*Math.PI/180;
 if(mode==='finish'&&!corridor){
  const distance=Math.hypot(...sub(eye,center)),spread=Math.max(...selected.map(e=>Math.hypot(e.car.x-center[0],e.car.z-center[2])));
  // Trackside zoom keeps the protagonists identifiable during the run-in, then opens
  // continuously for the actual line. The optical position remains fixed.
  fov=clamp(2*Math.atan((11+spread*.6)/Math.max(1,distance)),14*Math.PI/180,54*Math.PI/180);
 }
 // Fit car extents, not just their centers. A wide pair never loses the outside car.
 let vp;
 for(let iteration=0;iteration<14;iteration++){
  vp=matrix(perspective(fov,aspect,.10,1500),lookAt(eye,center));
  let overflow=0;
  for(const e of selected)for(const x of [-1.3,1.3])for(const z of [-2.6,2.6])for(const y of [.04,1.5]){
   const c=e.car,X=c.x+x*Math.cos(c.yaw)+z*Math.sin(c.yaw),Y=c.y+y,Z=c.z-x*Math.sin(c.yaw)+z*Math.cos(c.yaw),w=vp[3]*X+vp[7]*Y+vp[11]*Z+vp[15];
   overflow=Math.max(overflow,w<=.1?5:Math.abs((vp[0]*X+vp[4]*Y+vp[8]*Z+vp[12])/w)/.82,w<=.1?5:Math.abs((vp[1]*X+vp[5]*Y+vp[9]*Z+vp[13])/w)/.78);
  }
  for(const [X,Y,Z] of framedPoints){const w=vp[3]*X+vp[7]*Y+vp[11]*Z+vp[15];overflow=Math.max(overflow,w<=.1?5:Math.abs((vp[0]*X+vp[4]*Y+vp[8]*Z+vp[12])/w)/.80,w<=.1?5:Math.abs((vp[1]*X+vp[5]*Y+vp[9]*Z+vp[13])/w)/.74);}
  if(overflow<=1)break;
  if(fov<78*Math.PI/180)fov=Math.min(78*Math.PI/180,fov*1.08);
  else{const away=norm(sub(eye,center));eye=add(eye,mul(away,Math.max(2,Math.hypot(...sub(eye,center))*.13)));if(tunnel)eye[1]=Math.min(eye[1],p.height+5.4);}
 }
 vp=matrix(perspective(fov,aspect,.10,1500),lookAt(eye,center));
 return {eye,target:center,fov,vp,mode,ids:selected.map(e=>e.id),cameraId:anchor.id,clearCorridor:corridor,obstructionAvoided,avoidancePreset,fixedCameraOffset,obstructed:blocked(eye)};
}
export class Camera {
 constructor(){this.reset();}
 reset(){this.eye=null;this.target=null;this.yaw=null;this.fov=null;this.orbit=0;this.lastPos=null;this.lastMode=null;this.modeTime=0;this.speedFx=0;this.boostFx=0;this.accelFx=0;this.cut=true;}
 update(car,track,dt,mode,aspect=16/9){
  const road=track.road(car.roadId),p=road.at(car.roadS),lift=car.y-p.height,speed=car.speed,velYaw=speed>4?Math.atan2(car.vx,car.vz):car.yaw;
  const desired=car.yaw+wrap(velYaw-car.yaw)*.79;
  if(this.yaw===null)this.yaw=desired;
  this.yaw=wrap(this.yaw+wrap(desired-this.yaw)*(1-Math.exp(-6*dt)));
  const yaw=this.yaw,forward=[Math.sin(yaw),0,Math.cos(yaw)],right=[Math.cos(yaw),0,-Math.sin(yaw)],pos=[car.x,car.y,car.z];
  const fast=clamp((speed-9)/54,0,1);this.boostFx=smooth(this.boostFx,clamp(Math.max(car.boostPower,car.padRemaining>0?.54:0,car.airRemaining>0||car.landingRemaining>0?.67:0),0,1.2),car.boosting?8.5:3.5,dt);this.accelFx=smooth(this.accelFx,clamp(car.ax/11,0,1),5,dt);const boost=this.boostFx;
  this.speedFx=smooth(this.speedFx,motionState(speed,boost,car.ax,mode).strength,7,dt);this.cut=this.lastMode!==mode;
  if(this.cut){this.eye=null;this.target=null;this.lastPos=null;this.lastMode=mode;this.modeTime=0;}else this.modeTime+=dt;
  if(this.lastPos&&this.eye){const delta=sub(pos,this.lastPos);this.eye=add(this.eye,delta);this.target=add(this.target,delta);}this.lastPos=pos;
  const dist=6.65+fast*.64+boost*.94+this.accelFx*.30,ground=(x,z)=>cameraSurface(x,z).height;
  // The chase eye can still be on the shortcut after the car enters the main
  // road. At connected junctions, confine to the union of both road ribbons.
  // Local links prevent unrelated crossing decks or the other hairpin arm
  // from becoming camera surfaces.
  function cameraSurface(x,z){
   const q=road.nearest(x,z,car.index,false,12);
   if(mode!=='chase')return q;
   const link=road.links[q.index]??road.links[car.index];
   if(!link)return q;
   const p=link.road.nearest(x,z,link.index,false,12);
   if(p.beyond)return q;
   return p.width/2-p.distance>q.width/2-q.distance?p:q;
  }
  let eye,target,eyeHeight=2.12;
  if(mode==='hood'){eye=add(pos,mul(forward,1.48));eyeHeight=1.18;target=add(pos,mul(forward,25));target[1]=track.ahead(car,23).height+lift+1.2;}
  else if(mode==='side'){eye=add(pos,add(mul(right,6.4),mul(forward,-4.8)));eyeHeight=2.15;target=add(pos,mul(forward,.7));target[1]=car.y+.78;}
  else if(mode==='orbit'){this.orbit+=dt*.24;eye=add(pos,[Math.sin(this.orbit)*6.0,0,Math.cos(this.orbit)*6.0]);eyeHeight=2.55;target=add(pos,[0,.80,0]);}
  else if(mode==='crane'){const t=cinematicEase(this.modeTime/4.5);eye=add(pos,add(mul(forward,-lerp(10.5,14.5,t)),mul(right,lerp(3.0,1.8,t))));eyeHeight=lerp(1.4,7.8,t);eyeHeight=lerp(eyeHeight,Math.min(eyeHeight,4.4),cameraTunnelBlend(track,car.s));target=add(pos,[0,.8,0]);}
  else{
   const side=clamp(car.slip*2.7,-1.45,1.45);
   eye=add(pos,add(mul(forward,-dist),mul(right,side)));
   eyeHeight=2.13-fast*.24+boost*.12;
   // Road ahead is visible through crests and dips; do not rotate directly with tire slip.
   const look=track.ahead(car,10+fast*9),ahead=[look.x,look.height+1.13,look.z],heading=add(pos,add(mul(forward,11+fast*6),[0,1.0,0]));
   target=heading.map((v,i)=>lerp(v,ahead[i],.30));target[1]=lerp(car.y+.92,look.height+lift+1.05,.45);
  }
  function confine(v,height,fixHeight){const q=cameraSurface(v[0],v[2]),limit=q.width/2-1;if(Math.abs(q.offset)>limit){v[0]-=q.rx*Math.sign(q.offset)*(Math.abs(q.offset)-limit);v[2]-=q.rz*Math.sign(q.offset)*(Math.abs(q.offset)-limit);}const floor=ground(v[0],v[2]);v[1]=fixHeight?floor+height+lift:clamp(v[1],floor+.9,floor+(mode==='crane'?9.0:4.6)+lift);return v;}
  confine(eye,eyeHeight,true);
  if(mode!=='hood'&&Math.hypot(eye[0]-pos[0],eye[2]-pos[2])<5.6){const q=track.ahead(car,-6.4);eye=[q.x,q.height+eyeHeight+lift,q.z];confine(eye,eyeHeight,true);}
  if(!this.eye){this.eye=eye;this.target=target;}else{
   this.eye=this.eye.map((v,i)=>smooth(v,eye[i],i===1?12:mode==='hood'?16:9.0,dt));
   this.target=this.target.map((v,i)=>smooth(v,target[i],10.0,dt));
  }
  confine(this.eye,eyeHeight,false);
  if(mode!=='hood'&&Math.hypot(this.eye[0]-pos[0],this.eye[2]-pos[2])<5.25){const q=track.ahead(car,-6.35);this.eye=[q.x,q.height+eyeHeight+lift,q.z];}
  const shake=car.wallImpact*.09+boost*.014+fast*.005;
  const e=add(this.eye,[Math.sin(car.time*41)*shake,Math.cos(car.time*35)*shake,0]);
  const degrees=mode==='chase'?50+fast*17+boost*7+this.accelFx*1.5:mode==='hood'?55+fast*16+boost*7:mode==='side'?57+fast*7+boost*3:mode==='crane'?56:60;
  if(this.fov===null)this.fov=degrees*Math.PI/180;else this.fov=smooth(this.fov,degrees*Math.PI/180,5,dt);
  let aim=this.target.slice();
  if(mode!=='hood'){
   const center=[car.x,car.y+.72,car.z],delta=sub(center,e),cy=Math.atan2(delta[0],delta[2]),ty=Math.atan2(aim[0]-e[0],aim[2]-e[2]);
   const yaw=cy+clamp(wrap(ty-cy),mode==='chase'?-.13:-.085,mode==='chase'?.13:.085);
   const horizontal=Math.max(.2,delta[0]*Math.sin(yaw)+delta[2]*Math.cos(yaw));
   const pitch=Math.atan2(delta[1],horizontal)+Math.atan(Math.tan(this.fov/2)*(mode==='chase'?.27:.035));
   aim=[e[0]+Math.sin(yaw)*16,e[1]+Math.tan(pitch)*16,e[2]+Math.cos(yaw)*16];
  }
  return {eye:e,target:aim,fov:this.fov,vp:matrix(perspective(this.fov,aspect,.10,1150),lookAt(e,aim))};
 }
}
// Quintic easing has zero velocity and acceleration at both ends of each move.
const cinematicEase=value=>{const t=clamp(value,0,1);return t*t*t*(t*(t*6-15)+10);};
const distanceBetween=(a,b)=>Math.hypot(...sub(a,b));
const projectView=(view,aspect)=>({...view,vp:matrix(perspective(view.fov,aspect,view.nearClip??.10,1500),lookAt(view.eye,view.target))});
const interpolateView=(a,b,t)=>t<=0?{eye:[...a.eye],target:[...a.target],fov:a.fov}:t>=1?{eye:[...b.eye],target:[...b.target],fov:b.fov}:{eye:a.eye.map((v,i)=>lerp(v,b.eye[i],t)),target:a.target.map((v,i)=>lerp(v,b.target[i],t)),fov:lerp(a.fov,b.fov,t)};
const emptyCameraObstacles=Object.freeze([]);
const openingLocations={
 'neon-rush':[
  {cameraId:'sky-choice',title:'Sky Link',caption:'แย่งไลน์ขึ้นทางลัด'},
  {cameraId:'bridge-jump',title:'Aurora Bridge',caption:'กระโดดข้ามสะพาน'},
  {cameraId:'hairpin-merge',title:'Neon Hairpin',caption:'เบรกดวลโค้งลงเมือง'},
  {cameraId:'cargo-result',title:'Cargo Alley',caption:'วัดใจก่อนทางออก'}
 ],
 'saltline-speedway':[
  {cameraId:'water-pass',title:'Waterfront Straight',caption:'ทางตรงริมผืนน้ำ'},
  {cameraId:'sweeper-wide',title:'Salt Sweeper',caption:'โค้งกว้างรักษาความเร็ว'},
  {cameraId:'service-choice',title:'Pump House Chicane',caption:'สองไลน์ผ่านสถานีสูบน้ำ'},
  {cameraId:'merge-speed',title:'Merge Run',caption:'รวมไลน์ชิงทางตรง'}
 ],
 'terrace-switchback':[
  {cameraId:'brake-one',title:'Switchback One',caption:'จุดเบรกก่อนโค้งพับ'},
  {cameraId:'two-lines',title:'Switchback Two',caption:'เลือกไลน์เข้าโค้งถัดไป'},
  {cameraId:'third-exit',title:'Switchback Three',caption:'สวนกลับที่ทางออกโค้ง'},
  {cameraId:'lookout-wide',title:'Ridge Run',caption:'สปรินต์บนสันเขา'}
 ]
};
// A track introduction is an edited set of local establishing shots. Each
// describes one real road feature at a readable scale; it never pulls back
// to show the whole layout or flies between remote points of the world.
export function openingCourseCamera(track,index,time,aspect=16/9,obstacles=emptyCameraObstacles){
 const location=(openingLocations[track.trackId]??openingLocations['neon-rush'])[index],anchor=cameraStations(track).find(camera=>camera.id===location.cameraId)??cameraStations(track)[index+1];
 const range=scenicCameraPlan(track,anchor),mount=sceneMount(track,anchor,range,aspect,obstacles),right=norm(cross(norm(sub(mount.target,mount.eye)),[0,1,0]));
 const drift=mul(right,(cinematicEase(time)-.5)*1.4);
 return {...mount,eye:add(mount.eye,drift),target:add(mount.target,drift),nearClip:1,worldFixed:false,mounted:false,introTitle:location.title,introCaption:location.caption,introCameraId:anchor.id,introRoadRange:{...range}};
}
// Four local course vignettes, a front-to-rear grid reveal, then a clean cut
// to the settled start view. The entire 3–2–1 countdown is still and GO
// continues that same world-space pose.
export function introCamera(track,car,time,aspect,follow,entries=[],obstacles=emptyCameraObstacles){
 const road=track.road(car.roadId),p=road.at(car.roadS),forward=[Math.sin(p.yaw),0,Math.cos(p.yaw)],right=[p.rx,0,p.rz];
 const grid=entries.length?entries:[{id:0,car}],ids=follow.ids?.length?[...follow.ids]:[grid.find(e=>e.car===car)?.id??grid[0].id];
 const sorted=[...grid].sort((a,b)=>(a.grid??a.id)-(b.grid??b.id));
 // Centre each row between its actual lanes rather than assuming a grid seed.
 const rowCenter=entry=>{const row=sorted.filter(e=>Math.floor((e.grid??0)/2)===Math.floor((entry.grid??0)/2));return row.reduce((v,e)=>add(v,[e.car.x,e.car.y+.85,e.car.z]),[0,0,0]).map(v=>v/row.length);};
 const closestRow=(target,candidates=sorted)=>{const entry=[...candidates].sort((a,b)=>distanceBetween(rowCenter(a),target)-distanceBetween(rowCenter(b),target)||a.id-b.id)[0];return entry?sorted.filter(e=>Math.floor((e.grid??0)/2)===Math.floor((entry.grid??0)/2)).map(e=>e.id):[];};
 const front=rowCenter(sorted[0]),rear=rowCenter(sorted.at(-1));
 const gridPose=t=>{const target=front.map((v,i)=>lerp(v,rear[i],t)),eye=add(target,add(mul(forward,17),mul(right,Math.min(7,p.width/2-1.2))));eye[1]+=4.8;
  const envelope=[-5.6,5.6].flatMap(x=>[-8,8].flatMap(z=>[-.8,1].map(y=>add(target,add(add(mul(right,x),mul(forward,z)),[0,y,0])))));
  return {eye,target,fov:sceneLens(eye,target,envelope,aspect,50)};};
 let view,introStage,featuredIds=[];
 const vignette=OPENING_MAP_SHOTS.findIndex(shot=>time<shot.end);
 if(vignette>=0){
  const shot=OPENING_MAP_SHOTS[vignette];view=openingCourseCamera(track,vignette,(time-shot.start)/(shot.end-shot.start),aspect,obstacles);introStage=shot.stage;
 }else if(time<OPENING_COUNTDOWN_START){
  const t=cinematicEase((time-OPENING_GRID_START)/(OPENING_COUNTDOWN_START-OPENING_GRID_START));view=gridPose(t);introStage='grid';
  featuredIds=closestRow(view.target);
 }else{
  view=launchCamera(track,aspect);introStage='focus';featuredIds=ids.slice();
 }
 let result=projectView({...view,mode:'intro',ids,openingSeconds:INTRO_END,introStage,featuredIds,introCut:[...OPENING_MAP_SHOTS.map(shot=>shot.end),OPENING_COUNTDOWN_START].some(cut=>time>=cut&&time<cut+1/60)},aspect);
 const visibleIds=grid.filter(e=>pointsInFrame(result,sceneBodyPoints(e.car),.95)).map(e=>e.id);
 featuredIds=featuredIds.filter(id=>visibleIds.includes(id));
 // Labels follow cars already inside the fixed composition; changing their
 // identities has no effect on the camera's target or lens.
 if(introStage==='focus'&&!featuredIds.length)featuredIds=closestRow(view.target,grid.filter(e=>visibleIds.includes(e.id))).filter(id=>visibleIds.includes(id));
 return {...result,visibleIds,featuredIds};
}
// Fit the actual body extents. A two-car opening uses their shared aim point;
// the selected driver never gets a badge while their partner sits off screen.
export function frameCamera(view,entries,aspect=16/9,{recenter=true,margin=.87}={}){
 const selected=(view.visibleIds??view.ids??[]).map(id=>entries.find(e=>e.id===id)).filter(Boolean);
 if(!selected.length||view.mode==='hood')return view;
 let eye=[...view.eye],target=[...view.target],fov=view.fov;
 if(recenter&&selected.length>1&&['chase','side','orbit','crane'].includes(view.mode))target=selected.reduce((v,e)=>add(v,[e.car.x,e.car.y+.9,e.car.z]),[0,0,0]).map(v=>v/selected.length);
 const points=selected.flatMap(e=>[-1.25,1.25].flatMap(x=>[-2.5,2.5].flatMap(z=>[.02,1.52].map(y=>[e.car.x+x*Math.cos(e.car.yaw)+z*Math.sin(e.car.yaw),e.car.y+y,e.car.z-x*Math.sin(e.car.yaw)+z*Math.cos(e.car.yaw)]))));
 const forward=norm(sub(target,eye)),right=norm(cross([0,1,0],forward)),up=cross(forward,right),maximum=Math.tan(78*Math.PI/360);
 let back=0;
 for(const point of points){const offset=sub(point,eye),depth=dot(offset,forward);back=Math.max(back,Math.abs(dot(offset,right))/(maximum*aspect*margin)-depth,Math.abs(dot(offset,up))/(maximum*margin)-depth,.2-depth);}
 if(back>0)eye=sub(eye,mul(forward,back+.05));
 let tangent=Math.tan(fov/2);
 for(const point of points){const offset=sub(point,eye),depth=Math.max(.1,dot(offset,forward));tangent=Math.max(tangent,Math.abs(dot(offset,right))/(depth*aspect*margin),Math.abs(dot(offset,up))/(depth*margin));}
 fov=Math.min(78*Math.PI/180,2*Math.atan(tangent));
 return projectView({...view,eye,target,fov},aspect);
}
function dampCamera(value,velocity,target,frequency,dt,maxRate=Infinity){
 const offset=value-target,e=Math.exp(-frequency*dt),change=(velocity+frequency*offset)*dt;
 let next=target+(offset+change)*e,nextVelocity=(velocity-frequency*change)*e;
 const step=clamp(next-value,-maxRate*dt,maxRate*dt);
 if(step!==next-value){next=value+step;nextVelocity=step/Math.max(dt,1e-6);}
 return [next,nextVelocity];
}
// A render-only boom follows translation immediately while easing framing changes.
// Spherical interpolation stays outside the car when switching low, side and high shots.
export class CameraRig {
 constructor(){this.reset();}
 reset(){this.view=null;this.key=null;this.corridorKey=null;this.corridorPreset=null;this.tunnelPrimaryKey=null;this.tunnelPresetKey=null;this.tunnelPreset=null;this.positions=new Map();this.anchor=null;this.anchorVelocity=[0,0,0];this.aim=[0,0,0];this.aimVelocity=[0,0,0];this.azimuth=0;this.elevation=0;this.radius=1;this.fov=1;this.velocity={azimuth:0,elevation:0,radius:0,fov:0};this.cut=true;}
 update(desired,track,entries,dt,aspect=16/9,{key=desired.mode??'chase',analytic=false,obstacles=[]}={}){
  if(desired.cinematicTracking){
   // The authored rail is a continuous spatial curve (the road tangent is
   // averaged over 120 metres). Applying a second car-yaw chase rig here
   // reintroduced boost zoom and repeated occlusion cuts. Keep its held lens
   // and exact translation; edit only when the programme changes shots.
   this.cut=!this.view?.cinematicTracking||this.key!==key;this.key=key;this.positions=new Map();this.anchor=null;this.corridorKey=null;this.corridorPreset=null;
   this.view=sceneVisibility(projectView({...desired,cameraCut:this.cut,cutReason:this.cut?'story-cut':undefined,transitioning:false},aspect),entries,obstacles);return this.view;
  }
  if(desired.mounted){
   key+=desired.mountPreset?`:${desired.mountPreset}`:'';
   this.cut=!this.view?.mounted||this.key!==key;
   if(desired.worldFixed||this.cut||analytic){this.fov=desired.fov;this.velocity.fov=0;}
   else [this.fov,this.velocity.fov]=dampCamera(this.fov,this.velocity.fov,desired.fov,5,clamp(dt,0,.25),.32);
   let target=desired.target.slice();
   if(!desired.worldFixed&&desired.panMounted&&!this.cut&&!analytic){const elapsed=clamp(dt,0,.25);target=target.map((v,i)=>smooth(this.view.target[i],v,9,elapsed));}
   if(!desired.worldFixed&&desired.panMounted&&desired.panIds?.length){const points=entries.filter(e=>desired.panIds.includes(e.id)).flatMap(e=>sceneBodyPoints(e.car)),needed=sceneLens(desired.eye,target,points,aspect,8);if(Number.isFinite(needed))this.fov=Math.max(this.fov,Math.min(78*Math.PI/180,needed));}
   // The optical position remains on its physical mount. A pan follows the
   // passing group smoothly; changing a lower-third badge cannot move it.
   this.key=key;this.positions=new Map();this.anchor=null;this.corridorKey=null;this.corridorPreset=null;this.tunnelPrimaryKey=null;this.tunnelPresetKey=null;this.tunnelPreset=null;
   this.view=projectView({...desired,eye:desired.eye.slice(),target,fov:this.fov,cameraCut:this.cut,cutReason:this.cut?'scene-change':undefined,transitioning:Math.abs(this.fov-desired.fov)>.004},aspect);
   if(desired.panMounted||Math.abs(this.fov-desired.fov)>1e-8)this.view=sceneVisibility(this.view,entries,obstacles);return this.view;
  }
  const requestedIds=desired.ids?.length?desired.ids:[entries[0]?.id],requested=requestedIds.map(id=>entries.find(e=>e.id===id)).filter(Boolean);
  if(!requested.length)return desired;
  const tunnel=nearCameraTunnel(track,requested);
  if(tunnel&&!analytic){
   this.corridorKey=null;this.corridorPreset=null;
   desired=tunnelFrame(desired,track,entries,aspect,obstacles,this.tunnelPrimaryKey===key,this.tunnelPresetKey===key?this.tunnelPreset:null);
   if(desired.offscreenIds?.length)this.tunnelPrimaryKey=key;
   if(desired.tunnelPreset){this.tunnelPresetKey=key;this.tunnelPreset=desired.tunnelPreset;}
  }else{
   if(!tunnel){this.tunnelPrimaryKey=null;this.tunnelPresetKey=null;this.tunnelPreset=null;}
   if(this.corridorKey===key&&!analytic){desired=broadcastCamera(track,entries,{...desired,mode:'pair',clearCorridor:true,avoidancePreset:this.corridorPreset},aspect,obstacles);this.corridorPreset=desired.avoidancePreset;}
  }
  // An establishing shot intentionally has no visible racer. Its analytic
  // world-space pose still uses the requested launch subjects internally so
  // the boom can hand over continuously when the ten-second programme ends.
  const ids=analytic||!desired.visibleIds?.length?requestedIds:desired.visibleIds,selected=ids.map(id=>entries.find(e=>e.id===id)).filter(Boolean);
  const center=selected.reduce((v,e)=>add(v,[e.car.x,e.car.y+.72,e.car.z]),[0,0,0]).map(v=>v/selected.length);
  const positions=new Map(selected.map(e=>[e.id,[e.car.x,e.car.y,e.car.z]]));
  const common=selected.filter(e=>this.positions.has(e.id)),motion=common.length?common.reduce((v,e)=>add(v,sub(positions.get(e.id),this.positions.get(e.id))),[0,0,0]).map(v=>v/common.length):[0,0,0];
  const offset=sub(desired.eye,center),radius=Math.max(.25,Math.hypot(...offset)),azimuth=Math.atan2(offset[0],offset[2]),elevation=Math.asin(clamp(offset[1]/radius,-1,1));
  const aim=sub(desired.target,center),teleport=this.anchor&&Math.hypot(...sub(center,add(this.anchor,motion)))>110&&!common.length;
  this.cut=!!(!this.view||this.view.mounted||this.view.cinematicTracking||teleport||analytic&&this.view?.introStage!==desired.introStage);
  if(this.cut||analytic){
   this.anchor=center;this.anchorVelocity=[0,0,0];this.azimuth=azimuth;this.elevation=elevation;this.radius=radius;this.fov=desired.fov;this.aim=aim;this.aimVelocity=[0,0,0];this.velocity={azimuth:0,elevation:0,radius:0,fov:0};
  }else{
   // Translation uses the same rendered car positions as HUD/audio. Frame-rate changes
   // therefore never turn a 200km/h tracking shot into a lagging stationary camera.
   this.anchor=add(this.anchor,motion);const elapsed=clamp(dt,0,.25);
   for(let i=0;i<3;i++){
    [this.anchor[i],this.anchorVelocity[i]]=dampCamera(this.anchor[i],this.anchorVelocity[i],center[i],8,elapsed,i===1?8:32);
    [this.aim[i],this.aimVelocity[i]]=dampCamera(this.aim[i],this.aimVelocity[i],aim[i],8,elapsed,30);
   }
   [this.azimuth,this.velocity.azimuth]=dampCamera(this.azimuth,this.velocity.azimuth,this.azimuth+wrap(azimuth-this.azimuth),8,elapsed,1.8);
   [this.elevation,this.velocity.elevation]=dampCamera(this.elevation,this.velocity.elevation,elevation,4,elapsed,.4);
   [this.radius,this.velocity.radius]=dampCamera(this.radius,this.velocity.radius,radius,4,elapsed,12);
   [this.fov,this.velocity.fov]=dampCamera(this.fov,this.velocity.fov,desired.fov,5,elapsed,.4);
  }
  const flat=this.radius*Math.cos(this.elevation),eye=add(this.anchor,[Math.sin(this.azimuth)*flat,Math.sin(this.elevation)*this.radius,Math.cos(this.azimuth)*flat]),target=add(this.anchor,this.aim);
  // Stay on the focus car's connected deck; an unrelated flyover must not lift the boom.
  const car=selected[0].car,road=track.road(car.roadId),surface=road.nearest(eye[0],eye[2],car.index,false,Math.ceil((this.radius+24)/road.step));
  eye[1]=Math.max(eye[1],surface.height+.95);
  this.key=key;this.positions=positions;
  const remaining=Math.hypot(...sub(eye,desired.eye));
  let view=projectView({...desired,eye,target,fov:this.fov,transitioning:remaining>.12||Math.abs(this.fov-desired.fov)>.004,cameraCut:this.cut},aspect);
  if(!analytic&&desired.mode!=='hood'){
   const fitted=frameCamera(view,entries,aspect,{recenter:false,margin:.97});
   const blocked=racersObstructed(view.eye,selected,obstacles)||!!tunnel&&!tunnelEyeClear(track,view.eye,selected);
   const cannotBlend=distanceBetween(fitted.eye,view.eye)>.08||fitted.fov-view.fov>8*Math.PI/180;
   if(blocked||cannotBlend){
    // A new story behind the old camera, or a building across the interpolated
    // boom, calls for an intentional clean cut. Never fly through a wall or
    // keep announcing racers that have disappeared outside the frame.
    let safe=frameCamera(desired,entries,aspect);
    if(tunnel){
     // Hold the corridor after an eased side/orbit boom reaches a wall, even
     // when today's uneased endpoint is clear. Reusing that endpoint caused
     // a new safety cut every few frames as the car followed the tunnel bend.
     safe=tunnelFrame(safe,track,entries,aspect,obstacles,this.tunnelPrimaryKey===key,this.tunnelPresetKey===key?this.tunnelPreset:null,true);
     if(safe.offscreenIds?.length)this.tunnelPrimaryKey=key;
     if(safe.tunnelPreset){this.tunnelPresetKey=key;this.tunnelPreset=safe.tunnelPreset;}
    }else if(racersObstructed(safe.eye,selected,obstacles)||blocked&&!['trackside','finish'].includes(desired.mode)){
     const reserve={behind:this.corridorPreset?.behind??24,height:Math.max(20,this.corridorPreset?.height??0)};
     safe=broadcastCamera(track,entries,{...desired,mode:'pair',clearCorridor:true,avoidancePreset:reserve},aspect,obstacles);this.corridorKey=key;this.corridorPreset=safe.avoidancePreset;
    }
    const result=this.update(safe,track,entries,0,aspect,{key,analytic:true,obstacles});
    result.cameraCut=true;result.cutReason=tunnel?'tunnel-corridor':blocked?'occlusion':'new-story-framing';this.cut=true;return result;
   }
   if(fitted.fov>view.fov){view=fitted;this.fov=fitted.fov;this.velocity.fov=0;}
  }
  this.view=view;return this.view;
 }
}
// Scene target plus two quarter-size bloom targets. Capture remains the existing final canvas.
function renderTarget(gl,w,h,depth=false){const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 const fbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);let db=null;if(depth){db=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,db);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,w,h,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,db,0);}
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){gl.deleteTexture(tex);gl.deleteFramebuffer(fbo);if(db)gl.deleteTexture(db);throw Error('Post-processing framebuffer incomplete');}gl.bindFramebuffer(gl.FRAMEBUFFER,null);return {tex,fbo,db,w,h};}
function freeTarget(gl,t){if(!t)return;gl.deleteTexture(t.tex);gl.deleteFramebuffer(t.fbo);if(t.db)gl.deleteTexture(t.db);}
function uniformMap(gl,p,names){return Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(p,k)]));}
const SURFACE_UNIFORMS=['uVP','uModel','uEye','uAlpha','uLocal','uFlameMode','uCarTint','uDamage','uScarCount','uScars[0]','uScarNormals[0]','uSun','uFog','uKey','uDay','uAmbient','uSize','uSkyTop','uSkyHorizon','uOverviewFade','uLights[0]','uTints[0]','uHeadlights[0]','uHeadDirs[0]','uHeadCount'];
export class Renderer {
 constructor(canvas,track){
  this.canvas=canvas;this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  if(!this.gl)throw Error('WebGL 2 is required');
  const gl=this.gl;this.p=program(gl,vertexSource,fragSource);this.worldP=program(gl,worldVertexSource,worldFragSource);this.sky=program(gl,skyVS,skyFS);this.pp=program(gl,particleVS,particleFS);
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  this.gpuInfo={vendor:gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL??gl.VENDOR),renderer:gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),version:gl.getParameter(gl.VERSION),shadingLanguage:gl.getParameter(gl.SHADING_LANGUAGE_VERSION)};
  this.extract=program(gl,skyVS,extractFS);this.blur=program(gl,skyVS,blurFS);this.composite=program(gl,skyVS,compositeFS);
  this.exU=uniformMap(gl,this.extract,['uTex','uPixel','uDepth','uDay']);this.blurU=uniformMap(gl,this.blur,['uTex','uStep']);
  this.compU=uniformMap(gl,this.composite,['uScene','uGlow','uDepth','uInvVP','uPrevVP','uMotion','uBoost','uShutter','uHistory','uBloom','uSamples','uDay']);
  this.bodyU=uniformMap(gl,this.p,SURFACE_UNIFORMS);this.worldU=uniformMap(gl,this.worldP,SURFACE_UNIFORMS);this.u=this.bodyU;
  this.targets=null;this.history=null;this.motionStats={active:false,history:false,strength:0,boost:0,shutter:0};
  this.skyU=uniformMap(gl,this.sky,['uSize','uSkyTop','uSkyHorizon','uDay']);this.su=this.skyU.uSize;
  this.pu={vp:gl.getUniformLocation(this.pp,'uVP'),size:gl.getUniformLocation(this.pp,'uSize')};this.empty=gl.createVertexArray();
  this.quality='medium';this.world=[];this.liveries=new Map();
  this.car=Object.fromEntries(Object.entries(buildCar()).map(([k,m])=>[k,upload(gl,m)]));this.track=track;this.camera=new Camera();this.cameraRig=new CameraRig();
  this.particles=[];this.contactEmitters=new Map();this.rng=seeded(9283);this.pvao=gl.createVertexArray();this.pbuf=gl.createBuffer();
  gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferData(gl.ARRAY_BUFFER,900*10*4,gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,40,12);gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,3,gl.FLOAT,false,40,28);gl.bindVertexArray(null);
  this.pdata=new Float32Array(900*10);this.skids=[];this.skidMesh=null;this.skidDirty=false;this.lastSkid=null;this.spawn=0;this.suspension=new WeakMap();
  this.timerExt=gl.getExtension('EXT_disjoint_timer_query_webgl2');this.gpuQueries=[];
  this.renderStats={frames:0,cpuMs:0,gpuMs:null,maxCpuMs:0,droppedFrames:0,quality:this.quality};
  this.setTrack(track);this.warmPrograms();
 }
 useSurfaceProgram(view,env,day,exposure,headlights,body=false){
  const gl=this.gl,u=body?this.bodyU:this.worldU;this.u=u;gl.useProgram(body?this.p:this.worldP);
  gl.uniformMatrix4fv(u.uVP,false,view.vp);gl.uniform3fv(u.uEye,view.eye);
  gl.uniform3fv(u.uSun,env.sun??[-.4,.9,.32]);gl.uniform3fv(u.uFog,env.fog??[.086,.115,.18]);gl.uniform3fv(u.uKey,env.light??[.82,.91,1]);gl.uniform1f(u.uDay,day);gl.uniform1f(u.uAmbient,(day?.51:.39)-exposure*.15);
  gl.uniform2f(u.uSize,this.canvas.width,this.canvas.height);gl.uniform3fv(u.uSkyTop,env.sky??[.012,.025,.07]);gl.uniform3fv(u.uSkyHorizon,day?env.fog??[.72,.84,.88]:[.15,.17,.25]);
  gl.uniform1f(u.uOverviewFade,view.introStage==='map'&&this.track.trackId==='neon-rush'?1:0);
  gl.uniform3fv(u['uHeadlights[0]'],headlights.positions);gl.uniform3fv(u['uHeadDirs[0]'],headlights.directions);gl.uniform1i(u.uHeadCount,day?0:headlights.count);
  gl.uniform1f(u.uLocal,0);gl.uniform1f(u.uDamage,0);gl.uniform1f(u.uFlameMode,0);gl.uniform3fv(u.uCarTint,[0,0,0]);if(body)gl.uniform1i(u.uScarCount,0);
 }
 warmPrograms(){
  // Shader compilation may finish only on the first actual draw. Exercise
  // both material paths and the particle pipeline on a tiny private target
  // before the intro/recording clock starts, then wait for those GPU commands.
  // The target has the production scene's exact RGBA8/depth24 formats.
  const gl=this.gl,started=performance.now(),target=renderTarget(gl,4,4,true),vp=I();vp[0]=vp[5]=vp[10]=.25;
  const view={vp,eye:[0,2,8]},env=this.track.environment??{},day=env.theme&&env.theme!=='neon'?1:0,lights={positions:new Float32Array(12),directions:new Float32Array(12),count:0};
  try{
   gl.bindFramebuffer(gl.FRAMEBUFFER,target.fbo);gl.viewport(0,0,4,4);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.clear(gl.DEPTH_BUFFER_BIT);
   this.useSurfaceProgram(view,env,day,0,lights,false);this.draw(this.car.body);
   this.useSurfaceProgram(view,env,day,0,lights,true);gl.uniform1f(this.u.uLocal,1);gl.uniform3fv(this.u.uCarTint,[.8,.2,.2]);
   const scars=new Float32Array(40),normals=new Float32Array(40);for(let i=0;i<10;i++){scars.set([i<5?-1:1,.5,(i%5-2)*.8,.6],i*4);normals.set([i<5?-1:1,0,0,.4],i*4);}
   gl.uniform1i(this.u.uScarCount,10);gl.uniform4fv(this.u['uScars[0]'],scars);gl.uniform4fv(this.u['uScarNormals[0]'],normals);this.draw(this.car.body);
   gl.uniform1i(this.u.uScarCount,0);gl.uniform1f(this.u.uLocal,0);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);this.draw(this.car.shadow,I(),.5);
   gl.useProgram(this.pp);gl.uniformMatrix4fv(this.pu.vp,false,I());gl.uniform2f(this.pu.size,4,4);gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);
   const samples=new Float32Array(40);for(let i=0;i<4;i++)samples.set([0,0,0,.12,.7,i+1,0,1,1,1],i*10);
   gl.bufferSubData(gl.ARRAY_BUFFER,0,samples);gl.drawArrays(gl.POINTS,0,4);gl.finish();
   this.renderStats.shaderWarmupMs=performance.now()-started;
  }finally{
   gl.depthMask(true);gl.disable(gl.BLEND);gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);freeTarget(gl,target);this.u=this.bodyU;
  }
 }
 rebuildWorld(){
  const gl=this.gl;for(const mesh of this.world){gl.deleteBuffer(mesh.buf);gl.deleteVertexArray(mesh.vao);}
  const city=buildCity(this.track,this.quality);this.cameraOccluders=city.cameraOccluders;
  this.world=splitWorld(city).map(chunk=>({...upload(gl,chunk),center:chunk.center,half:chunk.half,background:chunk.background,drawDistance:chunk.drawDistance}));
  // Solve fixed sightlines with the world load, not on the first racing frame
  // at each feature. The renderer then uses only its cached mount and lens.
  // A new canvas is 300×150 until the app supplies its output size. Prewarm
  // the actual production master, not that temporary browser default ratio.
  this.warmCameraViews(16/9);
  this.worldStats={chunks:this.world.length,totalTriangles:this.world.reduce((n,c)=>n+c.count/3,0),visibleChunks:0,visibleTriangles:0,quality:this.quality,roadsideFixtures:city.roadsideFixtures.length,city:city.architectureStats??null,cityStreets:city.cityStreets?.length??0,parkingBays:city.parkingApron?.bays.length??0};
 }
 setTrack(track){this.track=track;this.rebuildWorld();this.reset();}
 warmCameraViews(aspect){
  if(this.cameraSurveyTrack===this.track&&this.cameraSurveySource===this.cameraOccluders&&this.cameraSurveyAspect===aspect)return;
  for(const anchor of cameraStations(this.track))if(anchor.kind!=='finish')sceneMount(this.track,anchor,scenicCameraPlan(this.track,anchor),aspect,this.cameraOccluders);
  this.cameraSurveyTrack=this.track;this.cameraSurveySource=this.cameraOccluders;this.cameraSurveyAspect=aspect;
 }
 setQuality(quality){if(!QUALITY[quality]||quality===this.quality)return;this.quality=quality;this.rebuildWorld();this.history=null;this.renderStats.quality=quality;}
 dispose(){
  const gl=this.gl;for(const mesh of [...this.world,...Object.values(this.car),...this.liveries.values(),this.skidMesh].filter(Boolean)){gl.deleteBuffer(mesh.buf);gl.deleteVertexArray(mesh.vao);}
  for(const t of Object.values(this.targets??{}))freeTarget(gl,t);
  for(const p of [this.p,this.worldP,this.sky,this.pp,this.extract,this.blur,this.composite])gl.deleteProgram(p);
  gl.deleteBuffer(this.pbuf);gl.deleteVertexArray(this.pvao);gl.deleteVertexArray(this.empty);
  for(const q of this.gpuQueries)gl.deleteQuery(q);this.gpuQueries=[];
 }

 reset(){this.camera.reset();this.cameraRig.reset();this.history=null;this.particles=[];this.contactEmitters=new Map();this.skids=[];this.skidDirty=true;this.lastSkid=null;this.spawn=0;this.rng=seeded(9283);this.suspension=new WeakMap();this.shotKey=null;this.shotAnchor=null;this.shotClearCorridor=false;this.shotAvoidancePreset=null;this.shotFixedCameraOffset=null;}
 resize(w,h){if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;this.warmCameraViews(w/h);if(this.targets?.scene.w===w&&this.targets?.scene.h===h)return;this.history=null;const gl=this.gl;if(this.targets)for(const t of Object.values(this.targets))freeTarget(gl,t);const gw=Math.max(1,Math.floor(w/4)),gh=Math.max(1,Math.floor(h/4));this.targets={scene:renderTarget(gl,w,h,true),a:renderTarget(gl,gw,gh),b:renderTarget(gl,gw,gh)};}
 post(car,effects,active,view,dt,mode){const gl=this.gl,{scene,a,b}=this.targets,day=this.track.environment?.theme!=='neon'&&this.track.environment?.theme?1:0;gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.depthMask(false);gl.bindVertexArray(this.empty);gl.activeTexture(gl.TEXTURE0);
  if(QUALITY[this.quality].bloom){gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);gl.viewport(0,0,a.w,a.h);gl.useProgram(this.extract);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(this.exU.uTex,0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,scene.db);gl.uniform1i(this.exU.uDepth,1);gl.activeTexture(gl.TEXTURE0);gl.uniform1f(this.exU.uDay,day);gl.uniform2f(this.exU.uPixel,1.4/scene.w,1.4/scene.h);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.useProgram(this.blur);gl.uniform1i(this.blurU.uTex,0);gl.bindFramebuffer(gl.FRAMEBUFFER,b.fbo);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.uniform2f(this.blurU.uStep,1.35/a.w,0);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);gl.bindTexture(gl.TEXTURE_2D,b.tex);gl.uniform2f(this.blurU.uStep,0,1.35/a.h);gl.drawArrays(gl.TRIANGLES,0,3);}
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,scene.w,scene.h);gl.useProgram(this.composite);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(this.compU.uScene,0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.uniform1i(this.compU.uGlow,1);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,scene.db);gl.uniform1i(this.compU.uDepth,2);
  const inv=inverseMatrix(view.vp),last=this.history,delta=last?Math.hypot(...sub(view.eye,last.eye)):Infinity;
  const valid=!!(!view.mounted&&!view.cinematicTracking&&active&&effects&&this.quality!=='low'&&inv&&last&&last.mode===mode&&!this.camera.cut&&delta<12&&car.time>last.time&&dt>0);
  const strength=valid?this.camera.speedFx:0,boost=!view.mounted&&!view.cinematicTracking&&active&&effects?this.camera.boostFx:0,shutter=valid?clamp((1/38)/Math.max(dt,1/240),.34,3.2):0;
  gl.uniformMatrix4fv(this.compU.uInvVP,false,inv||I());gl.uniformMatrix4fv(this.compU.uPrevVP,false,valid?last.vp:view.vp);
  gl.uniform1f(this.compU.uBloom,QUALITY[this.quality].bloom?1:0);gl.uniform1f(this.compU.uDay,day);gl.uniform1i(this.compU.uSamples,this.quality==='high'?7:5);gl.uniform1f(this.compU.uHistory,valid?1:0);gl.uniform1f(this.compU.uShutter,shutter);gl.uniform1f(this.compU.uMotion,strength);gl.uniform1f(this.compU.uBoost,boost);gl.drawArrays(gl.TRIANGLES,0,3);
  this.history=active&&effects?{vp:view.vp,eye:view.eye.slice(),mode,time:car.time}:null;this.motionStats={active:valid&&strength>.005,history:valid,strength,boost,shutter,fov:view.fov*180/Math.PI};
  gl.activeTexture(gl.TEXTURE0);gl.depthMask(true);
 }
 effects(car,dt,enabled=true){const road=this.track.road(car.roadId),yaw=car.yaw,s=Math.sin(yaw),c=Math.cos(yaw),rear=(o)=>{const x=car.x-s*1.29+c*o,z=car.z-c*1.29-s*o,q=road.nearest(x,z,car.index);return [x,Math.max(car.y,q.height)+.25,z];};const rand=this.rng;this.spawn+=dt*(car.smoke*56+(car.boosting?24:0));while(this.spawn>=1){this.spawn--;if(!enabled||this.particles.length>=QUALITY[this.quality].particles)continue;const side=rand()>.5?1:-1,q=rear(side*.93),boost=car.boosting&&rand()<.45;this.particles.push({x:q[0],y:q[1],z:q[2],vx:car.vx*.11+(rand()-.5)*2-s*(boost?12:0),vy:.6+rand()*.6,vz:car.vz*.11+(rand()-.5)*2-c*(boost?12:0),age:0,life:boost?.28:.9+rand()*1.3,size:boost?.22:.32+rand()*.24,spark:false,boost,boostTint:boost?(car.nitroRemaining>0?(car.miniRemaining>0?1:.72):.32):0});}
  for(const p of this.particles){p.age+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vx*=Math.exp(-dt*.8);p.vz*=Math.exp(-dt*.8);if(p.spark||p.debris){p.vy-=dt*8;if(p.floor!==undefined&&p.y<p.floor+.018){p.y=p.floor+.018;p.vy=Math.abs(p.vy)*.22;p.vx*=.7;p.vz*=.7;}}}this.particles=this.particles.filter(p=>p.age<p.life);
  if(enabled&&!car.airborne&&car.smoke>.25&&car.speed>12){const pair=[rear(-.93),rear(.93)].map(q=>[q[0],q[1]-.223,q[2]]);if(!this.lastSkid||Math.hypot(pair[0][0]-this.lastSkid[0][0],pair[0][2]-this.lastSkid[0][2])>.55){if(this.lastSkid){this.skids.push([this.lastSkid,pair]);if(this.skids.length>QUALITY[this.quality].skids)this.skids.shift();this.skidDirty=true;}this.lastSkid=pair;}}else this.lastSkid=null;
 }
 draw(mesh,model=I(),alpha=1){const gl=this.gl;gl.uniformMatrix4fv(this.u.uModel,false,model);gl.uniform1f(this.u.uAlpha,alpha);gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);}
 drawRacer(car,tint,hideBody,focus,effects,hp=100,number=11,style='balanced'){
  const gl=this.gl,road=this.track.road(car.roadId),p=road.at(car.roadS),pose=carPose(car,p),groundPose=carPose(car,p,false),jump=this.track.jump;
  if(car.airborne)pose.pitch-=Math.atan2(car.vy,Math.max(5,car.speed))*.75;
  else if(jump&&road===this.track&&car.s>=jump.start&&car.s<=jump.end){
   const q=road.nearest(car.x,car.z,car.index);
   pose.pitch-=Math.atan2(trackRamp(this.track,car.s,q.offset)-trackRamp(this.track,car.s-.1,q.offset),.1);
  }
  let spring=this.suspension.get(car);if(!spring){spring={airborne:car.airborne,vy:car.vy,age:1,amplitude:0};this.suspension.set(car,spring);}
  if(spring.airborne&&!car.airborne){spring.age=0;spring.amplitude=landingAmplitude(spring.vy);}
  spring.age+=this.frameDt??1/60;spring.airborne=car.airborne;spring.vy=car.vy;
  spring.exhaust=exhaustVisual(car,spring.exhaust);
  const sprung=car.airborne?null:groundBodyPose(car,this.track);
  if(sprung){pose.pitch=sprung.pitch;pose.roll=sprung.roll;}
  const compression=car.contactLanding?(sprung?.compression??0):car.airborne?0:spring.amplitude*Math.exp(-spring.age*8)*Math.cos(spring.age*24);
  const model=transform(car.x,car.y+.035-compression,car.z,car.yaw,pose.pitch,pose.roll);
  gl.uniform1f(this.u.uLocal,0);gl.uniform3fv(this.u.uCarTint,[0,0,0]);gl.uniform1i(this.u.uScarCount,0);
  const lift=clamp(car.y-p.height,0,15),shadowScale=I();shadowScale[0]=shadowScale[10]=1+lift*.065;
  const shadowModel=matrix(transform(car.x,(car.airborne?p.height:car.y)+.026,car.z,car.yaw,groundPose.pitch,groundPose.roll),shadowScale);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  this.draw(this.car.shadow,shadowModel,.54/(1+lift*.24));
  gl.depthMask(true);gl.disable(gl.BLEND);
  if(hideBody)return;
  const lights=[],tints=[],i=car.index,tunnel=region(this.track,car.s).id==='tunnel',step=tunnel?5:11;
  for(const j of [Math.floor(i/step)*step,Math.ceil((i+1)/step)*step])for(const side of [-1,1]){const l=lampAt(this.track,j,side,road);lights.push(...l.position);tints.push(...l.color);}
  gl.uniform3fv(this.u['uLights[0]'],new Float32Array(lights));gl.uniform3fv(this.u['uTints[0]'],new Float32Array(tints));
  gl.uniform1f(this.u.uLocal,1);gl.uniform3fv(this.u.uCarTint,tint??[0,0,0]);
  gl.uniform1f(this.u.uAmbient,(this.track.environment?.theme==='neon'?.39:.51)-tunnelExposure(this.track,car.s)*.15);
  const scars=bodyDamageUniforms(car);gl.uniform1i(this.u.uScarCount,scars.count);
  if(scars.count){gl.uniform4fv(this.u['uScars[0]'],scars.points);gl.uniform4fv(this.u['uScarNormals[0]'],scars.normals);}
  gl.uniform1f(this.u.uDamage,clamp((100-hp)/100,0,1));this.draw(this.car.body,model);gl.uniform1f(this.u.uDamage,0);
  const key=number+':'+style;if(!this.liveries.has(key))this.liveries.set(key,upload(gl,buildLivery(number,style)));
  this.draw(this.liveries.get(key),model);
  gl.uniform1i(this.u.uScarCount,0);
  // Wheels stay on the road while the sprung body dives and rolls around them.
  const wheelBase=car.airborne?model:transform(car.x,car.y+.018,car.z,car.yaw,groundPose.pitch,groundPose.roll);
  for(const side of [-1,1])for(const z of [-1.30,1.27]){
   const wheel=matrix(wheelBase,transform(side*.97,.355-(car.airborne?.07:0),z,z>0?car.steer:0));
   this.draw(this.car.hubs,wheel);this.draw(this.car.wheels,matrix(wheel,transform(0,0,0,0,car.wheelSpin)));
  }
  if(car.brake>.035)this.draw(this.car.brakeLights,model);
  if(spring.exhaust.scale>0&&effects){
   const f=I();f[10]=spring.exhaust.scale;f[14]=-2.31*(1-f[10]);
   gl.uniform1f(this.u.uFlameMode,spring.exhaust.mode);this.draw(this.car.flame,matrix(model,f),1);gl.uniform1f(this.u.uFlameMode,0);
  }
 }

 raceEffects(entries,events,dt,enabled){
  if(!enabled)return;
  const rand=this.rng;
  emitContactSparks(this.particles,this.contactEmitters,events,dt,QUALITY[this.quality].particles,rand);
  for(const ev of events){
   if(ev.type==='wreck'){
    for(let i=0;i<64&&this.particles.length<QUALITY[this.quality].particles;i++){
     const a=rand()*TAU,s=3+rand()*13,spark=i<36;
     this.particles.push({x:ev.x+(rand()-.5)*1.6,y:ev.y+.5+rand(),z:ev.z+(rand()-.5)*3,vx:Math.sin(a)*s,vz:Math.cos(a)*s,vy:2+rand()*8,age:0,life:spark?.45+rand()*.65:1.0+rand()*1.0,size:spark?.13+rand()*.18:.65+rand()*.9,spark,boost:false,boostTint:0});
    }
   }
  }
  for(const e of entries){if(e.status!=='active'||e.hp>45||this.particles.length>=QUALITY[this.quality].particles)continue;const c=e.car,severity=clamp((45-e.hp)/45,0,1);if(rand()>dt*(5+severity*24))continue;this.particles.push({x:c.x+Math.sin(c.yaw)*.9,y:c.y+1.05,z:c.z+Math.cos(c.yaw)*.9,vx:c.vx*.11+(rand()-.5),vz:c.vz*.11+(rand()-.5),vy:1.1+rand(),age:0,life:.8+rand()*.7,size:.35+severity*.4,spark:false,boost:false,boostTint:0});}
  for(const e of entries){if(e.id===0||!['active','ghost'].includes(e.status)||this.particles.length>=QUALITY[this.quality].particles)continue;const c=e.car;if(rand()>dt*(c.smoke*30+(c.boosting?16:0)))continue;
   const boost=c.boosting&&rand()<.5;
   this.particles.push({x:c.x-Math.sin(c.yaw)*1.8,y:c.y+.35,z:c.z-Math.cos(c.yaw)*1.8,vx:c.vx*.08+(rand()-.5)*2,vz:c.vz*.08+(rand()-.5)*2,vy:.5,age:0,life:boost?.27:1.1,size:.3,spark:false,boost,boostTint:boost?.72:0});
  }
 }
 prepareCamera(car,dt,mode='chase',entries=null,introTime=null,shot=null){
  const w=this.canvas.width,h=this.canvas.height;
  const roster=entries??[{id:0,car,status:'active',tint:[0,0,0],number:11,style:'balanced'}];
  const broadcast=(shot?.cinematicTracking||['pair','junction','finish','trackside'].includes(shot?.mode??mode))&&introTime===null;
  const effectiveShot=shot??{mode,ids:[roster.find(e=>e.car===car)?.id??0]};
  const modeKey=cameraShotKey(effectiveShot,mode);
  if(this.shotKey!==modeKey){this.shotKey=modeKey;this.shotAnchor=broadcast&&!effectiveShot.cinematicTracking?selectBroadcastAnchor(this.track,roster,effectiveShot):null;this.shotClearCorridor=false;this.shotAvoidancePreset=null;this.shotFixedCameraOffset=null;this.history=null;}
  const baseMode=['chase','hood','side','orbit','crane'].includes(mode)?mode:'chase';
  const follow=frameCamera({...this.camera.update(car,this.track,dt,baseMode,w/h),mode:baseMode,ids:effectiveShot.ids??[roster.find(e=>e.car===car)?.id??0]},roster,w/h);
  const desiredView=introTime!==null?introCamera(this.track,car,introTime,w/h,{...follow,ids:effectiveShot.ids},roster,this.cameraOccluders):broadcast?
   broadcastCamera(this.track,roster,{...effectiveShot,cameraId:this.shotAnchor?.id??effectiveShot.cameraId,clearCorridor:this.shotClearCorridor,avoidancePreset:this.shotAvoidancePreset,fixedCameraOffset:this.shotFixedCameraOffset},w/h,this.cameraOccluders):{...follow,mode:baseMode,ids:effectiveShot.ids??[roster.find(e=>e.car===car)?.id??0]};
  if(desiredView.tunnelFraming){this.shotClearCorridor=false;this.shotAvoidancePreset=null;}
  if(Number.isFinite(desiredView.fixedCameraOffset))this.shotFixedCameraOffset=desiredView.fixedCameraOffset;
  if(desiredView.obstructionAvoided&&!desiredView.tunnelFraming){this.shotClearCorridor=true;this.shotAvoidancePreset=desiredView.avoidancePreset;}
  const view=this.cameraRig.update(desiredView,this.track,roster,dt,w/h,{key:modeKey,analytic:introTime!==null,obstacles:this.cameraOccluders});
  if(view.cameraCut){this.camera.cut=true;this.history=null;}
  this.lastView=view;return {roster,view,modeKey};
 }
 render(car,dt,mode='chase',effects=true,active=true,entries=null,introTime=null,shot=null){
  const started=performance.now(),gl=this.gl,w=this.canvas.width,h=this.canvas.height;if(gl.isContextLost())return;
  this.frameDt=clamp(dt,0,.1);
  const {roster,view,modeKey}=this.prepareCamera(car,dt,mode,entries,introTime,shot);this.racerDrawCount=0;
  if(this.timerExt){
   while(this.gpuQueries.length&&gl.getQueryParameter(this.gpuQueries[0],gl.QUERY_RESULT_AVAILABLE)){
    const q=this.gpuQueries.shift();if(!gl.getParameter(this.timerExt.GPU_DISJOINT_EXT))this.renderStats.gpuMs=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;gl.deleteQuery(q);
   }
  }
  let gpuQuery=null;if(this.timerExt&&this.gpuQueries.length<6){gpuQuery=gl.createQuery();gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT,gpuQuery);}
  if(!this.targets||this.targets.scene.w!==w||this.targets.scene.h!==h)this.resize(w,h);
  const env=this.track.environment??{},day=env.theme&&env.theme!=='neon'?1:0,exposure=tunnelExposure(this.track,view.mounted?view.sceneStation:car.s);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.targets.scene.fbo);gl.viewport(0,0,w,h);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(this.sky);gl.uniform2f(this.su,w,h);gl.uniform1f(this.skyU.uDay,day);
  gl.uniform3fv(this.skyU.uSkyTop,env.sky??[.012,.025,.07]);gl.uniform3fv(this.skyU.uSkyHorizon,day?env.fog??[.72,.84,.88]:[.15,.17,.25]);
  gl.bindVertexArray(this.empty);gl.drawArrays(gl.TRIANGLES,0,3);
  const headlights=headlightRig(roster,view.eye,this.quality==='low'?2:4);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);this.useSurfaceProgram(view,env,day,exposure,headlights,false);
  const planes=frustumPlanes(view.vp),overviewDistance=view.introStage==='map'&&this.track.trackId==='neon-rush'?1100:null;let visibleChunks=0,visibleTriangles=0;
  for(const chunk of this.world){
   // Road geometry lives in the near chunks at every tier. Only distant districts are culled.
   const distance=Math.hypot(chunk.center[0]-view.eye[0],chunk.center[2]-view.eye[2])-Math.hypot(chunk.half[0],chunk.half[2]);
   // The brief establishing view needs the actual whole city. Return to the
   // normal quality distance before the grid pass and the racing programme.
   if(distance>(overviewDistance??chunk.drawDistance??QUALITY[this.quality].drawDistance)||!boundsVisible(planes,chunk.center,chunk.half))continue;
   this.draw(chunk);visibleChunks++;visibleTriangles+=chunk.count/3;
  }
  this.worldStats.visibleChunks=visibleChunks;this.worldStats.visibleTriangles=visibleTriangles;this.worldStats.nearDrawDistance=overviewDistance??QUALITY[this.quality].drawDistance;
  if(this.skidDirty){
   this.skidDirty=false;const mesh=new Mesh();for(const [a,b] of this.skids)for(let i=0;i<2;i++){const q=a[i],r=b[i],v=norm(sub(r,q)),n=[v[2]*.125,0,-v[0]*.125];mesh.quad(add(q,n),add(r,n),sub(r,n),sub(q,n),M(0x1a202b),[0,1,0]);}
   if(this.skidMesh){gl.deleteBuffer(this.skidMesh.buf);gl.deleteVertexArray(this.skidMesh.vao);}this.skidMesh=upload(gl,mesh);
  }
  if(effects&&this.skidMesh)this.draw(this.skidMesh);
  this.useSurfaceProgram(view,env,day,exposure,headlights,true);
  const focusIds=new Set(view.ids??[roster.find(e=>e.car===car)?.id??0]);
  for(const e of roster){
   if(e.status==='wrecked'||e.status==='dnf'||e.status==='finished'&&!e.finishRunout&&!focusIds.has(e.id)||e.status==='ghost'&&Math.floor(e.car.time*8)%2===0)continue;
   if(Math.hypot(e.car.x-view.eye[0],e.car.z-view.eye[2])>360&&!focusIds.has(e.id))continue;
   this.drawRacer(e.car,e.tint,e.car===car&&mode==='hood'&&introTime===null,e.car===car,effects,e.hp??100,e.number??(e.id+1)*11,e.style??'balanced');this.racerDrawCount++;
  }
  gl.uniform1f(this.u.uLocal,0);gl.uniform3fv(this.u.uCarTint,[0,0,0]);
  if(effects&&this.particles.length){
   const list=this.particles.slice(-QUALITY[this.quality].particles).sort((a,b)=>Math.hypot(b.x-view.eye[0],b.y-view.eye[1],b.z-view.eye[2])-Math.hypot(a.x-view.eye[0],a.y-view.eye[1],a.z-view.eye[2]));let k=0;
   for(const p of list){const f=p.age/p.life,kind=p.flash?2:p.debris?3:p.dust?4:p.spark?1:0;this.pdata.set([p.x,p.y,p.z,p.size*(p.spark||p.flash||p.debris?1:1+f*2.2),(1-f)*(p.spark?.98:p.flash?.88:p.debris?.95:p.dust?.34:p.boost?.42:.18),kind,p.boostTint||0,p.vx,p.vy,p.vz],k);k+=10;}
   gl.useProgram(this.pp);gl.uniformMatrix4fv(this.pu.vp,false,view.vp);gl.uniform2f(this.pu.size,w,h);gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.pdata.subarray(0,k));gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.drawArrays(gl.POINTS,0,k/10);gl.depthMask(true);gl.disable(gl.BLEND);
  }
  this.post(car,effects,active,view,dt,modeKey);gl.bindVertexArray(null);
  if(gpuQuery){gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);this.gpuQueries.push(gpuQuery);}
  const cpuMs=performance.now()-started;
  this.renderStats={...this.renderStats,frames:this.renderStats.frames+1,cpuMs,maxCpuMs:Math.max(this.renderStats.maxCpuMs,cpuMs),droppedFrames:this.renderStats.droppedFrames+(active?Math.max(0,Math.round(dt*60)-1):0),quality:this.quality};
 }
}
