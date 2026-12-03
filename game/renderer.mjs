import {clamp,lerp,wrap,smooth,seeded,ROAD_WIDTH,TAU} from './physics.mjs';

const V=(x=0,y=0,z=0)=>[x,y,z],sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,t)=>a.map(v=>v*t),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/(Math.hypot(...a)||1));
const I=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
function matrix(a,b){const m=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)m[c*4+r]+=a[k*4+r]*b[c*4+k];return m;}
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
 const body=new Mesh(),wheels=new Mesh(),hubs=new Mesh(),shadow=new Mesh(),flame=new Mesh();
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
 for(const s of [-1,1])for(let j=0;j<10;j++){const a=j*TAU/10,b=(j+1)*TAU/10;flame.tri([s*.68+.085*Math.cos(a),.28+.055*Math.sin(a),-2.31],[s*.68+.085*Math.cos(b),.28+.055*Math.sin(b),-2.31],[s*.68,.28,-3.25],M(0x47bcff,.1,3.0));}
 return {body,wheels,hubs,shadow,flame};
}
function groundPoint(p,o,h=0){return [p.x+p.rx*o,p.height+h,p.z+p.rz*o];}
function strip(m,a,b,l,r,h,mat){m.quad(groundPoint(a,l,h),groundPoint(b,l,h),groundPoint(b,r,h),groundPoint(a,r,h),mat,[0,1,0]);}
export function buildCity(track){
 const m=new Mesh(),rng=seeded(65181),road=M(0x343e50,-1),sidewalk=M(0x293342),curbA=M(0xd0dbe5),curbB=M(0xb82e50),lane=M(0x9ba9bb,.1,.12),edge=M(0x59bdde,.2,.42),wall=M(0x384656,.4),steel=M(0x536477,.55),ground=M(0x15202c);
 m.box(0,-.8,0,1250,1,1250,ground);
 for(let i=0;i<track.count;i++){const a=track.node(i),b=track.node(i+1);strip(m,a,b,-8,8,0,road);
  for(const s of [-1,1]){const l=s<0?-11.3:8,r=s<0?-8:11.3;strip(m,a,b,l,r,.13,sidewalk);strip(m,a,b,s<0?-8.1:7.8,s<0?-7.8:8.1,.025,i%6<3?curbA:curbB);strip(m,a,b,s*7.28-.055,s*7.28+.055,.017,edge);
   const barrier=s*8.8;const q1=groundPoint(a,barrier,.15),q2=groundPoint(b,barrier,.15),q3=groundPoint(b,barrier,.72),q4=groundPoint(a,barrier,.72);m.quad(q1,q2,q3,q4,wall);m.quad(groundPoint(a,barrier-.07,.72),groundPoint(b,barrier-.07,.72),groundPoint(b,barrier+.07,.72),groundPoint(a,barrier+.07,.72),steel,[0,1,0]);
   if(i%3===0){const q=groundPoint(a,barrier,.47);m.box(...q,.16,.75,.18,steel,a.yaw);}
  }
  if(i%8<4)for(const o of [-2.65,2.65])strip(m,a,b,o-.045,o+.045,.012,lane);
  if(i%15===0){for(const s of [-1,1]){const p=groundPoint(a,s*10.6,3.9);m.box(...p,.12,7.4,.12,steel);const arm=groundPoint(a,s*9.65,7.65);m.box(...arm,2.15,.13,.13,steel,a.yaw);const light=groundPoint(a,s*8.65,7.52);m.box(...light,.64,.12,.37,M(i%30===0?0xa8e8ff:0xffdca8,.25,1.65),a.yaw);
   // Soft baked spill on the asphalt near each lamp, using subdued emissive strips.
   for(let j=0;j<7;j++){const a1=track.node(i+j-3),b1=track.node(i+j-2);const f=1-Math.abs(j-3)/4;strip(m,a1,b1,s*6-.5*f,s*6+.5*f,.009,M(i%30===0?0x3c586a:0x554c49,-1,.025));}
  }}
  if(i%24===0&&Math.abs(a.curve)>.011){const s=-Math.sign(a.curve),p=groundPoint(a,s*10.2,1.8);m.box(...p,1.1,.76,.13,trim,a.yaw);for(let j=-1;j<=1;j++){const q=groundPoint(a,s*10.2+j*.28,1.8);m.box(...q,.13,.46,.15,M(0xffaa45,.1,.8),a.yaw);}}
 }
 // Starting line and start gantry.
 for(let j=0;j<16;j++){const a=track.at(1),b=track.at(2),c=track.at(3);strip(m,a,b,-8+j,-7+j,.035,j%2?trim:whiteLight);strip(m,b,c,-8+j,-7+j,.035,j%2?whiteLight:trim);}
 const start=track.at(1);for(const s of [-1,1]){m.box(...groundPoint(start,s*9.5,4.5),.65,8.7,.65,carbon,start.yaw);m.box(...groundPoint(start,s*9.5,4.5),.12,8,.69,M(0x29c1ff,.1,1.7),start.yaw);}
 m.box(...groundPoint(start,0,8.55),20,1.1,.75,carbon,start.yaw);m.box(...groundPoint(start,0,8.1),19,.09,.79,M(0x29c1ff,.1,2),start.yaw);for(let i=-3;i<=3;i++)m.box(...groundPoint(start,i*1.35,8.5),.75,.35,.82,M(i%2?0xe33550:0x4fceff,.1,1.7),start.yaw);
 // Tunnel / underpass with lit ribs, built along an actual section of the circuit.
 for(let s=758;s<824;s+=3){const a=track.at(s),b=track.at(s+3);for(const side of [-1,1]){m.quad(groundPoint(a,side*11,.1),groundPoint(b,side*11,.1),groundPoint(b,side*11,10),groundPoint(a,side*11,10),M(0x303c4c));strip(m,a,b,side*9.7-.11,side*9.7+.11,9.6,M(0xb2e7ff,.1,1.7));}strip(m,a,b,-11,11,10.1,M(0x242d3b));if(Math.round(s)%9===2)m.box(...groundPoint(a,0,9.75),22,.42,.42,steel,a.yaw);}
 // Buildings are placed outside the track envelope. Windows are real emissive geometry.
 for(let x=-336;x<=336;x+=42){for(let z=-336;z<=336;z+=42){const bx=x+(rng()-.5)*10,bz=z+(rng()-.5)*10,w=12+rng()*12,d=12+rng()*13;if(track.nearest(bx,bz,0,true).distance<Math.hypot(w,d)/2+15||rng()<.12)continue;const h=11+Math.pow(rng(),1.8)*91,base=M([0x293345,0x263040,0x303b4b,0x252c3c,0x343948][Math.floor(rng()*5)],.13);m.box(bx,h/2-.25,bz,w,h,d,base);m.box(bx,h-.05,bz,w+1,.45,d+1,steel);if(rng()>.4){m.box(bx,h+1.8,bz,w*.54,3.8,d*.52,base);m.box(bx,h+4,bz,.16,2,.16,steel);m.box(bx,h+5.1,bz,.24,.2,.24,redLight);}
  const palette=[M(0xffc477,.05,.62),M(0x70b0df,.05,.52),M(0x293749,.05,.02),M(0xb7d2e9,.05,.38)];const floors=Math.min(22,Math.floor(h/3.6));
  for(let floor=0;floor<floors;floor++){const yy=2.5+floor*3.6;for(let k=0;k<Math.floor(w/3);k++){const xx=bx-w/2+1.6+k*3;const mat=palette[rng()<.39?2:Math.floor(rng()*4)];for(const side of [-1,1]){const zz=bz+side*(d/2+.025);m.quad([xx-.725,yy-.725,zz],[xx+.725,yy-.725,zz],[xx+.725,yy+.725,zz],[xx-.725,yy+.725,zz],mat,[0,0,side]);}}
  for(let k=0;k<Math.floor(d/3);k++){const zz=bz-d/2+1.6+k*3;const mat=palette[rng()<.39?2:Math.floor(rng()*4)];for(const side of [-1,1]){const xx=bx+side*(w/2+.025);m.quad([xx,yy-.725,zz-.725],[xx,yy-.725,zz+.725],[xx,yy+.725,zz+.725],[xx,yy+.725,zz-.725],mat,[side,0,0]);}}}
  if(rng()<.29){const neon=M(rng()<.5?0xef4b92:0x47d1ff,.1,1.45);m.box(bx-w/2+.14,h*.52,bz+d/2+.05,.18,h*.78,.13,neon);m.box(bx+w/2-.14,h*.52,bz+d/2+.05,.18,h*.78,.13,neon);m.box(bx,h*.94,bz+d/2+.06,w*.85,.18,.14,neon);}
 }}
 return m;
}

const vertexSource='#version 300 es\n'+
 'layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNorm;layout(location=2) in vec3 aColor;layout(location=3) in vec2 aMat;uniform mat4 uVP,uModel;out vec3 vP,vN,vC;out vec2 vM;void main(){vec4 p=uModel*vec4(aPos,1.);vP=p.xyz;vN=normalize(mat3(uModel)*aNorm);vC=aColor;vM=aMat;gl_Position=uVP*p;}';
const fragSource='#version 300 es\nprecision highp float;in vec3 vP,vN,vC;in vec2 vM;uniform vec3 uEye;uniform float uAlpha;out vec4 outColor;'+
 'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}void main(){vec3 n=normalize(vN),v=normalize(uEye-vP);vec3 l=normalize(vec3(-.4,.9,.32));float nd=max(dot(n,l),0.);float sky=.40+.33*max(n.y,0.);float metal=max(vM.x,0.);vec3 c=vC*(sky+nd*.63);vec3 refl=reflect(-v,n);float band=pow(max(0.,sin(refl.x*8.+refl.z*4.+1.4)),6.);float fres=pow(1.-max(dot(n,v),0.),3.);float spec=pow(max(dot(n,normalize(l+v)),0.),mix(24.,78.,metal));c+=vec3(.32,.52,.78)*(fres*.21+band*metal*.19)+spec*vec3(.82,.91,1.)*(.10+metal*.66);'+
 'if(vM.x<-.5){float grain=hash(floor(vP.xz*85.));float wet=pow(max(0.,sin(vP.x*.17+vP.z*.055)),9.);c=vC*(.64+grain*.13)+vec3(.035,.075,.12)*wet*(.2+.8*fres);}c+=vC*vM.y;float dist=length(uEye-vP);float fog=1.-exp(-dist*.0062);vec3 mist=vec3(.075,.105,.17);c=mix(c,mist,clamp(fog,0.,.93));c=c/(1.+c*.38);outColor=vec4(c,uAlpha);}';
const skyVS='#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}';
const skyFS='#version 300 es\nprecision highp float;uniform vec2 uSize;out vec4 col;void main(){vec2 uv=gl_FragCoord.xy/uSize;vec3 c=mix(vec3(.12,.15,.24),vec3(.018,.033,.085),smoothstep(.05,.88,uv.y));float glow=exp(-pow((uv.x-.55)*1.7,2.)-pow((uv.y-.34)*7.,2.));c+=vec3(.043,.017,.043)*glow;col=vec4(c,1.);}';
const particleVS='#version 300 es\nlayout(location=0) in vec3 aPos;layout(location=1) in vec4 aData;uniform mat4 uVP;uniform float uH;out vec4 vData;void main(){gl_Position=uVP*vec4(aPos,1.);gl_PointSize=clamp(aData.x*uH/max(gl_Position.w,1.),1.,110.);vData=aData;}';
const particleFS='#version 300 es\nprecision mediump float;in vec4 vData;out vec4 col;void main(){vec2 p=gl_PointCoord-.5;float d=length(p)*2.;float a=pow(max(0.,1.-d*d),1.9)*vData.y;if(a<.004)discard;vec3 c=mix(vec3(.67,.73,.83),vec3(1.,.47,.10),vData.z);c=mix(c,vec3(.38,.78,1.),vData.w);col=vec4(c,a);}';
function program(gl,vs,fs){const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};const p=gl.createProgram(),v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs);gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
function upload(gl,mesh){const vao=gl.createVertexArray(),buf=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh.a),gl.STATIC_DRAW);for(const [i,n,o] of [[0,3,0],[1,3,12],[2,3,24],[3,2,36]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,44,o);}gl.bindVertexArray(null);return {vao,buf,count:mesh.a.length/11};}
export class Camera {
 constructor(){this.reset();}
 reset(){this.eye=null;this.target=null;this.yaw=null;this.fov=1;this.orbit=0;this.lastPos=null;this.lastMode=null;}
 update(car,track,dt,mode,aspect){const p=track.at(car.s),speed=car.speed,velYaw=speed>4?Math.atan2(car.vx,car.vz):car.yaw,desired=car.yaw+wrap(velYaw-car.yaw)*.69;if(this.yaw===null)this.yaw=desired;this.yaw=wrap(this.yaw+wrap(desired-this.yaw)*(1-Math.exp(-4.8*dt)));const yaw=this.yaw,forward=[Math.sin(yaw),0,Math.cos(yaw)],right=[Math.cos(yaw),0,-Math.sin(yaw)],pos=[car.x,p.height,car.z];let eye,target;
  if(this.lastMode!==mode){this.eye=null;this.target=null;this.lastPos=null;this.lastMode=mode;}if(this.lastPos&&this.eye){const delta=sub(pos,this.lastPos);this.eye=add(this.eye,delta);this.target=add(this.target,delta);}this.lastPos=pos;const portrait=aspect<.9,dist=(portrait?7.0:7.8)+speed*.023;
  if(mode==='hood'){eye=add(pos,add(mul(forward,1.35),[0,1.25,0]));target=add(pos,add(mul(forward,24),[0,1.6,0]));}
  else if(mode==='side'){eye=add(pos,add(mul(right,6.6),add(mul(forward,-5),[0,2.7,0])));target=add(pos,add(mul(forward,4),[0,1.0,0]));}
  else if(mode==='orbit'){this.orbit+=dt*.25;eye=add(pos,[Math.sin(this.orbit)*7,3.1,Math.cos(this.orbit)*7]);target=add(pos,[0,.72,0]);}
  else{eye=add(pos,add(mul(forward,-dist),add(mul(right,clamp(car.slip*2.2,-1.2,1.2)),[0,portrait?3.5:3.0,0])));target=add(pos,add(mul(forward,portrait?7.0:9.5),[0,1.0,0]));}
  // Keep the camera above the road; avoid scraping roadside walls in close chase.
  if(mode==='chase'){const q=track.nearest(eye[0],eye[2],car.index);if(Math.abs(q.offset)>7){eye[0]-=q.rx*Math.sign(q.offset)*(Math.abs(q.offset)-7);eye[2]-=q.rz*Math.sign(q.offset)*(Math.abs(q.offset)-7);}}
  if(!this.eye){this.eye=eye;this.target=target;}else{this.eye=this.eye.map((v,i)=>smooth(v,eye[i],mode==='hood'?15:7.5,dt));this.target=this.target.map((v,i)=>smooth(v,target[i],9,dt));}
  const shake=car.wallImpact*.08+(car.boosting?.025:0);const e=add(this.eye,[Math.sin(car.time*41)*shake,Math.cos(car.time*35)*shake,0]);const degrees=(portrait?62:48)+(speed/78)*10+(car.boosting?7:0);this.fov=smooth(this.fov,degrees*Math.PI/180,4,dt);return {eye:e,vp:matrix(perspective(this.fov,aspect),lookAt(e,this.target))};
 }
}
export class Renderer {
 constructor(canvas,track){this.canvas=canvas;this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});if(!this.gl)throw Error('WebGL 2 is required');const gl=this.gl;this.p=program(gl,vertexSource,fragSource);this.sky=program(gl,skyVS,skyFS);this.pp=program(gl,particleVS,particleFS);this.u=Object.fromEntries(['uVP','uModel','uEye','uAlpha'].map(k=>[k,gl.getUniformLocation(this.p,k)]));this.su=gl.getUniformLocation(this.sky,'uSize');this.pu={vp:gl.getUniformLocation(this.pp,'uVP'),h:gl.getUniformLocation(this.pp,'uH')};this.empty=gl.createVertexArray();this.world=upload(gl,buildCity(track));this.car=Object.fromEntries(Object.entries(buildCar()).map(([k,m])=>[k,upload(gl,m)]));this.track=track;this.camera=new Camera();this.particles=[];this.rng=seeded(9283);this.pvao=gl.createVertexArray();this.pbuf=gl.createBuffer();gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferData(gl.ARRAY_BUFFER,900*7*4,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,28,12);gl.bindVertexArray(null);this.pdata=new Float32Array(900*7);this.skids=[];this.skidMesh=null;this.skidDirty=false;this.lastSkid=null;this.spawn=0;}
 reset(){this.camera.reset();this.particles=[];this.skids=[];this.skidDirty=true;this.lastSkid=null;this.spawn=0;this.rng=seeded(9283);}
 resize(w,h){if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;}
 effects(car,dt,enabled=true){const p=this.track.at(car.s),yaw=car.yaw,s=Math.sin(yaw),c=Math.cos(yaw),rear=(o)=>[car.x-s*1.29+c*o,p.height+.25,car.z-c*1.29-s*o];const rand=this.rng;this.spawn+=dt*(car.smoke*56+(car.boosting?24:0)+car.wallImpact*30);while(this.spawn>=1){this.spawn--;if(!enabled||this.particles.length>=600)continue;const side=rand()>.5?1:-1,q=rear(side*.93),spark=car.wallImpact>.1&&rand()<.42,boost=car.boosting&&rand()<.45;this.particles.push({x:q[0],y:q[1],z:q[2],vx:car.vx*.11+(rand()-.5)*2-s*(boost?12:0),vy:spark?2+rand()*3:.6+rand()*.6,vz:car.vz*.11+(rand()-.5)*2-c*(boost?12:0),age:0,life:spark?.42:boost?.28:.9+rand()*1.3,size:spark?.06:boost?.22:.32+rand()*.24,spark,boost});}
  for(const p of this.particles){p.age+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vx*=Math.exp(-dt*.8);p.vz*=Math.exp(-dt*.8);if(p.spark)p.vy-=dt*8;}this.particles=this.particles.filter(p=>p.age<p.life);
  if(enabled&&car.smoke>.25&&car.speed>12){const pair=[rear(-.93),rear(.93)].map(q=>[q[0],p.height+.025,q[2]]);if(!this.lastSkid||Math.hypot(pair[0][0]-this.lastSkid[0][0],pair[0][2]-this.lastSkid[0][2])>.55){if(this.lastSkid){this.skids.push([this.lastSkid,pair]);if(this.skids.length>430)this.skids.shift();this.skidDirty=true;}this.lastSkid=pair;}}else this.lastSkid=null;
 }
 draw(mesh,model=I(),alpha=1){const gl=this.gl;gl.uniformMatrix4fv(this.u.uModel,false,model);gl.uniform1f(this.u.uAlpha,alpha);gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);}
 render(car,dt,mode='chase',effects=true){const gl=this.gl,w=this.canvas.width,h=this.canvas.height;if(gl.isContextLost())return;const view=this.camera.update(car,this.track,dt,mode,w/h),p=this.track.at(car.s),model=transform(car.x,p.height+.035,car.z,car.yaw,car.pitch,car.roll);
  gl.viewport(0,0,w,h);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(this.sky);gl.uniform2f(this.su,w,h);gl.bindVertexArray(this.empty);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(this.p);gl.uniformMatrix4fv(this.u.uVP,false,view.vp);gl.uniform3fv(this.u.uEye,view.eye);this.draw(this.world);
  if(this.skidDirty){this.skidDirty=false;const mesh=new Mesh();for(const [a,b] of this.skids)for(let i=0;i<2;i++){const q=a[i],r=b[i],v=norm(sub(r,q)),n=[v[2]*.125,0,-v[0]*.125];mesh.quad(add(q,n),add(r,n),sub(r,n),sub(q,n),M(0x1a202b),[0,1,0]);}if(this.skidMesh){gl.deleteBuffer(this.skidMesh.buf);gl.deleteVertexArray(this.skidMesh.vao);}this.skidMesh=upload(gl,mesh);}
  if(effects&&this.skidMesh)this.draw(this.skidMesh);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);this.draw(this.car.shadow,transform(car.x,p.height+.018,car.z,car.yaw),.58);gl.depthMask(true);gl.disable(gl.BLEND);
  if(mode!=='hood'){this.draw(this.car.body,model);for(const side of [-1,1])for(const z of [-1.30,1.27]){const wheel=matrix(model,transform(side*.97,.355,z,z>0?car.steer:0));this.draw(this.car.hubs,wheel);this.draw(this.car.wheels,matrix(wheel,transform(0,0,0,0,car.wheelSpin)));}if(car.boosting&&effects)this.draw(this.car.flame,model,1);}
  if(effects&&this.particles.length){const list=this.particles.slice().sort((a,b)=>Math.hypot(b.x-view.eye[0],b.y-view.eye[1],b.z-view.eye[2])-Math.hypot(a.x-view.eye[0],a.y-view.eye[1],a.z-view.eye[2]));let k=0;for(const p of list){const f=p.age/p.life;this.pdata.set([p.x,p.y,p.z,p.size*(1+f*2.2),(1-f)*(p.spark?.8:p.boost?.7:.24),p.spark?1:0,p.boost?1:0],k);k+=7;}gl.useProgram(this.pp);gl.uniformMatrix4fv(this.pu.vp,false,view.vp);gl.uniform1f(this.pu.h,h);gl.bindVertexArray(this.pvao);gl.bindBuffer(gl.ARRAY_BUFFER,this.pbuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.pdata.subarray(0,k));gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.drawArrays(gl.POINTS,0,k/7);gl.depthMask(true);gl.disable(gl.BLEND);}
  gl.bindVertexArray(null);
 }
}
