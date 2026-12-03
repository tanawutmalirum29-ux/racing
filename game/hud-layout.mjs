// Landscape HUD, inspired by two-thumb mobile racing controls. Original vector artwork.
export function driveHudLayout(w,h){
 const R=w-18;
 return {
  left:{x:20,y:h-191,w:143,h:151},
  right:{x:172,y:h-191,w:143,h:151},
  drift:{x:R-142,y:h-185,w:128,h:128},
  mini:{x:R-221,y:h-228,w:72,h:72},
  nitro:{x:R-162,y:h-309,w:72,h:72},
  nitro2:{x:R-78,y:h-309,w:72,h:72},
  brake:{x:R-233,y:h-107,w:55,h:55},
  charge:{x:w/2-145,y:h-54,w:290,h:17},
  speed:{x:w/2,y:h-79}
 };
}
