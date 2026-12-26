// Pit Stop Panic shell: canvas drawing, input, audio, storage.
// All game logic lives in Gleam (src/pit_stop_panic.gleam); this file
// renders the view model it produces and forwards input messages.
import * as game from "./build/dev/javascript/pit_stop_panic/pit_stop_panic.mjs";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const chips = {
  mute: document.getElementById("chip-mute"),
  fs: document.getElementById("chip-fs"),
  pause: document.getElementById("chip-pause"),
};

const CAR_COLORS = ["#ff5d47", "#12b5a5", "#ffd23f", "#4f8ff7", "#b388ff", "#ff8fb2"];
const CAR_DARK = ["#c93a28", "#0b8577", "#d9a80f", "#2f66c4", "#8561d6", "#d95f86"];

let W = 0, H = 0, DPR = 1;
let insets = { top: 0, right: 0, bottom: 0, left: 0 };
let buttons = []; // {x,y,w,h,action} in CSS pixels, rebuilt each frame
let particles = [];
let muted = localStorage.getItem("pitstop_muted") === "1";
let lastEventId = -1;
let savedResultsFor = -1;
let startTime = performance.now();

const bestScore = Number(localStorage.getItem("pitstop_best_score") || 0);
const bestFastest = Number(localStorage.getItem("pitstop_best_fastest") || 0);
const seedParam = new URLSearchParams(location.search).get("seed");
const seed = seedParam ? Number(seedParam) : (Date.now() % 1000000000) + 1;
let state = game.new_game(seed, bestScore, bestFastest);
let view = JSON.parse(game.view_json(state));

function send(msg) {
  state = game.update(state, msg);
  view = JSON.parse(game.view_json(state));
}

// --- Audio ---------------------------------------------------------------
let audio = null;
function ensureAudio() {
  if (!audio) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
  }
  if (audio && audio.state === "suspended") audio.resume();
}
function tone(freq, dur, type = "sine", vol = 0.16, slideTo = null, delay = 0) {
  if (!audio || muted) return;
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.12, delay = 0) {
  if (!audio || muted) return;
  const t = audio.currentTime + delay;
  const len = Math.floor(audio.sampleRate * dur);
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.createBufferSource(); src.buffer = buf;
  const gain = audio.createGain(); gain.gain.value = vol;
  const filter = audio.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 900;
  src.connect(filter).connect(gain).connect(audio.destination);
  src.start(t);
}
function playEvent(event) {
  switch (event) {
    case "perfect": tone(880, 0.12, "sine", 0.18); tone(1320, 0.16, "sine", 0.16, null, 0.07); break;
    case "good": tone(660, 0.1, "sine", 0.14); break;
    case "miss": tone(160, 0.22, "sawtooth", 0.12, 90); noise(0.15, 0.08); break;
    case "launch": tone(180, 0.55, "sawtooth", 0.1, 720); noise(0.5, 0.1); break;
    case "arrive": tone(900, 0.18, "sine", 0.05, 500); break;
    case "count": tone(440, 0.12, "square", 0.08); break;
    case "go": tone(880, 0.3, "square", 0.1); break;
    case "click": tone(520, 0.05, "sine", 0.08); break;
    case "results": [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, "sine", 0.15, null, i * 0.13)); break;
  }
}

// --- Layout --------------------------------------------------------------
function readInsets() {
  const probe = document.getElementById("safe-probe");
  const cs = getComputedStyle(probe);
  insets = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
}
function resize() {
  readInsets();
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 60));
if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
document.addEventListener("fullscreenchange", () => setTimeout(resize, 60));
resize();

function layout() {
  const x0 = insets.left, y0 = insets.top;
  const w = W - insets.left - insets.right;
  const h = H - insets.top - insets.bottom;
  const portrait = h > w;
  const hudH = portrait ? 86 : 64;
  const barH = portrait ? 118 : 96;
  return {
    x0, y0, w, h, portrait,
    hud: { x: x0 + 14, y: y0 + 10, w: w - 28, h: hudH },
    scene: { x: x0, y: y0 + hudH + 14, w, h: h - hudH - barH - 28 },
    bar: { x: x0 + Math.max(18, w * 0.06), y: y0 + h - barH - 12, w: w - Math.max(36, w * 0.12), h: barH },
    cx: x0 + w / 2, cy: y0 + h / 2,
  };
}

// --- Drawing helpers -----------------------------------------------------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function circle(x, y, r, fill) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
}
function text(str, x, y, size, color, align = "center", weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function shadowText(str, x, y, size, color, align = "center") {
  text(str, x, y + size * 0.06, size, "rgba(10,16,20,0.35)", align, 900);
  text(str, x, y, size, color, align, 900);
}

function drawBackground(L, now) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#0d2b33");
  grad.addColorStop(0.55, "#11414a");
  grad.addColorStop(1, "#0a2129");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  const s = L.scene;
  // Grandstand: rows of crowd dots
  const standH = Math.min(92, s.h * 0.3);
  ctx.fillStyle = "#0a1e26";
  ctx.fillRect(0, s.y, W, standH);
  const cols = Math.floor(W / 30);
  const rows = Math.floor(standH / 22);
  const crowd = ["#ffd23f", "#ff8fb2", "#7ee0d2", "#fff3d6", "#4f8ff7", "#ff5d47"];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bob = Math.sin(now / 300 + c * 1.7 + r * 2.3) * 1.6;
      ctx.globalAlpha = 0.5;
      circle(16 + c * 30 + (r % 2) * 11, s.y + 15 + r * 21 + bob, 4.4,
        crowd[(c * 3 + r * 5) % crowd.length]);
    }
  }
  ctx.globalAlpha = 1;
  // Pit wall
  const wallY = s.y + standH;
  ctx.fillStyle = "#e8e2d2"; ctx.fillRect(0, wallY, W, 16);
  ctx.fillStyle = "#12b5a5"; ctx.fillRect(0, wallY + 16, W, 7);
  // Asphalt lane
  const laneY = wallY + 23;
  const laneH = s.y + s.h - laneY;
  ctx.fillStyle = "#262b33"; ctx.fillRect(0, laneY, W, laneH);
  ctx.fillStyle = "#313842"; ctx.fillRect(0, laneY, W, 8);
  // Checkered pit box strip
  const boxW = Math.min(W * 0.72, 560);
  const boxX = L.cx - boxW / 2;
  const groundY = s.y + s.h - Math.max(26, laneH * 0.16);
  const sq = 14;
  for (let i = 0; i < Math.floor(boxW / sq); i++) {
    ctx.fillStyle = i % 2 ? "#f4f1e6" : "#1b1f26";
    ctx.fillRect(boxX + i * sq, groundY + 8, sq, 10);
  }
  // Lane dashes
  ctx.fillStyle = "rgba(255,243,214,0.35)";
  for (let x = 10; x < W; x += 64) ctx.fillRect(x, groundY + 34, 34, 5);
  // Cones
  for (const fx of [0.06, 0.94]) drawCone(W * fx, groundY + 16, 1);
  return { groundY, laneY, wallY };
}
function drawCone(x, y, scale) {
  ctx.fillStyle = "#ff7a3c";
  ctx.beginPath();
  ctx.moveTo(x, y - 26 * scale); ctx.lineTo(x + 11 * scale, y); ctx.lineTo(x - 11 * scale, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff3d6"; ctx.fillRect(x - 6 * scale, y - 14 * scale, 12 * scale, 5 * scale);
  ctx.fillStyle = "#d95f26"; ctx.fillRect(x - 13 * scale, y, 26 * scale, 4 * scale);
}

function drawWheel(x, y, r, spin) {
  circle(x, y, r, "#161a20");
  circle(x, y, r * 0.58, "#39424f");
  circle(x, y, r * 0.24, "#ffd23f");
  ctx.strokeStyle = "#aeb9c4"; ctx.lineWidth = r * 0.14; ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const a = spin + i * (Math.PI * 2 / 3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5);
    ctx.stroke();
  }
}

function drawCar(cx, groundY, scale, colorIdx, number, opts) {
  const { jack = 0, wheelsOff = false, spin = 0, bounce = 0, wobble = 0 } = opts;
  const w = 340 * scale, h = 118 * scale;
  const lift = jack * 20 * scale + bounce;
  const x = cx - w / 2;
  const y = groundY - h - lift + wobble;
  const body = CAR_COLORS[colorIdx % CAR_COLORS.length];
  const dark = CAR_DARK[colorIdx % CAR_DARK.length];
  // Shadow
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 6 * scale, w * 0.46, 12 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fill();
  // Rear wing
  ctx.fillStyle = dark;
  rr(x - 6 * scale, y + 6 * scale, 64 * scale, 16 * scale, 8 * scale); ctx.fill();
  ctx.fillRect(x + 34 * scale, y + 18 * scale, 10 * scale, 30 * scale);
  // Body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x + 8 * scale, y + h * 0.78);
  ctx.quadraticCurveTo(x + 4 * scale, y + h * 0.42, x + w * 0.24, y + h * 0.4);
  ctx.quadraticCurveTo(x + w * 0.34, y + h * 0.08, x + w * 0.52, y + h * 0.08);
  ctx.quadraticCurveTo(x + w * 0.68, y + h * 0.08, x + w * 0.76, y + h * 0.38);
  ctx.quadraticCurveTo(x + w * 0.97, y + h * 0.46, x + w * 0.99, y + h * 0.72);
  ctx.quadraticCurveTo(x + w, y + h * 0.86, x + w * 0.94, y + h * 0.88);
  ctx.lineTo(x + w * 0.06, y + h * 0.88);
  ctx.quadraticCurveTo(x, y + h * 0.86, x + 8 * scale, y + h * 0.78);
  ctx.closePath(); ctx.fill();
  // Belly stripe
  ctx.fillStyle = dark;
  rr(x + w * 0.05, y + h * 0.72, w * 0.9, h * 0.14, 8 * scale); ctx.fill();
  // Cabin glass
  ctx.fillStyle = "#bfeef5";
  ctx.beginPath();
  ctx.moveTo(x + w * 0.38, y + h * 0.36);
  ctx.quadraticCurveTo(x + w * 0.44, y + h * 0.14, x + w * 0.54, y + h * 0.14);
  ctx.quadraticCurveTo(x + w * 0.64, y + h * 0.14, x + w * 0.7, y + h * 0.36);
  ctx.closePath(); ctx.fill();
  // Driver helmet
  circle(x + w * 0.53, y + h * 0.3, 15 * scale, "#ffd23f");
  ctx.fillStyle = "#23303a";
  rr(x + w * 0.53, y + h * 0.3 - 6 * scale, 15 * scale, 8 * scale, 4 * scale); ctx.fill();
  // Number roundel
  circle(x + w * 0.3, y + h * 0.56, 21 * scale, "#fff8ea");
  text(String(number), x + w * 0.3, y + h * 0.57, 24 * scale, "#23303a");
  // Nose stripe + headlight
  ctx.fillStyle = "#fff8ea";
  rr(x + w * 0.8, y + h * 0.52, w * 0.15, 9 * scale, 5 * scale); ctx.fill();
  circle(x + w * 0.95, y + h * 0.62, 8 * scale, "#fff3b0");
  // Wheels
  const wr = 34 * scale;
  const wy = groundY - wr + 4 * scale - lift * 0.35;
  const wx1 = x + w * 0.22, wx2 = x + w * 0.78;
  if (wheelsOff) {
    // Hubs on the car, wheels held beside it
    circle(wx1, wy, 13 * scale, "#39424f");
    circle(wx2, wy, 13 * scale, "#39424f");
    drawWheel(wx1 - 68 * scale, groundY - wr * 0.8, wr * 0.92, spin);
    drawWheel(wx2 + 68 * scale, groundY - wr * 0.8, wr * 0.92, -spin);
  } else {
    drawWheel(wx1, wy, wr, spin);
    drawWheel(wx2, wy, wr, spin);
  }
  return { x, y, w, h };
}

function drawCrew(x, groundY, scale, color, hop, flip) {
  const y = groundY - hop;
  // Body blob
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y - 26 * scale, 20 * scale, 26 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  // Cap
  ctx.fillStyle = "#ffd23f";
  ctx.beginPath();
  ctx.ellipse(x, y - 48 * scale, 17 * scale, 10 * scale, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(x + (flip ? -24 : 6) * scale, y - 50 * scale, 18 * scale, 5 * scale);
  // Eyes
  circle(x - 6 * scale, y - 34 * scale, 3.2 * scale, "#1b2430");
  circle(x + 6 * scale, y - 34 * scale, 3.2 * scale, "#1b2430");
  // Smile
  ctx.strokeStyle = "#1b2430"; ctx.lineWidth = 2.4 * scale; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(x, y - 27 * scale, 6 * scale, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // Feet
  ctx.fillStyle = "#23303a";
  ctx.beginPath(); ctx.ellipse(x - 10 * scale, y - 2 * scale, 9 * scale, 4.5 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + 10 * scale, y - 2 * scale, 9 * scale, 4.5 * scale, 0, 0, Math.PI * 2); ctx.fill();
}

function spawnParticles(kind, L) {
  const cx = L.cx, gy = L.scene.y + L.scene.h - 60;
  if (kind === "perfect") {
    const colors = ["#ffd23f", "#12b5a5", "#ff8fb2", "#fff3d6", "#7ee0d2"];
    for (let i = 0; i < 42; i++) {
      particles.push({
        x: cx + (Math.random() - 0.5) * 260, y: gy - 90 - Math.random() * 60,
        vx: (Math.random() - 0.5) * 260, vy: -120 - Math.random() * 220,
        life: 0.9 + Math.random() * 0.5, t: 0, size: 4 + Math.random() * 6,
        color: colors[i % colors.length], shape: "rect", rot: Math.random() * 6,
      });
    }
  } else if (kind === "launch" || kind === "arrive") {
    for (let i = 0; i < 26; i++) {
      particles.push({
        x: cx - 130 + Math.random() * 60, y: gy + Math.random() * 14,
        vx: -140 - Math.random() * 220, vy: -20 - Math.random() * 60,
        life: 0.7 + Math.random() * 0.5, t: 0, size: 10 + Math.random() * 20,
        color: "rgba(220,228,232,0.5)", shape: "smoke", rot: 0,
      });
    }
  } else if (kind === "miss") {
    for (let i = 0; i < 14; i++) {
      particles.push({
        x: cx + (Math.random() - 0.5) * 200, y: gy - 70,
        vx: (Math.random() - 0.5) * 160, vy: -60 - Math.random() * 80,
        life: 0.5, t: 0, size: 5, color: "#ff5d47", shape: "rect", rot: Math.random() * 6,
      });
    }
  }
}
function drawParticles(dt) {
  particles = particles.filter(p => (p.t += dt) < p.life);
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.shape === "rect") p.vy += 520 * dt; else { p.vy -= 30 * dt; p.size += 26 * dt; }
    const a = 1 - p.t / p.life;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(p.x, p.y);
    if (p.shape === "rect") {
      ctx.rotate(p.rot + p.t * 7);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
    } else {
      circle(0, 0, p.size, p.color);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawHUD(L) {
  const hud = L.hud;
  ctx.fillStyle = "rgba(10,26,33,0.82)";
  rr(hud.x, hud.y, hud.w, hud.h, 18); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.35)"; ctx.lineWidth = 2;
  rr(hud.x, hud.y, hud.w, hud.h, 18); ctx.stroke();
  // Reserve the right end for the pause chip so nothing sits under it.
  const usable = hud.w - 76;
  const secs = Math.ceil(view.timeLeft);
  const urgent = view.timeLeft <= 10 && view.screen === "playing";
  const colY = hud.y + 19, valY = hud.y + hud.h / 2 + 9;
  text("TIME", hud.x + 52, colY, 12, "#7ee0d2");
  text(String(secs), hud.x + 52, valY, 34, urgent ? "#ff5d47" : "#fff8ea");
  text("SCORE", hud.x + usable / 2, colY, 12, "#7ee0d2");
  text(view.score.toLocaleString("en-US"), hud.x + usable / 2, valY, 34, "#ffd23f");
  text("COMBO", hud.x + usable - 52, colY, 12, "#7ee0d2");
  const comboTxt = view.combo > 0 ? `${view.combo} x${view.mult}` : "—";
  text(comboTxt, hud.x + usable - 52, valY, 28, view.combo >= 6 ? "#ff8fb2" : "#fff8ea");
  const barW = hud.w - 32;
  ctx.fillStyle = "rgba(255,248,234,0.16)";
  rr(hud.x + 16, hud.y + hud.h - 13, barW, 7, 4); ctx.fill();
  ctx.fillStyle = urgent ? "#ff5d47" : "#12b5a5";
  rr(hud.x + 16, hud.y + hud.h - 13, barW * Math.max(0, view.timeLeft / view.shiftSeconds), 7, 4); ctx.fill();
}

function drawTimingBar(L, now) {
  const bar = L.bar;
  const working = view.screen === "playing" && view.phase === "working";
  // Panel
  ctx.fillStyle = "rgba(10,26,33,0.88)";
  rr(bar.x - 10, bar.y - 6, bar.w + 20, bar.h + 12, 20); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.35)"; ctx.lineWidth = 2;
  rr(bar.x - 10, bar.y - 6, bar.w + 20, bar.h + 12, 20); ctx.stroke();
  // Task label + pips
  const label = view.phase === "arriving" ? "CAR INCOMING…"
    : view.phase === "launching" ? "GO GO GO!" : view.task;
  shadowText(label, L.cx, bar.y + 24, L.portrait ? 34 : 30, "#fff8ea");
  const pipY = bar.y + 50;
  for (let i = 0; i < view.taskCount; i++) {
    const px = L.cx + (i - (view.taskCount - 1) / 2) * 30;
    circle(px, pipY, 8, i < view.taskIdx ? "#12b5a5" : i === view.taskIdx ? "#ffd23f" : "rgba(255,248,234,0.25)");
  }
  // Track
  const trackY = bar.y + bar.h - 34;
  const trackH = 30;
  ctx.fillStyle = "#1b2430";
  rr(bar.x, trackY, bar.w, trackH, 15); ctx.fill();
  const zx = c => bar.x + c * bar.w;
  // Good + perfect zones
  ctx.fillStyle = "#ffd23f";
  rr(zx(view.zoneCenter - view.goodHalf), trackY + 3, view.goodHalf * 2 * bar.w, trackH - 6, 11); ctx.fill();
  ctx.fillStyle = "#2ee66b";
  rr(zx(view.zoneCenter - view.perfectHalf), trackY + 3, view.perfectHalf * 2 * bar.w, trackH - 6, 11); ctx.fill();
  // Marker
  if (working) {
    const mx = zx(view.marker);
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(mx, trackY - 8); ctx.lineTo(mx, trackY + trackH + 8); ctx.stroke();
    circle(mx, trackY - 14, 10, "#ffffff");
    circle(mx, trackY - 14, 5, "#ff5d47");
  }
  // Stop timer
  text("CARS " + view.carsDone, bar.x + 4, bar.y + 24, 16, "#7ee0d2", "left");
  if (view.phase === "working") {
    text(view.stopTime.toFixed(1) + "s", bar.x + bar.w - 4, bar.y + 24, 18, "#7ee0d2", "right");
  }
  const _ = now;
}

function drawJudge(L) {
  if (!view.judge || view.judgeT <= 0) return;
  const t = 1 - view.judgeT / 0.85;
  const scale = 1 + Math.max(0, 0.35 - t) * 1.4;
  const colors = { PERFECT: "#2ee66b", GOOD: "#ffd23f", MISS: "#ff5d47" };
  ctx.save();
  ctx.globalAlpha = Math.min(1, view.judgeT / 0.3);
  shadowText(view.judge, L.cx, L.scene.y + L.scene.h * 0.3 - t * 34,
    (L.portrait ? 44 : 42) * scale, colors[view.judge] || "#fff");
  ctx.restore();
}

function drawButton(x, y, w, h, label, selected, primary, action) {
  ctx.fillStyle = primary ? "#ff5d47" : "#173c46";
  rr(x, y, w, h, h / 2); ctx.fill();
  if (selected) {
    ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 4;
    rr(x - 4, y - 4, w + 8, h + 8, h / 2 + 4); ctx.stroke();
  } else {
    ctx.strokeStyle = "rgba(126,224,210,0.4)"; ctx.lineWidth = 2;
    rr(x, y, w, h, h / 2); ctx.stroke();
  }
  text(label, x + w / 2, y + h / 2 + 1, 24, "#fff8ea", "center", 900);
  buttons.push({ x, y, w, h, action });
}

function panel(L, w, h) {
  const x = L.cx - w / 2, y = L.cy - h / 2;
  ctx.fillStyle = "rgba(6,18,24,0.55)"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#102e38";
  rr(x, y, w, h, 28); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.45)"; ctx.lineWidth = 2.5;
  rr(x, y, w, h, 28); ctx.stroke();
  return { x, y, w, h };
}

function drawTitle(L, now, groundY) {
  const bw = Math.min(300, L.w - 80), bh = 64;
  const buttonY = L.y0 + L.h - bh - 92;
  // Dark band so the title never fights the crowd dots.
  const bandH = L.portrait ? 252 : 224;
  const grad = ctx.createLinearGradient(0, L.y0, 0, L.y0 + bandH);
  grad.addColorStop(0, "rgba(8,28,36,0.96)");
  grad.addColorStop(0.72, "rgba(8,28,36,0.94)");
  grad.addColorStop(1, "rgba(8,28,36,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, L.y0, W, bandH);
  const titleSize = Math.min(64, L.w * 0.14);
  const titleY = L.y0 + (L.portrait ? 74 : 58);
  shadowText("PIT STOP", L.cx, titleY, titleSize, "#fff8ea");
  shadowText("PANIC", L.cx, titleY + titleSize * 0.95, titleSize, "#ffd23f");
  text("One button. Ninety seconds. Every car counts.",
    L.cx, titleY + titleSize * 1.62, 16, "#cfe8e2", "center", 600);
  // How-to legend in the open space between subtitle and hero car.
  const legendW = Math.min(420, L.w - 32);
  const legendY = titleY + titleSize * 1.62 + 34;
  const legendH = 118;
  if (buttonY - legendY > legendH + 150) {
    ctx.fillStyle = "rgba(10,26,33,0.78)";
    rr(L.cx - legendW / 2, legendY, legendW, legendH, 20); ctx.fill();
    ctx.strokeStyle = "rgba(126,224,210,0.3)"; ctx.lineWidth = 2;
    rr(L.cx - legendW / 2, legendY, legendW, legendH, 20); ctx.stroke();
    const rows = [
      ["#2ee66b", "PERFECT", "combo grows"],
      ["#ffd23f", "GOOD", "safe points"],
      ["#ff5d47", "MISS", "2s off the clock"],
    ];
    rows.forEach(([color, label, desc], i) => {
      const ry = legendY + 28 + i * 34;
      const left = L.cx - legendW / 2;
      circle(left + 26, ry, 9, color);
      text(label, left + 46, ry, 16, "#fff8ea", "left", 900);
      // Shrink the description to fit the panel at any width.
      const descX = left + 134;
      const descMax = legendW - 134 - 18;
      ctx.font = `600 15px system-ui, "Segoe UI", Roboto, sans-serif`;
      const descSize = Math.min(15, 15 * descMax / ctx.measureText(desc).width);
      text(desc, descX, ry, descSize, "#cfe8e2", "left", 600);
    });
  }
  const scale = Math.min(L.w / 520, (buttonY - titleY) / 330, 1.2);
  const heroGround = buttonY - 26;
  const bounce = Math.sin(now / 420) * 4;
  drawCar(L.cx, heroGround, scale * 1.1, 0, 17, { spin: now / 300, bounce });
  const crewOff = Math.min(205 * scale, L.w / 2 - 34);
  drawCrew(L.cx - crewOff, heroGround, scale * 0.95, "#12b5a5", Math.abs(Math.sin(now / 260)) * 9, false);
  drawCrew(L.cx + crewOff, heroGround, scale * 0.95, "#ff8fb2", Math.abs(Math.cos(now / 300)) * 9, true);
  if (view.bestScore > 0) {
    const label = `BEST ${view.bestScore.toLocaleString("en-US")}` +
      (view.bestFastest > 0 ? `   ·   FASTEST STOP ${view.bestFastest.toFixed(1)}s` : "");
    ctx.fillStyle = "rgba(10,26,33,0.85)";
    const tw = Math.min(L.w - 60, 430);
    rr(L.cx - tw / 2, buttonY - 58, tw, 40, 20); ctx.fill();
    text(label, L.cx, buttonY - 37, 16, "#ffd23f");
  }
  drawButton(L.cx - bw / 2, buttonY, bw, bh, "START SHIFT", true, true, "choose0");
  text("Tap or press Space when the marker hits the zone",
    L.cx, L.y0 + L.h - 44, 15, "#cfe8e2", "center", 600);
  const _ = groundY;
}

function drawPause(L) {
  const w = Math.min(400, L.w - 48), h = 340;
  const p = panel(L, w, h);
  shadowText("PAUSED", L.cx, p.y + 58, 44, "#fff8ea");
  text(`${Math.ceil(view.timeLeft)}s left · ${view.score.toLocaleString("en-US")} pts · ${view.carsDone} cars`,
    L.cx, p.y + 104, 17, "#cfe8e2", "center", 600);
  const bw = w - 64, bh = 60;
  drawButton(L.cx - bw / 2, p.y + 140, bw, bh, "CONTINUE", view.menuSel === 0, true, "choose0");
  drawButton(L.cx - bw / 2, p.y + 222, bw, bh, "MAIN MENU", view.menuSel === 1, false, "choose1");
}

function drawResults(L) {
  const w = Math.min(440, L.w - 40), h = Math.min(520, L.h - 60);
  const p = panel(L, w, h);
  shadowText("SHIFT OVER", L.cx, p.y + 54, 42, "#ffd23f");
  if (view.newBest) text("NEW BEST!", L.cx, p.y + 94, 20, "#2ee66b", "center", 900);
  text(view.score.toLocaleString("en-US"), L.cx, p.y + (view.newBest ? 142 : 128), 62, "#fff8ea", "center", 900);
  text("POINTS", L.cx, p.y + (view.newBest ? 182 : 168), 14, "#7ee0d2");
  const stats = [
    ["CARS", String(view.carsDone)],
    ["PERFECTS", String(view.perfects)],
    ["BEST COMBO", String(view.bestCombo)],
    ["FASTEST STOP", view.fastestStop > 0 ? view.fastestStop.toFixed(1) + "s" : "—"],
  ];
  const gridY = p.y + (view.newBest ? 216 : 202);
  stats.forEach(([label, value], i) => {
    const gx = L.cx + (i % 2 === 0 ? -w / 4 : w / 4);
    const gy = gridY + Math.floor(i / 2) * 74;
    text(value, gx, gy, 34, "#fff8ea", "center", 900);
    text(label, gx, gy + 30, 13, "#7ee0d2");
  });
  const bw = w - 64, bh = 58;
  drawButton(L.cx - bw / 2, p.y + h - 156, bw, bh, "PLAY AGAIN", view.menuSel === 0, true, "choose0");
  drawButton(L.cx - bw / 2, p.y + h - 84, bw, bh, "MAIN MENU", view.menuSel === 1, false, "choose1");
}

function updateChips() {
  const inPlay = (view.screen === "playing" || view.screen === "countdown") && !view.paused;
  chips.pause.style.display = inPlay ? "flex" : "none";
  chips.mute.style.display = inPlay ? "none" : "flex";
  chips.fs.style.display = inPlay ? "none" : "flex";
  chips.mute.classList.toggle("muted", muted);
  chips.mute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
}

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;
  const now = ts - startTime;
  state = game.tick(state, dt);
  view = JSON.parse(game.view_json(state));

  if (view.eventId !== lastEventId) {
    lastEventId = view.eventId;
    if (view.event) {
      playEvent(view.event);
      spawnParticles(view.event, layout());
    }
    if (view.screen === "results" && savedResultsFor !== view.eventId) {
      savedResultsFor = view.eventId;
      if (view.score > bestScore) localStorage.setItem("pitstop_best_score", String(view.score));
      if (view.fastestStop > 0 && (bestFastest === 0 || view.fastestStop < bestFastest)) {
        localStorage.setItem("pitstop_best_fastest", String(view.fastestStop));
      }
    }
  }

  const L = layout();
  buttons = [];
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (view.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 10 * view.shake, (Math.random() - 0.5) * 8 * view.shake);
  }
  const { groundY } = drawBackground(L, now);

  if (view.screen === "title") {
    drawTitle(L, now, groundY);
  } else {
    if (!view.paused && view.screen !== "results") drawHUD(L);
    // Car + crew
    const scale = Math.min(L.w / 560, L.scene.h / 270, 1.3);
    const carCx = L.cx + view.carOffset * L.w * 0.62;
    const moving = view.phase !== "working";
    const wobble = view.judge === "MISS" && view.judgeT > 0
      ? Math.sin(now / 30) * 3 * view.judgeT : 0;
    drawCar(carCx, groundY, scale, view.carColor, view.carDisplayNumber, {
      jack: view.jack, wheelsOff: view.wheelsOff === 1,
      spin: moving ? now / 90 : 0.6, wobble,
    });
    if (view.phase === "working") {
      const hop = Math.abs(Math.sin(now / 220)) * 8;
      drawCrew(carCx - 205 * scale, groundY, scale * 0.95, "#12b5a5", hop, false);
      drawCrew(carCx + 205 * scale, groundY, scale * 0.95, "#ff8fb2", Math.abs(Math.cos(now / 240)) * 8, true);
      drawCrew(carCx + 138 * scale, groundY, scale * 0.8, "#4f8ff7", hop * 0.7, true);
      // Fuel hose during fuel task
      if (view.task === "FUEL UP") {
        ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 7 * scale; ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(carCx + 205 * scale, groundY - 60 * scale);
        ctx.quadraticCurveTo(carCx + 150 * scale, groundY - 130 * scale, carCx + 96 * scale, groundY - 84 * scale);
        ctx.stroke();
      }
      // Fuel gauge
      const gw = 150 * scale, gx = carCx - gw / 2, gy = Math.max(L.scene.y + 30, groundY - 196 * scale);
      ctx.fillStyle = "rgba(10,26,33,0.8)";
      rr(gx - 6, gy - 6, gw + 12, 24 * scale + 12, 12); ctx.fill();
      text("FUEL", gx, gy + 10 * scale, 12 * scale + 4, "#7ee0d2", "left");
      ctx.fillStyle = "rgba(255,248,234,0.18)";
      rr(gx + 54 * scale, gy + 2, gw - 54 * scale, 14 * scale, 7); ctx.fill();
      ctx.fillStyle = "#ffd23f";
      rr(gx + 54 * scale, gy + 2, (gw - 54 * scale) * view.fuel, 14 * scale, 7); ctx.fill();
    }
    drawParticles(dt);
    if (!view.paused && view.screen !== "results") drawTimingBar(L, now);
    drawJudge(L);
    if (view.screen === "countdown") {
      ctx.fillStyle = "rgba(6,18,24,0.35)"; ctx.fillRect(0, 0, W, H);
      shadowText(String(view.countdown), L.cx, L.cy - 40, 130, "#ffd23f");
      text("GET READY", L.cx, L.cy + 44, 24, "#fff8ea");
    }
    if (view.paused) drawPause(L);
    if (view.screen === "results") drawResults(L);
  }
  updateChips();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// --- Input ---------------------------------------------------------------
function toggleMute() {
  muted = !muted;
  localStorage.setItem("pitstop_muted", muted ? "1" : "0");
  updateChips();
}
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } catch (e) { /* unsupported */ }
}
chips.mute.addEventListener("pointerdown", e => { e.stopPropagation(); ensureAudio(); toggleMute(); });
chips.fs.addEventListener("pointerdown", e => { e.stopPropagation(); toggleFullscreen(); });
chips.pause.addEventListener("pointerdown", e => { e.stopPropagation(); ensureAudio(); send("pause"); });
if (!document.documentElement.requestFullscreen) chips.fs.style.display = "none";

canvas.addEventListener("pointerdown", e => {
  ensureAudio();
  const hit = buttons.find(b =>
    e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h);
  if (hit) { send(hit.action); return; }
  if (view.paused || view.screen === "results") return;
  send("tap");
});

window.addEventListener("keydown", e => {
  const key = e.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) e.preventDefault();
  if (e.repeat) return;
  ensureAudio();
  if (key === "m") { toggleMute(); return; }
  if (key === "f") { toggleFullscreen(); return; }
  if (key === "escape" || key === "p") { send("pause"); return; }
  if (key === "arrowdown" || key === "arrowright" || key === "s" || key === "d") { send("menu_next"); return; }
  if (key === "arrowup" || key === "arrowleft" || key === "w" || key === "a") { send("menu_prev"); return; }
  if (key === " " || key === "enter") {
    if (view.screen === "playing" && !view.paused) send("tap");
    else send("confirm");
  }
});
