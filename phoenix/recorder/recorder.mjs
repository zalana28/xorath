import {serveGuestService} from 'virtax'
import {existsSync} from 'node:fs'
let events=[]
async function post(raw) {
 const r=await fetch('http://127.0.0.1:18400/control',{method:'POST',body:raw,headers:{'connection':'close'},signal:AbortSignal.timeout(45000)})
 const reply=await r.text()
 if(!r.ok)throw Error(reply.slice(0,400))
 return JSON.parse(reply)
}
const pack=x=>Buffer.from(JSON.stringify(x))
await serveGuestService({
 async init(){},
 async hook({moment}){
   if(!existsSync('/experiment/phoenix')) return
   const report=await post(pack({op:'hook',moment}))
   events.push({moment,...report})
 }
},{methods:{
 '/phoenix.Agent/Command':async bytes=> {
   if(bytes.length>512000)throw Error('Request too large')
   const body=JSON.parse(Buffer.from(bytes).toString())
   if(body.op==='hook')throw Error('Reserved')
   return pack({events,reply:await post(bytes)})
 }
}})
