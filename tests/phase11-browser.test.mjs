import "./phase11-reliability.test.mjs";
import {chromium,webkit} from "playwright";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve,extname} from "node:path";
const dir=process.cwd(),pages=["index.html","admin.html","amanah.html","stock.html","spending.html","today.html","statements.html"];
const server=createServer(async(req,res)=>{try{const p=resolve(dir,"."+new URL(req.url,"http://localhost").pathname);if(!p.startsWith(dir+"/"))throw Error("path");const data=await readFile(p);res.setHeader("Content-Type",({".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".webmanifest":"application/manifest+json"})[extname(p)]||"application/octet-stream");res.end(data);}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const base="http://127.0.0.1:"+server.address().port;
const stub=String.raw`
window.supabase={createClient(){const u={id:"10000000-0000-4000-8000-000000000001",email:"fixture@example.invalid"};let session={user:u};const callbacks=[];
const profile={id:u.id,role:"admin",email:u.email,full_name:"Fixture administrator"};
window.fixtureWrites=[];window.fixtureRows=[];window.fixtureVoids=[];
function query(table){let single=false;const q={};for(const k of ["select","eq","neq","is","in","gte","gt","lte","lt","order","limit","range","ilike","match","or","filter"])q[k]=()=>q;q.single=q.maybeSingle=()=>{single=true;return q};q.then=(ok,bad)=>Promise.resolve({data:table==="profiles"?profile:
  table==="stock_items"?[{id:"fixture-item",name:"Rice",category:"Food",unit:"kg",archived:false}]:
  table==="stock_purchases" && single && window.fixtureReceipt?{id:window.fixtureWrites[0],created_by:u.id}:
  table==="stock_purchases" && !single?window.fixtureRows:single?null:[],error:null,count:0}).then(ok,bad);return q;}
const totals=[{currency:"MVR",net_worth:100,savings:40,total_liabilities:20,total_assets:120},{currency:"USD",net_worth:5,savings:0,total_liabilities:0,total_assets:5}];
return {auth:{getSession:async()=>({data:{session},error:null}),getUser:async()=>({data:{user:session?.user},error:null}),onAuthStateChange:f=>{callbacks.push(f);return {data:{subscription:{unsubscribe(){}}}}},signOut:async()=>{session=null;callbacks.forEach(f=>f("SIGNED_OUT",null));return {error:null}}},from:query,rpc:async(name,args)=>{
  if(name==="dhaftar_checked_stock_v2"){
    const {p_id:id,p_date:date,p_batch:bulk,p_lines:lines,p_confirmed:approved}=args;
    const matches=window.fixtureRows.filter(r=>!r.voided_at && r.purchased_on===date && lines.some(
      l=>l.item_id===r.stock_item_id && l.quantity===r.quantity && l.amount===r.amount));
    if(matches.length && matches.some(m=>!approved.includes(m.id))) return {data:{matches},error:null};
    window.fixtureWrites.push(id);
    const rows=lines.map((l,i)=>({id:bulk?id+"-"+i:id,stock_item_id:l.item_id,quantity:l.quantity,
      amount:l.amount,note:l.note,created_at:new Date().toISOString(),created_by:u.id,purchased_on:date}));
    window.fixtureRows.push(...rows);
    if(window.fixtureWrites.length===1) throw Error("Simulated lost response");
    return {data:{receipt:id,purchases:rows.map(r=>r.id)},error:null};
  }
  if(name==="dhaftar_void_reviewed_stock_v2"){
    const r=window.fixtureRows.find(x=>x.id===args.p_id);
    window.fixtureVoids.push(args);
    r.voided_at=new Date().toISOString();r.void_reason=args.p_reason;
    return {data:true,error:null};
  }
  let data=[];if(name==="dhaftar_notifications_v6")data={today:"2026-11-27",notifications:[],unread:0,attention:0};else if(name==="dhaftar_net_worth_v5")data=totals;else if(name==="dhaftar_savings_balance_v1")data=40;else if(name==="dhaftar_mal_balance")data=25;else if(name==="get_dhaftar_summary")data={success:true,through:{month:"November",year:2026},unpaidMonths:0,billBreakdown:[],totalAmountDue:0,totalPaid:0,remainingBalance:0};else if(name==="dhaftar_payment_history_v1")data={rows:[],page:1,page_count:1,payers:[],total_count:0,total_amount:0};else if(/medication/.test(name))data=null;return {data,error:null};}};
}};
`;
try{
for(const [engine,type] of [["chromium",chromium],["webkit",webkit]]){
 const browser=await type.launch({headless:true});
 try{const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await context.route("**/*",async route=>{const url=route.request().url();if(url.startsWith(base+"/"))return route.continue();if(url.includes("@supabase/supabase-js"))return route.fulfill({contentType:"text/javascript",body:stub});return route.abort();});
 const p=await context.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));
 for(const file of pages){errors.length=0;const start=Date.now();await p.goto(base+"/"+file,{waitUntil:"load"});await p.locator(".dx-nav").waitFor({state:"visible",timeout:12000});await p.locator(".dx-smart-tools").waitFor({state:"visible",timeout:12000});const ms=Date.now()-start;assert.ok(ms<15000,file+" shell load timeout");assert.equal(await p.locator(".dx-nav button").count(),2);assert.ok(await p.locator(".dx-nav").getAttribute("aria-label"));assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),file+" horizontal overflow");assert.deepEqual(errors,[],file+" uncaught errors");console.log(engine,file,"mobile shell ready",ms+"ms");}
 await p.goto(base+"/amanah.html");await p.locator("#amanahApp").waitFor({state:"visible"});await p.locator('[data-balance-key="malSavings"]').click();assert.match(await p.locator('[data-balance-key="malSavings"] .masked-value').textContent(),/25\.00/);await p.locator('[data-balance-key="combinedTotal"]').click();assert.match(await p.locator('[data-balance-key="combinedTotal"] .masked-value').textContent(),/65\.00/);await p.locator("#openSharedSavings").click();await p.locator("#malSavingsForm").waitFor({state:"visible"});assert.ok(await p.locator("#malSavingsSubmit").isEnabled());assert.deepEqual(errors,[]);
 await p.goto(base+"/spending.html");await p.locator(".dx-section-nav").waitFor({state:"visible"});await p.locator("#amount").fill("123.45");await p.getByRole("button",{name:"Insights",exact:true}).click();await p.getByRole("button",{name:"Add spending",exact:true}).click();assert.equal(await p.locator("#amount").inputValue(),"123.45");
 await p.getByRole("button",{name:"Privacy",exact:true}).click();await p.locator(".dx-privacy-cover[open]").waitFor();await p.getByRole("button",{name:"Show Dhaftar",exact:true}).click();assert.equal(await p.locator(".dx-privacy-cover[open]").count(),0);
 await p.locator(".dx-nav").getByRole("button",{name:"Add",exact:true}).click();await p.getByRole("link",{name:"Household payment",exact:true}).click();await p.locator("#paymentCard").waitFor({state:"visible"});assert.equal(await p.locator(".dx-section-nav button[aria-pressed=true]").textContent(),"Payment");
 await p.goto(base+"/stock.html");
 await p.locator('#stockApp').waitFor({state:"visible"});
 await p.locator('.dx-status[data-state="online"]').waitFor();
 await p.locator('.dx-update').click();
 await p.getByText("Dhaftar is up to date.").waitFor();
 await p.getByRole("button",{name:"Record purchase",exact:true}).click();
 await p.locator("#purchaseQty").fill("2");
 await p.locator("#purchaseAmount").fill("24.50");
 const save = p.locator('#purchaseForm button[type="submit"]');
 await p.evaluate(()=>{
   Object.defineProperty(navigator,"onLine",{configurable:true,value:false});
   dispatchEvent(new Event("offline"));
 });
 await save.click();
 await p.locator('#purchaseStatus').filter({hasText:"Offline"}).waitFor();
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),0);
 await p.evaluate(()=>{
   delete navigator.onLine;
   dispatchEvent(new Event("online"));
 });
 await p.locator('.dx-status[data-state="online"]').waitFor();
 await save.click();
 await p.locator('#purchaseStatus').filter({hasText:"Pending confirmation"}).waitFor();
 await p.locator('#purchaseDialog button').filter({hasText:"Check status"}).waitFor();
 assert.equal(await p.locator('#purchaseAmount').inputValue(),"24.50");
 await p.evaluate(()=>{window.fixtureReceipt=true;});
 await p.locator('#purchaseDialog button').filter({hasText:"Check status"}).click();
 await p.locator("#stockReceiptText").filter({hasText:"already saved"}).waitFor();
 assert.equal(await p.locator("#purchaseDialog").isVisible(),false);
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),1);
 assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith("dhaftar-pending-v1:"))),false);
 await p.getByRole("button",{name:"Shopping",exact:true}).click();
 await p.locator("#openBulkPurchase").click();
 await p.locator('#bulkLines select').selectOption("fixture-item");
 await p.locator('[data-field="quantity"]').fill("1");
 await p.locator('[data-field="amount"]').fill("7");
 await p.locator('#stockBulkForm button[type="submit"]').click();
 await p.locator("#stockReceiptText").filter({hasText:"All 1 purchases saved."}).waitFor();
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),2);
 assert.deepEqual(errors,[]);
 console.log(engine,"mobile connection state, lost confirmation, receipt recovery and bulk purchase passed");
 // A deliberate second entry must prompt, separately from the lost response above.
 await p.locator("#openBulkPurchase").click();
 await p.locator('#bulkLines select').selectOption("fixture-item");
 await p.locator('[data-field="quantity"]').fill("1");
 await p.locator('[data-field="amount"]').fill("7");
 await p.locator('#stockBulkForm button[type="submit"]').click();
 await p.locator('#matchDialog[open]').waitFor();
 await p.locator('#matchBack').click();
 await p.locator('#bulkStatus').filter({hasText:"No new purchase saved"}).waitFor();
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),2);
 await p.locator('#stockBulkDialog [data-close-dialog]').click();
 await p.getByRole("button",{name:"Items",exact:true}).click();
 await p.getByRole("button",{name:"Record purchase",exact:true}).click();
 await p.locator("#purchaseQty").fill("2");
 await p.locator("#purchaseAmount").fill("24.50");
 await save.click();
 await p.locator('#matchDialog[open]').waitFor();
 assert.match(await p.locator("#matchList").textContent(),/Rice/);
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),2);
 await p.locator('#matchProceed').click();
 await p.locator("#reviewHeading").filter({hasText:"Possible duplicates (1)"}).waitFor();
 assert.equal(await p.evaluate(()=>window.fixtureWrites.length),3);
 await p.locator("#reviewHeading").click();
 assert.equal(await p.locator('#reviewList button').count(),2);
 await p.locator('#reviewList button').last().click();
 await p.locator('#undoCancel').click();
 assert.equal(await p.evaluate(()=>window.fixtureVoids.length),0);
 await p.locator('#stockCheck').click();
 await p.locator('#undoConfirm').click();
 await p.locator('#undoDialog').waitFor({state:"hidden"});
 assert.equal(await p.locator('#reviewPanel').isVisible(),false);
 assert.equal(await p.evaluate(()=>window.fixtureVoids.length),1);
 assert.ok(await p.evaluate(()=>window.fixtureVoids[0].p_id===window.fixtureWrites[2] &&
     window.fixtureVoids[0].p_keep_id===window.fixtureWrites[0]));
 assert.equal(await p.evaluate(()=>window.fixtureRows.filter(r=>!r.voided_at).length),2);
 assert.deepEqual(errors,[]);
 console.log(engine,"single and bulk duplicate review, explicit repeat and undo passed");
 await context.close();}finally{await browser.close();}
}
}finally{server.close();}
