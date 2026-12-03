import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../game/physics.mjs';
import { buildCity } from '../game/renderer.mjs';

// Independent intersection check against the generated pavement and wall triangles.
const track = new Track();
const mesh = buildCity(track).a;
const cross = (a,b) => a[0]*b[2]-a[2]*b[0];
const sub = (a,b) => a.map((v,k)=>v-b[k]);
const at = (a,b,t) => a.map((v,k)=>v+(b[k]-v)*t);
function edge(road,i,side) {
  const p=road.node(i),o=side*p.width/2;
  return [p.x+p.rx*o,p.height,p.z+p.rz*o];
}
function crossings(cut,side) {
  const hits=[];
  for(let i=0;i<cut.count-1;i++){
    const a=edge(cut,i,side),b=edge(cut,i+1,side),d=sub(b,a);
    for(let j=Math.floor(cut.entry/track.step)-8;j<Math.ceil(cut.exit/track.step)+8;j++){
      const p=edge(track,j,cut.side),q=edge(track,j+1,cut.side),e=sub(q,p),den=cross(d,e);
      if(Math.abs(den)<1e-9)continue;
      const r=sub(p,a),t=cross(r,e)/den,u=cross(r,d)/den;
      if(t>=0&&t<=1&&u>=0&&u<=1)hits.push({cut:i+t,main:j+u,point:at(p,q,u)});
    }
  }
  return hits;
}
const asphalt=[],walls=[];
for(let i=0;i<mesh.length;i+=11){
  if(mesh[i+9]===-1)asphalt.push([mesh[i],mesh[i+1],mesh[i+2]]);
}
for(let i=0;i<mesh.length;i+=33){
  if(Math.abs(mesh[i+9]-.18)<1e-8 && Math.abs(mesh[i+6]-85/255)<1e-8 &&
     Math.abs(mesh[i+7]-98/255)<1e-8 && Math.abs(mesh[i+8]-112/255)<1e-8){
    walls.push([(mesh[i]+mesh[i+11]+mesh[i+22])/3,
                (mesh[i+1]+mesh[i+12]+mesh[i+23])/3,
                (mesh[i+2]+mesh[i+13]+mesh[i+24])/3]);
  }
}
for(const cut of track.branches) test('seam mesh and clear junction mouths: '+cut.id,()=>{
  const outer=crossings(cut,cut.side),inner=crossings(cut,-cut.side);
  assert.ok(outer.length>=2&&inner.length>=2);
  const seams=[outer[0],inner[0],inner.at(-1),outer.at(-1)];
  for(const seam of seams){
    assert.ok(asphalt.some(p=>Math.hypot(...sub(p,seam.point))<1e-6),
      'pavement must include exact 3D seam vertex');
  }
  for(const [lo,hi] of [[seams[0].main,seams[1].main],[seams[2].main,seams[3].main]]){
    assert.ok(hi>lo);
    for(let j=Math.floor(lo);j<Math.ceil(hi);j++){
      const p=edge(track,j,cut.side),q=edge(track,j+1,cut.side),d=sub(q,p);
      const length2=d[0]**2+d[2]**2;
      for(const c of walls){
        const r=sub(c,p),t=(r[0]*d[0]+r[2]*d[2])/length2;
        if(t<=0||t>=1||j+t<=lo+1e-6||j+t>=hi-1e-6)continue;
        const z=at(p,q,t);
        assert.ok(Math.hypot(c[0]-z[0],c[2]-z[2])>1e-6||c[1]<z[1]||c[1]>z[1]+1.1,
          'wall triangle must not cross open shortcut mouth');
      }
    }
  }
});
