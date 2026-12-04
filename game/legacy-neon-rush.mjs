// Immutable road geometry for validating unversioned-course v3–v5 saves.
// Source: tanawutmalirum29-ux/racing@66661c6, game/neon-rush.mjs.
// The same geometry remained Neon Rush version2 through game0.4.0. Schema
// v1/v2 used a different 2374.2169m loop and retain their separate migration.
// This definition is not in the playable registry and supplies no race policy.
import {Track} from './road-network.mjs';
import {clamp,lerp,wrap} from './neon-rush.mjs';
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
const widths=[[0,18],[135,18],[210,16],[530,16],[580,15],[755,15],[825,14],
 [975,16],[1220,18],[1360,16],[1580,16],[1670,15],[1800,17],[2010,16],
 [2110,15],[2150,12],[2195,12],[2230,18],[2270,18],[2305,12],[2340,14],[2440,18]];
const corners=[[-170,-255,0],[-123,-255,98],[-82,-249,94],[-38,-256,105],[146,-256,64],
 [303,-256,42],[303,-112,36],[250,-68,34],[299,-12,35],[317,75,51],
 [285,125,56],[319,173,40],[319,235,34],[42,235,145],[-25,265,138],
 [-197,265,26],[-197,212,26],[-78,212,32],[-62,151,33],[-151,119,50],
 [-297,150,25],[-308,98,25],[-230,79,31],[-215,26,42],[-298,-34,34],
 [-306,-127,55],[-323,-177,43],[-313,-255,35]];
function spine(){
 const points=[];
 for(let i=0;i<corners.length;i++){
  const [x,z,radius]=corners[i],previous=corners.at(i-1),next=corners[(i+1)%corners.length];
  const yaw=Math.atan2(x-previous[0],z-previous[1]),turn=wrap(Math.atan2(next[0]-x,next[1]-z)-yaw);
  const tangent=radius*Math.tan(Math.abs(turn)/2),signedRadius=Math.sign(turn)*radius;
  const cx=x-tangent*Math.sin(yaw)+signedRadius*Math.cos(yaw),cz=z-tangent*Math.cos(yaw)-signedRadius*Math.sin(yaw);
  const steps=Math.max(1,Math.ceil(Math.abs(turn*radius)));
  for(let j=0;j<=steps;j++){const angle=yaw+turn*j/steps;points.push({x:cx-signedRadius*Math.cos(angle),z:cz+signedRadius*Math.sin(angle)});}
 }
 return [...points,points[0]];
}
const starts=[[0,'downtown','DOWNTOWN LAUNCH'],[145,'ramp-up','SKYLINE RAMP'],[420,'express','SKYLINE EXPRESS'],[993,'bridge','AURORA BRIDGE'],[1240,'ramp-down','DESCENT HAIRPIN'],[1725,'city','HARBOR DISTRICT'],[2120,'tunnel','METRO TUNNEL'],[2335,'city-return','DOWNTOWN FINAL RUSH']];
const frozenRows=rows=>Object.freeze(rows.map(row=>Object.freeze(row)));
const definition=Object.freeze({
 id:'neon-rush',version:2,name:'Neon Rush legacy',title:'Neon Rush legacy',spine,
 width(s){const next=widths.findIndex(([at])=>at>s);if(next<1)return 18;const [from,a]=widths[next-1],[to,b]=widths[next];return lerp(a,b,ease((s-from)/(to-from)));},
 height(s,length){if(s<0||s>=length)s=(s%length+length)%length;return .52+27*ease((s-130)/300)-18*ease((s-1220)/215)-9*ease((s-1575)/150)+.14*Math.sin(2*Math.PI*4*s/length);},
 grip:s=>s>=2120&&s<2335?.94:1,
 cuts:frozenRows([
  {id:'sky-link',name:'SKY LINK',entry:607,exit:704,width:6.8,grip:.96,arm:21,angle:.18,side:1},
  {id:'inside-cut',name:'INSIDE CUT',entry:1431,exit:1564,width:5.8,grip:.94,arm:46,angle:.24,side:-1},
  {id:'cargo-alley',name:'CARGO ALLEY',entry:1989,exit:2110,width:6.4,grip:.90,arm:32,angle:.24,side:1}
 ]),
 pads:frozenRows([[171,-3.8,4.2,16],[246,3.8,4.2,16],[1022,3.8,4.6,18],[1792,-4.1,4.2,14],[2239,4.1,3.6,14],[2455,-4,4.4,16]].map(([start,offset,width,length],id)=>({id,start,offset,width,length}))),
 island:Object.freeze({start:2216,end:2263,halfWidth:1.25,taper:6}),jump:Object.freeze({start:1052,end:1070,offset:3.8,halfWidth:2.7,height:1.35}),
 sectors:frozenRows(starts.map(([start,id,name],i)=>({start,id,name,end:starts[i+1]?.[0]??Infinity}))),
 environment:Object.freeze({}),cameras:Object.freeze([]),landmarks:Object.freeze([])
});
let track;
export function legacyNeonTrack(){return track??=new Track('neon-rush',definition);}
