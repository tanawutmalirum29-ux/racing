import {GAME_VERSION} from '../game/version.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {Track} from '../game/physics.mjs';
import {compareShortcut} from '../game/production.mjs';
import {AI_POLICY_VERSION} from '../game/race.mjs';

const path=process.argv[2]??`docs/verification/shortcut-trials-${GAME_VERSION}.json`;
const report={gameVersion:GAME_VERSION,aiPolicyVersion:AI_POLICY_VERSION,physicsHz:120,seed:3,intensity:.86,drift:true,boost:true,technique:'auto',method:'Identical complete moving car state for main/cut; measurement ends 35 m past merge; same blocker initial state for both congested trials.',trials:[]};
for(const id of ['neon-rush','saltline-speedway','terrace-switchback']){
 const track=new Track(id);
 for(const branch of track.branches)report.trials.push(compareShortcut(track,branch.id,{seed:report.seed,rules:{intensity:report.intensity,drift:true,boost:true,technique:'auto'},congestion:true}));
}
report.allValid=report.trials.every(trial=>trial.results.every(r=>r.valid));
await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({path,branches:report.trials.length,runs:report.trials.reduce((n,t)=>n+t.results.length,0),allValid:report.allValid}));
if(!report.allValid)process.exitCode=1;
