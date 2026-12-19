// Guest page: take a selfie, shrink it to a 600x600 JPEG in the browser, upload with fetch.
"use strict";

const $ = (id) => document.getElementById(id);
const form = $("form"), nameInput = $("name"), wishInput = $("wish");
const canvas = $("canvas"), submitBtn = $("submit");
const SIZE = 600, QUALITY = 0.85;

let photoBlob = null; // the resized JPEG ready to upload

// A random id per phone, sent with uploads: lets the server rate-limit per phone even when
// many guests share one office Wi-Fi (and therefore one public IP).
let deviceId = localStorage.getItem("nyt-device");
if (!deviceId) {
  deviceId = (crypto.randomUUID?.() ?? String(Math.random()).slice(2) + Date.now());
  localStorage.setItem("nyt-device", deviceId);
}

// Remember the name for "send another photo".
nameInput.value = localStorage.getItem("nyt-name") || "";

function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = !msg;
}

function updateSubmit() {
  submitBtn.disabled = !photoBlob;
}

// ---------- photo pick ----------
$("camera").addEventListener("change", onFile);
$("gallery").addEventListener("change", onFile);

async function onFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = ""; // allow picking the same file again
  if (!file) return;
  showError("");
  submitBtn.disabled = true;
  submitBtn.textContent = "Şəkil hazırlanır…";
  try {
    photoBlob = await resizeToSquareJpeg(file);
    $("preview").hidden = false;
    $("btn-camera").textContent = "📸 Yenidən çək";
  } catch (err) {
    console.error(err);
    photoBlob = null;
    showError("Şəkli oxumaq alınmadı. Başqa şəkil seç və ya yenidən çək.");
  } finally {
    submitBtn.textContent = "Yolkaya göndər 🎁";
    updateSubmit();
  }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode failed")); };
    img.src = url;
  });
}

// Centre-crop to a square and scale to 600x600. Modern iOS Safari / Android Chrome apply the
// EXIF rotation when drawing an <img>, so portrait selfies come out upright.
async function resizeToSquareJpeg(file) {
  const img = await loadImage(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  const side = Math.min(w, h);
  const sx = (w - side) / 2;
  // In portrait photos the face is usually in the upper part, so crop a bit above centre.
  const sy = h > w ? (h - side) * 0.35 : (h - side) / 2;

  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", QUALITY));
}

// ---------- submit ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("");

  const name = nameInput.value.trim();
  const wish = wishInput.value.trim();
  if (!name) { showError("Zəhmət olmasa adını yaz."); nameInput.focus(); return; }
  if (name.length > 30) { showError("Ad 30 simvoldan uzun olmamalıdır."); return; }
  if (wish.length > 60) { showError("Arzu 60 simvoldan uzun olmamalıdır."); return; }
  if (!photoBlob) { showError("Zəhmət olmasa əvvəlcə selfi çək."); return; }

  const data = new FormData();
  data.append("name", name);
  data.append("wish", wish);
  data.append("photo", photoBlob, "selfie.jpg");

  submitBtn.disabled = true;
  submitBtn.textContent = "Göndərilir…";
  try {
    const res = await fetch("/api/upload", { method: "POST", body: data, headers: { "X-Device-Id": deviceId } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const fallback = {
        413: "Şəkil çox böyükdür (maksimum 2 MB).",
        429: "Çox tez-tez göndərirsən. Bir dəqiqə gözlə və yenidən cəhd et.",
      }[res.status] || "Xəta baş verdi. Bir az sonra yenidən cəhd et.";
      showError(body.error || fallback);
      return;
    }
    localStorage.setItem("nyt-name", name);
    $("pending-note").hidden = body.status !== "pending";
    form.hidden = true;
    $("done").hidden = false;
    scrollTo(0, 0);
  } catch {
    showError("İnternet bağlantısı ilə problem var. Yenidən cəhd et.");
  } finally {
    submitBtn.textContent = "Yolkaya göndər 🎁";
    updateSubmit();
  }
});

// ---------- send another ----------
$("again").addEventListener("click", () => {
  photoBlob = null;
  wishInput.value = "";
  $("preview").hidden = true;
  $("btn-camera").textContent = "📸 Selfi çək";
  $("done").hidden = true;
  form.hidden = false;
  updateSubmit();
});
