// Horizontal rigid-body contact for the 120 Hz race. Height gating prevents deck-to-deck hits.
import {CAR,clamp} from './physics.mjs';
export const BODY=Object.freeze({halfWidth:1.02,halfLength:2.28,height:1.40});
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const axes=c=>[[Math.cos(c.yaw),-Math.sin(c.yaw)],[Math.sin(c.yaw),Math.cos(c.yaw)]];
const radius=(basis,n)=>BODY.halfWidth*Math.abs(dot(basis[0],n))+BODY.halfLength*Math.abs(dot(basis[1],n));
export function carContact(a,b){
 if(Math.abs(a.y-b.y)>=BODY.height)return null;
 const d=[b.x-a.x,b.z-a.z];if(dot(d,d)>25)return null;
 const A=axes(a),B=axes(b);let depth=Infinity,normal=null;
 for(const ax of [...A,...B]){
  const signed=dot(d,ax),overlap=radius(A,ax)+radius(B,ax)-Math.abs(signed);
  if(overlap<=0)return null;
  if(overlap<depth){depth=overlap;normal=signed<0?ax.map(v=>-v):ax;}
 }
 const tangent=[normal[1],-normal[0]],pa=[a.x,a.z],pb=[b.x,b.z];
 const lo=Math.max(dot(pa,tangent)-radius(A,tangent),dot(pb,tangent)-radius(B,tangent));
 const hi=Math.min(dot(pa,tangent)+radius(A,tangent),dot(pb,tangent)+radius(B,tangent));
 const t=(lo+hi)/2,n=(dot(pa,normal)+radius(A,normal)+dot(pb,normal)-radius(B,normal))/2;
 return {depth,normal,tangent,point:[normal[0]*n+tangent[0]*t,normal[1]*n+tangent[1]*t]};
}
const armCross=(r,n)=>r[1]*n[0]-r[0]*n[1];
const ANGULAR_RESPONSE=.42;
const vel=(c,r)=>[c.vx+c.yawRate*r[1],c.vz-c.yawRate*r[0]];
export function solveContact(a,b,c=carContact(a,b)){
 if(!c)return 0;
 const {normal:n,tangent:t,point,depth}=c;
 const ra=[point[0]-a.x,point[1]-a.z],rb=[point[0]-b.x,point[1]-b.z];
 const relative=()=>{const av=vel(a,ra),bv=vel(b,rb);return [bv[0]-av[0],bv[1]-av[1]];};
 const apply=(j,dir)=>{const x=j*dir[0],z=j*dir[1];a.vx-=x/CAR.mass;a.vz-=z/CAR.mass;b.vx+=x/CAR.mass;b.vz+=z/CAR.mass;a.yawRate-=ANGULAR_RESPONSE*armCross(ra,[x,z])/CAR.inertia;b.yawRate+=ANGULAR_RESPONSE*armCross(rb,[x,z])/CAR.inertia;};
 const mass=dir=>2/CAR.mass+ANGULAR_RESPONSE*(armCross(ra,dir)**2+armCross(rb,dir)**2)/CAR.inertia;
 const closing=Math.max(0,-dot(relative(),n));
 if(closing>0){const j=closing/mass(n);apply(j,n);apply(clamp(-dot(relative(),t)/mass(t),-.08*j,.08*j),t);}
 a.yawRate=clamp(a.yawRate,-2.1,2.1);b.yawRate=clamp(b.yawRate,-2.1,2.1);
 // Small split correction instead of teleporting one of the cars.
 const push=Math.min(.18,Math.max(0,depth-.012)*.30);
 a.x-=n[0]*push;a.z-=n[1]*push;b.x+=n[0]*push;b.z+=n[1]*push;
 return closing;
}
