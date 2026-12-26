export function nextStep(view,validate){
  if(view.phase==='collected'){
    const choice=validate(view.cut,view.intent,view.observations);
    return {op:'decide',choice};
  }
  const op={requested:'capture',captured:'secure',safe:'collect',partial:'collect',
            chosen:'check',checked:'commit',done:'finish'}[view.phase];
  if(!op)throw Error('unknown phase');
  return {op};
}
export function publicView(s){
  return s.phase==='collected'?
    {phase:s.phase,cut:s.cut,intent:s.intent,observations:s.completed.map(r=>r.observation)}:
    {phase:s.phase};
}
