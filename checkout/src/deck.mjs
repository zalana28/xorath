// Generate in a separate process before opening the first VM. Do not send the
// deal or permutation to the selector. Each row is a price adjustment in cents.
import {randomInt} from 'node:crypto';
import {writeFileSync} from 'node:fs';
function shuffle(a){
  for(let i=a.length-1;i>0;i--){
    const j=randomInt(i+1);
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
const k=randomInt(11,14), c=randomInt(6,9);
const cards=shuffle([[25,k,c],[k,25,c],[25-c,k,c],[k,25-c,c],[25-k,k,c],
  [k,25-k-c,c],[25,25,c],[k,k,c]]);
writeFileSync('deck.json',JSON.stringify(cards.map(offers=>({
  offers,order:shuffle([0,1,2,3,4,5,6,7])
})))+'\n',{flag:'wx',mode:0o600});
