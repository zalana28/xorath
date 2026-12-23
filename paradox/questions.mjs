import assert from 'node:assert/strict'
import {readFileSync,createReadStream,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const {getLlama,LlamaChatSession}=await import('../immortal/node_modules/node-llama-cpp/dist/index.js')
const spec=JSON.parse(readFileSync('../immortal/model.json'))
const path='../immortal/runs/coder.gguf',sha=createHash('sha256')
for await(const b of createReadStream(path))sha.update(b)
assert.equal(sha.digest('hex'),spec.sha256)
const llama=await getLlama({gpu:false,build:'never'})
const model=await llama.loadModel({modelPath:path})
const context=await model.createContext({contextSize:1024,threads:5})
const output={spec,queries:{}}
try{
 for(const family of ['cap','tier','refund']){
  const problem={
   cap:'A 10 percent cashback has a cap of either 5000 or 8000 cents. Pick an order amount where the two rewards differ.',
   tier:'A bonus starts either at 50000 cents inclusive or strictly above 50000 cents. Find an order where the two policies differ.',
   refund:'An order cost 50000 cents. One rule waives a fixed fee for a full refund, the other keeps the fee. Choose a refund amount where the two rules differ.'
  }[family]
  const prompt=problem+' Return one positive integer in cents, at most 100000. No words or punctuation.'
  const sequence=context.getSequence()
  try{
   const session=new LlamaChatSession({contextSequence:sequence,systemPrompt:'Choose the most informative test input. Reply with digits only.'})
   const reply=await session.prompt(prompt,{temperature:0,maxTokens:24,seed:8})
   output.queries[family]={prompt,reply}
   console.log(family,JSON.stringify(reply))
  }finally{sequence.dispose()}
 }
 writeFileSync(process.argv[2],JSON.stringify(output)+'\n',{flag:'wx'})
}finally{await context.dispose();await model.dispose();await llama.dispose()}
