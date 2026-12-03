// Nitro Fury: compact chamfered paddles and energy cartridges.
// Shared logical coordinates for rendering and input; the game canvas is always 960x540 logical units.
export function driveHudLayout(w,h){
 const R=w-24;
 return {
  left:{x:24,y:h-124,w:86,h:100},
  right:{x:122,y:h-124,w:86,h:100},
  drift:{x:R-130,y:h-114,w:130,h:90},
  mini:{x:R-220,y:h-197,w:78,h:77},
  nitro:{x:R-130,y:h-197,w:130,h:77},
  mode:{x:30,y:129,w:112,h:25},
  brake:{x:R-220,y:h-98,w:78,h:74},
  charge:{x:w/2-130,y:h-20,w:260,h:9},
  speed:{x:w/2,y:h-38}
 };
}
export const HUD_ACTIONS=Object.freeze(['left','right','drift','mini','nitro','brake','mode']);
export function hitDriveHud(x,y,w=960,h=540){
 const l=driveHudLayout(w,h);
 for(const id of HUD_ACTIONS){const b=l[id];if(x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h)return id;}
 return null;
}
export function canvasPoint(clientX,clientY,rect,w=960,h=540){
 if(!rect||!(rect.width>0&&rect.height>0))return null;
 const x=(clientX-rect.left)*w/rect.width,y=(clientY-rect.top)*h/rect.height;
 return x>=0&&x<w&&y>=0&&y<h?{x,y}:null;
}
