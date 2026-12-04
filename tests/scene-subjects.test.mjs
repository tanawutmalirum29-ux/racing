import test from 'node:test';
import assert from 'node:assert/strict';
import {bindSceneSubjects} from '../game/scene-subjects.mjs';

const entries=[0,1,2,3].map(id=>({id}));
test('a mounted finish labels cars actually in the frame without changing its world-space camera',()=>{
 const shot={id:'neon-rush:finish:1',scenic:true,finishSession:true,ids:[0,1],pendingIds:[1,2,3]};
 const view={mounted:true,sceneId:shot.id,eye:[1,2,3],target:[5,6,7],ids:[0,1],sceneVisibleIds:[2,1,3],visibleIds:[1],offscreenIds:[0]};
 const before=structuredClone({shot,view}),bound=bindSceneSubjects(entries,shot,view);
 assert.deepEqual(bound.shot.ids,[1,2]);assert.deepEqual(bound.shot.requestedIds,[0,1]);
 assert.deepEqual(bound.view.visibleIds,[1,2]);assert.deepEqual(bound.view.offscreenIds,[]);
 assert.equal(bound.view.eye,view.eye);assert.equal(bound.view.target,view.target);assert.equal(bound.view.sceneId,shot.id);
 assert.deepEqual({shot,view},before);
 const next=bindSceneSubjects(entries,{...shot,ids:[2,3]},{...view,sceneVisibleIds:[3]});
 assert.deepEqual(next.shot.ids,[3]);assert.equal(next.view.eye,view.eye);assert.equal(next.view.target,view.target);
});
test('manual locks preserve the requested off-screen car, while an empty automatic scene invents no subject',()=>{
 const shot={scenic:true,locked:true,ids:[0,1]},view={mounted:true,ids:[0,1],sceneVisibleIds:[2],visibleIds:[0],offscreenIds:[1]};
 const locked=bindSceneSubjects(entries,shot,view);assert.equal(locked.shot,shot);assert.equal(locked.view,view);
 const manual=bindSceneSubjects(entries,{...shot,locked:false},view,{automatic:false});assert.equal(manual.view,view);
 const empty=bindSceneSubjects(entries,{...shot,locked:false},{...view,sceneVisibleIds:[99]});assert.deepEqual(empty.shot.ids,[]);assert.deepEqual(empty.view.visibleIds,[]);
 const moving=bindSceneSubjects(entries,{ids:[0,1]},view);assert.deepEqual(moving.shot.ids,[0,1]);assert.equal(moving.view,view);
});

test('an action caption survives only while its actual protagonists remain visible',()=>{
 const actionCue={title:'แย่งไลน์ก่อนโค้ง',ids:[0,1],beatId:'launch-duel'},shot={id:'duel',cinematicTracking:true,ids:[0,1],actionCue};
 const view={cinematicTracking:true,sceneVisibleIds:[0,1,2],eye:[1,2,3],target:[4,5,6]};
 assert.deepEqual(bindSceneSubjects(entries,shot,view).shot.actionCue,actionCue);
 const passing=bindSceneSubjects(entries,shot,{...view,sceneVisibleIds:[1,2]});
 assert.deepEqual(passing.shot.ids,[1,2]);assert.equal(passing.shot.actionCue,null,'the substitute car cannot inherit a rival action');
 assert.equal(bindSceneSubjects(entries,shot,{...view,sceneVisibleIds:[]}).shot.actionCue,null);
 assert.deepEqual(shot.actionCue,actionCue,'rendering cannot mutate the authored story');
});
