// The customer dashboard. Everything from the server goes in with textContent, never as HTML:
// machine names come from customers' own machines.
"use strict";
(function () {
  const REFRESH_MS = 5 * 60 * 1000;
  const $ = (id) => document.getElementById(id);
  let keyTimer = null;

  function notice(message) {
    $("notice").textContent = message || "";
    $("notice").hidden = !message;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function detail(label, value) {
    const d = el("div", "license-detail");
    d.append(el("span", "label", label + ": "), el("span", "value", value));
    return d;
  }

  const day = (seconds) => new Date(seconds * 1000).toLocaleDateString();

  async function post(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AF-Dashboard": "1" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) { window.location.href = "/login"; throw new Error("Signed out."); }
    let data = null;
    try { data = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok || data === null) throw new Error((data && data.error) || "Something went wrong (" + res.status + ").");
    return data;
  }

  function hideKey() {
    clearInterval(keyTimer);
    $("key-text").textContent = "";
    $("key-box").hidden = true;
  }

  function showKey(key, expiresAt) {
    $("key-text").textContent = key;
    $("key-box").hidden = false;
    clearInterval(keyTimer);
    const tick = () => {
      const left = Math.floor(expiresAt - Date.now() / 1000);
      if (left <= 0) { hideKey(); return; }
      $("key-timer").textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0") + " left";
    };
    tick();
    keyTimer = setInterval(tick, 1000);
  }

  function render(data) {
    $("user-email").textContent = data.email;
    $("last-updated").textContent = new Date().toLocaleTimeString();
    notice(data.error);
    const total = data.total || 0, used = data.used || 0, available = data.available || 0;
    $("total-count").textContent = total;
    $("total-count").className = "card-value";
    $("used-count").textContent = used;
    $("used-count").className = "card-value" + (used > 0 ? " active" : "");
    $("used-sub").textContent = total > 0 ? Math.round((used / total) * 100) + "% of total" : "";
    $("available-count").textContent = available;
    $("available-count").className = "card-value" + (available > 0 ? "" : " inactive");

    // How long a key lasts is decided by the license server, not written here.
    if (data.key_valid_seconds) {
      for (const span of document.querySelectorAll(".key-minutes")) span.textContent = Math.round(data.key_valid_seconds / 60);
    }
    const licenses = data.licenses || [], devices = data.devices || [];
    const now = data.now || Date.now() / 1000;
    const usable = licenses.some((l) => l.status === "active" && (l.expires_at === null || l.expires_at > now));
    $("empty-panel").hidden = licenses.length > 0 || Boolean(data.error);
    $("activate-panel").hidden = !usable;
    $("licenses-panel").hidden = licenses.length === 0;
    $("devices-panel").hidden = devices.length === 0;

    const list = $("licenses");
    list.replaceChildren();
    for (const l of licenses) {
      const ended = l.expires_at !== null && l.expires_at <= now;
      const status = ended && l.status === "active" ? "ended" : l.status;
      const item = el("div", "license-item"), top = el("div", "license-top"), details = el("div", "license-details");
      top.append(el("span", "value", "RCA Link · " + l.plan), el("span", "badge badge-" + status, status));
      const inUse = devices.filter((d) => d.license_id === l.id).length;
      details.append(detail("Seats", inUse + " of " + l.max_devices + " used"), detail("Expires", l.expires_at === null ? "Never" : day(l.expires_at)));
      item.append(top, details);
      list.append(item);
    }

    const dlist = $("devices");
    dlist.replaceChildren();
    for (const d of devices) {
      const item = el("div", "license-item"), top = el("div", "license-top"), details = el("div", "license-details");
      const free = el("button", "copy-btn", "Free this seat");
      free.type = "button";
      free.addEventListener("click", async () => {
        if (!confirm("Free the seat used by \"" + (d.device_label || "this machine") + "\"? RCA Link on that machine stops being licensed.")) return;
        try { await post("/api/license/release-device", { device_id: d.id }); notice(""); await load(); } catch (e) { notice(e.message); }
      });
      top.append(el("span", "value", d.device_label || "Unnamed machine"), free);
      details.append(detail("Activated", day(d.first_seen)), detail("Last seen", day(d.last_seen)), detail("App version", d.app_version || "-"));
      item.append(top, details);
      dlist.append(item);
    }
  }

  function size(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
  }

  function renderDownloads(data) {
    const packages = (data && data.packages) || [];
    $("downloads-panel").hidden = packages.length === 0;
    const list = $("downloads");
    list.replaceChildren();
    for (const p of packages) {
      const head = el("div", "license-item"), top = el("div", "license-top");
      top.append(el("span", "value", "RCA Link · " + p.package), el("span", "badge badge-active", "build " + p.build));
      head.append(top);
      list.append(head);
      for (const f of p.files) {
        const item = el("div", "license-item"), row = el("div", "license-top"), details = el("div", "license-details");
        const link = el("a", "copy-btn", "Download");
        link.href = "/api/download?package=" + encodeURIComponent(p.package) + "&file=" + encodeURIComponent(f.name);
        link.setAttribute("download", f.name);
        row.append(el("span", "value", f.label), link);
        if (f.about) details.append(detail("Contains", f.about));
        details.append(detail("File", f.name), detail("Size", size(f.size)));
        if (f.sha256) details.append(detail("SHA-256", f.sha256));
        item.append(row, details);
        list.append(item);
      }
    }
  }

  async function loadDownloads() {
    try {
      const res = await fetch("/api/downloads", { credentials: "same-origin", cache: "no-store" });
      if (res.status === 401) return;
      renderDownloads(await res.json());
    } catch (_) {
      renderDownloads(null);
    }
  }

  async function load() {
    try {
      const res = await fetch("/api/license/status", { credentials: "same-origin", cache: "no-store" });
      if (res.status === 401) { window.location.href = "/login"; return; }
      render(await res.json());
    } catch (err) {
      notice("Could not load the dashboard. Check your connection and reload.");
    }
  }

  $("new-key").addEventListener("click", async () => {
    $("new-key").disabled = true;
    try {
      // Made here, in this browser. Only its hash is sent.
      const key = await RcalKey.generate();
      const made = await post("/api/license/activation-key", { key_hash: await RcalKey.hash(key) });
      notice("");
      showKey(key, made.expires_at);
    } catch (e) {
      notice(e.message);
    } finally {
      $("new-key").disabled = false;
    }
  });

  $("key-copy").addEventListener("click", () => {
    navigator.clipboard.writeText($("key-text").textContent).then(() => {
      const b = $("key-copy");
      b.textContent = "Copied!";
      b.classList.add("copied");
      setTimeout(() => { b.textContent = "Copy"; b.classList.remove("copied"); }, 2000);
    });
  });

  load();
  loadDownloads();
  setInterval(() => { load(); loadDownloads(); }, REFRESH_MS);
})();
