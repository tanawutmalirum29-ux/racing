export const GAME_VERSION='0.5.3';

// These presentation releases share the same timed physics, AI and roads.
// No other patch/minor version is implicitly compatible.
const SIMULATION_COMPATIBILITY=Object.freeze(['0.5.0','0.5.1','0.5.2','0.5.3']);
export function compatibleGameVersion(source,target=GAME_VERSION){
 return typeof source==='string'&&typeof target==='string'&&SIMULATION_COMPATIBILITY.includes(source)&&SIMULATION_COMPATIBILITY.includes(target);
}

// A take keeps its race's provenance so its timeline and recording map agree.
// The renderer that produced the new pixels is identified separately.
export function recordingVersions(source=GAME_VERSION){
 if(!compatibleGameVersion(source))throw Error('Recording game version mismatch');
 return {gameVersion:source,presentationVersion:GAME_VERSION};
}
