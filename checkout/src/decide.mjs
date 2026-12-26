// Inputs deliberately exclude the offer amounts, arm labels and intervention bits.
import {isDeepStrictEqual as same} from 'node:util';
export function decide(cut, quote, results) {
  if (!Number.isSafeInteger(quote) || results.length!==8 || !cut?.db?.sessions)
    throw Error('incomplete trial');
  const byName=Object.fromEntries(cut.db.sessions.map(x=>[x.name,x]));
  if(!['worker','feed_a','feed_b','coupon','buyer','rival'].every(k=>byName[k])
      || Object.keys(byName).length!==6 || cut.sockets.length!==6)
    throw Error('incomplete source');
  const ok=Array.from(results,r=>{
    if(!r || !same(r.before,cut))throw Error('unverified branch');
    const {ledger:l,buyer,rival}=r;
    return same(buyer,{pid:byName.buyer.pid,ref:'buyer',status:'sold',cents:quote})
      && same(rival,{pid:byName.rival.pid,ref:'rival',status:'sold-out',cents:null})
      && same(l.orders,[{ref:'buyer',sku:41,cents:quote}])
      && l.units===0 && l.price===quote && [0,1].includes(l.coupons)
      && l.ranked===20000 && l.wrong===0 && l.writers===1 && l.writer===byName.worker.xid;
  });
  const candidates=ok.filter(Boolean).length;
  return {ok,pick:candidates===1?ok.indexOf(true):null,
    reason:candidates===1?'unique':candidates?'ambiguous':'impossible'};
}
