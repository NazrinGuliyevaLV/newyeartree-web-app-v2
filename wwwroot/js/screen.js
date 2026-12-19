// Big screen: tree + live ornaments.
// All positions are in "stage" units (1920x1080); the stage is scaled to fit the window.
"use strict";

const STAGE_W = 1920, STAGE_H = 1080;
// Tree silhouette: a triangle from the apex down to the base.
const TREE = { apexX: 960, apexY: 150, baseY: 1000, halfBase: 560 };
// Where the spotlight photo is centred (must match #spotlight padding in screen.css).
const SPOT_X = 960, SPOT_Y = 470, SPOT_SIZE = 400;
const RING_COLORS = ["#e63946", "#ffd166", "#06d6a0", "#4cc9f0", "#f72585", "#ff9f1c", "#c77dff", "#90e0ef"];

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const layer = $("ornaments");

let slots = [];            // [{x, y}] for each slot index
let ornamentSize = 64;     // ball diameter in px, derived from the slot spacing
let labelWidth = 90;
const onTree = new Map();  // id -> { el, slot }
let approvedIds = new Set(); // every approved guest (also those rotated off the tree), for the counter

// ---------------------------------------------------------------- stage scaling
function fitStage() {
  const k = Math.min(innerWidth / STAGE_W, innerHeight / STAGE_H);
  stage.style.transform = `scale(${k}) translate(-50%, -50%)`;
}
addEventListener("resize", fitStage);
fitStage();

// ---------------------------------------------------------------- slots
// Rows of evenly spaced points inside the triangle. We search for the largest spacing that still
// gives at least `count` points, then drop the surplus from the outer ends of the widest row,
// alternating left/right so the tree stays symmetric. Rows are slightly further apart than columns
// to leave room for the name labels.
function generateSlots(count) {
  for (let s = 220; s > 30; s -= 0.5) {
    const rows = [];
    for (let y = TREE.apexY + s * 1.45; y <= TREE.baseY - s * 0.55; y += s * 1.08) {
      const halfWidth = TREE.halfBase * (y - TREE.apexY) / (TREE.baseY - TREE.apexY) - s * 0.55;
      if (halfWidth < 0) continue;
      const n = Math.floor((2 * halfWidth) / s) + 1;
      rows.push(Array.from({ length: n }, (_, i) => ({ x: TREE.apexX + (i - (n - 1) / 2) * s, y })));
    }
    let total = rows.reduce((a, r) => a + r.length, 0);
    if (total < count) continue;

    let left = true;
    while (total > count) {
      const widest = rows.reduce((a, r) => (r.length > a.length ? r : a));
      left ? widest.shift() : widest.pop();
      left = !left;
      total--;
    }
    ornamentSize = Math.round(s * 0.74);
    labelWidth = Math.round(s * 0.98);
    return rows.flat();
  }
  return [];
}

// ---------------------------------------------------------------- tree drawing (SVG)
function drawTree() {
  const svg = $("tree");
  const { apexX, apexY, baseY, halfBase } = TREE;
  const halfAt = (y) => halfBase * (y - apexY) / (baseY - apexY);
  let html = `
    <defs>
      <linearGradient id="g-tier" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#1f8a4c"/><stop offset=".6" stop-color="#0f5c32"/><stop offset="1" stop-color="#083d22"/>
      </linearGradient>
      <linearGradient id="g-trunk" x1="0" x2="1">
        <stop offset="0" stop-color="#4a2a12"/><stop offset=".5" stop-color="#7a4a22"/><stop offset="1" stop-color="#3a1f0c"/>
      </linearGradient>
      <radialGradient id="g-star"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffd54a"/><stop offset="1" stop-color="#e0a100"/></radialGradient>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <ellipse cx="${apexX}" cy="${baseY + 62}" rx="${halfBase + 80}" ry="22" fill="rgba(255,255,255,.12)"/>
    <rect x="${apexX - 45}" y="${baseY - 20}" width="90" height="85" rx="8" fill="url(#g-trunk)"/>`;

  // Tiers, bottom first so upper tiers overlap lower ones. Each tier flares out and has a scalloped hem.
  const tiers = 5;
  const tierPaths = [];
  for (let i = tiers - 1; i >= 0; i--) {
    const top = i === 0 ? apexY : apexY + (baseY - apexY) * (i / tiers) - 70;
    const bottom = apexY + (baseY - apexY) * ((i + 1) / tiers) + 10;
    const wTop = i === 0 ? 0 : halfAt(top) * 0.55;
    const wBot = halfAt(bottom) + 45;
    const scallops = 4 + i * 2, step = (2 * wBot) / scallops;
    let d = `M ${apexX - wTop} ${top} L ${apexX + wTop} ${top} L ${apexX + wBot} ${bottom}`;
    for (let k = 0; k < scallops; k++) {
      const x1 = apexX + wBot - step * k, x2 = x1 - step;
      d += ` Q ${(x1 + x2) / 2} ${bottom + 26} ${x2} ${bottom}`;
    }
    tierPaths.push(`<path d="${d} Z" fill="url(#g-tier)" stroke="#0a4a28" stroke-width="3"/>`);
  }
  html += tierPaths.join("");

  // Golden garlands: sagging curves across the tree.
  for (let y = apexY + 210; y < baseY - 40; y += 150) {
    const y2 = y + 70, w1 = halfAt(y) - 10, w2 = halfAt(y2) - 10;
    html += `<path d="M ${apexX - w1} ${y} Q ${apexX} ${y2 + 70} ${apexX + w2} ${y2}" fill="none"
             stroke="#f2c94c" stroke-width="4" stroke-dasharray="2 9" stroke-linecap="round" opacity=".8"/>`;
  }

  // Twinkling fairy lights scattered inside the triangle.
  const lightColors = ["#fff6c2", "#ffd166", "#ff6b6b", "#7ee8fa", "#b9fbc0"];
  for (let n = 0; n < 90; n++) {
    const y = apexY + 60 + Math.random() * (baseY - apexY - 60);
    const x = apexX + (Math.random() * 2 - 1) * (halfAt(y) - 8);
    const c = lightColors[n % lightColors.length];
    html += `<circle class="light" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(2.5 + Math.random() * 2.5).toFixed(1)}"
             fill="${c}" filter="url(#glow)" style="animation-delay:${(-Math.random() * 3).toFixed(2)}s"/>`;
  }

  // Star on top.
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 26 : 62, a = -Math.PI / 2 + (k * Math.PI) / 5;
    pts.push(`${(apexX + r * Math.cos(a)).toFixed(1)},${(apexY - 18 + r * Math.sin(a)).toFixed(1)}`);
  }
  html += `<polygon class="star" points="${pts.join(" ")}" fill="url(#g-star)" stroke="#fff3b0" stroke-width="3" filter="url(#glow)"/>`;
  svg.innerHTML = html;
}

// ---------------------------------------------------------------- snow
function startSnow() {
  const canvas = $("snow"), ctx = canvas.getContext("2d");
  let flakes = [];
  function resize() {
    canvas.width = innerWidth; canvas.height = innerHeight;
    const count = Math.round((innerWidth * innerHeight) / 11000);
    flakes = Array.from({ length: count }, () => newFlake(true));
  }
  function newFlake(anywhere) {
    return {
      x: Math.random() * canvas.width,
      y: anywhere ? Math.random() * canvas.height : -5,
      r: 1 + Math.random() * 2.8,
      speed: 0.3 + Math.random() * 1.1,
      drift: Math.random() * Math.PI * 2,
    };
  }
  function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (const f of flakes) {
      f.y += f.speed * (f.r / 2);
      f.drift += 0.01;
      f.x += Math.sin(f.drift) * 0.4;
      if (f.y > canvas.height + 5) Object.assign(f, newFlake(false));
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  addEventListener("resize", resize);
  resize();
  frame();
}

// ---------------------------------------------------------------- QR code
function drawQr() {
  const url = location.origin + "/";
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  // A QR pointing to localhost is useless for phones.
  $("qr-warn").hidden = !/^(localhost|127\.|\[::1\])/.test(location.hostname);
}

// ---------------------------------------------------------------- ornaments
function ringColor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return RING_COLORS[h % RING_COLORS.length];
}

function createOrnament(o) {
  const p = slots[o.slot];
  const el = document.createElement("div");
  el.className = "orn";
  el.style.left = p.x + "px";
  el.style.top = p.y + "px";
  // Higher rows on top, so a name label is drawn over the hook of the ornament below it.
  el.style.zIndex = String(2000 - Math.round(p.y));
  el.style.setProperty("--d", ornamentSize + "px");
  el.style.setProperty("--label-w", labelWidth + "px");
  el.style.setProperty("--ring", ringColor(o.id));
  el.innerHTML = `<div class="fly"><div class="swing">
      <div class="hook"></div><div class="cap"></div>
      <div class="ball"><img alt=""></div><div class="label"></div></div></div>`;
  el.querySelector("img").src = o.photoUrl;
  el.querySelector(".label").textContent = o.name; // textContent: names can't inject HTML
  // Every ornament swings at its own speed and phase.
  const swing = el.querySelector(".swing");
  swing.style.animationDuration = (2.8 + Math.random() * 1.8).toFixed(2) + "s";
  swing.style.animationDelay = (-Math.random() * 4).toFixed(2) + "s";
  layer.appendChild(el);
  return el;
}

function placeOrnament(o) {
  removeFromTree(o.id, false);
  const el = createOrnament(o);
  el.classList.add("landed");
  onTree.set(o.id, { el, slot: o.slot });
}

function removeFromTree(id, animate = true) {
  const item = onTree.get(id);
  if (!item) return;
  onTree.delete(id);
  if (!animate) { item.el.remove(); return; }
  item.el.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.2)" }],
    { duration: 600, easing: "ease-in" }).finished.then(() => item.el.remove());
}

function updateCount() {
  $("count").textContent = approvedIds.size;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function preload(url) {
  const img = new Image();
  img.src = url;
  // decode() waits until the image is ready; never block the show for more than 4 s.
  return Promise.race([img.decode().catch(() => {}), wait(4000)]);
}

// ---------------------------------------------------------------- arrival queue
// Arrivals are shown one after another. "epoch" changes when the tree is cleared or re-synced,
// so an animation that is in progress knows it must stop.
const queue = [];
let busy = false;
let epoch = 0;
let current = null; // id being animated right now

function enqueue(o) {
  if (onTree.has(o.id) || current === o.id || queue.some((q) => q.id === o.id)) return;
  queue.push(o);
  runQueue();
}

async function runQueue() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const o = queue.shift();
    current = o.id;
    try { await showArrival(o, epoch); } catch (e) { console.error(e); }
    current = null;
  }
  busy = false;
}

async function showArrival(o, myEpoch) {
  if (o.slot == null || !slots[o.slot]) return;
  await preload(o.photoUrl);
  if (myEpoch !== epoch) return;

  // 1) Spotlight: big photo, name and wish in the centre.
  const spot = $("spotlight");
  const ring = ringColor(o.id);
  const scale = SPOT_SIZE / ornamentSize;
  spot.style.setProperty("--ring", ring);
  spot.querySelector(".spot-photo").style.borderWidth = Math.round(4 * scale) + "px";
  spot.querySelector("img").src = o.photoUrl;
  spot.querySelector(".spot-name").textContent = o.name;
  spot.querySelector(".spot-wish").textContent = o.wish || "";
  spot.classList.remove("flying");
  spot.classList.add("show");
  await wait(queue.length > 2 ? 1800 : 3000); // speed up when many guests are waiting
  if (myEpoch !== epoch) { spot.classList.remove("show"); return; }

  // 2) The ornament replaces the spotlight photo at the same size, then shrinks and flies to its slot.
  // If the slot is taken (tree full -> rotation), the oldest ornament there fades out now.
  for (const [id, item] of onTree) if (item.slot === o.slot) removeFromTree(id);
  const el = createOrnament(o);
  onTree.set(o.id, { el, slot: o.slot });
  approvedIds.add(o.id);
  spot.classList.add("flying");
  spot.classList.remove("show");

  const p = slots[o.slot];
  const dx = SPOT_X - p.x, dy = SPOT_Y - p.y;
  await el.querySelector(".fly").animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 140}px) scale(${scale * 0.45})`, offset: 0.45 },
    { transform: "translate(0, 0) scale(1)" },
  ], { duration: 1700, easing: "cubic-bezier(.45, 0, .25, 1)" }).finished;

  // 3) Landed: start swinging, show the name, update the counter.
  el.classList.add("landed");
  updateCount();
  await wait(400);
}

// ---------------------------------------------------------------- sync with server
async function syncAll() {
  const res = await fetch("/api/ornaments", { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();

  if (slots.length !== data.slots) slots = generateSlots(data.slots);

  epoch++; // stop whatever was animating; the snapshot below is the truth
  queue.length = 0;
  $("spotlight").classList.remove("show");

  const wanted = new Map(data.ornaments.filter((o) => o.slot != null).map((o) => [o.id, o]));
  for (const [id, item] of onTree) {
    const w = wanted.get(id);
    if (!w || w.slot !== item.slot) removeFromTree(id, false);
  }
  for (const o of wanted.values()) if (!onTree.has(o.id)) placeOrnament(o);

  approvedIds = new Set(data.ornaments.map((o) => o.id));
  updateCount();
}

// ---------------------------------------------------------------- SignalR
const connection = new signalR.HubConnectionBuilder()
  .withUrl("/hubs/tree", {
    // Cloudflare Quick Tunnels don't support Server-Sent Events.
    transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
  })
  // Retry forever: 0s, 2s, 5s, then every 10s.
  .withAutomaticReconnect({ nextRetryDelayInMilliseconds: (c) => [0, 2000, 5000][c.previousRetryCount] ?? 10000 })
  .configureLogging(signalR.LogLevel.Warning)
  .build();

connection.on("ornamentApproved", (o) => {
  approvedIds.add(o.id);
  enqueue(o);
});
connection.on("ornamentRemoved", (id) => {
  approvedIds.delete(id);
  const i = queue.findIndex((q) => q.id === id);
  if (i >= 0) queue.splice(i, 1);
  removeFromTree(id);
  updateCount();
});
connection.on("treeCleared", () => {
  epoch++;
  queue.length = 0;
  $("spotlight").classList.remove("show");
  for (const id of [...onTree.keys()]) removeFromTree(id);
  approvedIds.clear();
  updateCount();
});

function setConn(state) { $("conn").className = state; }
connection.onreconnecting(() => setConn("wait"));
connection.onreconnected(async () => { setConn("ok"); await syncAll().catch(console.error); });
// withAutomaticReconnect gives up only if the very first start fails or retries are exhausted;
// in that case keep trying ourselves.
connection.onclose(() => { setConn("bad"); setTimeout(start, 5000); });

async function start() {
  try {
    await connection.start();
    setConn("ok");
    await syncAll(); // sync after connecting so no event between fetch and connect is missed
  } catch (e) {
    console.warn("Connection failed, retrying in 5 s", e);
    setConn("bad");
    setTimeout(start, 5000);
  }
}

// ---------------------------------------------------------------- fullscreen + idle cursor
const fsButton = $("fullscreen");
fsButton.addEventListener("click", () => document.documentElement.requestFullscreen?.().catch(() => {}));
document.addEventListener("fullscreenchange", () => { fsButton.hidden = !!document.fullscreenElement; });

let idleTimer;
addEventListener("mousemove", () => {
  document.body.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add("idle"), 3000);
});

// ---------------------------------------------------------------- boot
const now = new Date();
$("year").textContent = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
drawTree();
startSnow();
drawQr();
slots = generateSlots(60);
start();
