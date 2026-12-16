/* Review is advisory. Only a deliberate second submission may confirm exact matches.
   Voiding always targets an individual receipt and keeps its audit history. */
(function(root) {
  "use strict";
  let cfg, correcting = false;
  const el = id => document.getElementById(id);
  function node(tag, text, className) {
    const n = document.createElement(tag);
    n.textContent = text;
    if (className) n.className = className;
    return n;
  }
  function action(label, fn, kind = "") {
    const b = node("button",label,"button " + kind);
    b.type = "button";
    b.addEventListener("click",fn);
    return b;
  }
  function key(row) {
    return JSON.stringify([row.stock_item_id,row.purchased_on,
      Math.round(Number(row.quantity)*1000),Math.round(Number(row.amount)*100)]);
  }
  function groups(rows) {
    const map = new Map();
    for (const row of rows) {
      if (row.voided_at) continue;
      const k = key(row);
      if (!map.has(k)) map.set(k,[]);
      map.get(k).push(row);
    }
    return [...map.values()].filter(a=>a.length>1).map(a=>a.sort(compare)).sort((a,b)=>compare(b.at(-1),a.at(-1)));
  }
  function compare(a,b) {
    return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
  }
  function description(row) {
    const item = cfg.item(row.stock_item_id);
    return [item?.name || "Archived item", cfg.date(row.purchased_on),
      (Number(row.quantity)+" "+(item?.unit||"")).trim(), cfg.money(Math.round(Number(row.amount)*100))].join(" · ");
  }
  function detail(row) {
    const t = new Date(row.created_at).toLocaleString("en-GB",{
      timeZone:"Indian/Maldives",day:"numeric",month:"short",year:"numeric",
      hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false
    });
    return ["Entered "+t+" (Maldives)",row.shop,row.note,"Ref "+row.id.slice(-8)].filter(Boolean).join(" · ");
  }
  function summary(row) {
    const box = node("div","","review-row");
    box.append(node("strong",description(row)),node("small",detail(row)));
    return box;
  }
  function render() {
    const matches = groups(cfg.rows()), box = el("reviewList");
    el("reviewPanel").hidden = !matches.length;
    el("reviewHeading").textContent = "Possible duplicates ("+matches.length+")";
    box.replaceChildren();
    for (const rows of matches) {
      const group = node("div","","review-group");
      group.append(node("strong",description(rows[0])));
      for (const row of rows) {
        const entry = node("div","","review-row");
        entry.append(node("small",detail(row)),action("Review entry",()=>undo(row.id)));
        group.append(entry);
      }
      box.append(group);
    }
  }
  function ask(matches, bulk) {
    const dialog = el("matchDialog"), list = el("matchList");
    list.replaceChildren(...matches.map(summary));
    el("matchExplain").textContent = bulk
      ? "These purchases already match lines in this batch. Go back to remove repeated lines, or confirm that every line is a new purchase."
      : "The item, date, quantity and total match an existing purchase. Save again only if you bought it twice.";
    el("matchProceed").textContent = bulk ? "Save all as new purchases" : "Save as a separate purchase";
    dialog.returnValue = "";
    return new Promise(resolve=>{
      dialog.addEventListener("close",()=>resolve(dialog.returnValue==="confirm"),{once:true});
      dialog.showModal();
      el("matchBack").focus();
    });
  }
  function write(date, lines, batch, shop) {
    return (id,confirmed)=>cfg.client.rpc("dhaftar_checked_stock_v2",{
      p_id:id,p_date:date,p_lines:lines,p_batch:batch,p_shop:shop,p_confirmed:confirmed
    });
  }
  function latest(ids) {
    const rows = cfg.rows().filter(row=>ids.includes(row.id) && !row.voided_at);
    if (rows.length===1) return undo(rows[0].id);
    const box = el("lastLines");
    box.replaceChildren();
    for (const row of rows) {
      const entry = summary(row);
      entry.append(action("Review entry",()=>{el("lastDialog").close();undo(row.id);}));
      box.append(entry);
    }
    if (!rows.length) box.append(node("p","No active entries remain for this purchase."));
    el("lastDialog").showModal();
  }
  function undo(id) {
    if (correcting || root.StockReceipts.busy()) return;
    const row = cfg.rows().find(r=>r.id===id && !r.voided_at);
    if (!row) return;
    const keeper = cfg.rows().find(r=>!r.voided_at && r.id!==id && key(r)===key(row));
    const dialog = el("undoDialog"), field = el("undoReason"), info = el("undoInfo");
    info.replaceChildren(summary(row));
    if (keeper) info.append(node("p","This matching entry will stay in your history."),summary(keeper));
    if (row.run_out_on) info.append(node("p","This purchase also has a recorded run-out date."));
    field.value = keeper ? "Duplicate purchase" : "";
    el("undoStatus").textContent = "";
    el("undoForm").onsubmit = async event=>{
      event.preventDefault();
      if (correcting) return;
      const reason = field.value.trim(), status = el("undoStatus");
      if (reason.length<3) {status.textContent="Enter a reason of at least 3 characters.";return;}
      const user=cfg.user();
      if (!user || navigator.onLine===false) {status.textContent="Reconnect and try again.";return;}
      correcting=true;
      el("undoFields").disabled=true;
      status.textContent="Checking the selected entry…";
      let timer, saved=false;
      try {
        const result=await Promise.race([
          cfg.client.rpc("dhaftar_void_reviewed_stock_v2",{p_id:row.id,p_keep_id:keeper?.id||null,p_reason:reason}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Confirmation timed out.")),30000);})
        ]);
        if (user!==cfg.user()) return;
        if (result.error) throw result.error;
        if (typeof result.data!=="boolean") throw Error("No confirmation received.");
        saved=true;
        await cfg.refresh();
        if (user!==cfg.user()) return;
        dialog.close();
        const text=result.data ? "Purchase voided. Spending and restock estimates updated." : "This purchase was already inactive. Stock refreshed.";
        if (el("stockCheck").dataset.undo==="true") el("stockReceipt").hidden=true;
        cfg.message(text);
        el("message").scrollIntoView({block:"center"});
      } catch(error) {
        status.textContent=saved ? "Entry is inactive. Reload Stock to refresh totals." :
          (error.message || "Could not confirm.")+" Refresh stock before trying again.";
      } finally {
        clearTimeout(timer);
        correcting=false;
        el("undoFields").disabled=false;
        el("undoConfirm").disabled=saved;
      }
    };
    el("undoConfirm").disabled=false;
    dialog.showModal();
    el("undoCancel").focus();
  }
  function bind(options) {
    cfg=options;
    el("undoCancel").addEventListener("click",()=>el("undoDialog").close());
    el("undoDialog").addEventListener("cancel",event=>{if(correcting)event.preventDefault();});
  }
  root.StockReview=Object.freeze({groups,render,ask,write,latest,undo,bind});
})(globalThis);
