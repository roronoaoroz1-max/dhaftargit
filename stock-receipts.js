/* A lost response can still be a committed purchase. Only the original user
   and the original request ID can resolve a pending submission. */
(function (root) {
  "use strict";
  const single = "stock-purchase", batch = "stock-batch";
  const el = id => document.getElementById(id);
  const api = root.DhaftarRequests;
  const forms = {
    [single]: {dialog:"purchaseDialog", status:"purchaseStatus", table:"stock_purchases", owner:"created_by", label:"purchase"},
    [batch]: {dialog:"stockBulkDialog", status:"bulkStatus", table:"dhaftar_stock_batches_v4", owner:"user_id", label:"bulk purchase"}
  };
  let cfg, busy = false, stale = false, ready = false;
  const retained = new Map();
  function pending(scope) {
    return api.pendingRequest(cfg.user(),scope);
  }
  function banner(message, action, label) {
    const box = el("stockReceipt"), button = el("stockCheck");
    box.hidden = !message;
    el("stockReceiptText").textContent = message;
    button.dataset.undo = "false";
    button.hidden = !action;
    button.textContent = label || "Check status";
    button.onclick = action || null;
  }
  function showPending(scope) {
    const text = "Pending confirmation for a " + forms[scope].label +
      ". Check status before entering it again. Only retry the original details.";
    el(forms[scope].status).textContent = text;
    forms[scope].button.hidden = false;
    banner(text, () => check(scope));
    root.DhaftarStatus?.transaction(scope,"pending");
  }
  function lock(scope, value) {
    const dialog = el(forms[scope].dialog);
    for (const n of dialog.querySelectorAll("input,select,button")) n.disabled = value;
    dialog.setAttribute("aria-busy", String(value));
  }
  // Closing a pending form keeps the entered details in memory on this page.
  function open(scope) {
    if (busy) return false;
    if (stale) {
      el("stockReceipt").scrollIntoView({block:"center"});
      return false;
    }
    try {
      const other = scope === single ? batch : single;
      if (pending(other) && !pending(scope)) {
        showPending(other);
        el("stockReceipt").scrollIntoView({block:"center"});
        return false;
      }
      if (retained.has(scope)) {
        el(forms[scope].dialog).showModal();
        return false;
      }
      forms[scope].button.hidden = !pending(scope);
      el(forms[scope].status).textContent = pending(scope)
        ? "Pending confirmation. Enter the original details to retry safely." : "";
      return true;
    } catch (_) {
      banner("Cannot read the pending save on this device. Check your purchase history first.");
      return false;
    }
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    el("stockCheck").disabled = true;
    try {
      await cfg.refresh();
      stale = false;
      banner("Purchase saved. Stock is up to date.");
    } catch (_) {
      banner("Purchase saved. Could not refresh stock. Do not enter it again.", refresh, "Refresh stock");
    } finally {
      busy = false;
      el("stockCheck").disabled = false;
    }
  }
  async function confirmed(scope, message, ids = []) {
    retained.delete(scope);
    forms[scope].button.hidden = true;
    const dialog = el(forms[scope].dialog);
    if (dialog.open) dialog.close();
    el(forms[scope].status).textContent = "";
    if (scope === batch) {
      el("bulkLines").replaceChildren();
      el("bulkShop").value = "";
    }
    stale = true;
    banner(message);
    try {
      await cfg.refresh();
      stale = false;
      if (ids.length && root.StockReview) {
        banner(message,()=>root.StockReview.latest(ids),ids.length===1?"Review / undo":"Review purchases");
        el("stockCheck").dataset.undo = "true";
      }
    } catch (_) {
      banner("Purchase saved. Could not refresh stock. Do not enter it again.", refresh, "Refresh stock");
    }
  }
  async function check(scope) {
    if (!ready || busy || !cfg.user()) return;
    const user = cfg.user(), f = forms[scope];
    let timer;
    busy = true;
    try {
      const req = pending(scope);
      if (!req) return;
      lock(scope,true);
      el(f.status).textContent = "Checking purchase status…";
      banner("Checking purchase status…");
      const result = await Promise.race([
        cfg.client.from(f.table).select("id," + f.owner).eq("id",req.id).eq(f.owner,user).maybeSingle(),
        new Promise((_,reject) => { timer = setTimeout(() => reject(Error("Timeout")),12000); })
      ]);
      if (cfg.user() !== user) return;
      if (result.error || result.data?.id !== req.id || result.data?.[f.owner] !== user) {
        showPending(scope);
        return;
      }
      api.finish(req);
      root.DhaftarStatus?.transaction(scope,"saved");
      await confirmed(scope,"Purchase already saved. No duplicate was added.",scope===single?[req.id]:[]);
    } catch (_) {
      if (cfg.user() === user) showPending(scope);
    } finally {
      clearTimeout(timer);
      lock(scope,false);
      busy = false;
    }
  }
  async function recover() {
    if (busy || !ready || !cfg.user() || document.hidden) return;
    for (const scope of [single,batch]) {
      try { if (pending(scope)) await check(scope); }
      catch (_) { banner("Could not check pending saves. Check your stock history."); }
    }
  }
  async function save(scope, payload, send, message) {
    if (busy || stale || !cfg.user()) return;
    const user = cfg.user(), f = forms[scope], status = el(f.status);
    busy = true;
    lock(scope,true);
    status.textContent = "Saving… Please wait.";
    let sent = null;
    try {
      let approved = [], ids = [];
      for (;;) {
        const expected = retained.get(scope) || pending(scope)?.id;
        try {
          await api.submit(user, scope, payload, async id => {
            if (cfg.user() !== user) throw Error("Account changed.");
            sent = id;
            const result = await send(id,approved);
            if (result.error) return result;
            if (Array.isArray(result.data?.matches) && result.data.matches.length) {
              throw Object.assign(Error("Review matching purchases."),{
                code:"STOCK_REVIEW",matches:result.data.matches
              });
            }
            if (result.data?.receipt === id && Array.isArray(result.data.purchases)) {
              ids = result.data.purchases;
              return {data:id,error:null};
            }
            return result;
          },expected);
          break;
        } catch (error) {
          if (error.code!=="STOCK_REVIEW" || cfg.user()!==user) throw error;
          // The procedure returned without writing any lines. Only confirm the
          // exact set shown. A change on another device triggers a new review.
          const proceed = await root.StockReview.ask(error.matches,scope===batch);
          if (cfg.user()!==user) return;
          if (!proceed) {
            if (pending(scope)) showPending(scope);
            else status.textContent="No new purchase saved. Review the details or cancel.";
            return;
          }
          approved = error.matches.map(row=>row.id);
          status.textContent="Saving… Please wait.";
        }
      }
      if (cfg.user() === user) await confirmed(scope,message,ids);
    } catch (error) {
      if (cfg.user() !== user) return;
      try {
        const current = pending(scope);
        if (current) {
          if (sent === current.id) retained.set(scope,sent);
          showPending(scope);
          if (sent && navigator.onLine !== false) {
            // Check the receipt once. Never send another write automatically.
            setTimeout(() => void check(scope),0);
          }
        } else {
          status.textContent = navigator.onLine === false
            ? "Offline. Reconnect and tap Save. Your entries are still here."
            : (error.message || "Could not save. Check the details and try again.");
        }
      } catch (_) {
        status.textContent = "Cannot check the save. Review stock history before trying again.";
      }
    } finally {
      lock(scope,false);
      busy = false;
    }
  }
  function bind(options) {
    cfg = options;
    for (const [scope,f] of Object.entries(forms)) {
      const dialog = el(f.dialog), button = document.createElement("button");
      button.className = "button";
      button.type = "button";
      button.textContent = "Check status";
      button.addEventListener("click", () => void check(scope));
      el(f.status).after(button);
      f.button = button;
      button.hidden = true;
      dialog.addEventListener("cancel", e => { if (busy) e.preventDefault(); });
    }
    root.addEventListener("online",recover);
    root.addEventListener("pageshow",recover);
    document.addEventListener("visibilitychange",recover);
  }
  function start() { ready = true; void recover(); }
  root.StockReceipts = Object.freeze({bind,start,save,open,busy:() => busy});
})(window);
