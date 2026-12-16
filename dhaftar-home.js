/* Private home dashboard; read-only existing RPCs. */
(function(root){
"use strict";
let client,epoch=0,active=false,loading=false;
const el=id=>document.getElementById(id);
const money=(n,c)=>n!==null&&n!==undefined&&n!==""&&Number.isFinite(Number(n))?c+" "+Number(n).toLocaleString("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2}):"Unavailable";
function clear(){++epoch;active=false;loading=false;el("dxDashboard").hidden=true;for(const id of ["dxWorth","dxSavings","dxDebt","dxUsd"])el(id).textContent="—";el("dxAttention").replaceChildren();el("dxReminderCount").textContent="";el("dxDashboardStatus").textContent="Loading private balances…";}
function renderTotals(rows){const m=rows.find(r=>r.currency==="MVR"),u=rows.find(r=>r.currency==="USD");el("dxWorth").textContent=money(m?.net_worth,"MVR");el("dxSavings").textContent=money(m?.savings,"MVR");el("dxDebt").textContent=money(m?.total_liabilities,"MVR");el("dxUsd").textContent=money(u?.net_worth,"USD");}
function attentionRows(feed){const order={overdue:0,attention:1,today:2,upcoming:3};return (feed?.notifications||[]).filter(n=>!n.snoozed).sort((a,b)=>(order[a.urgency]??4)-(order[b.urgency]??4)||String(a.due_date||"").localeCompare(String(b.due_date||"")));}
function renderAttention(feed){const box=el("dxAttention");box.replaceChildren();const list=attentionRows(feed);for(const n of list.slice(0,5)){const a=document.createElement("a");a.href="today.html";a.className="dx-attention-row";const t=document.createElement("strong");t.textContent=n.title;const d=document.createElement("small");d.textContent=root.DhaftarNotifications.urgency(n)+(n.due_date?" · "+n.due_date:"");a.append(t,d);box.append(a);}if(!list.length)box.textContent="No active reminders.";el("dxReminderCount").textContent=String(list.length)+" active";}
async function refresh(){if(!active||loading)return;loading=true;const t=++epoch;try{const worth=await client.rpc("dhaftar_net_worth_v5");if(t!==epoch||!active)return;if(worth.error||!Array.isArray(worth.data))throw Error("Dashboard unavailable");renderTotals(worth.data);root.DhaftarStatus?.synced("Balances");el("dxDashboardStatus").textContent="Latest recorded balances · currencies shown separately";}catch(e){if(t===epoch){for(const id of ["dxWorth","dxSavings","dxDebt","dxUsd"])el(id).textContent="—";el("dxDashboardStatus").textContent="Unable to refresh balances. Try again.";}}finally{if(t===epoch)loading=false;}}
function access(ok){if(!ok){clear();return;}const feed=root.DhaftarNotifications.getFeed();if(!feed||!Array.isArray(feed.notifications)){clear();return;}renderAttention(feed);if(!active){active=true;el("dxDashboard").hidden=false;void refresh();}}

let oldRequest=0;
async function refreshOldHousehold(){
 if(typeof document.querySelector!=="function")return;
 const card=document.querySelector(".old-household-card");if(!card)return;
 const totals=card.querySelectorAll(".old-household-totals strong"),bar=card.querySelector(".old-household-progress"),caption=card.querySelector(".old-household-caption"),foot=card.querySelector(".old-household-caption:last-child");
 if(totals.length!==3||!bar||!caption)return;
 const token=++oldRequest;
 for(const t of totals)t.textContent="—";caption.textContent="Loading recorded repayments…";bar.firstElementChild.style.width="0%";
 try{
 const r=await client.from("dhaftar_old_household_summary").select("original_amount,total_paid,remaining,excess_paid").single();
 if(token!==oldRequest)return;
 if(r.error||!r.data)throw Error("Ledger unavailable");
 const a=Number(r.data.original_amount),p=Number(r.data.total_paid),b=Number(r.data.remaining),x=Number(r.data.excess_paid);
 if(![a,p,b,x].every(Number.isFinite)||a<=0||p<0||b<0||x<0)throw Error("Invalid balance");
 [a,p,b].forEach((v,i)=>totals[i].textContent=money(v,"MVR"));
 const percent=Math.min(100,Math.max(0,p/a*100));bar.firstElementChild.style.width=percent+"%";bar.setAttribute("aria-label",Math.round(percent)+" percent paid");
 caption.textContent=Math.round(percent)+"% paid · "+Math.round(b/a*100)+"% outstanding"+(x>0?" · Excess: "+money(x,"MVR"):"");
 if(foot)foot.textContent="Totals are calculated from the original paid amount and recorded historical repayments; planned installments are not automatically counted.";
 }catch(e){if(token===oldRequest){caption.textContent="Unable to load recorded repayments. Refresh to retry.";bar.setAttribute("aria-label","Repayment progress unavailable");}}
}
function bind(c){client=c;void refreshOldHousehold();root.addEventListener("pageshow",()=>void refreshOldHousehold());root.addEventListener("focus",()=>void refreshOldHousehold());el("dxDashboardRefresh").addEventListener("click",()=>{void refresh();void root.DhaftarNotifications.refresh();});root.addEventListener("dhaftar:notification-access",e=>access(e.detail===true));root.addEventListener("focus",()=>void refresh());access(root.DhaftarNotifications.hasAccess());}
root.DhaftarHome=Object.freeze({bind,money,attentionRows});
})(globalThis);
