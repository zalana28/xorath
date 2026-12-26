if(!cases.length) $('prices').hidden=true;
else {
 const money=n=>'$'+(n/100).toFixed(2);
 const label={neither:'Keep both',a:'Cancel A',b:'Cancel B',both:'Cancel both'};
 const url='https://github.com/zalana28/xorath/blob/main/postgres/evidence/';
 const matrix=$('matrix'), tiles=[];
 const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
 let current, sequence=0;
 function change(op){
   const [feed,txn]=op.split('-');
   $('cancel').value=feed;$('txn').value=txn;show();
 }
 for(const [key,value] of Object.entries(label)){
   const row=document.createElement('b');row.textContent=value;matrix.append(row);
   for(const tx of ['commit','rollback']){
     const tile=document.createElement('button');tile.type='button';tile.dataset.action=key+'-'+tx;
     tile.onclick=()=>change(tile.dataset.action);tiles.push(tile);matrix.append(tile);
   }
 }
 function show(){
   sequence++;
   const {plan,decision,arms,point}=current;
   const op=$('cancel').value+'-'+$('txn').value;
   const n=plan.actions.indexOf(op);
   const r=arms[n].observed;
   const d=r.schema.cents-plan.contract.cents;
   const ok=decision.ok[n];
   for(const tile of tiles){
     const i=plan.actions.indexOf(tile.dataset.action),amount=money(arms[i].observed.schema.cents);
     const [feed,txn]=tile.dataset.action.split('-');
     tile.setAttribute('aria-label',label[feed]+', '+(txn==='commit'?'commit':'roll back')+', VM '+i+', '+amount);
     tile.setAttribute('aria-pressed',String(i===n));
     tile.classList.remove('scan','checked');
     const id=document.createElement('span');id.textContent='VM '+i;tile.replaceChildren(id,amount);
   }
   set('ref','CASE 0'+plan.run.slice(-1)+'   /   VM '+n);
   set('admit',ok?'Accepted':'Rejected');$('admit').className=ok?'good':'';
   set('charge',money(r.schema.cents));
   const compare=d===0?'Exact quote.':Math.abs(d)+(Math.abs(d)===1?' cent':' cents')+(d<0?' below quote.':' above quote.');
   set('reason',compare+(r.features.count===0?' Rollback lost the rankings.':' All rankings kept.'));
   const line=$('amounts');line.replaceChildren();
   function item(name,amount){
     const row=document.createElement('div'),value=document.createElement('b');
     value.textContent=amount;row.append(name,value);line.append(row);
   }
   item('Catalog price',money(r.schema.cents-Object.values(r.schema.adjustments).reduce((a,b)=>a+b,0)));
   for(const [k,t] of [['feed_a','Feed A'],['feed_b','Feed B']]){
     const v=r.schema.adjustments[k];item(t,v===undefined?'Cancelled':String(v).replace('-','−')+'¢');
   }
   item('Rankings saved',fmt(r.features.count));
   item('Orders',String(r.schema.orders)+(decision.pick===n?' after retry':''));
   set('order',r.replies.checkout.ref.toUpperCase()+'  /  SKU '+r.replies.checkout.sku);
   set('observed',JSON.stringify({point:point.id,action:arms[n].op,receipt:r.replies.checkout,changes:r.schema.adjustments,rows:r.features.count,vm:arms[n].m,restoredSessionsMatch:arms[n].match,retry:decision.pick===n?decision.receipt:undefined},null,2));
   $('record').href=url+plan.run+'/arm'+n+'.json';
   $('observed').scrollTop=0;
   set('pick','');set('reveal','Find the safe VM');
   if(motion())$('cost').animate([{opacity:.65,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:190});
 }
 function choose(i){
   current=cases[i];
   const cut=current.source.cut;
   const feeds=cut.graph.sessions.filter(s=>s.app.startsWith('feed'));
   set('who','Feed A · PID '+feeds[0].pid+'   /   Feed B · PID '+feeds[1].pid+'   /   Pending adjustments visible to the inspector · '+cut.stagedVisible);
   set('queue',JSON.stringify(cut.graph.sessions,null,2));$('queue').scrollTop=0;
   $('verdict').href=url+current.plan.run+'/decision.json';
   for(const b of $('situations').children)b.setAttribute('aria-pressed',String(Number(b.value)===i));
   show();
 }
 cases.forEach((_,i)=>{
   const b=document.createElement('button');
   b.type='button';b.value=i;b.textContent='Case '+(i+1);
   b.onclick=()=>choose(i);$('situations').append(b);
 });
 $('cancel').onchange=show;$('txn').onchange=show;
 $('reveal').onclick=async()=>{
   if($('pick').textContent){show();return}
   const seq=++sequence;
   if(motion()){
     set('reveal','Comparing receipts…');
     for(const t of tiles){
       if(sequence!==seq)return;
       t.classList.add('scan');await new Promise(res=>setTimeout(res,65));t.classList.remove('scan');
     }
   }
   if(sequence!==seq)return;
   const choice=current.decision.pick;
   if(choice===null){
     for(const t of tiles)t.classList.add('checked');
     set('pick','Abstain. All eight VMs failed the contract. The original queue stayed untouched.');
   }else{
     const action=current.plan.actions[choice];change(action);
     set('pick',label[action.split('-')[0]]+' and commit. Only VM '+choice+' kept all rankings and the quote. The retry left one order.');
   }
   set('reveal','Clear decision');
 };
 choose(0);
}
