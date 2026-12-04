// A mounted camera observes a place. Its on-screen labels may identify the
// cars passing through that place without moving the camera to those labels.
export function bindSceneSubjects(entries,shot,view,{automatic=true}={}){
 if(!automatic||shot.locked||!(shot.scenic&&view?.mounted||shot.cinematicTracking&&view?.cinematicTracking))return {shot,view};
 const actual=new Set(entries.map(entry=>entry.id));
 const visible=[...new Set(view.sceneVisibleIds??[])].filter(id=>actual.has(id));
 const requested=shot.ids??[],ids=[...requested.filter(id=>visible.includes(id)),...visible.filter(id=>!requested.includes(id))].slice(0,2);
 // A story label describes its own on-screen protagonists. Rebinding an
 // obstructed subject to a passing car must not turn that unrelated car into
 // the announced rival or preserve a stale action caption on an empty road.
 const actionCue=shot.actionCue?.ids?.length&&shot.actionCue.ids.every(id=>visible.includes(id))?shot.actionCue:null;
 return {
  shot:{...shot,requestedIds:[...requested],ids,...(shot.actionCue?{actionCue}:{})},
  view:{...view,requestedIds:[...(view.ids??requested)],ids,visibleIds:ids,offscreenIds:[]}
 };
}
