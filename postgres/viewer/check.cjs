const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'), {resolve}=require('node:path');
(async()=>{
 for (const engine of (process.env.XR_CHROMIUM_ONLY?[chromium]:[chromium,webkit])){
 const b=await engine.launch({executablePath:engine===webkit?process.env.XR_WEBKIT:undefined});
 try{
 for(const width of [1366,768,390,320]){
   const page=await b.newPage({viewport:{width,height:880},reducedMotion:'reduce',offline:true});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith('http'))errors.push(r.url())});
   await page.goto(pathToFileURL(resolve(process.argv[2])).href);
   await page.evaluate(()=>document.fonts.ready);
   const hasRoom=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'overflow at '+width);
   const shot=async state=>{if(engine===chromium&&process.env.SHOTS)await page.screenshot({fullPage:true,path:resolve(process.env.SHOTS,state+width+'.png')})};
   await hasRoom();await shot('start');
   const runs=await page.locator('#runs option').count();
   assert.equal(runs,Number(process.argv[3]||6));
   await page.locator('#solve').press('Enter');assert.equal(await page.innerText('#label'),'Accepted');
   await shot('solved');
   await page.locator('#raw summary').press('Enter');
   const ops=await page.locator('#actions option').evaluateAll(el=>el.map(x=>x.value));
   assert.equal(ops.length,8);
   for(let i=0;i<runs;i++){
     await page.selectOption('#runs',String(i));
     for(const op of ops){
       if(width>730)await page.click('button[data-op="'+op+'"]');
       else await page.selectOption('#actions',op);
       assert.equal(await page.innerText('#label'),op==='cancel-migrations'?'Accepted':'Rejected');
       assert.equal(await page.locator('#actions').inputValue(),op);
       const data=JSON.parse(await page.innerText('#receipt'));
       assert.equal(data.originalRequests.length,5);assert.equal(data.sourceAndRestoredSessionsIdentical,true);
       assert.equal(data.point,data.guest.point);
       if (op==='cancel-migrations')assert.equal(data.retryReceipt[0].orders,1);
       if (op==='commit-now')assert.equal(data.schema.columns.length,5);
       await hasRoom();
     }
     if(i===4) assert.match(await page.innerText('#case'),/withheld/);
   }
   await page.locator('#raw summary').press('Enter');
   if(process.argv[4]==='final'){
     await page.click('nav a[href="#prices"]');
     assert.equal(await page.locator('#situations button').count(),4);
     for(let i=0;i<4;i++){
       await page.locator('#situations button').nth(i).press('Enter');
       await page.locator('#prices .paper summary').click();
       let accepted=0;
       for(const feed of ['a','b','both','neither']){
         if(width<=730)await page.selectOption('#cancel',feed);
         for(const tx of ['commit','rollback']){
           if(width<=730)await page.selectOption('#txn',tx);
           else await page.locator('[data-action="'+feed+'-'+tx+'"]').press('Enter');
           const source=JSON.parse(await page.innerText('#observed'));
           assert.equal(source.action,feed+'-'+tx);
           assert.equal(await page.innerText('#charge'),'$'+(source.receipt.cents/100).toFixed(2));
           assert.equal(await page.locator('#matrix [aria-pressed=true]').getAttribute('data-action'),source.action);
           assert.equal(source.rows,tx==='commit'?20000:0);
           assert.equal(source.restoredSessionsMatch,true);
           assert.equal(source.point,source.vm.point);
           if(await page.innerText('#admit')==='Accepted'){
             accepted++;
             assert.equal(source.receipt.cents,7606);
             assert.equal(source.rows,20000);
           }
           await hasRoom();
         }
       }
       assert.equal(accepted,i<3?1:0);
       await page.locator('#prices .paper summary').click();
       await page.locator('#reveal').press('Enter');
       if(i===3)assert.match(await page.innerText('#pick'),/Abstain/);
       else {
         assert.equal(await page.inputValue('#cancel'),['b','a','neither'][i]);
         assert.equal(await page.inputValue('#txn'),'commit');
         assert.equal(await page.innerText('#admit'),'Accepted');
       }
       await hasRoom();
       if(i===1)await shot('prices');
     }
     console.log('PASS',engine.name(),width,'32 price branches and refusal');
   }
   await page.click('nav a[href="#compare"]');
   await page.click('#compare summary');
   await hasRoom();assert.deepEqual(errors,[]);
   if(process.argv[4]==='final')assert.equal(await page.locator('#charts .track').count(),6);
   console.log('PASS',engine.name(),width,runs*8,'responses, receipts, keyboard, offline');
   await page.close();
 }
 }finally{await b.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1})
