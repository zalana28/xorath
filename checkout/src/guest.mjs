import assert from 'node:assert/strict';
import {isDeepStrictEqual as same} from 'node:util';
import {writeFileSync} from 'node:fs';
import {lab} from './lab.mjs';
export async function connectLab(run, directory) {
  const api = await lab(run);
  const base = await api.getBase();
  const execute = (m,op) => api.shell(m, 'bash /tmp/xq.sh '+op);
  async function snapshot(vm){
    const [row,...sockets]=(await execute(vm,'snapshot')).trim().split('\n');
    return {db:JSON.parse(row),sockets};
  }
  async function prepare(offers) {
    const vm=await api.open('origin',base);
    assert(offers.length===3 && offers.every(x=>Number.isInteger(x)&&x>=1&&x<=29));
    await api.shell(vm,"echo "+offers.join(' ')+" >/tmp/offer");
    await api.install(vm);
    await api.shell(vm,'for i in {1..950};do test ! -f boot.origin || exit 0;test ! -f failed || break;sleep .08;done;tail xq.log;exit 1');
    const cut=await snapshot(vm);
    assert.equal(cut.db.sessions.length,6);
    assert.equal(cut.sockets.length,6);
    const point=await api.capture(vm);
    const status=await api.stop(vm);
    assert.equal(status,'stopped');
    return {source:vm,cut,point:{id:point.id,of:point.of,boot:point.disks.boot,status},live:point};
  }
  async function branch(point,cut,mask,label,interrupt=false){
    assert(Number.isInteger(mask)&&mask>=0&&mask<8);
    const m=await api.open(label,base,point,'resume');
    const before=await snapshot(m);
    assert(same(before,cut),'restored checkout changed before intervention');
    const file=directory+'/'+label;
    writeFileSync(file+'.before',JSON.stringify({m,before,mask})+'\n');
    if(interrupt){
      const status=await api.stop(m);
      assert.equal(status,'stopped');
      return {interrupted:m.vm,status,mask};
    }
    const raw=await execute(m,'try '+mask);
    writeFileSync(file+'.txt',raw+'\n');
    const [buyer,rival,ledger]=raw.trim().split('\n').map(JSON.parse);
    return {m,before,buyer,rival,ledger};
  }
  async function probe(vm,op='probe'){
    const raw=await execute(vm,op);
    return op==='probe'?raw.trim().split('\n').map(JSON.parse):raw.trim();
  }
  return {prepare,branch,probe,stop:api.stop,counts:api.counts,
    async close(){try{return await api.closeRun();}finally{await api.close();}}};
}
