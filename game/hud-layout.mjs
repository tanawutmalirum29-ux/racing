// Layout in the capture canvas's logical 960 x 540 coordinate space.
// Steering is a left-thumb group; drift and both boost buttons are right-thumb actions.
export function driveHudLayout(w,h){
 const margin=26,right=w-margin,bottom=h-22,actionX=right-184,driftY=bottom-62,boostY=driftY-70;
 return {
  left:{x:margin,y:bottom-64,w:68,h:64},
  right:{x:margin+80,y:bottom-64,w:68,h:64},
  mini:{x:actionX,y:boostY+4,w:78,h:58},
  nitro:{x:right-94,y:boostY,w:94,h:62},
  drift:{x:right-126,y:driftY,w:126,h:62},
  stage:{x:actionX,y:driftY,w:50,h:62},
  charge:{x:actionX,y:boostY-19,w:184,h:7},
  pedals:{x:actionX,y:boostY-39,w:184,h:8},
  speed:{x:actionX+92,y:boostY-83}
 };
}
