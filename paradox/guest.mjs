import {createServer} from 'node:http'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {db,sync} from './ledger.mjs'
const auth='Bearer '+readFileSync('immortal','utf8')
const marker=randomUUID()
let pending,run,mode='empty',emitted
function command(m){
  switch(m.op){
    case 'ping':return {mode}
    case 'arm':
      assert.equal(mode,'empty')
      run=m.run;pending={op:'pay',id:'P',amount:30000}
      mode='waiting'
      return {commitment:createHash('sha256').update(marker).digest('hex'),pending,run}
    case 'damage':assert.equal(mode,'waiting');return damage(m.cases)
    case 'hook':
      if(m.moment==='before-capture'){
        assert.equal(mode,'waiting');const result=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
        assert.equal(result.busy,0);return {mode,checkpoint:result}
      }
      assert.equal(mode,'waiting')
      if(m.moment==='after-start-from-point'){
        mode='restored'
        // Resume the suspended intent in this guest before the first host request.
        emitted=[pending,{op:'pay',id:'ghost-'+randomUUID({disableEntropyCache:true}),amount:1}]
      }else if(m.moment==='after-wake')mode='resumed'
      else throw Error('unknown lifecycle')
      return {mode,id:pending.id}
    case 'outbox':
      assert(!('amount' in m))
      if(mode==='waiting'||mode==='resumed'){mode='sent';return {run,marker,requests:[pending]}}
      assert.equal(mode,'restored');assert.match(m.vm,/^mch_[a-z0-9]+$/);mode='spent';emitted[1].id='ghost-'+m.vm+'-'+createHash('sha256').update(emitted[1].id).digest('hex').slice(0,12);return {run,marker,requests:emitted}
    case 'survive':
      assert.equal(mode,'waiting')
      mode='promoted'
      return {run,marker,requests:[pending,{...pending,amount:30001},{op:'pay',id:'Q',amount:5000}]}
    case 'sync':
      assert.equal(mode,'promoted');return sync(m.debits)
    case 'repair':
      assert.equal(mode,'restored');mode='evaluating'
      return {marker,run,...repair(m)}
    default:throw Error('unknown command')
  }
}
import {damage,repair} from './total.mjs'
createServer(async(req,res)=>{
 try{
  assert(req.method==='POST'&&req.url==='/control'&&req.headers.authorization===auth)
  let data='';for await(const b of req){data+=b;assert(data.length<=512000)}
  res.end(JSON.stringify(command(JSON.parse(data))))
 }catch(e){res.writeHead(400);res.end(String(e))}
}).listen(18400,'127.0.0.1')
