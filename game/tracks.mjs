// Versioned course definitions. Physics, presentation, production and saves use this registry.
// Road stations are metres; positive lateral offsets are on the driver's right.
import {clamp,lerp,wrap,mainSpine,mainWidth,roadHeight,CUTS,SPEED_PADS,ISLAND,JUMP,SECTORS} from './neon-rush.mjs';

const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
const lengthOf=points=>points.reduce((sum,p,i)=>sum+(i?Math.hypot(p.x-points[i-1].x,p.z-points[i-1].z):0),0);
function filletedLoop(corners,length){
 const points=[];
 for(let i=0;i<corners.length;i++){
  const [x,z,r]=corners[i],a=corners.at(i-1),b=corners[(i+1)%corners.length];
  const yaw=Math.atan2(x-a[0],z-a[1]),turn=wrap(Math.atan2(b[0]-x,b[1]-z)-yaw);
  const tangent=r*Math.tan(Math.abs(turn)/2),radius=Math.sign(turn)*r;
  const cx=x-tangent*Math.sin(yaw)+radius*Math.cos(yaw),cz=z-tangent*Math.cos(yaw)-radius*Math.sin(yaw);
  const n=Math.max(1,Math.ceil(Math.abs(turn*r)));
  for(let j=0;j<=n;j++){const angle=yaw+turn*j/n;points.push({x:cx-radius*Math.cos(angle),z:cz+radius*Math.sin(angle)});}
 }
 points.push({...points[0]});const scale=length/lengthOf(points);
 return points.map(p=>({x:p.x*scale,z:p.z*scale}));
}
function sectors(rows){return rows.map(([start,id,name,ambience],i)=>({start,id,name,ambience,end:rows[i+1]?.[0]??Infinity}));}
const saltSpine=()=>filletedLoop([
 [-300,-280,0],[470,-280,115],[470,280,115],[120,280,62],
 [20,175,38],[-80,280,40],[-470,280,115],[-470,-280,115]
],2600);
const terraceSpine=()=>filletedLoop([
 [-200,-230,0],[290,-230,45],[290,-110,45],[-190,-110,45],[-190,10,45],
 [245,10,45],[245,130,45],[-300,130,85],[-300,-230,85]
],2100);

const definitions=[
 {
  id:'neon-rush',version:2,name:'Neon Rush',title:'Neon Rush · เมืองนีออน',length:2539,
  spine:mainSpine,width:mainWidth,height:roadHeight,grip:s=>s>=2120&&s<2335?.94:1,
  cuts:CUTS.map(cut=>({...cut,surface:cut.id==='sky-link'?'asphalt':'concrete'})),pads:SPEED_PADS,island:ISLAND,jump:JUMP,sectors:SECTORS,
  environment:{theme:'neon',sky:[.025,.035,.085],fog:[.035,.052,.10],sun:[-.5,.7,.3],light:[.52,.65,.9],ground:[.045,.065,.09],wind:.2,reverb:.2},
  cameras:[
   {id:'launch-grid',sectorId:'downtown',station:76,offset:-18,height:6,lookAhead:-40,hold:7,kind:'trackside'},
   {id:'ramp-pads',sectorId:'ramp-up',station:242,offset:17,height:6,lookAhead:-55,hold:7,kind:'trackside'},
   {id:'sky-choice',sectorId:'express',station:650,offset:-22,height:10,lookAhead:0,hold:8,kind:'fork'},
   {id:'bridge-jump',sectorId:'bridge',station:1092,offset:-22,height:8,lookAhead:8,hold:8,kind:'pair'},
   {id:'hairpin-merge',sectorId:'ramp-down',station:1548,offset:24,height:11,lookAhead:14,hold:9,kind:'fork'},
   {id:'cargo-result',sectorId:'city',station:2088,offset:-22,height:8,lookAhead:20,hold:8,kind:'fork'},
   {id:'tunnel-duel',sectorId:'tunnel',station:2264,offset:7,height:3.3,lookAhead:-28,hold:6,kind:'pair'},
   {id:'finish-all',sectorId:'city-return',station:2523,offset:-14,height:4,lookAhead:23,hold:7,kind:'finish'}
  ],
  landmarks:[{kind:'bridge',station:1080,offset:0,height:36,scale:1},{kind:'crane',station:1980,offset:28,height:40,scale:1},{kind:'tunnel',station:2120,offset:0,height:7,scale:1}]
 },
 {
  id:'saltline-speedway',version:1,name:'Saltline Speedway',title:'Saltline Speedway · สนามนาเกลือ',length:2600,
  spine:saltSpine,width:s=>s>1370&&s<1690?17:19,height:()=>.65,grip:()=>1,
  cuts:[{id:'service-lane',name:'SERVICE LANE',surface:'salt',entry:1380,exit:1700,width:6.2,grip:.88,arm:90,angle:.20,side:1,weave:40}],
  pads:[[1180,-3.8,4.5,20],[1580,-3.5,4.6,24],[1708,-3.7,4.8,22],[2250,3.7,4.6,20]].map(([start,offset,width,length],id)=>({id,start,offset,width,length})),
  island:null,jump:null,
  sectors:sectors([[0,'salt-launch','SALTLINE LAUNCH','salt-wind'],[420,'waterfront','WATERFRONT STRAIGHT','salt-wind'],[1000,'sweeper','SALT BASIN SWEEPER','salt-wind'],[1330,'pump-chicane','PUMP HOUSE CHICANE','pump'],[1740,'merge-run','SERVICE MERGE RUN','salt-wind'],[2220,'salt-finish','SALTLINE FINAL SPRINT','salt-wind']]),
  environment:{theme:'salt',sky:[.57,.78,.92],fog:[.72,.84,.88],sun:[-.6,.55,.25],light:[1,.87,.68],ground:[.77,.8,.74],wind:.75,reverb:.04},
  cameras:[
   {id:'salt-grid',sectorId:'salt-launch',station:95,offset:-23,height:5,lookAhead:-55,hold:7,kind:'trackside'},
   {id:'water-pass',sectorId:'waterfront',station:730,offset:23,height:4,lookAhead:-45,hold:8,kind:'pair'},
   {id:'sweeper-wide',sectorId:'sweeper',station:1160,offset:-26,height:9,lookAhead:12,hold:8,kind:'pair'},
   {id:'service-choice',sectorId:'pump-chicane',station:1510,offset:60,height:24,lookAhead:45,hold:10,kind:'fork'},
   {id:'merge-speed',sectorId:'merge-run',station:1800,offset:-22,height:6,lookAhead:-45,hold:9,kind:'pair'},
   {id:'salt-finish',sectorId:'salt-finish',station:2580,offset:-17,height:4,lookAhead:30,hold:8,kind:'finish'}
  ],
  landmarks:[{kind:'salt',station:540,offset:-45,height:15,scale:1.5},{kind:'salt',station:1170,offset:-55,height:22,scale:2},{kind:'pump',station:1480,offset:-38,height:24,scale:1},{kind:'water',station:650,offset:65,height:0,scale:4}]
 },
 {
  id:'terrace-switchback',version:2,name:'Terrace Switchback',title:'Terrace Switchback · สนามสันเขา',length:2100,
  spine:terraceSpine,width:s=>s<350?18:s>1460?18:15.5,
  height:s=>.8+35*ease(s/350)-7*ease((s-400)/300)-11*ease((s-750)/290)-10*ease((s-1180)/280)-7*ease((s-1510)/300),
  grip:()=>.98,
  cuts:[{id:'terrace-inside',name:'TERRACE INSIDE',surface:'stone',entry:800,exit:965,width:6.4,grip:.92,arm:45,angle:.22,side:1}],
  pads:[[180,3.6,4.5,16],[1540,-3.8,4.6,17]].map(([start,offset,width,length],id)=>({id,start,offset,width,length})),
  island:null,jump:null,
  sectors:sectors([[0,'ridge-climb','RIDGE CLIMB','cliff'],[350,'switchback-one','SWITCHBACK ONE','cliff'],[690,'switchback-two','SWITCHBACK TWO','cliff'],[1050,'switchback-three','SWITCHBACK THREE','cliff'],[1460,'lookout','LOOKOUT SWEEPER','pine-wind'],[1850,'terrace-finish','TERRACE FINISH','pine-wind']]),
  environment:{theme:'terrace',sky:[.43,.64,.77],fog:[.55,.66,.69],sun:[.6,.65,-.3],light:[.98,.85,.69],ground:[.24,.30,.25],wind:.48,reverb:.32},
  cameras:[
   {id:'ridge-grid',sectorId:'ridge-climb',station:170,offset:-25,height:7,lookAhead:-60,hold:8,kind:'trackside'},
   {id:'brake-one',sectorId:'switchback-one',station:455,offset:-30,height:12,lookAhead:-12,hold:9,kind:'pair'},
   {id:'two-lines',sectorId:'switchback-two',station:885,offset:-40,height:24,lookAhead:0,hold:10,kind:'fork'},
   {id:'third-exit',sectorId:'switchback-three',station:1330,offset:-32,height:11,lookAhead:35,hold:8,kind:'pair'},
   {id:'lookout-wide',sectorId:'lookout',station:1720,offset:-30,height:9,lookAhead:40,hold:8,kind:'pair'},
   {id:'ridge-finish',sectorId:'terrace-finish',station:2080,offset:-17,height:5,lookAhead:30,hold:8,kind:'finish'}
  ],
  landmarks:[{kind:'stone',station:430,offset:-27,height:18,scale:1},{kind:'pine',station:760,offset:-30,height:18,scale:1},{kind:'lookout',station:1650,offset:-36,height:27,scale:1},{kind:'pine',station:1910,offset:27,height:16,scale:1}]
 }
];
export const TRACKS=Object.freeze(definitions.map(({id,version,name,title,length})=>Object.freeze({id,version,name,title,length})));
export function getTrackDefinition(id='neon-rush'){
 const definition=definitions.find(d=>d.id===id);if(!definition)throw Error('Unknown track '+id);return definition;
}
export function validateTrackReference(data={}){
 const id=data.trackId??data.id??'neon-rush';const definition=getTrackDefinition(id);
 const version=data.trackVersion??data.version??definition.version;
 if(version!==definition.version)throw Error('Unsupported track version '+id+'@'+version);
 return {trackId:id,trackVersion:version};
}
