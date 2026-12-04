export const GAME_VERSION='0.7.1';

// The legacy engine is retained for archived 0.5 races. New authored races
// additionally validate their scenario ID/version; an older producer cannot
// read a 0.6 archive merely because the vehicle physics are unchanged.
const SIMULATION_COMPATIBILITY=Object.freeze(['0.5.0','0.5.1','0.5.2','0.5.3']);
export function compatibleGameVersion(source,target=GAME_VERSION){
 if(typeof source!=='string'||typeof target!=='string')return false;
 return target===GAME_VERSION?(source===GAME_VERSION||source==='0.7.0'||source==='0.6.0'||SIMULATION_COMPATIBILITY.includes(source)):source==='0.6.0'&&target==='0.6.0'||SIMULATION_COMPATIBILITY.includes(source)&&SIMULATION_COMPATIBILITY.includes(target);
}

// Version 0.6 authored only Race One v1; v2 cannot masquerade as that archive.
export function compatibleScenarioVersion(source,scenarioVersion){return source===GAME_VERSION||source==='0.7.0'||source==='0.6.0'&&scenarioVersion===1;}

// A take keeps its race's provenance so its timeline and recording map agree.
// The renderer that produced the new pixels is identified separately.
export function recordingVersions(source=GAME_VERSION){
 if(!compatibleGameVersion(source))throw Error('Recording game version mismatch');
 return {gameVersion:source,presentationVersion:GAME_VERSION};
}
