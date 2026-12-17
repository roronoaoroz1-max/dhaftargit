/* Phase 1A: stable request identity for retry-safe writes.
   Persist only request ID and payload digest (never transaction amounts or notes). */
(function(root) {
  "use strict";
  const prefix="dhaftar-pending-v1:";
  function keyFor(userId,scope) {
    if (!userId || !/^[a-z-]+$/.test(scope)) throw new Error("Missing transaction identity.");
    return prefix+userId+":"+scope;
  }
  async function begin(userId,scope,payload,expected) {
    const key=keyFor(userId,scope);
    const bytes=new TextEncoder().encode(JSON.stringify(payload));
    const digest=Array.from(new Uint8Array(await root.crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    const allocate=()=>{
      const raw=root.localStorage.getItem(key);
      if (expected && (!raw || JSON.parse(raw).id !== expected)) {
        throw Error("Purchase status changed. Check stock history before retrying.");
      }
      if(raw) {
        const pending=JSON.parse(raw);
        if(!pending.id || !pending.digest) throw new Error("Pending request storage is invalid. Review your transaction history before clearing it.");
        if(pending.digest!==digest) throw new Error("An earlier submission is unresolved. Re-enter its original details and retry before starting another transaction.");
        return {key,id:pending.id,reused:true};
      }
      const pending={id:root.crypto.randomUUID(),digest};
      root.localStorage.setItem(key,JSON.stringify(pending));
      return {key,id:pending.id};
    };
    return root.navigator?.locks?.request ? root.navigator.locks.request(key,allocate) : allocate();
  }
  function finish(request) {
    if (!request) return;
    const raw=root.localStorage.getItem(request.key);
    if(raw && JSON.parse(raw).id===request.id) root.localStorage.removeItem(request.key);
  }
  function definiteRejection(error) {
    // These server responses indicate that the transaction failed, not a lost response.
    return ["22023","22001","22003","23502","23503","23514","42501","P0001","PGRST202"].includes(String(error?.code||""));
  }
  function hasPending(userId,scope) { return root.localStorage.getItem(keyFor(userId,scope)) !== null; }
  function pendingRequest(userId,scope) {
    const key = keyFor(userId,scope);
    const value = JSON.parse(root.localStorage.getItem(key) || "null");
    if (!value) return null;
    if (!value.id || !value.digest) throw Error("Cannot read the pending save. Check your history.");
    return {key,id:value.id};
  }
  // Only for writes whose server procedure accepts a stable request ID.
  // Timing out never cancels the identity or starts a background retry.
  async function submit(userId,scope,payload,send,expected) {
    const report = state => root.DhaftarStatus?.transaction(scope,state);
    if (root.navigator?.onLine === false) {
      report(hasPending(userId,scope) ? "pending" : "offline");
      throw Error("Offline. Reconnect before trying again.");
    }
    let request, timer;
    report("saving");
    try {
      request = await begin(userId,scope,payload,expected);
      const timeout = new Promise((_,reject) => {
        timer = root.setTimeout(() => reject(Error("Confirmation timed out.")),30000);
      });
      const result = await Promise.race([send(request.id),timeout]);
      if (result.error) throw result.error;
      if ((scope === "stock-purchase" || scope === "stock-batch") && result.data !== request.id) {
        throw Error("The purchase receipt could not be confirmed.");
      }
      finish(request);
      report("saved");
      return result.data;
    } catch (error) {
      let unresolved = true;
      try {
        if (request && !request.reused && (definiteRejection(error) || error?.code==="STOCK_REVIEW")) finish(request);
        unresolved = hasPending(userId,scope);
      } catch (_) { /* Keep an uncertain save pending if storage is unavailable. */ }
      report(unresolved ? "pending" : error?.code==="STOCK_REVIEW" ? "review" : "rejected");
      throw error;
    } finally {
      root.clearTimeout(timer);
    }
  }
  root.DhaftarRequests=Object.freeze({begin,finish,definiteRejection,hasPending,pendingRequest,submit});
})(globalThis);
