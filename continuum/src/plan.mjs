// Stratify targets to avoid 100 easy kills. The seed selects order, cut,
// branch and timing. Rotate cuts within each target before repeating any.
import {jobFor,random} from './jobs.mjs';
import assert from 'node:assert/strict';

const windows={
  controller:['dispatch/capture','source','captured','dispatch/secure','safe','dispatch/collect',
    'vm-running','branch-ready','partial','collected','chosen','checked','precommit','committed'],
  broker:['dispatch/capture','source','captured','dispatch/secure','safe','dispatch/collect',
    'vm-running','branch-ready','partial','collected','chosen','checked','precommit','committed','before-reply'],
  branch:['vm-running','branch-ready'],
  winner:['chosen','checked','precommit','committed']
};
function shuffle(rows,rng){
  rows=Array.from(rows);
  for(let n=rows.length;n>1;n--){
    const j=rng(n);
    [rows[n-1],rows[j]]=[rows[j],rows[n-1]];
  }
  return rows;
}
export function faultDeck(seed=20261226){
  assert(Number.isInteger(seed));
  const rng=random(seed);
  const targets=Object.keys(windows);
  const decks=Object.fromEntries(targets.map(k=>[k,[]]));
  const trials=[];
  for(let round=0;round<25;round++){
    for(const victim of shuffle(targets,rng)){
      const deck=decks[victim];
      if(!deck.length)deck.push(...shuffle(windows[victim],rng));
      const window=deck.pop();
      const [when,op]=window.split('/');
      const slot=['branch-ready','vm-running'].includes(when)?rng(8):null;
      const delay=25+rng(725);
      const fixture=['unique','pair','triple','coupon'][rng(4)];
      const i=trials.length;
      const job=jobFor('xq'+seed+'n'+String(i).padStart(3,'0'),rng(2147483647),fixture,false);
      job.source=job.destination='worker-0';
      const inside=when==='dispatch'||(when==='branch-ready'&&victim==='branch');
      trials.push({job,plan:{type:'fault',seed,index:i,victim,when,op:op??null,slot,delay,inside}});
    }
  }
  return trials;
}
