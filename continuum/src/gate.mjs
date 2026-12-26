import assert from 'node:assert/strict';
import {platform} from './platform.mjs';
import {source,snapshot} from './cut.mjs';
const lab=await platform(process.argv[2]);
const log=(kind,data)=>console.log(JSON.stringify({at:Date.now(),kind,data}));
try{
  if(process.argv[3]==='clean')log('closed',await lab.clean());
  else{
    log('start',await lab.counts());
    const {vm,cut}=await source(lab,1,'worker-a',[12,25,7]);
    log('source',{vm,cut});
    const p=await lab.capture(vm,1);
    log('captured',{id:p.id,of:p.of});
    log('pinned',await lab.pin(p,'worker-b'));
    log('stopped',await lab.stop(vm));
    const resumed=await lab.open('resume',1,'worker-b',{point:p});
    const before=await snapshot(lab,resumed);
    log('resume',{vm:resumed,before});
    assert.deepEqual(before,cut);
    const [buyer,rival,ledger]=(await lab.shell(resumed,'bash /tmp/xq.sh try 2')).split('\n').map(JSON.parse);
    log('sale',{buyer,rival,ledger});
    assert.equal(ledger.writer,cut.db.sessions.find(s=>s.name==='worker').xid);
    assert.equal(ledger.ranked,20000);
    assert.equal(ledger.wrong,0);
    assert.equal(buyer.cents,7606);
    assert.equal(rival.status,'sold-out');
    log('closed',await lab.clean());
  }
}finally{await lab.close()}
