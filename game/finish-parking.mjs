// Presentation geometry shared by the service apron and classified-car paths.
// None of these dimensions changes the timed circuit or its collision model.
export const FINISH_PARKING=Object.freeze({
 start:24,end:276,entryEnd:276,side:1,outerWidth:10.5,
 firstBay:260,baySpacing:8,bayOffset:5.5,bayLength:6.4,bayWidth:3.1,count:8
});

export function finishParkingPoint(track,station,offset){
 const p=track.at(station);
 return {x:p.x+p.rx*offset,y:p.height,z:p.z+p.rz*offset,yaw:p.yaw,station,offset};
}

export function finishParkingBay(track,place=0){
 const index=Math.max(0,Math.min(FINISH_PARKING.count-1,Math.trunc(place)));
 const station=FINISH_PARKING.firstBay-index*FINISH_PARKING.baySpacing,p=track.at(station);
 return {...finishParkingPoint(track,station,FINISH_PARKING.side*(p.width/2+FINISH_PARKING.bayOffset)),
  index,length:FINISH_PARKING.bayLength,width:FINISH_PARKING.bayWidth};
}

export function finishParkingBounds(track){
 // Samples include the grade and variable road width; the city planner reserves
 // the entire entry, access lane and bays, rather than just the parked bodies.
 const points=[];
 for(let station=FINISH_PARKING.start;station<=FINISH_PARKING.end;station+=4){
  const p=track.at(station);
  for(const offset of [p.width/2-.2,p.width/2+FINISH_PARKING.outerWidth])points.push(finishParkingPoint(track,station,offset));
 }
 const xs=points.map(p=>p.x),zs=points.map(p=>p.z),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...zs),bottom=Math.max(...zs);
 return {x:(left+right)/2,z:(top+bottom)/2,width:right-left,depth:bottom-top,yaw:0,kind:'finish-parking-apron'};
}
