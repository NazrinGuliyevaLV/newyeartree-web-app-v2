// Moderation panel. The PIN is kept in sessionStorage and sent as "X-Admin-Pin" on every admin call.
"use strict";

const $ = (id) => document.getElementById(id);
let pin = sessionStorage.getItem("nyt-pin") || "";
let connection = null;

// ---------- API helper ----------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { "X-Admin-Pin": pin, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401) { logout("PIN yanlışdır."); throw new Error("unauthorized"); }
  if (!res.ok) throw new Error(data?.error || "Xəta: HTTP " + res.status);
  return data;
}

function showMsg(text) {
  $("msg").textContent = text || "";
  $("msg").hidden = !text;
}

// ---------- login ----------
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  pin = $("pin").value.trim();
  await enter();
});

async function enter() {
  $("login-error").hidden = true;
  try {
    // Any admin call validates the PIN; this one also loads the toggle state.
    const s = await api("GET", "/api/admin/autoapprove");
    $("auto").checked = s.enabled;
  } catch { return; }
  sessionStorage.setItem("nyt-pin", pin);
  $("login").hidden = true;
  $("panel").hidden = false;
  await refresh();
  connect();
}

function logout(message) {
  pin = "";
  sessionStorage.removeItem("nyt-pin");
  connection?.stop();
  connection = null;
  $("panel").hidden = true;
  $("login").hidden = false;
  $("pin").value = "";
  $("login-error").textContent = message || "";
  $("login-error").hidden = !message;
}
$("logout").addEventListener("click", () => logout());

// ---------- lists ----------
const timeFmt = new Intl.DateTimeFormat("az", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function card(o, buttons, isNew) {
  const el = $("card").content.firstElementChild.cloneNode(true);
  el.dataset.id = o.id;
  if (isNew) el.classList.add("new");
  el.querySelector("img").src = o.photoUrl;
  el.querySelector(".name").textContent = o.name;
  el.querySelector(".wish").textContent = o.wish || "";
  el.querySelector(".time").textContent = timeFmt.format(new Date(o.approvedAt || o.createdAt));
  if (o.approvedAt && o.slot == null) {
    const tag = document.createElement("span");
    tag.className = "offtree";
    tag.textContent = "yolkadan çıxıb (yer dolub)";
    el.querySelector(".time").append(" ", tag);
  }
  for (const [label, cls, action] of buttons) {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = cls;
    b.addEventListener("click", async () => {
      el.querySelectorAll("button").forEach((x) => (x.disabled = true));
      try { await action(o); await refresh(); }
      catch (err) { showMsg(err.message); el.querySelectorAll("button").forEach((x) => (x.disabled = false)); }
    });
    el.querySelector(".buttons").append(b);
  }
  return el;
}

let knownPending = new Set();
let refreshing = null;

// Re-reads both lists. Calls that arrive while one is running are merged into one more run.
function refresh() {
  if (refreshing) { refreshing.again = true; return refreshing.promise; }
  const state = { again: false };
  state.promise = (async () => {
    do {
      state.again = false;
      try {
        const [pending, tree] = await Promise.all([
          api("GET", "/api/admin/pending"),
          fetch("/api/ornaments", { cache: "no-store" }).then((r) => r.json()),
        ]);
        render(pending, tree.ornaments.slice().reverse()); // newest approved first
        showMsg("");
      } catch (err) {
        if (err.message !== "unauthorized") showMsg(err.message);
      }
    } while (state.again);
    refreshing = null;
  })();
  refreshing = state;
  return state.promise;
}

function render(pending, approved) {
  const p = $("pending");
  p.replaceChildren(...pending.map((o) => card(o, [
    ["Təsdiqlə", "approve", (x) => api("POST", `/api/admin/approve/${x.id}`)],
    ["Rədd et", "reject", (x) => api("POST", `/api/admin/reject/${x.id}`)],
  ], !knownPending.has(o.id))));
  knownPending = new Set(pending.map((o) => o.id));
  $("pending-count").textContent = pending.length;
  $("pending-empty").hidden = pending.length > 0;

  const a = $("approved");
  a.replaceChildren(...approved.map((o) => card(o, [
    ["Sil", "delete", (x) => confirm(`"${x.name}" şəkli yolkadan silinsin?`) ? api("DELETE", `/api/admin/ornament/${x.id}`) : null],
  ])));
  $("approved-count").textContent = approved.length;
  $("approved-empty").hidden = approved.length > 0;

  document.title = (pending.length ? `(${pending.length}) ` : "") + "Moderasiya paneli";
}

// ---------- toolbar ----------
$("auto").addEventListener("change", async (e) => {
  try {
    const s = await api("POST", "/api/admin/autoapprove", { enabled: e.target.checked });
    e.target.checked = s.enabled;
  } catch (err) {
    showMsg(err.message);
    e.target.checked = !e.target.checked;
  }
});

$("clear").addEventListener("click", async () => {
  if (!confirm("Yolkadakı BÜTÜN şəkillər (gözləyənlər də daxil) silinəcək. Əminsiniz?")) return;
  try { await api("POST", "/api/admin/clear"); await refresh(); }
  catch (err) { showMsg(err.message); }
});

// ---------- SignalR ----------
function setConn(cls, text) { $("conn").className = "conn " + cls; $("conn").textContent = text; }

function connect() {
  connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/tree", { transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling })
    .withAutomaticReconnect({ nextRetryDelayInMilliseconds: (c) => [0, 2000, 5000][c.previousRetryCount] ?? 10000 })
    .configureLogging(signalR.LogLevel.Warning)
    .build();

  // Any change -> just reload the lists (they are small).
  for (const ev of ["newPending", "pendingRemoved", "ornamentApproved", "ornamentRemoved", "treeCleared"])
    connection.on(ev, () => refresh());
  connection.on("autoApproveChanged", (enabled) => { $("auto").checked = enabled; });

  // A new connection id after reconnecting is not in the admin group yet -> join again.
  const join = async () => {
    const ok = await connection.invoke("JoinAdmin", pin);
    if (!ok) logout("PIN yanlışdır.");
  };
  const conn = connection;
  conn.onreconnecting(() => setConn("wait", "yenidən qoşulur…"));
  conn.onreconnected(async () => { setConn("ok", "canlı"); await join(); await refresh(); });
  conn.onclose(() => { if (connection === conn) { setConn("bad", "əlaqə yoxdur"); setTimeout(start, 5000); } });

  async function start() {
    if (connection !== conn) return; // logged out meanwhile
    try { await conn.start(); setConn("ok", "canlı"); await join(); await refresh(); }
    catch { setConn("bad", "əlaqə yoxdur"); setTimeout(start, 5000); }
  }
  start();
}

// Already logged in during this browser session?
if (pin) enter();
