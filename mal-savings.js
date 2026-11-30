(function(root){
"use strict";
const el=id=>document.getElementById(id);
let cfg,epoch=0,busy=false,ready=false;
function status(s){el("malSavingsStatus").textContent=s;}
function clear(){epoch++;ready=false;cfg.setBalance(NaN);el("malSavingsSubmit").disabled=true;el("malSavingsHistory").replaceChildren();el("malSavingsForm").reset();}
async function refresh(owner){
 const version=++epoch;ready=false;cfg.setBalance(NaN);el("malSavingsSubmit").disabled=true;
 if(!owner)return false;
 try{
 const [b,h]=await Promise.all([cfg.client.rpc("dhaftar_mal_balance"),cfg.client.from("amanah_mal_savings_transactions").select("transaction_date,transaction_type,amount,note").eq("user_id",owner).order("created_at",{ascending:false}).limit(20)]);
 if(version!==epoch||cfg.user()!==owner)return false;
 if(b.error||h.error)throw b.error||h.error;
 if(b.data===null||!Number.isFinite(Number(b.data))||!Array.isArray(h.data))throw Error("Invalid Mal savings response");
 cfg.setBalance(Number(b.data));const history=el("malSavingsHistory");history.replaceChildren();
 for(const t of h.data){const row=document.createElement("div");row.className="savings-history-row";const label=document.createElement("span"),value=document.createElement("strong");label.textContent=t.transaction_date+(t.note?" · "+t.note:"");value.textContent=(t.transaction_type==="deposit"?"+":"−")+cfg.money(t.amount,"MVR");row.append(label,value);history.append(row);}
 if(!h.data.length)history.textContent="No savings transactions yet.";
 ready=true;el("malSavingsSubmit").disabled=busy;el("malOverviewStatus").textContent="";return true;
 }catch(e){if(version===epoch&&cfg.user()===owner){el("malSavingsHistory").textContent="History unavailable.";el("malOverviewStatus").textContent="Mal’s balance unavailable; combined totals cannot be verified.";status("Reload before recording savings.");}return false;}
}
async function submit(e){
 e.preventDefault();const owner=cfg.user();if(!ready||busy||!owner)return;
 const raw=el("malSavingsAmount").value.trim(),amount=Number(raw),date=el("malSavingsDate").value,type=el("malSavingsType").value,note=el("malSavingsNote").value.trim()||null;
 if(!/^\d+(\.\d{1,2})?$/.test(raw)||!Number.isFinite(amount)||amount<=0||amount>=1e12||!date||!["deposit","withdrawal"].includes(type)){status("Enter valid savings details.");return;}
 if(!root.confirm((type==="deposit"?"Add ":"Withdraw ")+cfg.money(amount,"MVR")+(type==="deposit"?" to":" from")+" Mal’s savings?"))return;
 busy=true;el("malSavingsSubmit").disabled=true;let req,saved=false,prior=true;
 try{prior=root.DhaftarRequests.hasPending(owner,"mal-savings");req=await root.DhaftarRequests.begin(owner,"mal-savings",[date,type,Math.round(amount*100),note]);if(cfg.user()!==owner)throw Error("Account changed");
 const r=await cfg.client.rpc("dhaftar_record_mal_savings",{p_id:req.id,p_date:date,p_type:type,p_amount:amount,p_note:note});if(r.error)throw r.error;saved=true;root.DhaftarRequests.finish(req);
 if(cfg.user()!==owner)return;el("malSavingsAmount").value="";el("malSavingsNote").value="";status("Saved. Refreshing…");await cfg.refreshAll();if(cfg.user()===owner)status(ready?"Saved successfully.":"Saved; reload to see balance.");
 }catch(err){if(!saved&&req&&!prior&&root.DhaftarRequests.definiteRejection(err))root.DhaftarRequests.finish(req);if(cfg.user()===owner)status(saved?"Saved; reload before another entry.":(err.message||"Unable to confirm")+" Retry with the same details if uncertain.");}
 finally{busy=false;el("malSavingsSubmit").disabled=!ready;}
}
function bind(options){cfg=options;el("malSavingsForm").addEventListener("submit",submit);el("malSavingsDate").value=options.today();}
root.MalSavings=Object.freeze({bind,refresh,clear});
})(globalThis);
