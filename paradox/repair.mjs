import {value} from './fee.mjs'
import {db} from './ledger.mjs'
import assert from 'node:assert/strict'
export function damage(cases){
 db.exec('CREATE TABLE orders(id TEXT PRIMARY KEY, gross INTEGER, net INTEGER);CREATE TABLE payments(id TEXT PRIMARY KEY REFERENCES orders, credit INTEGER);CREATE TABLE wallets(id TEXT PRIMARY KEY REFERENCES orders, balance INTEGER)')
 db.exec('BEGIN')
 for(const [id,amount] of [['protected',123],...cases.flatMap(c=>c.inputs.map((x,i)=>[c.id+'-'+i,x]))]){
   const credit=id==='protected'?33:0
   db.prepare('INSERT INTO orders VALUES (?,?,?)').run(id,amount,amount-credit)
   db.prepare('INSERT INTO payments VALUES (?,?)').run(id,credit)
   db.prepare('INSERT INTO wallets VALUES (?,?)').run(id,100000+credit)
 }
 db.exec('COMMIT')
 return {rows:cases.length*12+1}
}
const snapshot=()=>db.prepare('SELECT id,gross,net,credit,balance FROM orders JOIN payments USING(id) JOIN wallets USING(id) ORDER BY id').all().map(Object.values)
export function repair({id,family,slot,probes}){
 assert.match(id,/^(cap|tier|refund)[0-9]$/);assert(id.startsWith(family))
 const before=snapshot()
 const touched=before.filter(([k])=>k.startsWith(id+'-'))
 assert.equal(touched.length,12)
 db.exec('BEGIN IMMEDIATE')
 try{
  for(const [k,amount] of touched){
   const y=value(family,slot,amount)
   db.prepare('UPDATE orders SET net=? WHERE id=?').run(amount-y,k)
   db.prepare('UPDATE payments SET credit=? WHERE id=?').run(y,k)
   db.prepare('UPDATE wallets SET balance=? WHERE id=?').run(100000+y,k)
  }
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 const after=snapshot()
 const other=rows=>rows.filter(([k])=>!k.startsWith(id+'-'))
 assert.deepEqual(other(after),other(before))
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
 return {protectedRows:other(after).length,rows:after.filter(([k])=>k.startsWith(id+'-')),outputs:probes.map(x=>value(family,slot,x))}
}
