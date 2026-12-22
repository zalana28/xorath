#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
dir="$PWD/.runtime"
test -f "$dir/local.env" || exit 0
source "$dir/local.env"
if [[ -f "$dir/redis.pid" ]];then
  REDIS_PASS="$REDIS_PASS" node --input-type=module <<'JS'
import {Redis} from 'ioredis'
import {readFileSync} from 'node:fs'
const client=new Redis({host:'127.0.0.1',port:6387,password:process.env.REDIS_PASS,retryStrategy:()=>null})
try{
 const pid=readFileSync('.runtime/redis.pid','utf8').trim()
 if(!(await client.info('server')).split('\r\n').includes('process_id:'+pid))throw Error('Wrong Redis instance')
 await client.shutdown('SAVE').catch(err=>{if(!err.message.includes('Connection is closed'))throw err})
}finally{client.disconnect()}
JS
fi
if pg_ctl -D "$dir/db" status >/dev/null 2>&1;then pg_ctl -D "$dir/db" stop -m fast;fi
