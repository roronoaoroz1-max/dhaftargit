/* Dhaftar release checks use only a public, same-origin version file.
   No account data or service worker cache is involved. */
(function (root) {
  "use strict";
  const version = new URL(document.currentScript.src).searchParams.get("v");
  const bar = document.createElement("div");
  bar.className = "dx-status";
  bar.innerHTML = [
    '<span class="dx-link" role="status"></span>',
    '<span class="dx-sync"></span>',
    '<button type="button" class="dx-update" aria-label="Check for updates"></button>',
    '<span class="dx-release" role="status"></span>'
  ].join("");
  document.querySelector("main").prepend(bar);
  const [link, sync, update, release] = bar.children;
  const notice = document.createElement("div");
  notice.className = "dx-receipt";
  notice.hidden = true;
  notice.setAttribute("role", "status");
  document.body.append(notice);

  let next = null, checking = false, dirty = false, writing = 0, dbDown = false;
  let lastCheck = 0, receiptTimer, releaseTimer;
  const saving = new Set(), pending = new Set();
  const label = "v" + version + " ↻";
  update.textContent = label;
  update.title = "Check for updates";
  function connection(state) {
    bar.dataset.state = navigator.onLine === false ? "offline" : state;
    link.textContent = {online:"Online", offline:"Offline", waiting:"Reconnecting…"}[bar.dataset.state];
  }
  function synced(subject) {
    const now = new Date();
    sync.textContent = subject + " synced " + now.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    sync.title = now.toLocaleString();
  }
  // Report the real API connection separately from the static release check.
  async function apiFetch(input, init) {
    const write = !/^(GET|HEAD)$/i.test(init?.method || input?.method || "GET");
    if (write) writing++;
    try {
      const response = await root.fetch(input, init);
      dbDown = response.status >= 500;
      connection(dbDown ? "waiting" : "online");
      return response;
    } catch (error) {
      if (error.name !== "AbortError") {
        dbDown = true;
        connection("waiting");
      }
      throw error;
    } finally {
      if (write) writing--;
    }
  }
  function note(text) {
    clearTimeout(releaseTimer);
    release.textContent = text;
    releaseTimer = setTimeout(() => { release.textContent = ""; }, 8000);
  }
  function transaction(scope, state) {
    if (state === "saving") saving.add(scope);
    else saving.delete(scope);
    if (state === "pending") pending.add(scope);
    else pending.delete(scope);
    clearTimeout(receiptTimer);
    const active = saving.size ? "saving" : pending.size ? "pending" : state;
    if (active==="review") { notice.hidden=true; return; }
    notice.dataset.state = active;
    notice.textContent = {
      saving:"Saving…", saved:"✓ Saved", pending:"Pending confirmation. Retry only with the same details.",
      rejected:"Not saved. Review the form and try again.", offline:"Offline. Reconnect before saving."
    }[active];
    notice.hidden = false;
    if (active !== "pending" && active !== "saving") {
      receiptTimer = setTimeout(() => { notice.hidden = true; }, 6000);
    }
  }
  function hasPending() {
    try {
      return Object.keys(localStorage).some(key => key.startsWith("dhaftar-pending-v1:"));
    } catch (_) { return true; }
  }
  // A page that has accepted input must never be silently replaced.
  for (const event of ["input", "change", "submit"]) {
    document.addEventListener(event, e => {
      if (e.isTrusted || event === "submit") dirty = true;
    }, true);
  }
  function apply(manual) {
    if (!next || document.hidden || navigator.onLine === false) return;
    if (saving.size || writing || document.querySelector("dialog[open]")) {
      if (manual) note("Finish the open task before updating.");
      return;
    }
    if (pending.size || hasPending()) {
      if (manual) note("Confirm pending saves before updating.");
      return;
    }
    const url = new URL(location.href);
    if (/[?#&](access_token|refresh_token|token_hash|code|error)=/i.test(url.href)) return;
    const editing = dirty || document.activeElement?.matches("input,select,textarea,[contenteditable]") ||
      Array.from(document.querySelectorAll('input[type="password"]')).some(n => n.value);
    if (editing && (!manual || !root.confirm("Reload Dhaftar? Unsaved form changes will be lost."))) return;
    if (url.searchParams.get("dv") === next) {
      if (manual) note("The new page is still being published. Try again shortly.");
      return;
    }
    url.searchParams.set("dv", next);
    location.replace(url.href);
  }
  const valid = v => typeof v === "string" && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
  function newer(v) {
    if (!valid(v) || !valid(version)) return false;
    const a = v.split(".").map(Number), b = version.split(".").map(Number);
    const i = a.findIndex((n,k) => n !== b[k]);
    return i >= 0 && a[i] > b[i];
  }
  async function check(manual = false) {
    if (checking || document.hidden) return;
    if (navigator.onLine === false) {
      connection("offline");
      if (manual) note("Reconnect to check for updates.");
      return;
    }
    checking = true;
    lastCheck = Date.now();
    update.disabled = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const r = await fetch("./dhaftar-version.json?t=" + lastCheck, {
        signal:controller.signal, cache:"no-store", credentials:"omit", redirect:"error"
      });
      connection(dbDown ? "waiting" : "online");
      if (!r.ok) throw Error("Release check failed");
      const value = (await r.json()).version;
      if (!valid(value)) throw Error("Unknown release");
      next = newer(value) ? value : null;
      update.textContent = next ? "Update to " + next : label;
      update.setAttribute("aria-label", next ? update.textContent : "Check for updates");
      if (next) apply(manual);
      else if (manual) note("Dhaftar is up to date.");
    } catch (e) {
      if (e.name === "AbortError" || e instanceof TypeError) connection("waiting");
      if (manual) note("Could not check for updates. Try again.");
    } finally {
      clearTimeout(timer);
      checking = false;
      update.disabled = false;
    }
  }
  function resume() {
    if (!document.hidden && (next || Date.now() - lastCheck > 30000)) void check();
  }
  connection(navigator.onLine === false ? "offline" : "waiting");
  root.addEventListener("offline", () => connection("offline"));
  root.addEventListener("online", () => { connection("waiting"); void check(); });
  root.addEventListener("pageshow", resume);
  root.addEventListener("focus", resume);
  document.addEventListener("visibilitychange", resume);
  update.addEventListener("click", () => void check(true));
  setInterval(() => void check(), 5 * 60 * 1000);
  root.DhaftarStatus = Object.freeze({apiFetch, synced, transaction});
  void check();
})(window);
