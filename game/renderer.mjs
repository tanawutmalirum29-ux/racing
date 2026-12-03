import {clamp,lerp,wrap,smooth,seeded,ROAD_WIDTH,TAU,sectorAt} from './physics.mjs';

const V=(x=0,y=0,z=0)=>[x,y,z],sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,t)=>a.map(v=>v*t),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/(Math.hypot(...a)||1));
const I=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
function matrix(a,b){const m=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)m[c*4+r]+=a[k*4+r]*b[c*4+k];return m;}
// Inverse of a column-major projective matrix; pivoting avoids unstable small divisors.
export function inverseMatrix(m){const a=Array.from({length:4},(_,r)=>Array.from({length:8},(_,c)=>c<4?m[c*4+r]:Number(c-4===r)));for(let i=0;i<4;i++){let j=i;for(let k=i+1;k<4;k++)if(Math.abs(a[k][i])>Math.abs(a[j][i]))j=k;if(Math.abs(a[j][i])<1e-10)return null;[a[i],a[j]]=[a[j],a[i]];const div=a[i][i];for(let k=0;k<8;k++)a[i][k]/=div;for(let r=0;r<4;r++)if(r!==i){const d=a[r][i];for(let k=0;k<8;k++)a[r][k]-=d*a[i][k];}}const out=new Float32Array(16);for(let r=0;r<4;r++)for(let c=0;c<4;c++)out[c*4+r]=a[r][c+4];return out;}
export function motionState(speed,boost,accel,mode){const fast=clamp((speed-9)/54,0,1),b=clamp(boost,0,1),a=clamp(accel/10,0,1);const factor=mode==='orbit'?.60:mode==='side'?.84:mode==='hood'?1.13:1;return {fast,boost:b,strength:clamp((Math.pow(fast,.75)*.92+b*.40+a*fast*.10)*factor,0,1.35)};}
function transform(x,y,z,yaw=0,pitch=0,roll=0){const a=I();a[12]=x;a[13]=y;a[14]=z;const b=I(),c=I(),d=I();b[0]=b[10]=Math.cos(yaw);b[2]=-Math.sin(yaw);b[8]=Math.sin(yaw);c[5]=c[10]=Math.cos(pitch);c[6]=Math.sin(pitch);c[9]=-Math.sin(pitch);d[0]=d[5]=Math.cos(roll);d[1]=Math.sin(roll);d[4]=-Math.sin(roll);return matrix(matrix(matrix(a,b),c),d);}
function perspective(fov,aspect,near=.12,far=900){const f=1/Math.tan(fov/2),q=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*q,-1,0,0,2*far*near*q,0]);}
function lookAt(eye,target){const f=norm(sub(target,eye)),r=norm(cross(f,[0,1,0])),u=cross(r,f);return new Float32Array([r[0],u[0],-f[0],0,r[1],u[1],-f[1],0,r[2],u[2],-f[2],0,-dot(r,eye),-dot(u,eye),dot(f,eye),1]);}
function color(h){return [((h>>16)&255)/255,((h>>8)&255)/255,(h&255)/255];}
const M=(hex,metal=0,em=0)=>({c:color(hex),metal,em});
const paint=M(0xc51938,.86),paintLight=M(0xe34342,.82),paintDark=M(0x82132a,.77),carbon=M(0x151c27,.48),rubber=M(0x20212a,.05),rim=M(0xb4c6d3,.95),glass=M(0x172a40,.88),trim=M(0x091019,.45),whiteLight=M(0xd9f7ff,.15,2.8),redLight=M(0xff263c,.15,2.2),amber=M(0xffa638,.1,1.8);
class Mesh {
 constructor(){this.a=[];}
 vertex(p,n,m){this.a.push(...p,...n,...m.c,m.metal,m.em);}
 tri(a,b,c,m,n=null){n=n||norm(cross(sub(b,a),sub(c,a)));if(Math.hypot(...n)<.1)return;this.vertex(a,n,m);this.vertex(b,n,m);this.vertex(c,n,m);}
 quad(a,b,c,d,m,n=null){this.tri(a,b,c,m,n);this.tri(a,c,d,m,n);}
 box(x,y,z,w,h,d,m,yaw=0){const P=(a,b,c)=>[x+a*Math.cos(yaw)+c*Math.sin(yaw),y+b,z-a*Math.sin(yaw)+c*Math.cos(yaw)];const a=P(-w/2,-h/2,-d/2),b=P(w/2,-h/2,-d/2),c=P(w/2,-h/2,d/2),e=P(-w/2,-h/2,d/2),f=P(-w/2,h/2,-d/2),g=P(w/2,h/2,-d/2),i=P(w/2,h/2,d/2),j=P(-w/2,h/2,d/2);this.quad(f,j,i,g,m);this.quad(a,b,c,e,m);this.quad(a,f,g,b,m);this.quad(e,c,i,j,m);this.quad(a,e,j,f,m);this.quad(b,g,i,c,m);}
 // Tube along X, with continuous smooth normals. The profile gives x and radius.
 lathe(profile,m,steps=32){for(let k=0;k<profile.length-1;k++){const [x0,r0]=profile[k],[x1,r1]=profile[k+1];const dn=norm([r0-r1,x1-x0,0]);for(let j=0;j<steps;j++){const a=j*TAU/steps,b=(j+1)*TAU/steps;const p=(x,r,t)=>[x,Math.cos(t)*r,Math.sin(t)*r],n=t=>[dn[0],dn[1]*Math.cos(t),dn[1]*Math.sin(t)];const p0=p(x0,r0,a),p1=p(x1,r1,a),p2=p(x1,r1,b),p3=p(x0,r0,b);for(const [v,t] of [[p0,a],[p1,a],[p2,b],[p0,a],[p2,b],[p3,b]])this.vertex(v,n(t),m);}}}
 disk(x,r,m,sign=1,steps=32){for(let j=0;j<steps;j++){const a=j*TAU/steps,b=(j+1)*TAU/steps;this.tri([x,0,0],[x,r*Math.cos(a),r*Math.sin(a)],[x,r*Math.cos(b),r*Math.sin(b)],m,[sign,0,0]);}}
}
function loft(mesh,sections,materials,closed=true){for(let i=0;i<sections.length-1;i++){const a=sections[i],b=sections[i+1];for(let j=0;j<a.length-(closed?0:1);j++){const k=(j+1)%a.length;mesh.quad(a[j],b[j],b[k],a[k],materials[j%materials.length]);}}if(closed){const a=sections[0],b=sections[sections.length-1];for(let j=1;j<a.length-1;j++){mesh.tri(a[0],a[j],a[j+1],materials[0],[0,0,-1]);mesh.tri(b[0],b[j+1],b[j],materials[0],[0,0,1]);}}}
export function buildCar(){
 const body=new Mesh(),wheels=new Mesh(),hubs=new Mesh(),shadow=new Mesh(),flame=new Mesh(),brakeLights=new Mesh();
 // Hand-authored cross sections: rear diffuser -> wide rear haunch -> waist -> front fender -> wedge nose.
 const stations=[[-2.27,.88,.49,.60],[-2.12,1.04,.66,.83],[-1.72,1.09,.79,.87],[-1.30,1.11,.82,.88],[-.82,1.02,.68,.80],[-.20,.98,.60,.72],[.50,1.00,.63,.76],[1.23,1.10,.80,.86],[1.56,1.08,.73,.79],[1.96,1.00,.57,.65],[2.22,.88,.43,.52]];
 const rings=[];for(let i=0;i<68;i++){const z=lerp(stations[0][0],stations.at(-1)[0],i/67);let j=0;while(j<stations.length-2&&z>stations[j+1][0])j++;const a=stations[j],b=stations[j+1],t=(z-a[0])/(b[0]-a[0]);const w=lerp(a[1],b[1],t),sh=lerp(a[2],b[2],t),top=lerp(a[3],b[3],t);let base=.23;for(const q of [-1.30,1.27]){const dz=z-q;if(Math.abs(dz)<.405)base=Math.max(base,.355+Math.sqrt(.405**2-dz*dz));}base=Math.min(base,sh-.018);const arch=base>.28;const edge=arch?w*.985:w*.93;rings.push([[-edge,base,z],[-w,sh-.04,z],[-w*.79,top,z],[-w*.39,top+.023,z],[w*.39,top+.023,z],[w*.79,top,z],[w,sh-.04,z],[edge,base,z]]);}
 loft(body,rings,[paintDark,paint,paint,paintLight,paint,paint,paintDark,carbon]);
 // Low sculpted splitter, sills, intake and diffuser.
 body.box(0,.225,2.05,2.03,.075,.37,carbon);body.box(0,.30,2.205,1.62,.12,.045,trim);
 for(const s of [-1,1]){body.box(s*.77,.39,2.225,.34,.18,.035,trim);body.box(s*.82,.51,2.19,.43,.055,.055,whiteLight);body.box(s*.87,.48,2.195,.29,.025,.06,whiteLight);body.box(s*.56,.37,2.23,.12,.035,.025,amber);body.box(s*.97,.25,-.04,.10,.10,1.62,carbon);body.box(s*1.002,.54,-.44,.035,.16,.63,trim);body.box(s*1.024,.56,-.15,.025,.045,.36,paintLight);body.box(s*.91,.30,-2.16,.32,.16,.08,trim);body.box(s*.82,.69,-2.16,.42,.072,.06,redLight);body.box(s*.62,.64,-2.19,.18,.032,.06,redLight);body.box(s*.68,.28,-2.245,.18,.12,.09,rim);body.box(s*.68,.28,-2.30,.125,.076,.025,trim);body.box(s*.49,.96,-1.94,.075,.49,.18,carbon);}
 body.box(0,.23,-2.01,1.98,.13,.40,carbon);for(let j=-2;j<=2;j++)body.box(j*.32,.23,-2.20,.04,.15,.30,carbon);
 body.box(0,.56,-2.16,.82,.13,.045,trim);body.box(0,.62,-2.2,.38,.075,.025,M(0x394756,.5));body.box(0,.76,1.81,.68,.028,.26,carbon);
 for(const s of [-1,1])for(let j=0;j<5;j++)body.box(s*.54,.83,1.13+j*.085,.26,.018,.039,trim);
 // Visible rear lamp assemblies sit outside the rear loft, with separate brake emitters.
 for(const side of [-1,1]){body.box(side*.67,.53,-2.265,.36,.14,.12,trim);body.box(side*.67,.55,-2.333,.31,.046,.022,M(0xff203c,.1,1.7));body.box(side*.67,.49,-2.33,.24,.022,.020,M(0xc91630,.12,1.05));brakeLights.box(side*.67,.55,-2.347,.315,.048,.016,M(0xff5360,.08,3.4));}body.box(0,.43,-2.275,.72,.08,.08,carbon);
 // Glasshouse. Front and rear windscreen surfaces follow the shaped canopy.
 const cabin=[[-1.42,.59,.85,.91],[-.94,.73,.86,1.18],[-.52,.72,.86,1.31],[.34,.69,.84,1.29],[.86,.63,.82,1.06],[1.14,.55,.79,.82]].map(([z,w,y,h])=>[[-w,y,z],[-w*.82,h-.025,z],[-w*.56,h,z],[w*.56,h,z],[w*.82,h-.025,z],[w,y,z]]);
 loft(body,cabin,[glass,glass,carbon,glass,glass,trim]);for(const s of [-1,1]){body.box(s*.72,1.0,-.19,.042,.21,.075,carbon);body.box(s*.96,.89,.63,.26,.105,.22,paint);body.box(s*1.08,.90,.63,.09,.065,.17,glass);}
 // Wide two-plane rear wing with fins and colored edge.
 body.box(0,1.17,-1.98,2.10,.068,.35,carbon);body.box(0,1.22,-2.105,2.10,.055,.12,paintDark);for(const s of [-1,1])body.box(s*1.025,1.20,-1.98,.065,.19,.48,carbon);
 // Sculpted tire sidewall, tread, inner barrel, brake disk, six paired forged spokes.
 wheels.lathe([[-.145,.255],[-.153,.315],[-.126,.352],[-.088,.36],[.088,.36],[.126,.352],[.153,.315],[.145,.255]],rubber,40);
 wheels.lathe([[-.14,.253],[-.14,.266],[.14,.266],[.14,.253]],rim,40);
 for(const s of [-1,1]){wheels.disk(s*.135,.244,M(0x26313d,.62),s);wheels.disk(s*.143,.207,M(0x687580,.82),s);wheels.disk(s*.153,.075,rim,s);for(let j=0;j<10;j++){const a=j*TAU/10;const point=(r,t)=>[s*.157,Math.cos(t)*r,Math.sin(t)*r];wheels.quad(point(.065,a-.09),point(.225,a+.09),point(.225,a+.19),point(.065,a+.12),rim,[s,0,0]);wheels.tri(point(.065,a+.12),point(.225,a+.19),point(.19,a+.28),M(0x6f8596,.9),[s,0,0]);}wheels.disk(s*.166,.036,carbon,s);}
 for(let j=0;j<36;j++){const a=j*TAU/36,b=a+.024;wheels.quad([-.089,.361*Math.cos(a),.361*Math.sin(a)],[.089,.361*Math.cos(a),.361*Math.sin(a)],[.089,.361*Math.cos(b),.361*Math.sin(b)],[-.089,.361*Math.cos(b),.361*Math.sin(b)],M(0x10131a));}
 for(const s of [-1,1])hubs.box(s*.149,.04,-.167,.023,.13,.07,paintLight);
 for(let j=0;j<40;j++){const a=j*TAU/40,b=(j+1)*TAU/40;shadow.tri([0,0,0],[1.3*Math.cos(a),0,2.63*Math.sin(a)],[1.3*Math.cos(b),0,2.63*Math.sin(b)],M(0x03060a),[0,1,0]);}
 // Exhaust plume; taper toward the back.
 for(const s of [-1,1])for(let j=0;j<14;j++){const a=j*TAU/14,b=(j+1)*TAU/14;const ring=(r,t,z)=>[s*.68+r*Math.cos(t),.28+r*.68*Math.sin(t),z];flame.quad(ring(.075,a,-2.31),ring(.13,a,-2.73),ring(.13,b,-2.73),ring(.075,b,-2.31),M(0xa6ecff,.03,2.9));flame.quad(ring(.13,a,-2.73),ring(.07,a,-3.22),ring(.07,b,-3.22),ring(.13,b,-2.73),M(0x35aaff,.08,2.6));flame.tri(ring(.07,a,-3.22),ring(.07,b,-3.22),[s*.68,.28,-3.94],M(0x5464ff,.08,1.7));}
 return {body,wheels,hubs,shadow,flame,brakeLights};
}
function groundPoint(p,o,h=0){return [p.x+p.rx*o,p.height+h,p.z+p.rz*o];}
function strip(m,a,b,l,r,h,mat){const n=norm(cross(sub(groundPoint(b,l,h),groundPoint(a,l,h)),sub(groundPoint(a,r,h),groundPoint(a,l,h))));m.quad(groundPoint(a,l,h),groundPoint(b,l,h),groundPoint(b,r,h),groundPoint(a,r,h),mat,n[1]<0?mul(n,-1):n);}
const roadNormal=p=>norm([-p.grade*Math.sin(p.yaw),1,-p.grade*Math.cos(p.yaw)]);
function beam(m,a,b,width,depth,mat){const dir=norm(sub(b,a)),right=norm(cross(dir,Math.abs(dir[1])>.95?[1,0,0]:[0,1,0])),up=norm(cross(right,dir));const ring=p=>[add(p,add(mul(right,-width/2),mul(up,-depth/2))),add(p,add(mul(right,width/2),mul(up,-depth/2))),add(p,add(mul(right,width/2),mul(up,depth/2))),add(p,add(mul(right,-width/2),mul(up,depth/2)))];const u=ring(a),v=ring(b);for(let i=0;i<4;i++)m.quad(u[i],v[i],v[(i+1)%4],u[(i+1)%4],mat);m.quad(...u,mat);m.quad(...v,mat);}
const glyphs={A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],I:['11111','00100','00100','00100','00100','00100','11111'],J:['00111','00010','00010','00010','00010','10010','01100'],K:['10001','10010','10100','11000','10100','10010','10001'],L:['10000','10000','10000','10000','10000','10000','11111'],M:['10001','11011','10101','10101','10001','10001','10001'],N:['10001','11001','10101','10011','10001','10001','10001'],O:['01110','10001','10001','10001','10001','10001','01110'],P:['11110','10001','10001','11110','10000','10000','10000'],Q:['01110','10001','10001','10001','10101','10010','01101'],R:['11110','10001','10001','11110','10100','10010','10001'],S:['01111','10000','10000','01110','00001','00001','11110'],T:['11111','00100','00100','00100','00100','00100','00100'],U:['10001','10001','10001','10001','10001','10001','01110'],V:['10001','10001','10001','10001','10001','01010','00100'],W:['10001','10001','10001','10101','10101','10101','01010'],X:['10001','10001','01010','00100','01010','10001','10001'],Y:['10001','10001','01010','00100','00100','00100','00100'],Z:['11111','00001','00010','00100','01000','10000','11111'],'0':['01110','10001','10011','10101','11001','10001','01110'],'1':['00100','01100','00100','00100','00100','00100','01110'],'2':['01110','10001','00001','00010','00100','01000','11111'],'3':['11110','00001','00001','01110','00001','00001','11110'],'4':['00010','00110','01010','10010','11111','00010','00010'],'5':['11111','10000','10000','11110','00001','00001','11110'],'6':['01110','10000','10000','11110','10001','10001','01110'],'7':['11111','00001','00010','00100','01000','01000','01000'],'8':['01110','10001','10001','01110','10001','10001','01110'],'9':['01110','10001','10001','01111','00001','00001','01110']};
function signText(m,p,text,center,height,scale,mat,face=-.24){const w=(text.length*6-1)*scale;const normFace=[-Math.sin(p.yaw),0,-Math.cos(p.yaw)];const P=(x,y)=>[p.x-p.rx*x+Math.sin(p.yaw)*face,p.height+y,p.z-p.rz*x+Math.cos(p.yaw)*face];for(let k=0;k<text.length;k++){const g=glyphs[text[k]];if(!g)continue;for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(g[y][x]==='1'){const xx=center-w/2+(k*6+x)*scale,yy=height+(6-y)*scale;m.quad(P(xx,yy),P(xx+scale*.89,yy),P(xx+scale*.89,yy+scale*.89),P(xx,yy+scale*.89),mat,normFace);}}}
const WATER_X0=104,WATER_X1=204,WATER_Z=77;
const isWater=(x,z,margin=0)=>x>WATER_X0-margin&&x<WATER_X1+margin&&z>WATER_Z-margin;
const lightPalette=[M(0x72d9ff,.1,2.25),M(0xffba76,.1,1.95),M(0xf573c1,.1,1.72)];
export function lampAt(track,i,side){
 const p=track.node(i),sector=sectorAt(p.s,track.length).id,tunnel=sector==='tunnel',elevated=p.height>4;
 const step=tunnel?5:11,anchor=(Math.round(i/step)*step+track.count)%track.count,q=track.node(anchor);
 const colorIndex=tunnel?0:(Math.floor(anchor/step)%4===1?1:0);
 return {p:q,position:groundPoint(q,side*(tunnel?6.9:7.55),tunnel?5.85:elevated?5.6:6.1),color:colorIndex===1?[1,.58,.28]:[.27,.75,1],tunnel};
}
function asphaltMaterial(track,i,o){const p=track.node(i),sector=sectorAt(p.s,track.length).id,step=sector==='tunnel'?5:11;
 const d=Math.abs(i-Math.round(i/step)*step)*track.step,side=Math.sign(o)||1;
 const x=Math.abs(o-side*(sector==='tunnel'?6.1:6.5));const light=Math.exp(-(d*d/(sector==='tunnel'?45:96)+x*x/14));
 const warm=sector!=='tunnel'&&Math.floor(Math.round(i/step))%4===1,nearEdge=Math.pow(Math.abs(o)/8,5)*.047;
 const base=sector==='tunnel'?[.085,.12,.165]:[.102,.132,.177];
 const col=warm?[.38,.205,.078]:[.075,.285,.43];
 return {c:base.map((v,k)=>v+light*col[k]+nearEdge*(k===2?1:.55)),metal:-1,em:0};}
function litRoadStrip(m,track,i,j,l,r){const a=track.node(i),b=track.node(j),n0=roadNormal(a),n1=roadNormal(b),a0=groundPoint(a,l,0),a1=groundPoint(a,r,0),b0=groundPoint(b,l,0),b1=groundPoint(b,r,0),ma=asphaltMaterial(track,i,l),mb=asphaltMaterial(track,i,r),mc=asphaltMaterial(track,j,l),md=asphaltMaterial(track,j,r);for(const [p,n,k] of [[a0,n0,ma],[b0,n1,mc],[b1,n1,md],[a0,n0,ma],[b1,n1,md],[a1,n0,mb]])m.vertex(p,n,k);}
export function buildCity(track){
 const m=new Mesh(),rng=seeded(65181),sidewalk=M(0x46515b,.05),curbA=M(0xd8e0e8,.05),curbB=M(0x8d2038,.12),lane=M(0xc1ccdb,.1,.2),edge=M(0x99deed,.1,.55),wall=M(0x556270,.18),rail=M(0x99a8b5,.55),steel=M(0x405264,.45),concrete=M(0x3a4451,.08),deck=M(0x29323e,.12),under=M(0x202934,.1),ground=M(0x222b38),asphalt=M(0x222a37,-1),cyan=M(0x39d9f8,.1,1.8),pink=M(0xf356a9,.12,1.8),gold=M(0xffb957,.1,1.65),signGreen=M(0x104358,.15,.17),signWhite=M(0xccefff,.1,1.2);
 // River cut through the ground plane. No elevated road is drawn on the ground.
 const land=(x0,x1,z0,z1)=>m.box((x0+x1)/2,-.8,(z0+z1)/2,x1-x0,1.15,z1-z0,ground);
 land(-740,WATER_X0,-740,740);land(WATER_X1,740,-740,740);land(WATER_X0,WATER_X1,-740,WATER_Z);
 m.box((WATER_X0+WATER_X1)/2,-1.58,(WATER_Z+740)/2,WATER_X1-WATER_X0,.14,740-WATER_Z,M(0x163f5c,-2,.02));
 for(const x of [WATER_X0,WATER_X1]){m.box(x,-.9,(740+WATER_Z)/2,1.4,1.3,740-WATER_Z,concrete);m.box(x,.0,(740+WATER_Z)/2,.8,.14,740-WATER_Z,rail);}
 // Actual ground-level city grid; blocks are separated by asphalt, curbs and lane marks.
 for(let k=-480;k<=480;k+=48){for(let t=-480;t<480;t+=24){for(const axis of [0,1]){
  const x=axis?t+12:k,z=axis?k:t+12;if(isWater(x,z,13))continue;
  const q=track.nearest(x,z,0,true);if(q.distance<19&&q.height<5.5)continue;
  m.box(x,-.16,z,axis?24:9,.10,axis?9:24,asphalt);
  m.box(x,-.098,z,axis?7:.10,.012,axis?.10:7,M(0x9dabb8,.1,.12));
  if(t%48===0){for(const s of [-1,1])m.box(x+(axis?0:s*4.65),-.05,z+(axis?s*4.65:0),axis?24:.32,.14,axis?.32:24,sidewalk);}
 }}}
 // Main track surface, solid deck, parapets, close visual references and true grade.
 for(let i=0;i<track.count;i++){
  const a=track.node(i),b=track.node(i+1),sector=sectorAt(a.s,track.length).id,raised=a.height>1.6,tunnel=sector==='tunnel';
  for(let j=0;j<8;j++)litRoadStrip(m,track,i,i+1,-8+j*2,-6+j*2);
  if(raised){const depth=1.45;strip(m,a,b,-10,10,-depth,under);for(const s of [-1,1]){
   m.quad(groundPoint(a,s*10,-depth),groundPoint(b,s*10,-depth),groundPoint(b,s*10,.1),groundPoint(a,s*10,.1),deck);
   strip(m,a,b,s*9.5-.26,s*9.5+.26,-.55,M(0x53687c,.18));}}
  for(const s of [-1,1]){
   const l=s<0?-10.0:8,r=s<0?-8:10.0;strip(m,a,b,l,r,.085,sidewalk);
   strip(m,a,b,s<0?-8.1:7.8,s<0?-7.8:8.1,.027,i%4<2?curbA:curbB);
   strip(m,a,b,s*7.35-.045,s*7.35+.045,.017,edge);
   // Inner shoulder rumble strips and reflectors give a genuine near-field speed cue.
   if(i%2===0)strip(m,a,b,s*7.68-.12,s*7.68+.12,.031,M(0xb4c1cc,.05));
   const barrier=s*8.72,height=raised?.95:.70,base=raised?.22:.08;
   const P=h=>groundPoint(a,barrier,h),Q=h=>groundPoint(b,barrier,h);
   m.quad(P(base),Q(base),Q(height),P(height),wall,[a.rx*-s,0,a.rz*-s]);
   m.quad(groundPoint(a,barrier+.28*s,base),groundPoint(b,barrier+.28*s,base),groundPoint(b,barrier+.28*s,height),groundPoint(a,barrier+.28*s,height),concrete);
   strip(m,a,b,barrier-.16,barrier+.16,height,rail);
   if(raised){strip(m,a,b,barrier-.06,barrier+.06,1.19,steel);if(i%3===0)m.box(...groundPoint(a,barrier,.99),.09,.40,.13,steel,a.yaw);}
   // Fast near-field references are built in world space and stay outside the drivable width.
   if(i%2===0){const o=s*8.43,n=[a.rx*-s,0,a.rz*-s];m.quad(groundPoint(a,o,.27),groundPoint(b,o,.27),groundPoint(b,o,.46),groundPoint(a,o,.46),i%8===0?gold:cyan,n);}
   if(i%4===0){m.box(...groundPoint(a,s*8.50,.73),.13,.54,.18,steel,a.yaw);m.box(...groundPoint(a,s*8.47,.90),.15,.13,.24,i%8===0?gold:signWhite,a.yaw);}
   if(i%3===0){const o=s*7.90;strip(m,a,b,o-.075,o+.075,.035,M(0xc9d2d9,.08,.20));}
   if(i%8===0){const o=s*7.58;strip(m,a,b,o-.075,o+.075,.032,M(0xe8f4ff,.09,.55));}
   if(i%2===0&&tunnel)strip(m,a,b,s*8.15-.03,s*8.15+.03,.46,cyan);
  }
  if(i%6<3)for(const o of [-2.65,2.65])strip(m,a,b,o-.075,o+.075,.014,lane);
  if(i%5===0)for(const o of [-2.65,2.65]){const q=track.at(a.s+.24);strip(m,a,q,o-.085,o+.085,.025,M(0xb7deff,.10,.48));}
  if(i%12===0&&sector!=='tunnel'){for(const side of [-1,1]){const o=side*6.82;const q=track.at(a.s+.45);strip(m,a,q,o-.33,o+.33,.019,M(0x8799a8,.08,.04));}}
  if(i%11===0&&!tunnel){for(const side of [-1,1]){
   const lamp=lampAt(track,i,side),p=lamp.p,H=lamp.position[1]-p.height;
   const base=groundPoint(p,side*9.45,.20),top=groundPoint(p,side*9.45,H+.18);beam(m,base,top,.15,.15,steel);
   beam(m,top,groundPoint(p,side*7.55,H+.18),.13,.13,steel);
   m.box(...lamp.position,.66,.15,.62,lightPalette[Math.floor(i/11)%4===1?1:0],p.yaw);
   m.box(...groundPoint(p,side*9.45,.37),.38,.44,.38,deck,p.yaw);
  }}
  if(i%18===0&&Math.abs(a.curve)>.0085&&!tunnel){const side=-Math.sign(a.curve),p=groundPoint(a,side*9.30,1.7);m.box(...p,1.12,.65,.15,trim,a.yaw);for(let j=0;j<2;j++){const q=groundPoint(a,side*9.30+(j-.5)*.44,1.70);const rr=[a.rx,0,a.rz],up=[0,.17,0],f=[Math.sin(a.yaw)*-.10,0,Math.cos(a.yaw)*-.10];const c=add(q,f),left=add(c,mul(rr,-.13)),right=add(c,mul(rr,.13));beam(m,add(left,up),right,.07,.055,gold);beam(m,add(left,mul(up,-1)),right,.07,.055,gold);}}
  // Heavy piers and transverse caps support the deck (including piers in the river).
  if(raised&&i%19===0&&a.height>3.2){const H=a.height-1.6,foot=isWater(a.x,a.z)?-2.5:-.25;for(const side of [-1,1]){
   const q=groundPoint(a,side*4.8,0);m.box(q[0],(H+foot)/2,q[2],2.0,Math.max(.4,H-foot),2.3,concrete,a.yaw);m.box(q[0],foot+.5,q[2],3.1,1.1,3.2,deck,a.yaw);}
   m.box(a.x,H-.15,a.z,15.3,.75,2.5,concrete,a.yaw);
  }
 }
 // Overhead signs: real geometric lettering in the world, not HUD overlays.
 function gantry(s,label,subLabel,mat=cyan){const p=track.at(s);for(const side of [-1,1]){
   m.box(...groundPoint(p,side*9.55,4.2),.42,8.2,.42,steel,p.yaw);
   m.box(...groundPoint(p,side*9.55,2.7),.07,4.4,.46,mat,p.yaw);}
  m.box(...groundPoint(p,0,8.1),20,.38,.50,steel,p.yaw);m.box(...groundPoint(p,0,7.0),12.6,2.0,.42,signGreen,p.yaw);
  m.box(...groundPoint(p,0,8.03),12.8,.065,.48,mat,p.yaw);signText(m,p,label,0,7.11,.132,signWhite,-.23);signText(m,p,subLabel,0,6.32,.078,signWhite,-.23);
  for(const side of [-1,1]){m.box(...groundPoint(p,side*7.65,7.04),1.6,1.32,.4,deck,p.yaw);signText(m,p,'01',side*7.65,6.75,.075,mat,-.23);}
 }
 for(let j=0;j<16;j++){const a=track.at(1),b=track.at(2),c=track.at(3);strip(m,a,b,-8+j,-7+j,.035,j%2?trim:whiteLight);strip(m,b,c,-8+j,-7+j,.035,j%2?whiteLight:trim);}
 gantry(1,'NEON RUSH','MIDNIGHT CIRCUIT');gantry(126,'EXPRESSWAY','SKYLINE RAMP');gantry(620,'SKYLINE','HIGH SPEED ROUTE');gantry(1040,'AURORA BRIDGE','RIVER CROSSING',pink);gantry(1325,'DOWNTOWN','DESCENT RAMP');gantry(1719,'METRO TUNNEL','STAY IN LANE',gold);gantry(2037,'CITY RETURN','NEON DISTRICT');
 // Cable-stayed Aurora Bridge. Cross-beams remain above the full road clearance.
 for(const at of [1088,1282]){const p=track.at(at);const top=36;
  for(const side of [-1,1]){const base=groundPoint(p,side*11.2,-2),q=groundPoint(p,side*10.2,top);beam(m,base,q,1.45,1.55,concrete);beam(m,groundPoint(p,side*10.94,2),groundPoint(p,side*10.18,top),.13,.18,pink);
   for(const dir of [-1,1])for(let j=0;j<7;j++){const end=track.at(at+dir*(14+j*11)),a=groundPoint(p,side*10.25,top-2-j*2.2),b=groundPoint(end,side*9.43,1.15);beam(m,a,b,.12,.12,M(0x788d9c,.48,.05));}
  }
  beam(m,groundPoint(p,-10.4,23),groundPoint(p,10.4,23),.85,.85,steel);beam(m,groundPoint(p,-10.2,35),groundPoint(p,10.2,35),1.12,1.0,concrete);
 }
 // Separate secondary expressway crosses under the active elevated route.
 for(const z of [-122,-24]){const h=z===-122?7.5:.12;
  const x0=125,x1=512;const roadPoint=(x,o,y=0)=>[x,h+y,z+o];
  m.box((x0+x1)/2,h-.65,z,x1-x0,1.25,12.3,deck);m.quad(roadPoint(x0,-5.8),roadPoint(x1,-5.8),roadPoint(x1,5.8),roadPoint(x0,5.8),asphalt,[0,1,0]);
  for(let x=x0+5;x<x1-5;x+=12){m.box(x,h+.018,z,5.1,.025,.095,lane);for(const side of [-1,1])m.box(x,h+.22,z+side*6.05,1.0,.4,.10,steel);}
  if(h>1)for(let x=x0+22;x<x1-10;x+=38){m.box(x,h/2-.3,z,1.65,h-.3,2.4,concrete);m.box(x,h-.85,z,2.1,.65,10.5,concrete);}
 }
 // Metro tunnel is fully enclosed and lit; repeated light ribs amplify parallax.
 for(let s=1740;s<1900;s+=2){const a=track.at(s),b=track.at(Math.min(s+2,1900));
  for(const side of [-1,1]){m.quad(groundPoint(a,side*9.7,0),groundPoint(b,side*9.7,0),groundPoint(b,side*9.7,6.7),groundPoint(a,side*9.7,6.7),M(0x3a4857,.08),[a.rx*-side,0,a.rz*-side]);strip(m,a,b,side*9.65-.04,side*9.65+.04,2.0,cyan);strip(m,a,b,side*6.9-.085,side*6.9+.085,5.85,whiteLight);}
  strip(m,a,b,-9.9,9.9,6.8,M(0x202a37,.08));if(Math.round(s-1740)%10===0){for(const side of [-1,1]){beam(m,groundPoint(a,side*9.56,.05),groundPoint(a,side*9.56,6.7),.24,.33,steel);const o=side*9.50;const q=track.at(s+.32);m.quad(groundPoint(a,o,1.12),groundPoint(q,o,1.12),groundPoint(q,o,3.65),groundPoint(a,o,3.65),M(0x3fc9ff,.08,1.35),[a.rx*-side,0,a.rz*-side]);}beam(m,groundPoint(a,-9.7,6.48),groundPoint(a,9.7,6.48),.35,.34,steel);for(const side of [-1,1])m.box(...groundPoint(a,side*4.5,6.27),3.6,.10,.30,whiteLight,a.yaw);}
 }
 for(const ss of [1740,1900]){const p=track.at(ss);for(const side of [-1,1])m.box(...groundPoint(p,side*10.2,3.4),1.05,7.0,1.5,concrete,p.yaw);m.box(...groundPoint(p,0,7.05),21,1,1.6,concrete,p.yaw);}
 // Detailed building shells and facade windows, with varied heights and stepped rooftops.
 const palette=[M(0xffcf88,.05,1.0),M(0x79c6ff,.05,.90),M(0x263648,.05,.02),M(0xd5e9ff,.05,.75),M(0xd18bcf,.05,.66)];
 const facade=[0x30394c,0x344152,0x283649,0x42384a,0x37485a,0x252f43];
 function tower(x,z,w,d,h,detail=true,landmark=false){const base=M(facade[Math.floor(rng()*facade.length)],.24),cap=M(0x48596d,.32);m.box(x,h/2-.22,z,w,h,d,base);m.box(x,h-.13,z,w+.45,.35,d+.45,cap);
  const roofType=Math.floor(rng()*4);if(roofType!==0||landmark){const stepH=landmark?10:2.5+rng()*5;m.box(x,h+stepH/2,z,w*.62,stepH,d*.65,base);m.box(x,h+stepH,z,w*.64,.28,d*.67,cap);if(landmark||roofType===3){m.box(x,h+stepH+2.0,z,.22,4,.22,rail);m.box(x,h+stepH+4,z,.3,.25,.3,redLight);}}
  const floorStep=detail?3.9:7.5,floors=Math.min(detail?31:15,Math.floor((h-3)/floorStep)),bay=detail?3.25:6.0,ww=detail?1.65:2.7,wh=detail?1.65:2.1;
  for(let j=0;j<floors;j++){const yy=3.0+j*floorStep;for(const side of [-1,1]){
   for(let k=0;k<Math.floor(w/bay);k++){if(rng()<.30)continue;const xx=x-w/2+bay*.6+k*bay,zz=z+side*(d/2+.025),mat=palette[rng()<.35?2:Math.floor(rng()*palette.length)];m.quad([xx-ww/2,yy-wh/2,zz],[xx+ww/2,yy-wh/2,zz],[xx+ww/2,yy+wh/2,zz],[xx-ww/2,yy+wh/2,zz],mat,[0,0,side]);}
   for(let k=0;k<Math.floor(d/bay);k++){if(rng()<.30)continue;const zz=z-d/2+bay*.6+k*bay,xx=x+side*(w/2+.025),mat=palette[rng()<.35?2:Math.floor(rng()*palette.length)];m.quad([xx,yy-wh/2,zz-ww/2],[xx,yy-wh/2,zz+ww/2],[xx,yy+wh/2,zz+ww/2],[xx,yy+wh/2,zz-ww/2],mat,[side,0,0]);}
  }}
  if(detail){for(const side of [-1,1]){m.box(x+side*(w/2-.25),h/2,z+d/2+.08,.22,h*.92,.16,cap);m.box(x+side*(w/2+.08),h/2,z-d/2+.25,.16,h*.92,.22,cap);}m.box(x,1.3,z+d/2+.35,w*.86,2.4,.7,M(0x243242,.26));for(let j=0;j<Math.floor(w/4);j++)m.box(x-w*.40+j*4,1.35,z+d/2+.73,1.55,1.6,.04,palette[(j+1)%palette.length]);}
  if(landmark||rng()<.28){const neon=rng()<.5?cyan:pink;for(const side of [-1,1]){m.box(x+side*(w/2-.24),h*.53,z+d/2+.10,.15,h*.82,.14,neon);m.box(x+w/2+.10,h*.53,z+side*(d/2-.24),.14,h*.82,.15,neon);}m.box(x,h-.32,z+d/2+.1,w*.91,.14,.14,neon);m.box(x+w/2+.1,h-.32,z,.14,.14,d*.91,neon);}
 }
 for(let gx=-456;gx<=456;gx+=48)for(let gz=-456;gz<=456;gz+=48){const x=gx+(rng()-.5)*7,z=gz+(rng()-.5)*7,w=18+rng()*14,d=17+rng()*13,dist=track.nearest(x,z,0,true).distance;
  if(isWater(x,z,Math.max(w,d)/2+2)||dist<Math.hypot(w,d)/2+12||((Math.abs(z+122)<d/2+8||Math.abs(z+24)<d/2+8)&&x>108-w/2&&x<530+w/2)||rng()<.13)continue;
  const detail=dist<98,central=Math.hypot(x,z)<210,h=12+Math.pow(rng(),1.8)*(central?112:72);
  tower(x,z,w,d,h,detail,central&&h>95);}
 // More architectural silhouette beyond the primary city, using low-cost distant meshes.
 for(let i=0;i<64;i++){const angle=i*TAU/64+(rng()-.5)*.06,dist=545+rng()*125,x=Math.cos(angle)*dist,z=Math.sin(angle)*dist;if(isWater(x,z,25))continue;const w=19+rng()*27,d=19+rng()*23,h=26+Math.pow(rng(),1.3)*112;tower(x,z,w,d,h,false,i%17===0);}
 for(const [x,z,w,d,h] of [[-67,-90,30,27,159],[-24,-60,24,24,132],[54,-145,28,24,147],[-95,112,25,29,123]])tower(x,z,w,d,h,true,true);
 // Neon district storefronts, road-adjacent pylons and bollards.
 for(let i=20;i<track.count;i+=18){const p=track.node(i);if(p.height>2||sectorAt(p.s,track.length).id==='tunnel')continue;const side=i%36===20?1:-1;const q=groundPoint(p,side*12.4,2.4);m.box(...q,.44,4.6,.70,steel,p.yaw);m.box(...groundPoint(p,side*12.4,3.9),.60,1.4,.80,i%54===20?pink:cyan,p.yaw);
  for(let j=0;j<3;j++)m.box(...groundPoint(p,side*(10.6+j*.34),.37),.11,.65,.11,i%2?gold:rail,p.yaw);
 }
 return m;
}

const vertexSource='#version 300 es\n'+
 'layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNorm;layout(location=2) in vec3 aColor;layout(location=3) in vec2 aMat;uniform mat4 uVP,uModel;out vec3 vP,vN,vC;out vec2 vM;void main(){vec4 p=uModel*vec4(aPos,1.);vP=p.xyz;vN=normalize(mat3(uModel)*aNorm);vC=aColor;vM=aMat;gl_Position=uVP*p;}';
const fragSource='#version 300 es\nprecision highp float;in vec3 vP,vN,vC;in vec2 vM;uniform vec3 uEye;uniform float uAlpha,uLocal,uFlameMode;uniform vec3 uLights[4],uTints[4];out vec4 outColor;'+
 'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}void main(){vec3 n=normalize(vN),v=normalize(uEye-vP);vec3 l=normalize(vec3(-.4,.9,.32));float nd=max(dot(n,l),0.);float sky=.43+.32*max(n.y,0.);float metal=clamp(vM.x,0.,1.);vec3 c=vC*(sky+nd*.48);vec3 refl=reflect(-v,n);float band=pow(max(0.,sin(refl.x*8.+refl.z*4.+1.4)),6.);float fres=pow(1.-max(dot(n,v),0.),3.);float spec=pow(max(dot(n,normalize(l+v)),0.),mix(24.,78.,metal));c+=vec3(.24,.44,.75)*(fres*.17+band*metal*.16)+spec*vec3(.82,.91,1.)*(.10+metal*.54);'+
 'if(vM.x<-.5){vec2 grainUV=vP.xz*32.;float aa=clamp(1.-length(fwidth(grainUV))*.65,0.,1.);float grain=mix(.5,hash(floor(grainUV)),aa);float streak=pow(max(0.,sin(vP.x*.29+vP.z*.13)),9.);float sheen=.28+.72*fres;float marks=.94+.06*sin(vP.x*.55+vP.z*.4);c=vC*(.75+grain*.22)*marks+vC*streak*sheen*.27+vec3(.016,.037,.068)*fres;if(vM.x< -1.5){float ripple=sin(vP.x*1.1+vP.z*.46)*.5+.5;c=vC*(.53+.42*ripple)+vec3(.04,.08,.14)*fres;}}'+
 'else if(uLocal>.5){for(int i=0;i<4;i++){vec3 d=uLights[i]-vP;float dist=length(d);vec3 ld=d/max(dist,.1);float attenuation=1./(1.+dist*dist*.038);float diff=max(dot(n,ld),0.);float sh=pow(max(dot(n,normalize(ld+v)),0.),mix(20.,63.,metal));c+=uTints[i]*attenuation*(vC*diff*.75+sh*(.06+metal*.38));}}'+
 'c+=vC*vM.y;if(uFlameMode>.5){float e=max(c.r,max(c.g,c.b));vec3 tint=uFlameMode<1.5?vec3(1.,.49,.12):vec3(.69,.43,1.);c=mix(c,e*tint,.82);}float dist=length(uEye-vP);float fog=1.-exp(-dist*.0029);vec3 mist=vec3(.086,.115,.18);c=mix(c,mist,clamp(fog,0.,.94));c=c/(1.+c*.32);outColor=vec4(c,uLocal>.5?.06:uAlpha);}';
const skyVS='#version 300 es\nout vec2 vUV;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUV=p;gl_Position=vec4(p*2.-1.,0.,1.);}';
const skyFS='#version 300 es\nprecision highp float;uniform vec2 uSize;out vec4 col;void main(){vec2 uv=gl_FragCoord.xy/uSize;vec3 c=mix(vec3(.15,.17,.25),vec3(.012,.025,.07),smoothstep(.04,.95,uv.y));float glow=exp(-pow((uv.x-.55)*1.5,2.)-pow((uv.y-.31)*6.,2.));c+=vec3(.055,.020,.055)*glow;float cloud=sin(uv.x*8.+sin(uv.y*14.))*sin(uv.y*23.+uv.x*6.);c+=vec3(.018,.024,.045)*max(0.,cloud)*smoothstep(.38,.65,uv.y);col=vec4(c,1.);}';
const extractFS='#version 300 es\nprecision mediump float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uPixel;out vec4 col;void main(){vec3 c=(texture(uTex,vUV+uPixel*vec2(-1.,-1.)).rgb+texture(uTex,vUV+uPixel*vec2(1.,-1.)).rgb+texture(uTex,vUV+uPixel*vec2(-1.,1.)).rgb+texture(uTex,vUV+uPixel*vec2(1.,1.)).rgb)*.25;float b=max(c.r,max(c.g,c.b));col=vec4(c*smoothstep(.47,.83,b)*.90,1.);}';
const blurFS='#version 300 es\nprecision mediump float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uStep;out vec4 col;void main(){vec3 c=texture(uTex,vUV).rgb*.227027;c+=(texture(uTex,vUV+uStep*1.384615).rgb+texture(uTex,vUV-uStep*1.384615).rgb)*.316216;c+=(texture(uTex,vUV+uStep*3.230769).rgb+texture(uTex,vUV-uStep*3.230769).rgb)*.070270;col=vec4(c,1.);}';
// Depth-reprojected camera motion blur. It uses actual previous/current camera matrices.
// Scene alpha marks the player car (0.06); reject car pixels and taps so it stays sharp.
const compositeFS='#version 300 es\nprecision highp float;in vec2 vUV;uniform sampler2D uScene,uGlow,uDepth;uniform mat4 uInvVP,uPrevVP;uniform float uMotion,uBoost,uShutter,uHistory;out vec4 col;'+
 'void main(){vec4 base=texture(uScene,vUV);vec2 d=vUV-vec2(.5,.55);float edge=smoothstep(.11,.50,abs(d.x)+.11*abs(d.y));float depth=texture(uDepth,vUV).r;vec2 vel=vec2(0.);if(uHistory>.5&&uMotion>.005&&depth<.99997&&base.a>.55){vec4 world=uInvVP*vec4(vUV*2.-1.,depth*2.-1.,1.);if(abs(world.w)>.000001){vec4 old=uPrevVP*vec4(world.xyz/world.w,1.);if(old.w>.06)vel=vUV-(old.xy/old.w*.5+.5);}}'+
 'vec2 direction=vel*uShutter*(.30+.70*edge)*uMotion;float len=length(direction);float maxLen=.022+.10*edge+.03*uBoost;if(len>maxLen)direction*=maxLen/max(len,.00001);vec3 c=base.rgb;float weight=1.;if(base.a>.55&&length(direction)>.00065){for(int i=1;i<=7;i++){float t=float(i)/7.;vec2 uv=clamp(vUV-direction*t,vec2(.001),vec2(.999));vec4 q=texture(uScene,uv);float w=(1.-t*.65)*smoothstep(.48,.92,q.a);c+=q.rgb*w;weight+=w;}c/=weight;}'+
 'vec3 glow=texture(uGlow,vUV).rgb;float fringe=uBoost*uMotion*edge*.0023;vec2 delta=normalize(d+vec2(.00001))*fringe;glow.r=mix(glow.r,texture(uGlow,clamp(vUV+delta,0.,1.)).r,.65*uBoost);glow.b=mix(glow.b,texture(uGlow,clamp(vUV-delta,0.,1.)).b,.65*uBoost);float vignette=1.-(.095+.10*uBoost*uMotion)*pow(length((vUV-.5)*vec2(1.1,.85)),1.7);c=(c+glow*(.70+.35*uBoost))*vignette;col=vec4(clamp(c,0.,1.),1.);}';
const particleVS='#version 300 es\nlayout(location=0) in vec3 aPos;layout(location=1) in vec4 aData;uniform mat4 uVP;uniform float uH;out vec4 vData;void main(){gl_Position=uVP*vec4(aPos,1.);gl_PointSize=clamp(aData.x*uH/max(gl_Position.w,1.),1.,110.);vData=aData;}';
const particleFS='#version 300 es\nprecision mediump float;in vec4 vData;out vec4 col;void main(){vec2 p=gl_PointCoord-.5;float d=length(p)*2.;float a=pow(max(0.,1.-d*d),1.9)*vData.y;if(a<.004)discard;vec3 c=mix(vec3(.67,.73,.83),vec3(1.,.47,.10),vData.z);if(vData.w>.05){vec3 tint=vData.w<.5?vec3(1.,.50,.14):vData.w<.9?vec3(.38,.78,1.):vec3(.73,.46,1.);c=mix(c,tint,.92);}col=vec4(c,a);}';
function program(gl,vs,fs){const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};const p=gl.createProgram(),v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs);gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
function upload(gl,mesh){const vao=gl.createVertexArray(),buf=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,mesh.a instanceof Float32Array?mesh.a:new Float32Array(mesh.a),gl.STATIC_DRAW);for(const [i,n,o] of [[0,3,0],[1,3,12],[2,3,24],[3,2,36]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,44,o);}gl.bindVertexArray(null);return {vao,buf,count:mesh.a.length/11};}
// Build GPU chunks once, then frustum-cull entire districts and road sections.
export function splitWorld(mesh,cell=112){const src=mesh.a,groups=new Map(),ids=new Uint32Array(src.length/33),chunks=[];for(let i=0,k=0;i<src.length;i+=33,k++){const x=(src[i]+src[i+11]+src[i+22])/3,z=(src[i+2]+src[i+13]+src[i+24])/3,key=Math.floor(x/cell)+','+Math.floor(z/cell);let g=groups.get(key);if(!g){g={id:chunks.length,count:0,cursor:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};groups.set(key,g);chunks.push(g);}g.count+=33;ids[k]=g.id;}
 for(const g of chunks)g.a=new Float32Array(g.count);
 for(let i=0,k=0;i<src.length;i+=33,k++){const g=chunks[ids[k]];for(let j=0;j<33;j++)g.a[g.cursor+j]=src[i+j];g.cursor+=33;for(let v=0;v<3;v++)for(let j=0;j<3;j++){const n=src[i+11*v+j];g.min[j]=Math.min(g.min[j],n);g.max[j]=Math.max(g.max[j],n);}}
 return chunks.map(g=>({a:g.a,center:g.min.map((v,i)=>(v+g.max[i])/2),half:g.min.map((v,i)=>(g.max[i]-v)/2)}));
}
function frustumPlanes(m){return [0,1,2].flatMap(row=>[-1,1].map(sign=>[m[3]+sign*m[row],m[7]+sign*m[row+4],m[11]+sign*m[row+8],m[15]+sign*m[row+12]]));}
export function boundsVisible(planes,center,half){for(const [a,b,c,d] of planes)if(a*center[0]+b*center[1]+c*center[2]+d+Math.abs(a)*half[0]+Math.abs(b)*half[1]+Math.abs(c)*half[2]<0)return false;return true;}
// Road-aware framing: cameras sample the grade under themselves, not just under the car.
function carPose(car,p,visual=true){const relative=wrap(p.yaw-car.yaw);return {pitch:-Math.atan(p.grade*Math.cos(relative))+(visual?car.pitch:0),roll:Math.atan(p.grade*Math.sin(relative))+(visual?car.roll:0)};}
export class Camera {
 constructor(){this.reset();}
 reset(){this.eye=null;this.target=null;this.yaw=null;this.fov=null;this.orbit=0;this.lastPos=null;this.lastMode=null;this.speedFx=0;this.boostFx=0;this.accelFx=0;this.cut=true;}
 update(car,track,dt,mode,aspect=16/9){
  const p=track.at(car.s),speed=car.speed,velYaw=speed>4?Math.atan2(car.vx,car.vz):car.yaw;
  const desired=car.yaw+wrap(velYaw-car.yaw)*.79;
  if(this.yaw===null)this.yaw=desired;
  this.yaw=wrap(this.yaw+wrap(desired-this.yaw)*(1-Math.exp(-6*dt)));
  const yaw=this.yaw,forward=[Math.sin(yaw),0,Math.cos(yaw)],right=[Math.cos(yaw),0,-Math.sin(yaw)],pos=[car.x,p.height,car.z];
  const fast=clamp((speed-9)/54,0,1);this.boostFx=smooth(this.boostFx,clamp(car.boostPower??(car.boosting?1:0),0,1.2),car.boosting?8.5:3.5,dt);this.accelFx=smooth(this.accelFx,clamp(car.ax/11,0,1),5,dt);const boost=this.boostFx;
  this.speedFx=smooth(this.speedFx,motionState(speed,boost,car.ax,mode).strength,7,dt);this.cut=this.lastMode!==mode;
  if(this.cut){this.eye=null;this.target=null;this.lastPos=null;this.lastMode=mode;}
  if(this.lastPos&&this.eye){const delta=sub(pos,this.lastPos);this.eye=add(this.eye,delta);this.target=add(this.target,delta);}this.lastPos=pos;
  const dist=6.65+fast*.64+boost*.94+this.accelFx*.30,ground=(x,z)=>track.nearest(x,z,car.index).height;
  let eye,target,eyeHeight=2.12;
  if(mode==='hood'){eye=add(pos,mul(forward,1.48));eyeHeight=1.18;target=add(pos,mul(forward,25));target[1]=track.at(car.s+23).height+1.2;}
  else if(mode==='side'){eye=add(pos,add(mul(right,6.4),mul(forward,-4.8)));eyeHeight=2.15;target=add(pos,mul(forward,.7));target[1]=p.height+.78;}
  else if(mode==='orbit'){this.orbit+=dt*.24;eye=add(pos,[Math.sin(this.orbit)*6.0,0,Math.cos(this.orbit)*6.0]);eyeHeight=2.55;target=add(pos,[0,.80,0]);}
  else{
   const side=clamp(car.slip*2.7,-1.45,1.45);
   eye=add(pos,add(mul(forward,-dist),mul(right,side)));
   eyeHeight=2.13-fast*.24+boost*.12;
   // Road ahead is visible through crests and dips; do not rotate directly with tire slip.
   const look=track.at(car.s+10+fast*9),ahead=[look.x,look.height+1.13,look.z],heading=add(pos,add(mul(forward,11+fast*6),[0,1.0,0]));
   target=heading.map((v,i)=>lerp(v,ahead[i],.30));target[1]=lerp(p.height+.92,look.height+1.05,.45);
  }
  function confine(v,height,fixHeight){const q=track.nearest(v[0],v[2],car.index),limit=mode==='side'||mode==='orbit'?6.8:6.9;if(Math.abs(q.offset)>limit){v[0]-=q.rx*Math.sign(q.offset)*(Math.abs(q.offset)-limit);v[2]-=q.rz*Math.sign(q.offset)*(Math.abs(q.offset)-limit);}const floor=ground(v[0],v[2]);v[1]=fixHeight?floor+height:clamp(v[1],floor+.9,floor+4.6);return v;}
  confine(eye,eyeHeight,true);
  if(mode!=='hood'&&Math.hypot(eye[0]-pos[0],eye[2]-pos[2])<5.6){const q=track.at(car.s-6.4);eye=[q.x,q.height+eyeHeight,q.z];confine(eye,eyeHeight,true);}
  if(!this.eye){this.eye=eye;this.target=target;}else{
   this.eye=this.eye.map((v,i)=>smooth(v,eye[i],i===1?12:mode==='hood'?16:9.0,dt));
   this.target=this.target.map((v,i)=>smooth(v,target[i],10.0,dt));
  }
  confine(this.eye,eyeHeight,false);
  if(mode!=='hood'&&Math.hypot(this.eye[0]-pos[0],this.eye[2]-pos[2])<5.25){const q=track.at(car.s-6.35);this.eye=[q.x,q.height+eyeHeight,q.z];}
  const shake=car.wallImpact*.09+boost*.014+fast*.005;
  const e=add(this.eye,[Math.sin(car.time*41)*shake,Math.cos(car.time*35)*shake,0]);
  const degrees=mode==='chase'?50+fast*17+boost*7+this.accelFx*1.5:mode==='hood'?55+fast*16+boost*7:mode==='side'?57+fast*7+boost*3:60;
  if(this.fov===null)this.fov=degrees*Math.PI/180;else this.fov=smooth(this.fov,degrees*Math.PI/180,5,dt);
  let aim=this.target.slice();
  if(mode!=='hood'){
   const center=[car.x,p.height+.72,car.z],delta=sub(center,e),cy=Math.atan2(delta[0],delta[2]),ty=Math.atan2(aim[0]-e[0],aim[2]-e[2]);
   const yaw=cy+clamp(wrap(ty-cy),mode==='chase'?-.13:-.085,mode==='chase'?.13:.085);
   const horizontal=Math.max(.2,delta[0]*Math.sin(yaw)+delta[2]*Math.cos(yaw));
   const pitch=Math.atan2(delta[1],horizontal)+Math.atan(Math.tan(this.fov/2)*(mode==='chase'?.27:.035));
   aim=[e[0]+Math.sin(yaw)*16,e[1]+Math.tan(pitch)*16,e[2]+Math.cos(yaw)*16];
  }
  return {eye:e,target:aim,fov:this.fov,vp:matrix(perspective(this.fov,aspect,.10,1150),lookAt(e,aim))};
 }
}
// Scene target plus two quarter-size bloom targets. Capture remains the existing final canvas.
function renderTarget(gl,w,h,depth=false){const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 const fbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);let db=null;if(depth){db=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,db);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,w,h,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,db,0);}
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){gl.deleteTexture(tex);gl.deleteFramebuffer(fbo);if(db)gl.deleteTexture(db);throw Error('Post-processing framebuffer incomplete');}gl.bindFramebuffer(gl.FRAMEBUFFER,null);return {tex,fbo,db,w,h};}
function freeTarget(gl,t){if(!t)return;gl.deleteTexture(t.tex);gl.deleteFramebuffer(t.fbo);if(t.db)gl.deleteTexture(t.db);}
function uniformMap(gl,p,names){return Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(p,k)]));}
export class Renderer {
 constructor(canvas,track){this.canvas=canvas;this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});if(!this.gl)throw Error('WebGL 2 is required');const gl=this.gl;this.p=program(gl,vertexSource,fragSource);this.sky=program(gl,skyVS,skyFS);this.pp=program(gl,particleVS,particleFS);this.extract=program(gl,skyVS,extractFS);this.blur=program(gl,skyVS,blurFS);this.composite=program(gl,skyVS,compositeFS);this.exU=uniformMap(gl,this.extract,['uTex','uPixel']);this.blurU=uniformMap(gl,this.blur,['uTex','uStep']);this.compU=uniformMap(gl,this.composite,['uScene','uGlow','uDepth','uInvVP','uPrevVP','uMotion','uBoost','uShutter','uHistory']);this.u=uniformMap(gl,this.p,['uVP','uModel','uEye','uAlpha','uLocal','uFlameMode','uLights[0]','uTints[0]']);this.targets=null;this.history=null;this.motionStats={active:false,history:false,strength:0,boost:0,shutter:0};this.su=gl.getUniformLocation(this.sky,'uSize');this.pu={vp:gl.getUniformLocation(this.pp,'uVP'),h:gl.getUniformLocation(this.pp,'uH')};this.empty=gl.createVertexArray();this.world=splitWorld(buildCity(track)).map(chunk=>({...upload(gl,chunk),center:chunk.center,half:chunk.half}));this.worldStats={chunks:this.world.length,totalTriangles:this.world.reduce((n,c)=>n+c.count/3,0),visibleChunks:0,visibleTriangles:0};this.car=Object.fromEntries(Object.entries(buildCar()).map(([k,m])=>[k,upload(gl,m)]));this.track=track;this.camera=new Camera();this.particles=[];this.rng=seeded(9283);this.pvao=gl.createVertexArray();this.pbuf=gl.createBuffer();gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferData(gl.ARRAY_BUFFER,900*7*4,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,28,12);gl.bindVertexArray(null);this.pdata=new Float32Array(900*7);this.skids=[];this.skidMesh=null;this.skidDirty=false;this.lastSkid=null;this.spawn=0;}
 reset(){this.camera.reset();this.history=null;this.particles=[];this.skids=[];this.skidDirty=true;this.lastSkid=null;this.spawn=0;this.rng=seeded(9283);}
 resize(w,h){if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;if(this.targets?.scene.w===w&&this.targets?.scene.h===h)return;this.history=null;const gl=this.gl;if(this.targets)for(const t of Object.values(this.targets))freeTarget(gl,t);const gw=Math.max(1,Math.floor(w/4)),gh=Math.max(1,Math.floor(h/4));this.targets={scene:renderTarget(gl,w,h,true),a:renderTarget(gl,gw,gh),b:renderTarget(gl,gw,gh)};}
 post(car,effects,active,view,dt,mode){const gl=this.gl,{scene,a,b}=this.targets;gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.depthMask(false);gl.bindVertexArray(this.empty);gl.activeTexture(gl.TEXTURE0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);gl.viewport(0,0,a.w,a.h);gl.useProgram(this.extract);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(this.exU.uTex,0);gl.uniform2f(this.exU.uPixel,1.4/scene.w,1.4/scene.h);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.useProgram(this.blur);gl.uniform1i(this.blurU.uTex,0);gl.bindFramebuffer(gl.FRAMEBUFFER,b.fbo);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.uniform2f(this.blurU.uStep,1.35/a.w,0);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);gl.bindTexture(gl.TEXTURE_2D,b.tex);gl.uniform2f(this.blurU.uStep,0,1.35/a.h);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,scene.w,scene.h);gl.useProgram(this.composite);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(this.compU.uScene,0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.uniform1i(this.compU.uGlow,1);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,scene.db);gl.uniform1i(this.compU.uDepth,2);
  const inv=inverseMatrix(view.vp),last=this.history,delta=last?Math.hypot(...sub(view.eye,last.eye)):Infinity;
  const valid=!!(active&&effects&&inv&&last&&last.mode===mode&&!this.camera.cut&&delta<12&&car.time>last.time&&dt>0);
  const strength=valid?this.camera.speedFx:0,boost=active&&effects?this.camera.boostFx:0,shutter=valid?clamp((1/38)/Math.max(dt,1/240),.34,3.2):0;
  gl.uniformMatrix4fv(this.compU.uInvVP,false,inv||I());gl.uniformMatrix4fv(this.compU.uPrevVP,false,valid?last.vp:view.vp);
  gl.uniform1f(this.compU.uHistory,valid?1:0);gl.uniform1f(this.compU.uShutter,shutter);gl.uniform1f(this.compU.uMotion,strength);gl.uniform1f(this.compU.uBoost,boost);gl.drawArrays(gl.TRIANGLES,0,3);
  this.history=active&&effects?{vp:view.vp,eye:view.eye.slice(),mode,time:car.time}:null;this.motionStats={active:valid&&strength>.005,history:valid,strength,boost,shutter,fov:view.fov*180/Math.PI};
  gl.activeTexture(gl.TEXTURE0);gl.depthMask(true);
 }
 effects(car,dt,enabled=true){const p=this.track.at(car.s),yaw=car.yaw,s=Math.sin(yaw),c=Math.cos(yaw),rear=(o)=>{const x=car.x-s*1.29+c*o,z=car.z-c*1.29-s*o,q=this.track.nearest(x,z,car.index);return [x,q.height+.25,z];};const rand=this.rng;this.spawn+=dt*(car.smoke*56+(car.boosting?24:0)+car.wallImpact*30);while(this.spawn>=1){this.spawn--;if(!enabled||this.particles.length>=600)continue;const side=rand()>.5?1:-1,q=rear(side*.93),spark=car.wallImpact>.1&&rand()<.42,boost=car.boosting&&rand()<.45;this.particles.push({x:q[0],y:q[1],z:q[2],vx:car.vx*.11+(rand()-.5)*2-s*(boost?12:0),vy:spark?2+rand()*3:.6+rand()*.6,vz:car.vz*.11+(rand()-.5)*2-c*(boost?12:0),age:0,life:spark?.42:boost?.28:.9+rand()*1.3,size:spark?.06:boost?.22:.32+rand()*.24,spark,boost,boostTint:boost?(car.nitroRemaining>0?(car.miniRemaining>0?1:.72):.32):0});}
  for(const p of this.particles){p.age+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vx*=Math.exp(-dt*.8);p.vz*=Math.exp(-dt*.8);if(p.spark)p.vy-=dt*8;}this.particles=this.particles.filter(p=>p.age<p.life);
  if(enabled&&car.smoke>.25&&car.speed>12){const pair=[rear(-.93),rear(.93)].map(q=>[q[0],q[1]-.223,q[2]]);if(!this.lastSkid||Math.hypot(pair[0][0]-this.lastSkid[0][0],pair[0][2]-this.lastSkid[0][2])>.55){if(this.lastSkid){this.skids.push([this.lastSkid,pair]);if(this.skids.length>430)this.skids.shift();this.skidDirty=true;}this.lastSkid=pair;}}else this.lastSkid=null;
 }
 draw(mesh,model=I(),alpha=1){const gl=this.gl;gl.uniformMatrix4fv(this.u.uModel,false,model);gl.uniform1f(this.u.uAlpha,alpha);gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);}
 render(car,dt,mode='chase',effects=true,active=true){const gl=this.gl,w=this.canvas.width,h=this.canvas.height;if(gl.isContextLost())return;const view=this.camera.update(car,this.track,dt,mode,w/h),p=this.track.at(car.s),pose=carPose(car,p),groundPose=carPose(car,p,false),model=transform(car.x,p.height+.035,car.z,car.yaw,pose.pitch,pose.roll);
  if(!this.targets||this.targets.scene.w!==w||this.targets.scene.h!==h)this.resize(w,h);gl.bindFramebuffer(gl.FRAMEBUFFER,this.targets.scene.fbo);gl.viewport(0,0,w,h);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(this.sky);gl.uniform2f(this.su,w,h);gl.bindVertexArray(this.empty);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(this.p);gl.uniformMatrix4fv(this.u.uVP,false,view.vp);gl.uniform3fv(this.u.uEye,view.eye);gl.uniform1f(this.u.uLocal,0);gl.uniform1f(this.u.uFlameMode,0);const planes=frustumPlanes(view.vp);let visibleChunks=0,visibleTriangles=0;for(const chunk of this.world)if(boundsVisible(planes,chunk.center,chunk.half)){this.draw(chunk);visibleChunks++;visibleTriangles+=chunk.count/3;}this.worldStats.visibleChunks=visibleChunks;this.worldStats.visibleTriangles=visibleTriangles;
  if(this.skidDirty){this.skidDirty=false;const mesh=new Mesh();for(const [a,b] of this.skids)for(let i=0;i<2;i++){const q=a[i],r=b[i],v=norm(sub(r,q)),n=[v[2]*.125,0,-v[0]*.125];mesh.quad(add(q,n),add(r,n),sub(r,n),sub(q,n),M(0x1a202b),[0,1,0]);}if(this.skidMesh){gl.deleteBuffer(this.skidMesh.buf);gl.deleteVertexArray(this.skidMesh.vao);}this.skidMesh=upload(gl,mesh);}
  if(effects&&this.skidMesh)this.draw(this.skidMesh);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);this.draw(this.car.shadow,transform(car.x,p.height+.024,car.z,car.yaw,groundPose.pitch,groundPose.roll),.58);gl.depthMask(true);gl.disable(gl.BLEND);
  if(mode!=='hood'){const lights=[],tints=[],i=Math.floor(car.s/this.track.step),tunnel=sectorAt(car.s,this.track.length).id==='tunnel',step=tunnel?5:11;for(const j of [Math.floor(i/step)*step,Math.ceil((i+1)/step)*step])for(const side of [-1,1]){const l=lampAt(this.track,j,side);lights.push(...l.position);tints.push(...l.color);}gl.uniform3fv(this.u['uLights[0]'],new Float32Array(lights));gl.uniform3fv(this.u['uTints[0]'],new Float32Array(tints));gl.uniform1f(this.u.uLocal,1);this.draw(this.car.body,model);for(const side of [-1,1])for(const z of [-1.30,1.27]){const wheel=matrix(model,transform(side*.97,.355,z,z>0?car.steer:0));this.draw(this.car.hubs,wheel);this.draw(this.car.wheels,matrix(wheel,transform(0,0,0,0,car.wheelSpin)));}if(car.brake>.12)this.draw(this.car.brakeLights,model);if(car.boosting&&effects){const f=I(),mini=car.miniRemaining>0,nitro=car.nitroRemaining>0,combo=mini&&nitro;f[10]=(combo?1.22:nitro?1.0:.46)+.07*Math.sin(car.time*32)+.07*this.camera.boostFx;f[14]=-2.31*(1-f[10]);gl.uniform1f(this.u.uFlameMode,combo?2:mini&&!nitro?1:0);this.draw(this.car.flame,matrix(model,f),1);gl.uniform1f(this.u.uFlameMode,0);}}
  if(effects&&this.particles.length){const list=this.particles.slice().sort((a,b)=>Math.hypot(b.x-view.eye[0],b.y-view.eye[1],b.z-view.eye[2])-Math.hypot(a.x-view.eye[0],a.y-view.eye[1],a.z-view.eye[2]));let k=0;for(const p of list){const f=p.age/p.life;this.pdata.set([p.x,p.y,p.z,p.size*(1+f*2.2),(1-f)*(p.spark?.8:p.boost?.7:.24),p.spark?1:0,p.boostTint||0],k);k+=7;}gl.useProgram(this.pp);gl.uniformMatrix4fv(this.pu.vp,false,view.vp);gl.uniform1f(this.pu.h,h);gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.pdata.subarray(0,k));gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.drawArrays(gl.POINTS,0,k/7);gl.depthMask(true);gl.disable(gl.BLEND);}
  this.post(car,effects,active,view,dt,mode);gl.bindVertexArray(null);
 }
}
