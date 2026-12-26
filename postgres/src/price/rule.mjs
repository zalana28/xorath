// Only the customer promise, captured sessions and observed receipts reach the rule.
// It cannot see the case number, the candidate name or the staged changes.
import {isDeepStrictEqual as same} from 'node:util';
export function decide({contract,cut,cloned,results}) {
 const pid=app=>cut.graph.sessions.find(x=>x.app===app)?.pid;
 const {cents,sku,ref}=contract;
 const ok=results.map(({shopper,checkout,features,orders,total,price,columns,open},i)=>
   same(cut,cloned[i]) && open===0 &&
   same(shopper,{pid:pid('shopper'),sku,cents}) &&
   same(checkout,{pid:pid('checkout'),sku,cents,ref}) &&
   same(features,cut.prepared) && orders===1 && total===cents && price===cents &&
   same(columns,['id','price','listing']));
 return {ok,pick:ok.filter(Boolean).length===1?ok.indexOf(true):null};
}
