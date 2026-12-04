// Contact history on the body, in vehicle-local metres. This is cosmetic wear:
// it never changes grip, forces, HP, ranking or the driver's controls.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const BODY_DAMAGE_LIMIT=10;
export const freshBodyDamage=()=>({version:1,patches:[]});

export function readBodyDamage(value){
 if(value===undefined)return freshBodyDamage();
 if(!value||value.version!==1||!Array.isArray(value.patches)||value.patches.length>BODY_DAMAGE_LIMIT)throw Error('Invalid body damage');
 const panels=new Set(),patches=value.patches.map(p=>{
  if(!p||!Number.isInteger(p.panel)||p.panel<0||p.panel>=BODY_DAMAGE_LIMIT||panels.has(p.panel)||
   ![p.x,p.y,p.z,p.wear,p.dent].every(Number.isFinite)||Math.abs(p.x)>1.24||p.y<.1||p.y>1.05||Math.abs(p.z)>2.4||
   p.wear<0||p.wear>1||p.dent<0||p.dent>1)throw Error('Invalid body damage patch');
  panels.add(p.panel);return {panel:p.panel,x:p.x,y:p.y,z:p.z,wear:p.wear,dent:p.dent};
 });
 return {version:1,patches};
}

export function damageNormal(panel){
 return panel<3?[-1,0,0]:panel<6?[1,0,0]:panel===6?[0,0,1]:panel===7?[0,0,-1]:[0,-1,0];
}

// One mark per physical panel keeps saves and GPU work bounded. Sliding can
// lengthen an existing scrape, while another side stays visibly untouched.
export function applyBodyContact(car,event,dt){
 if(event.type!=='surface-contact'||!['car','barrier','ground'].includes(event.surface)||
  !Array.isArray(event.point)||event.point.length!==3||!event.point.every(Number.isFinite))return;
 const impact=clamp(event.normalSpeed??0,0,35),slide=clamp(event.slipSpeed??0,0,110);
 if(impact<=.35&&slide<=1.5)return;
 const sx=Math.sin(car.yaw),cx=Math.cos(car.yaw),dx=event.point[0]-car.x,dz=event.point[2]-car.z;
 let x=dx*cx-dz*sx,z=dx*sx+dz*cx,y=clamp(event.point[1]-car.y-.035,.2,.9),panel;
 if(event.surface==='ground'&&event.landingNose===true){
  panel=6;x=clamp(x,-.93,.93);z=2.22;y=.23;
 }else if(event.surface==='ground'){
  panel=z>=0?8:9;x=clamp(x,-.88,.88);z=clamp(z,-2.29,2.29);y=.205;
 }else if(Math.abs(x)/1.0>=Math.abs(z)/2.22){
  const side=x>=0?1:-1;panel=(side<0?0:3)+(z<-.72?0:z>.72?2:1);x=side*1.01;z=clamp(z,-2.12,2.12);
 }else{panel=z>=0?6:7;x=clamp(x,-.93,.93);z=Math.sign(z)*2.22;}
 const state=car.bodyDamage??freshBodyDamage();car.bodyDamage=state;
 let patch=state.patches.find(p=>p.panel===panel);
 if(!patch){patch={panel,x,y,z,wear:0,dent:0};state.patches.push(patch);state.patches.sort((a,b)=>a.panel-b.panel);}
 const duration=clamp(dt,0,.1),hit=clamp((impact-.35)*.09,0,.65);
 // Mild real door contact is visible even with 98 HP. Damage is not tied to
 // a near-wreck threshold. Sustained grinding exposes a broad metal streak.
 const wear=hit+clamp((slide-1.5)*.025,0,1.5)*duration;
 const locationWeight=clamp(wear/(patch.wear+wear||1),0,1);
 patch.x+=(x-patch.x)*locationWeight;patch.y+=(y-patch.y)*locationWeight;patch.z+=(z-patch.z)*locationWeight;
 patch.wear=clamp(patch.wear+wear,0,1);
 patch.dent=clamp(Math.max(patch.dent,(impact-1.2)*.075)+Math.max(0,event.depth??0)*duration*.3,0,1);
}

// The same finite patch data drives deformation and exposed-metal shading.
export function bodyDamageUniforms(car){
 const points=new Float32Array(BODY_DAMAGE_LIMIT*4),normals=new Float32Array(BODY_DAMAGE_LIMIT*4),patches=car.bodyDamage?.patches??[];
 patches.slice(0,BODY_DAMAGE_LIMIT).forEach((p,i)=>{
  points.set([p.x,p.y,p.z,p.wear],i*4);normals.set([...damageNormal(p.panel),p.dent],i*4);
 });
 return {count:Math.min(patches.length,BODY_DAMAGE_LIMIT),points,normals};
}
