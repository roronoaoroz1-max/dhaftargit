import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {webcrypto} from "node:crypto";
import vm from "node:vm";
import {execFileSync} from "node:child_process";
execFileSync(process.execPath,["scripts/release.mjs","--check"]);
const source = name => readFileSync(new URL("../" + name + ".js",import.meta.url),"utf8");
const wait = () => new Promise(r => setTimeout(r,10));
const data = new Map(), writes = [], records = new Map();
const localStorage = {getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)};
const owner = "fixture-a", single = "stock-purchase", batch = "stock-batch";
const item = ["item",2,1234,"2026-12-16","private note"];
let unavailable = false, blockRefresh = false, reads = 0;
const client = {from(table) {
  const where = {};
  return {
    select(){return this;}, eq(k,v){where[k]=v;return this;},
    async maybeSingle() {
      reads++;
      const column = table === "stock_purchases" ? "created_by" : "user_id";
      assert.equal(where[column],owner);
      if (unavailable) throw Error("Network offline");
      return {data:records.get(where.id)??null,error:null};
    }
  };
}};
function boot() {
  const events = {}, nodes = {};
  function node() {
    return {dataset:{}, textContent:"", hidden:false, open:false, setAttribute(){},querySelectorAll(){return [];},
      showModal(){this.open=true;}, close(){this.open=false;},addEventListener(){},after(){},replaceChildren(){},scrollIntoView(){}};
  }
  const el = id => nodes[id]??=node();
  const listen = (name,fn) => {events[name]=fn;};
  const states=[];
  const ctx = vm.createContext({crypto:webcrypto, TextEncoder, localStorage, navigator:{onLine:true},
    document:{createElement:node, getElementById:el,addEventListener:listen,hidden:false},
    addEventListener:listen, setTimeout,clearTimeout,DhaftarStatus:{transaction:(s,v)=>states.push([s,v])}});
  ctx.window = ctx;
  for (const name of ["transaction-requests","stock-receipts"]) vm.runInContext(source(name),ctx);
  const api = ctx.DhaftarRequests, ui = ctx.StockReceipts;
  ui.bind({user:()=>owner,client,async refresh(){if (blockRefresh) throw Error("refresh");}});
  ui.start();
  return {ui,api,events,states,el,ctx};
}
let t = boot();
t.ctx.navigator.onLine=false;
await t.ui.save(single,item,()=>assert.fail("Offline write"),"");
assert.match(t.el("purchaseStatus").textContent,/Offline/);
assert.equal(data.size,0);
t.ctx.navigator.onLine=true;
const drop = async id=>{writes.push(id);throw Error("Lost response");};
const success = async id=>{writes.push(id);return {data:id,error:null};};
await Promise.all([t.ui.save(single,item,drop,""),t.ui.save(single,item,drop,"")]);
await wait();
assert.equal(writes.length,1);
assert.equal(reads,1);
assert.equal(t.api.pendingRequest(owner,single).id,writes[0]);
assert.equal(t.api.pendingRequest("other",single),null);
assert.match(t.el("purchaseStatus").textContent,/Pending confirmation/);
assert.deepEqual(Object.keys(JSON.parse([...data.values()][0])).sort(),["digest","id"]);
assert.equal(t.ui.open(batch),false);
await t.ui.save(single,[...item,"changed"],success,"");
assert.equal(writes.length,1);
await t.ui.save(single,item,success,"Saved");
assert.equal(writes[1],writes[0]);
assert.equal(data.size,0);
assert.equal(t.states.at(-1)[1],"saved");
assert.equal(t.el("stockReceiptText").textContent,"Saved");
for (const scope of [single,batch]) {
  t=boot();
  unavailable=true;
  await t.ui.save(scope,item,drop,"");
  await wait();
  const id=writes.at(-1), count=writes.length;
  records.set(id,{id,created_by:"someone else",user_id:"someone else"});
  unavailable=false;
  t=boot();
  await wait();
  assert.equal(t.api.pendingRequest(owner,scope).id,id);
  records.set(id,{id,created_by:owner,user_id:owner});
  await t.events.online();
  assert.equal(data.size,0);
  assert.equal(writes.length,count);
  assert.match(t.el("stockReceiptText").textContent,/already saved/);
}
t=boot();
await t.ui.save(single,item,async()=>({error:{code:"22023",message:"Bad date"}}),"");
assert.equal(data.size,0);
assert.equal(t.el("purchaseStatus").textContent,"Bad date");
blockRefresh=true;
await t.ui.save(single,item,success,"Saved");
assert.equal(t.ui.open(single),false);
assert.match(t.el("stockReceiptText").textContent,/Purchase saved. Could not refresh/);
assert.equal(data.size,0);
blockRefresh=false;
await t.el("stockCheck").onclick();
assert.equal(t.ui.open(single),true);
const count=writes.length;
await assert.rejects(t.api.submit(owner,single,item,success,writes.at(-1)),/status changed/);
assert.equal(writes.length,count);
t.ctx.setTimeout=(fn,ms)=>setTimeout(fn,ms===30000?1:ms);
await assert.rejects(t.api.submit(owner,"spending-entry",item,()=>new Promise(()=>{})),/timed out/);
const delayed=t.api.pendingRequest(owner,"spending-entry");
assert.ok(delayed.id);
await t.api.submit(owner,"spending-entry",item,success);
assert.equal(writes.at(-1),delayed.id);
assert.equal(data.size,0);
console.log("PASS: offline, double submits, response loss, retry identity, reload, owner checks, bulk receipts, timeouts and refresh failures");

function runningPage({edited=false,open=false,visible=true,query="",storage={},version="2.1.1"}={}) {
  const node=()=>({dataset:{},setAttribute(){},addEventListener(){}});
  const bar={...node(),children:[node(),node(),node(),node()]};
  const events={}, replacements=[];
  const test=vm.createContext({
    document:{
      currentScript:{src:"https://example.invalid/demo/dhaftar-status.js?v=2.1.0"},
      body:{append(){}},hidden:!visible,createElement:()=>bar,
      querySelector:s=>s==="main"?{prepend(){}}:open, querySelectorAll:()=>[],
      addEventListener:(e,fn)=>{events[e]=fn;}
    },
    URL,AbortController,localStorage:storage,navigator:{onLine:true},
    location:{href:"https://example.invalid/demo/stock.html"+query+"#items",replace:u=>replacements.push(u)},
    addEventListener:(e,fn)=>{events[e]=fn;},setInterval(){},setTimeout,clearTimeout,
    fetch:async(url,options)=>{
      assert.match(url,/^\.\/dhaftar-version\.json\?t=/);
      assert.equal(options.cache,"no-store");
      assert.equal(options.credentials,"omit");
      return {ok:true,json:async()=>({version})};
    }
  });
  test.window=test;
  vm.runInContext(source("dhaftar-status"),test);
  if (edited) events.input({isTrusted:true});
  return {test,replacements,events,bar};
}
const clean=runningPage({query:"?view=compact"});
const blocked=[{edited:true},{open:true},{visible:false},{query:"?dv=2.1.1"},{query:"?code=secret"},
  {storage:{"dhaftar-pending-v1:user:stock-purchase":"pending"}},{version:"2.1.0"},{version:"2.0.9"},{version:"bad"}].map(runningPage);
const saving=runningPage();
saving.test.DhaftarStatus.transaction("payment","saving");
await wait();
assert.deepEqual(clean.replacements,["https://example.invalid/demo/stock.html?view=compact&dv=2.1.1#items"]);
for(const page of [...blocked,saving]) assert.deepEqual(page.replacements,[]);
clean.test.navigator.onLine=false;
clean.events.offline();
assert.equal(clean.bar.dataset.state,"offline");
clean.test.navigator.onLine=true;
clean.events.online();
assert.equal(clean.bar.dataset.state,"waiting");
await wait();
assert.equal(clean.bar.dataset.state,"online");
console.log("PASS: guarded updates, offline and reconnect indicators, version validation, deep links and reload loop prevention");

// The warning is not a failed save. Cancelling must leave no new pending request.
const reviewCtx=vm.createContext({});
vm.runInContext(source("stock-review"),reviewCtx);
const row={id:"a",created_at:"2026-12-16T08:00:00Z",purchased_on:"2026-12-16",stock_item_id:"rice",quantity:1.25,amount:20.5};
const duplicates=reviewCtx.StockReview.groups([row,
  {...row,id:"b",quantity:"1.250",amount:"20.50",note:"second shop"},
  {...row,id:"c",amount:"20.51"}, {...row,id:"d",quantity:"1.251"},
  {...row,id:"e",stock_item_id:"milk"},{...row,id:"f",purchased_on:"2026-12-15"},
  {...row,id:"g",voided_at:"2026-12-16"}]);
assert.equal(duplicates.length,1);
assert.deepEqual(Array.from(duplicates[0],r=>r.id),["a","b"]);
blockRefresh=false;
for (const scope of [single,batch]) {
  t=boot();
  const seen=[];
  t.ctx.StockReview={ask:async (matches,bulk)=>{
    assert.equal(bulk,scope===batch);
    seen.push(matches.length);
    return false;
  }};
  const matched=async()=>({data:{matches:[row]}});
  await t.ui.save(scope,item,matched,"");
  assert.deepEqual(seen,[1]);
  assert.equal(data.size,0);
  assert.equal(t.states.at(-1)[1],"review");
  let sentCount=0;
  t.ctx.StockReview.ask=async matches=>{seen.push(matches.length);return true;};
  await t.ui.save(scope,item,async (id,allow)=>{
    if(allow.length===0) return matched();
    if(allow.length===1) return {data:{matches:[row,{...row,id:"b"}]}};
    assert.deepEqual([...allow],["a","b"]);
    sentCount++;
    return {data:{receipt:id,purchases:[id]}};
  },"Saved");
  assert.deepEqual(seen,[1,1,2]);
  assert.equal(sentCount,1);
  assert.equal(data.size,0);
  assert.equal(t.states.at(-1)[1],"saved");
}
console.log("PASS: group matching, cancellation, changed match sets and deliberate repeat for both purchase modes");
