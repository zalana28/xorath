import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
export const db=new DatabaseSync('receipts.sqlite')
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS debit(seq INTEGER PRIMARY KEY, id TEXT UNIQUE,amount INTEGER NOT NULL,balance INTEGER NOT NULL)')
export function sync(rows){
  db.exec('BEGIN IMMEDIATE')
  try{
    for(const r of rows)db.prepare('INSERT INTO debit VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING').run(r.seq,r.id,r.amount,r.balance)
    const all=db.prepare('SELECT * FROM debit ORDER BY seq').all()
    assert.equal(all.length,rows.length)
    let balance=100000
    for(const [i,r] of all.entries()){
      balance-=r.amount
      assert.equal(r.seq,i+1);assert.equal(r.balance,balance)
      for(const k of Object.keys(r))assert.equal(r[k],rows[i][k])
    }
    db.exec('COMMIT')
    return {balance,all}
  }catch(e){db.exec('ROLLBACK');throw e}
}
