import {clamp, lerp, wrap, cutSpine} from './neon-rush.mjs';
import {getTrackDefinition} from './tracks.mjs';

class Road {
  constructor(id, spine, closed, profile) {
    this.id = id;
    this.closed = closed;
    const distances = [0];
    for (let i = 1; i < spine.length; i++) {
      const a = spine[i - 1], b = spine[i];
      distances.push(distances[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    this.length = distances.at(-1);
    const intervals = Math.ceil(this.length / 1.8);
    this.step = this.length / intervals;
    this.count = intervals + Number(!closed);
    this.nodes = [];
    this.links = [];
    let j = 0;
    for (let i = 0; i < this.count; i++) {
      const s = i * this.step;
      while (j < spine.length - 2 && distances[j + 1] <= s) j++;
      const t = (s - distances[j]) / (distances[j + 1] - distances[j] || 1);
      this.nodes.push({s, x:lerp(spine[j].x, spine[j+1].x, t), z:lerp(spine[j].z, spine[j+1].z, t), ...profile(s, this.length)});
    }
    for (let i = 0; i < this.count; i++) {
      const p = this.nodes[i], a = this.node(i-1), b = this.node(i+1);
      p.yaw = Math.atan2(b.x-a.x, b.z-a.z);
      p.rx = Math.cos(p.yaw);
      p.rz = -Math.sin(p.yaw);
      p.grade = (b.height-a.height) / (closed ? 2*this.step : b.s-a.s);
    }
    for (let i = 0; i < this.count; i++) {
      const p = this.nodes[i], a = this.node(i-3), b = this.node(i+3);
      p.curve = wrap(b.yaw-a.yaw) / (closed ? 6*this.step : b.s-a.s);
      p.speed = Math.min(84, Math.sqrt((p.width<10?18.4:21.5)*p.grip / Math.max(.0004, Math.abs(p.curve))));
    }
    for (let k = 0; k < (closed ? 2 : 1); k++) {
      for (let i = this.count-1; i >= 0; i--) this.limitSpeed(i, i+1, 11.5);
      for (let i = 0; i < this.count; i++) this.limitSpeed(i, i-1, 12.5);
    }
  }
  limitSpeed(i, from, acceleration) {
    const p = this.nodes[i], q = this.node(from);
    p.speed = Math.min(p.speed, Math.sqrt(q.speed*q.speed + 2*acceleration*this.step));
  }
  node(i) {
    if (i >= 0 && i < this.count) return this.nodes[i];
    return this.nodes[this.closed ? (i % this.count + this.count) % this.count : clamp(i, 0, this.count-1)];
  }
  at(s) {
    if (s < 0 || s >= this.length) s = this.closed ? (s % this.length + this.length) % this.length : clamp(s, 0, this.length);
    const f = s/this.step, i = Math.floor(f), a = this.node(i), b = this.node(i+1), t = f-i;
    const yaw = a.yaw + wrap(b.yaw-a.yaw)*t;
    return {s, x:lerp(a.x,b.x,t), z:lerp(a.z,b.z,t), yaw, rx:Math.cos(yaw), rz:-Math.sin(yaw),
      height:lerp(a.height,b.height,t), grade:lerp(a.grade,b.grade,t), width:lerp(a.width,b.width,t),
      grip:lerp(a.grip,b.grip,t), curve:lerp(a.curve,b.curve,t), speed:lerp(a.speed,b.speed,t)};
  }
  nearest(x, z, hint=0, global=false, span=this.closed?40:7) {
    let best = Infinity, index = hint;
    const lo = global ? 0 : hint-span, hi = global ? this.count-1 : hint+span;
    for (let i = lo; i <= hi; i++) {
      const p = this.node(i), d = (p.x-x)**2 + (p.z-z)**2;
      if (d < best) { best = d; index = i; }
    }
    const p = this.node(index);
    index = Math.round(p.s / this.step);
    const along = (x-p.x)*Math.sin(p.yaw) + (z-p.z)*Math.cos(p.yaw);
    const q = this.at(p.s + clamp(along, -this.step, this.step));
    q.index = index;
    q.roadId = this.id;
    q.offset = (x-q.x)*q.rx + (z-q.z)*q.rz;
    q.distance = Math.hypot(x-q.x, z-q.z);
    q.beyond = !this.closed && (p.s+along < 0 || p.s+along > this.length);
    return q;
  }
  estimateTime(start, end) {
    let time = 0;
    for (let s=start; s<end; s+=3) time += Math.min(3, end-s) / this.at(s).speed;
    return time;
  }
}

export class Track extends Road {
  constructor(trackId='neon-rush', definitionOverride=null) {
    const registered=getTrackDefinition(trackId),definition=definitionOverride??registered;
    super('main', definition.spine(), true, (s, length) => ({
      height:definition.height(s, length), width:definition.width(s), grip:definition.grip(s)
    }));
    this.trackId=definition.id;this.version=definition.version;this.name=definition.name;this.title=definition.title;this.surface=definition.surface??'asphalt';
    this.sectors=definition.sectors.map(s=>({...s,end:Math.min(s.end,this.length)}));
    this.pads=definition.pads;this.island=definition.island;this.jump=definition.jump;
    this.environment=definition.environment;this.cameras=definition.cameras;this.landmarks=definition.landmarks;
    this.branches = definition.cuts.map(cut => {
      const spine=cutSpine(this,cut);
      if(cut.weave||cut.bulge){
        const a=spine[0],b=spine.at(-1),distance=Math.hypot(b.x-a.x,b.z-a.z),rx=(b.z-a.z)/distance,rz=-(b.x-a.x)/distance;
        for(let i=0;i<spine.length;i++){const t=i/(spine.length-1),offset=(cut.bulge??0)*Math.sin(Math.PI*t)**2+(cut.weave??0)*Math.sin(Math.PI*t)**2*Math.sin(2*Math.PI*t);spine[i].x+=rx*offset;spine[i].z+=rz*offset;}
      }
      const road = new Road(cut.id, spine, false, (s, len) => ({
        height:this.at(lerp(cut.entry, cut.exit, s/len)).height, width:cut.width, grip:cut.grip
      }));
      Object.assign(road, cut);
      road.surface=cut.surface??'asphalt';
      // At a fork, both overlapping surfaces report the same race station.
      // Across the isolated middle, interpolate between the two junctions.
      let lastStation=cut.entry;
      for(const node of road.nodes){
        const linear=lerp(cut.entry,cut.exit,node.s/road.length);
        const main=this.nearest(node.x,node.z,Math.round(linear/this.step),false,18);
        const blend=clamp((main.distance-main.width/2)/6,0,1);
        node.courseS=clamp(lerp(main.s,linear,blend),lastStation,cut.exit);
        lastStation=node.courseS;
      }
      road.nodes[0].courseS=cut.entry;
      road.nodes.at(-1).courseS=cut.exit;
      this.connect(road, 1);
      this.connect(road, -1);
      road.mainTime = this.estimateTime(road.entry, road.exit);
      road.cutTime = road.estimateTime(0, road.length);
      return road;
    });
    this.roads = [this, ...this.branches];
    this.byId = new Map(this.roads.map(road => [road.id, road]));
    // Gates stand on shared tarmac, clear of the mouths of every cut.
    this.gates = [...this.sectors.slice(1).map(sector => sector.start), this.length];
    this.gateFrames=this.gates.map(s=>this.at(s));
    this.respawns=this.gates.slice(0,-1).map((s,id)=>({id,roadId:'main',station:s+12,offset:0}));
  }
  sectorAt(s){const station=(s%this.length+this.length)%this.length;return this.sectors.find(sector=>station<sector.end)??this.sectors[0];}
  islandWidth(s){const i=this.island;return i?i.halfWidth*clamp(Math.min(s-i.start,i.end-s)/i.taper,0,1):0;}
  rampProfile(s,offset){const j=this.jump;if(!j||s<j.start||s>j.end)return 0;return j.height*clamp((j.halfWidth-Math.abs(offset-j.offset))/.7,0,1)*((s-j.start)/(j.end-j.start))**2;}
  connect(road, direction) {
    // Walk out from each physical junction. Stop at the first gap between the ribbons.
    // A later crossing or the other arm of a hairpin can never become a portal.
    const from = direction > 0 ? road.entry : road.exit;
    let hint = Math.round(from/this.step);
    const start = direction > 0 ? 0 : road.count-1;
    for (let i=start; i>=0 && i<road.count; i+=direction) {
      const p=road.node(i), q=this.nearest(p.x,p.z,hint,false,7);
      if (q.distance > (q.width+p.width)/2 + 4 || Math.abs(q.height-p.height)>.6) break;
      road.links[i] = {road:this, index:q.index};
      hint = q.index;
    }
    const anchor=Math.round(from/this.step);
    for(const sign of [direction,-direction]){
      hint=start;
      for(let n=0;n<this.count;n++){
        const i=(anchor+sign*n+this.count)%this.count,p=this.node(i);
        const q=road.nearest(p.x,p.z,hint);
        if(q.distance>(q.width+p.width)/2+4 || Math.abs(q.height-p.height)>.6) break;
        this.links[i]={road,index:q.index};
        hint=q.index;
      }
    }
  }
  road(id) { return this.byId.get(id); }
  station(road, s) {
    if(road===this)return s;
    const f=s/road.step,i=Math.floor(f);
    return lerp(road.node(i).courseS,road.node(i+1).courseS,f-i);
  }
  // Projection for gameplay is local to the current road and its open junction.
  locate(car, x, z) {
    const road=this.road(car.roadId), q=road.nearest(x,z,car.index,false,7), link=road.links[q.index];
    if (!link) return q;
    const p=link.road.nearest(x,z,link.index, false, 10);
    if (p.beyond) return q;
    const margin = q.width/2 - q.distance, otherMargin = p.width/2 - p.distance;
    if (q.beyond || (margin < .96 && otherMargin > margin) || (margin < 1.8 && otherMargin > margin+.6 && p.distance+.22 < q.distance)) return p;
    return q;
  }
  openEdge(road, index, side) {
    const link=road.links[index];
    if (!link) return false;
    const a=road.node(index), offset=side*a.width/2;
    const p=link.road.nearest(a.x+a.rx*offset,a.z+a.rz*offset,link.index,false,12);
    return !p.beyond && p.distance < p.width/2 + 1.1;
  }
  nearestRoad(x,z) {
    let best=this.nearest(x,z,0,true);
    for (const road of this.branches) {
      const p=road.nearest(x,z,0,true);
      if (p.distance<best.distance) best=p;
    }
    return best;
  }
  sample(road, s) {
    if (road === this) return this.at(s);
    if (s < 0) return this.at(road.entry+s);
    if (s > road.length) return this.at(road.exit+s-road.length);
    return road.at(s);
  }
  ahead(car, distance) { return this.sample(this.road(car.roadId), car.roadS+distance); }
  crossesGate(car,oldX,oldZ,index,direction,maxStep) {
    const frame=this.gateFrames[index],dx=car.x-frame.x,dz=car.z-frame.z;
    const after=direction*(dx*Math.sin(frame.yaw)+dz*Math.cos(frame.yaw));
    if(after<0 || after>maxStep || Math.abs(dx*frame.rx+dz*frame.rz)>frame.width/2) return false;
    const before=direction*((oldX-frame.x)*Math.sin(frame.yaw)+(oldZ-frame.z)*Math.cos(frame.yaw));
    return before<0 && after-before<=maxStep;
  }
  updateProgress(car,oldX,oldZ,maxStep) {
    if(car.roadId==='main'){
      if(this.crossesGate(car,oldX,oldZ,car.nextGate,1,maxStep)){
        if(++car.nextGate===this.gates.length){car.nextGate=0;car.lap++;car.lapTime=0;}
      } else if(car.nextGate>0 && this.crossesGate(car,oldX,oldZ,car.nextGate-1,-1,maxStep)){
        car.nextGate--;
      }
    }
    // Reversing over the finish line on the grid must not fill the progress bar.
    const reversingAtStart = car.nextGate===0 && car.s>this.length/2;
    car.progress = car.lap*this.length + (reversingAtStart ? 0 : Math.min(car.s,this.gates[car.nextGate]));
  }
}
