// Pit Stop Panic shell: canvas drawing, input, audio, storage.
// All game logic lives in Gleam (src/pit_stop_panic.gleam); this file
// renders the view model it produces and forwards input messages.
// Rendering is a top-down 2.5D pit lane: extruded shapes, offset soft
// shadows and a slightly angled ground plane for depth.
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
const CREW_COLORS = ["#12b5a5", "#ff8fb2", "#4f8ff7", "#ffd23f", "#7ee0d2", "#ff9d5c"];
// The pit lane runs at this angle to the screen. The whole world layer
// (ground, box, car, crew, props, hose, particles) is drawn rotated by it,
// so the car sits parallel to the road instead of to the camera. HUD and
// dialogs stay screen-aligned.
const ROAD_ANGLE = 0.10; // radians, ~5.7 degrees, nose down-lane to the right

let W = 0, H = 0, DPR = 1;
let insets = { top: 0, right: 0, bottom: 0, left: 0 };
let buttons = []; // {x,y,w,h,action} in CSS pixels, rebuilt each frame
let particles = [];
let muted = localStorage.getItem("pitstop_muted") === "1";
let lastEventId = -1;
let savedResultsFor = -1;
let startTime = performance.now();
// Shell-side animation state (visual only, never feeds the logic).
let prevWheelsOff = false;
let wheelAnimStart = -10;
let prevTask = "";
let crewIn = 1; // 0 = waiting back from the car, 1 = in at the corners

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

// Scene geometry for a given rectangle (gameplay scene or full title).
function geom(rect, L) {
  const carLen = Math.min(rect.w * (L.portrait ? 0.80 : 0.58), rect.h * (L.portrait ? 1.45 : 1.02), 540);
  return {
    rect,
    cx: rect.x + rect.w / 2,
    cy: rect.y + rect.h * 0.58,
    carLen,
    carW: carLen * 0.44,
    u: carLen / 100, // car-local unit
    garageH: Math.max(34, Math.min(96, rect.h * 0.17)),
    crewY: L.portrait ? 31 : 24,
  };
}

// --- Drawing helpers -----------------------------------------------------
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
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
function ellipse(x, y, rx, ry, fill, rot = 0) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
}
function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
function text(str, x, y, size, color, align = "center", weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function shadowText(str, x, y, size, color, align = "center") {
  text(str, x, y + size * 0.07, size, "rgba(6,14,18,0.45)", align, 900);
  text(str, x, y, size, color, align, 900);
}
// Deterministic hash noise for asphalt texture (stable between frames).
function hash(x, y) {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

// --- Ground / environment ------------------------------------------------
function drawGround(L, G, now) {
  const r = G.rect;
  // Overscan: the world is drawn rotated by ROAD_ANGLE, so paint past the
  // viewport edges to keep the corners covered.
  const pad = Math.ceil(Math.abs(Math.sin(ROAD_ANGLE)) * Math.max(W, r.h)) + 28;
  const xMin = -pad, xMax = W + pad;
  // Base asphalt with a vertical light falloff.
  const grad = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  grad.addColorStop(0, "#3a414c");
  grad.addColorStop(0.45, "#2e343e");
  grad.addColorStop(1, "#232830");
  ctx.fillStyle = grad;
  ctx.fillRect(xMin, r.y - pad, xMax - xMin, r.h + pad * 2 + 4);

  // Asphalt speckle texture.
  const step = 26;
  for (let gy = Math.floor((r.y - pad) / step); gy < (r.y + r.h + pad) / step; gy++) {
    for (let gx = Math.floor(xMin / step); gx < xMax / step; gx++) {
      const h1 = hash(gx, gy), h2 = hash(gy, gx + 40);
      if (h1 < 0.45) continue;
      ctx.globalAlpha = 0.05 + h2 * 0.1;
      circle(gx * step + h1 * step, gy * step + h2 * step, 1 + h2 * 2.2,
        h1 > 0.75 ? "#cfd8de" : "#12161c");
    }
  }
  ctx.globalAlpha = 1;
  // Tire arcs and oil stains around the box.
  ctx.strokeStyle = "rgba(14,17,22,0.35)";
  ctx.lineCap = "round";
  for (const [off, lw] of [[-0.30, 13], [0.30, 13], [-0.18, 9], [0.18, 9]]) {
    ctx.lineWidth = lw * (G.u / 3.4);
    ctx.beginPath();
    ctx.ellipse(G.cx, G.cy + off * G.carLen * 0.44, G.carLen * 0.72, G.carLen * 0.30,
      0, Math.PI * 1.08, Math.PI * 1.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(G.cx, G.cy + off * G.carLen * 0.44, G.carLen * 0.72, G.carLen * 0.30,
      0, -Math.PI * 0.38, Math.PI * 0.12);
    ctx.stroke();
  }
  ellipse(G.cx - G.carLen * 0.2, G.cy + G.carW * 0.42, G.carLen * 0.09, G.carLen * 0.035, "rgba(10,12,16,0.4)");
  ellipse(G.cx + G.carLen * 0.34, G.cy - G.carW * 0.5, G.carLen * 0.06, G.carLen * 0.025, "rgba(10,12,16,0.35)");

  drawGarage(L, G, now);

  // Concrete crew apron in front of the garages.
  const apronY = r.y + G.garageH;
  const apronH = Math.max(30, (G.cy - G.carW * 0.78) - apronY);
  ctx.fillStyle = "#454d58";
  ctx.fillRect(xMin, apronY, xMax - xMin, apronH);
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.fillRect(xMin, apronY, xMax - xMin, 3);
  ctx.strokeStyle = "rgba(16,20,26,0.4)"; ctx.lineWidth = 2;
  for (let x = xMin + 40; x < xMax; x += 92) {
    ctx.beginPath(); ctx.moveTo(x, apronY + 4); ctx.lineTo(x - 8, apronY + apronH - 4); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(xMin, apronY + apronH - 3); ctx.lineTo(xMax, apronY + apronH - 3); ctx.stroke();
  // Painted walkway stripes + big box number on the apron.
  ctx.fillStyle = "rgba(255,210,63,0.5)";
  for (let x = xMin + 6; x < xMax; x += 46) {
    poly([[x, apronY + apronH - 12], [x + 22, apronY + apronH - 12],
      [x + 16, apronY + apronH - 5], [x - 6, apronY + apronH - 5]], "rgba(255,210,63,0.45)");
  }
  if (apronH > 56) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    text("17", G.cx, apronY + apronH * 0.46, Math.min(64, apronH * 0.72), "#fff8ea", "center", 900);
    ctx.restore();
  }

  // Pit wall: extruded blocks with a gap at the box.
  const wallY = apronY + apronH - 6;
  const gapHalf = G.carLen * 0.62;
  drawWallRun(xMin, G.cx - gapHalf, wallY);
  drawWallRun(G.cx + gapHalf, xMax, wallY);

  // Painted pit box: a true rectangle in road coordinates. The world
  // rotation puts its long edges parallel to the car and the lane.
  const bw = G.carLen * 1.22, bh = G.carW * 1.66, skew = 0;
  const bx = G.cx - bw / 2, by = G.cy - bh / 2;
  poly([[bx + skew, by], [bx + bw + skew, by], [bx + bw - skew, by + bh], [bx - skew, by + bh]],
    "rgba(255,210,63,0.10)");
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = Math.max(3, G.u * 1.1);
  ctx.beginPath();
  ctx.moveTo(bx + skew, by); ctx.lineTo(bx + bw + skew, by);
  ctx.lineTo(bx + bw - skew, by + bh); ctx.lineTo(bx - skew, by + bh);
  ctx.closePath(); ctx.stroke();
  // White inner line + corner ticks.
  ctx.strokeStyle = "rgba(255,248,234,0.75)"; ctx.lineWidth = Math.max(2, G.u * 0.6);
  const inset = G.u * 2.4;
  ctx.beginPath();
  ctx.moveTo(bx + skew + inset, by + inset); ctx.lineTo(bx + bw + skew - inset, by + inset);
  ctx.lineTo(bx + bw - skew - inset, by + bh - inset); ctx.lineTo(bx - skew + inset, by + bh - inset);
  ctx.closePath(); ctx.stroke();
  // Checkered strip at the box exit (right side).
  const sq = Math.max(7, G.u * 2.6);
  for (let i = 0; i < Math.floor(bh / sq); i++) {
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? "#f4f1e6" : "#171b21";
      ctx.fillRect(bx + bw + skew + 6 + j * sq, by + i * sq, sq, sq);
    }
  }
  // Lane direction arrows.
  drawArrow(G.cx - G.carLen * 0.86, G.cy + bh * 0.72, G.u * 7, "rgba(255,248,234,0.4)");
  drawArrow(G.cx + G.carLen * 0.88, G.cy + bh * 0.72, G.u * 7, "rgba(255,248,234,0.4)");

  // Fast lane at the bottom: darker band, dashes, kerb, grass.
  const laneY = Math.min(r.y + r.h - 34, by + bh + G.u * 6);
  ctx.fillStyle = "#20252d";
  ctx.fillRect(xMin, laneY, xMax - xMin, r.y + r.h + pad - laneY + 4);
  ctx.fillStyle = "#f4f1e6";
  ctx.fillRect(xMin, laneY, xMax - xMin, 4);
  const dashOff = (view.phase === "launching" || view.phase === "arriving")
    ? (now / 6) % 84 : 0;
  ctx.fillStyle = "rgba(255,243,214,0.5)";
  for (let x = xMin - 84 + dashOff; x < xMax; x += 84) {
    ctx.fillRect(x, laneY + 20, 44, 6);
  }
  const kerbY = r.y + r.h - 16;
  for (let x = xMin, i = 0; x < xMax; x += 34, i++) {
    ctx.fillStyle = i % 2 ? "#f4f1e6" : "#e5483c";
    poly([[x, kerbY], [x + 34, kerbY], [x + 28, kerbY + 16], [x - 6, kerbY + 16]], ctx.fillStyle);
  }
  return { wallY, apronY, apronH, box: { x: bx, y: by, w: bw, h: bh } };
}

function drawWallRun(x0, x1, y) {
  if (x1 - x0 < 24) return;
  // Shadow, front face, top face (extrusion).
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(x0 + 5, y + 12, x1 - x0, 10);
  ctx.fillStyle = "#d8d2c0";
  ctx.fillRect(x0, y, x1 - x0, 14);
  ctx.fillStyle = "#f2ecdc";
  poly([[x0, y], [x0 + 7, y - 8], [x1 + 7, y - 8], [x1, y]], "#f2ecdc");
  ctx.fillStyle = "#12b5a5";
  ctx.fillRect(x0, y + 9, x1 - x0, 5);
  ctx.strokeStyle = "rgba(30,36,44,0.35)"; ctx.lineWidth = 2;
  for (let x = x0 + 54; x < x1; x += 54) {
    ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x, y + 13); ctx.stroke();
  }
}

function drawGarage(L, G, now) {
  const r = G.rect, gh = G.garageH;
  // Building body + roof slab (overscanned for the road rotation).
  const pad = Math.ceil(Math.abs(Math.sin(ROAD_ANGLE)) * Math.max(W, r.h)) + 28;
  ctx.fillStyle = "#17333d";
  ctx.fillRect(-pad, r.y - pad, W + pad * 2, gh + pad);
  const roofGrad = ctx.createLinearGradient(0, r.y, 0, r.y + gh * 0.34);
  roofGrad.addColorStop(0, "#1f4653");
  roofGrad.addColorStop(1, "#17333d");
  ctx.fillStyle = roofGrad;
  ctx.fillRect(-pad, r.y - pad, W + pad * 2, gh * 0.34 + pad);
  ctx.fillStyle = "#0fb5a3";
  ctx.fillRect(-pad, r.y + gh * 0.34, W + pad * 2, 4);
  // Sign band.
  const sign = "PIT LANE";
  ctx.font = `900 ${Math.max(13, gh * 0.2)}px system-ui, sans-serif`;
  const signW = ctx.measureText(sign).width + 34;
  ctx.fillStyle = "#0a2129";
  rr(L.cx - signW / 2, r.y + gh * 0.05, signW, gh * 0.26, 8); ctx.fill();
  text(sign, L.cx, r.y + gh * 0.185, Math.max(13, gh * 0.2), "#ffd23f", "center", 900);
  // Roller doors.
  const doorY = r.y + gh * 0.44, doorH = gh * 0.56;
  const doorW = Math.min(150, W / 4.4);
  const gap = (W - doorW * 4) / 5;
  for (let i = 0; i < 4; i++) {
    const dx = gap + i * (doorW + gap);
    const open = i === 1 || i === 2;
    ctx.fillStyle = open ? "#0b1a20" : "#274b57";
    ctx.fillRect(dx, doorY, doorW, doorH);
    if (open) {
      // Dim interior: stacked tires silhouette + glow strip.
      ctx.fillStyle = "rgba(255,210,63,0.16)";
      ctx.fillRect(dx, doorY, doorW, 5);
      circle(dx + doorW * 0.24, doorY + doorH * 0.72, doorH * 0.2, "#10161c");
      circle(dx + doorW * 0.24, doorY + doorH * 0.72, doorH * 0.1, "#1d2630");
      circle(dx + doorW * 0.76, doorY + doorH * 0.72, doorH * 0.2, "#10161c");
      circle(dx + doorW * 0.76, doorY + doorH * 0.72, doorH * 0.1, "#1d2630");
    } else {
      ctx.strokeStyle = "rgba(10,24,30,0.55)"; ctx.lineWidth = 2;
      for (let s = 1; s < 5; s++) {
        ctx.beginPath();
        ctx.moveTo(dx + 3, doorY + doorH * s / 5);
        ctx.lineTo(dx + doorW - 3, doorY + doorH * s / 5);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = "rgba(126,224,210,0.35)"; ctx.lineWidth = 2;
    ctx.strokeRect(dx, doorY, doorW, doorH);
    text(String(i + 1), dx + doorW / 2, doorY + doorH * 0.3,
      Math.max(11, gh * 0.17), open ? "#7ee0d2" : "rgba(207,232,226,0.7)", "center", 900);
  }
  const _ = now;
}

function drawArrow(x, y, s, color) {
  poly([[x - s, y - s * 0.32], [x + s * 0.3, y - s * 0.32], [x + s * 0.3, y - s * 0.62],
    [x + s, y], [x + s * 0.3, y + s * 0.62], [x + s * 0.3, y + s * 0.32],
    [x - s, y + s * 0.32]], color);
}

// --- Props ---------------------------------------------------------------
function drawCone(x, y, s) {
  ellipse(x + 3 * s, y + 4 * s, 13 * s, 6 * s, "rgba(0,0,0,0.35)");
  ctx.save();
  ctx.translate(x, y); ctx.rotate(0.6);
  ctx.fillStyle = "#c74e1d";
  rr(-11 * s, -11 * s, 22 * s, 22 * s, 4 * s); ctx.fill();
  ctx.restore();
  circle(x, y, 10 * s, "#ff7a3c");
  circle(x, y, 6.4 * s, "#fff3d6");
  circle(x - 1.5 * s, y - 1.5 * s, 3.6 * s, "#ff8c52");
}
function drawTireStack(x, y, s) {
  ellipse(x + 5 * s, y + 7 * s, 24 * s, 11 * s, "rgba(0,0,0,0.4)");
  for (let i = 2; i >= 0; i--) {
    const oy = -i * 5.5 * s;
    circle(x, y + oy, 21 * s, i === 0 ? "#1d232c" : "#161b22");
    circle(x, y + oy, 12.5 * s, "#2c343f");
    circle(x, y + oy, 6 * s, "#39424f");
    ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.arc(x, y + oy, 17 * s, Math.PI * 1.05, Math.PI * 1.55); ctx.stroke();
  }
  // Colored compound stripe on top tire.
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(x, y - 11 * s, 19 * s, -0.5, 0.7); ctx.stroke();
}
function drawToolbox(x, y, s, color) {
  ellipse(x + 4 * s, y + 10 * s, 26 * s, 8 * s, "rgba(0,0,0,0.35)");
  ctx.fillStyle = shade(color, -46);
  rr(x - 24 * s, y - 4 * s, 48 * s, 18 * s, 5 * s); ctx.fill();
  ctx.fillStyle = color;
  rr(x - 24 * s, y - 13 * s, 48 * s, 16 * s, 5 * s); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  rr(x - 24 * s, y - 13 * s, 48 * s, 5 * s, 3 * s); ctx.fill();
  ctx.strokeStyle = "#23303a"; ctx.lineWidth = 3.4 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(x, y - 13 * s, 9 * s, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = "#ffd23f";
  rr(x - 4 * s, y - 6 * s, 8 * s, 7 * s, 2 * s); ctx.fill();
}
function drawFuelRig(x, y, s, now) {
  ellipse(x + 6 * s, y + 20 * s, 34 * s, 12 * s, "rgba(0,0,0,0.4)");
  // Tank body with extrusion.
  ctx.fillStyle = "#8a6d10";
  rr(x - 26 * s, y - 8 * s, 52 * s, 34 * s, 9 * s); ctx.fill();
  const grad = ctx.createLinearGradient(x - 26 * s, y, x + 26 * s, y);
  grad.addColorStop(0, "#e8b81e"); grad.addColorStop(0.5, "#ffd23f"); grad.addColorStop(1, "#d9a80f");
  ctx.fillStyle = grad;
  rr(x - 26 * s, y - 20 * s, 52 * s, 34 * s, 9 * s); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  rr(x - 20 * s, y - 17 * s, 10 * s, 26 * s, 5 * s); ctx.fill();
  // Cap + gauge.
  circle(x - 13 * s, y - 22 * s, 7 * s, "#23303a");
  circle(x + 12 * s, y - 6 * s, 9 * s, "#fff8ea");
  ctx.strokeStyle = "#e5483c"; ctx.lineWidth = 2.4 * s; ctx.lineCap = "round";
  const a = -2.2 + (0.5 + 0.5 * Math.sin(now / 700)) * 1.4;
  ctx.beginPath(); ctx.moveTo(x + 12 * s, y - 6 * s);
  ctx.lineTo(x + 12 * s + Math.cos(a) * 7 * s, y - 6 * s + Math.sin(a) * 7 * s); ctx.stroke();
  text("FUEL", x, y + 8 * s, 10 * s, "#5c4a08", "center", 900);
}

// --- Crew (top-down) -----------------------------------------------------
function drawCrew(x, y, s, color, hop, angle) {
  const lift = hop;
  ellipse(x + 4 * s, y + 9 * s, 17 * s, 8 * s, `rgba(0,0,0,${0.38 - lift * 0.012})`);
  const cy = y - lift;
  const scale = 1 + lift * 0.008;
  ctx.save();
  ctx.translate(x, cy); ctx.rotate(angle); ctx.scale(scale, scale);
  // Arms reaching toward the car (local +x is toward car).
  ctx.strokeStyle = shade(color, -30); ctx.lineWidth = 8 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(6 * s, -11 * s); ctx.lineTo(21 * s, -15 * s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6 * s, 11 * s); ctx.lineTo(21 * s, 15 * s); ctx.stroke();
  circle(22 * s, -15 * s, 4.6 * s, "#f2c49b");
  circle(22 * s, 15 * s, 4.6 * s, "#f2c49b");
  // Shoulders / torso (extruded: dark base offset, then top).
  ellipse(1.5 * s, 3 * s, 17 * s, 15 * s, shade(color, -52));
  ellipse(0, 0, 17 * s, 15 * s, color);
  ellipse(-4 * s, -4 * s, 9 * s, 6 * s, "rgba(255,255,255,0.20)");
  // Team stripe across back.
  ctx.strokeStyle = "rgba(255,248,234,0.75)"; ctx.lineWidth = 3.4 * s;
  ctx.beginPath(); ctx.arc(0, 0, 12.5 * s, Math.PI * 0.62, Math.PI * 1.38); ctx.stroke();
  // Head with cap + headset.
  circle(3 * s, 0, 10 * s, "#f2c49b");
  ctx.fillStyle = shade(color, -18);
  ctx.beginPath(); ctx.arc(3 * s, 0, 10 * s, Math.PI * 0.55, Math.PI * 1.5); ctx.closePath(); ctx.fill();
  ellipse(11 * s, 0, 5.4 * s, 7.6 * s, shade(color, -34));
  circle(6.5 * s, -3.4 * s, 1.5 * s, "#23303a");
  circle(6.5 * s, 3.4 * s, 1.5 * s, "#23303a");
  ctx.strokeStyle = "#23303a"; ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(3 * s, 0, 11.5 * s, Math.PI * 0.7, Math.PI * 1.75); ctx.stroke();
  circle(0, -11.5 * s, 4 * s, "#23303a");
  circle(0, 11.5 * s, 4 * s, "#23303a");
  ctx.restore();
}

// --- Car (top-down 2.5D) -------------------------------------------------
// Local coords: x -50 (rear) .. +50 (nose), y -22 .. +22, u = len/100.
function drawTire(x, y, u, spin, detached) {
  const w = 15 * u, h = 8.6 * u;
  ellipse(x + 2 * u, y + 2.6 * u, w * 0.52, h * 0.55, "rgba(0,0,0,0.4)");
  ctx.fillStyle = "#14181f";
  rr(x - w / 2, y - h / 2 + 1.6 * u, w, h, 3.4 * u); ctx.fill();
  ctx.fillStyle = "#1e242e";
  rr(x - w / 2, y - h / 2, w, h, 3.4 * u); ctx.fill();
  // Tread lines scrolling with spin.
  ctx.strokeStyle = "rgba(255,255,255,0.13)"; ctx.lineWidth = 1.1 * u;
  const off = ((spin * 4) % 3 + 3) % 3;
  for (let i = -2; i < 3; i++) {
    const tx = x + (i + off - 1) * 2.6 * u;
    if (tx < x - w / 2 + 1.5 * u || tx > x + w / 2 - 1.5 * u) continue;
    ctx.beginPath(); ctx.moveTo(tx, y - h / 2 + 1 * u); ctx.lineTo(tx, y + h / 2 - 1 * u); ctx.stroke();
  }
  // Rim.
  ellipse(x, y, 4.6 * u, 3.1 * u, "#39424f");
  ellipse(x, y, 2.7 * u, 1.8 * u, "#aeb9c4");
  circle(x, y, 1.25 * u, detached ? "#ffd23f" : "#e5483c");
  // Compound stripe.
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 1.5 * u;
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.44, h * 0.42, 0, -0.7, 0.5);
  ctx.stroke();
}

function carBodyPath(u, dy) {
  // Floor + sidepods silhouette.
  ctx.beginPath();
  ctx.moveTo(49 * u, dy);
  ctx.quadraticCurveTo(40 * u, -4.5 * u + dy, 30 * u, -6 * u + dy);
  ctx.quadraticCurveTo(18 * u, -7 * u + dy, 12 * u, -13 * u + dy);
  ctx.quadraticCurveTo(4 * u, -15.5 * u + dy, -10 * u, -15 * u + dy);
  ctx.quadraticCurveTo(-26 * u, -16 * u + dy, -34 * u, -12 * u + dy);
  ctx.lineTo(-40 * u, -8 * u + dy);
  ctx.lineTo(-40 * u, 8 * u + dy);
  ctx.lineTo(-34 * u, 12 * u + dy);
  ctx.quadraticCurveTo(-26 * u, 16 * u + dy, -10 * u, 17 * u + dy);
  ctx.quadraticCurveTo(4 * u, 15.5 * u + dy, 12 * u, 13 * u + dy);
  ctx.quadraticCurveTo(18 * u, 7 * u + dy, 30 * u, 6 * u + dy);
  ctx.quadraticCurveTo(40 * u, 4.5 * u + dy, 49 * u, dy);
  ctx.closePath();
}

function drawCar(cx, cy, G, colorIdx, number, opts) {
  const { jack = 0, wheelsOff = false, spin = 0, wobble = 0, now = 0 } = opts;
  const u = G.u;
  const body = CAR_COLORS[colorIdx % CAR_COLORS.length];
  const dark = CAR_DARK[colorIdx % CAR_DARK.length];
  const lift = jack; // 0..1
  const scale = 1 + lift * 0.045;
  const shadowSpread = 1 + lift * 0.16;

  ctx.save();
  ctx.translate(cx, cy + wobble);
  // No local tilt: the caller draws the world rotated by ROAD_ANGLE, so the
  // car body, wings, tires and jacks all share the road axis.
  // Soft shadow, grows and softens as the jack lifts the car.
  ctx.save();
  ctx.globalAlpha = 0.42 - lift * 0.1;
  ellipse(6 * u, 10 * u, 52 * u * shadowSpread, 21 * u * shadowSpread, "#05080b");
  ellipse(6 * u, 10 * u, 44 * u * shadowSpread, 16 * u * shadowSpread, "#05080b");
  ctx.restore();
  ctx.scale(scale, scale);
  ctx.translate(0, -lift * 4.5 * u);

  const tirePos = [
    [33, -17.5], [33, 17.5], [-33, -17.5], [-33, 17.5],
  ];
  // Detached wheels sit outboard by the crew, animated on change.
  const animT = Math.min(1, (now / 1000 - wheelAnimStart) / 0.45);
  const ease = 1 - Math.pow(1 - animT, 3);
  const out = wheelsOff ? ease : 1 - ease;
  // Suspension arms + hubs first (under body edges).
  ctx.strokeStyle = "#232a34"; ctx.lineWidth = 2.2 * u; ctx.lineCap = "round";
  for (const [tx, ty] of tirePos) {
    ctx.beginPath();
    ctx.moveTo(tx * u - 4 * u, ty * 0.45 * u);
    ctx.lineTo(tx * u, ty * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx * u + 5 * u, ty * 0.45 * u);
    ctx.lineTo(tx * u, ty * u);
    ctx.stroke();
  }
  // Tires (behind body so inner edge tucks under).
  for (const [tx, ty] of tirePos) {
    const oy = ty + Math.sign(ty) * out * 9;
    drawTire(tx * u, oy * u, u, spin, wheelsOff);
    if (out > 0.15) circle(tx * u, ty * u, 2.6 * u, "#39424f");
  }

  // Extruded underbody (dark base offset down), then floor.
  carBodyPath(u, 3.2 * u);
  ctx.fillStyle = "#14181f"; ctx.fill();
  carBodyPath(u, 0);
  ctx.fillStyle = shade(body, -38); ctx.fill();
  // Floor edge highlight.
  carBodyPath(u, -0.8 * u);
  ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 1.2 * u; ctx.stroke();

  // Sidepods.
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(14 * u, s * 8 * u);
    ctx.quadraticCurveTo(2 * u, s * 14.8 * u, -16 * u, s * 14 * u);
    ctx.quadraticCurveTo(-26 * u, s * 14 * u, -28 * u, s * 9 * u);
    ctx.quadraticCurveTo(-12 * u, s * 6.5 * u, 14 * u, s * 8 * u);
    ctx.closePath();
    ctx.fillStyle = body; ctx.fill();
    // Radiator inlet.
    ctx.beginPath();
    ctx.ellipse(9 * u, s * 11.5 * u, 6.5 * u, 3.4 * u, s * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = "#14181f"; ctx.fill();
    // Livery sweep.
    ctx.strokeStyle = "#fff8ea"; ctx.lineWidth = 2.6 * u; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(12 * u, s * 12.2 * u);
    ctx.quadraticCurveTo(-6 * u, s * 14.4 * u, -24 * u, s * 11.4 * u);
    ctx.stroke();
  }

  // Engine cover + spine.
  ctx.beginPath();
  ctx.moveTo(-38 * u, 0);
  ctx.quadraticCurveTo(-24 * u, -6 * u, -8 * u, -5.6 * u);
  ctx.lineTo(6 * u, -5 * u);
  ctx.lineTo(6 * u, 5 * u);
  ctx.lineTo(-8 * u, 5.6 * u);
  ctx.quadraticCurveTo(-24 * u, 6 * u, -38 * u, 0);
  ctx.closePath();
  ctx.fillStyle = body; ctx.fill();
  // Shark fin.
  poly([[-36 * u, -1.1 * u], [-14 * u, -1.1 * u], [-20 * u, 1.1 * u], [-36 * u, 1.1 * u]], dark);
  // Cooling louvers on the engine cover.
  ctx.strokeStyle = "rgba(20,24,31,0.45)"; ctx.lineWidth = 1.3 * u; ctx.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    const lx = (-26 + i * 5) * u;
    ctx.beginPath(); ctx.moveTo(lx, -4.4 * u); ctx.lineTo(lx + 2.4 * u, -1.8 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lx, 4.4 * u); ctx.lineTo(lx + 2.4 * u, 1.8 * u); ctx.stroke();
  }
  // Airbox.
  ellipse(-6 * u, 0, 7 * u, 4.6 * u, dark);
  ellipse(-4.5 * u, 0, 4.6 * u, 3 * u, "#14181f");
  // Exhaust.
  circle(-39 * u, 0, 2 * u, "#39424f");
  circle(-39 * u, 0, 1.1 * u, "#0c0f14");

  // Cockpit opening + driver.
  ellipse(10 * u, 0, 11 * u, 6.8 * u, "#14181f");
  ellipse(10 * u, 0, 9 * u, 5.4 * u, "#1f2731");
  circle(7 * u, 0, 4.6 * u, "#ffd23f"); // helmet
  ctx.beginPath();
  ctx.ellipse(9.4 * u, 0, 2.6 * u, 3.4 * u, 0, -Math.PI / 2, Math.PI / 2);
  ctx.fillStyle = "#23303a"; ctx.fill(); // visor
  ctx.strokeStyle = "#e5483c"; ctx.lineWidth = 1.6 * u;
  ctx.beginPath(); ctx.arc(7 * u, 0, 4.6 * u, Math.PI * 0.75, Math.PI * 1.25); ctx.stroke();
  // Halo.
  ctx.strokeStyle = dark; ctx.lineWidth = 3 * u; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.ellipse(11 * u, 0, 12.5 * u, 7.6 * u, 0, Math.PI * 0.32, Math.PI * 1.68);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(21 * u, 0); ctx.lineTo(16 * u, 0); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1.1 * u;
  ctx.beginPath();
  ctx.ellipse(11 * u, -0.8 * u, 12.5 * u, 7.6 * u, 0, Math.PI * 1.05, Math.PI * 1.6);
  ctx.stroke();

  // Nose cone.
  ctx.beginPath();
  ctx.moveTo(48 * u, 0);
  ctx.quadraticCurveTo(36 * u, -4.6 * u, 22 * u, -5.4 * u);
  ctx.lineTo(20 * u, 5.4 * u);
  ctx.quadraticCurveTo(36 * u, 4.6 * u, 48 * u, 0);
  ctx.closePath();
  ctx.fillStyle = body; ctx.fill();
  // Nose stripe + number.
  poly([[47 * u, -1.5 * u], [26 * u, -2.2 * u], [26 * u, 2.2 * u], [47 * u, 1.5 * u]], "#fff8ea");
  circle(31 * u, 0, 4.4 * u, "#fff8ea");
  text(String(number), 31 * u, 0.3 * u, 6.4 * u, "#23303a", "center", 900);
  // Camera pods.
  ellipse(24 * u, -6.4 * u, 3 * u, 1.7 * u, dark);
  ellipse(24 * u, 6.4 * u, 3 * u, 1.7 * u, dark);

  // Front wing (wide, extruded).
  for (const dy of [2.6 * u, 0]) {
    ctx.fillStyle = dy ? "#14181f" : dark;
    rr(44 * u, -19 * u + dy, 6.5 * u, 38 * u, 2.6 * u); ctx.fill();
  }
  ctx.fillStyle = body;
  rr(46 * u, -17.2 * u, 3.6 * u, 34.4 * u, 1.8 * u); ctx.fill();
  ctx.fillStyle = "#fff8ea";
  rr(49.4 * u, -17.2 * u, 1.4 * u, 34.4 * u, 0.7 * u); ctx.fill();
  ctx.strokeStyle = "rgba(20,24,31,0.5)"; ctx.lineWidth = 1.2 * u;
  for (const fy of [-11, -4, 4, 11]) {
    ctx.beginPath(); ctx.moveTo(44.4 * u, fy * u); ctx.lineTo(50.2 * u, fy * u); ctx.stroke();
  }
  for (const s of [-1, 1]) {
    ctx.fillStyle = dark;
    rr(42.5 * u, s * 18.6 * u - 1.4 * u, 9 * u, 2.8 * u, 1.2 * u); ctx.fill();
  }
  // Rear wing.
  for (const dy of [3 * u, 0]) {
    ctx.fillStyle = dy ? "#14181f" : dark;
    rr(-50 * u, -14.5 * u + dy, 6 * u, 29 * u, 2.2 * u); ctx.fill();
  }
  ctx.fillStyle = body;
  rr(-49.2 * u, -13.2 * u, 3.4 * u, 26.4 * u, 1.6 * u); ctx.fill();
  ctx.fillStyle = "#fff8ea";
  rr(-45.9 * u, -13.2 * u, 1.4 * u, 26.4 * u, 0.7 * u); ctx.fill();
  for (const s of [-1, 1]) {
    ctx.fillStyle = dark;
    rr(-51 * u, s * 14.2 * u - 1.5 * u, 9 * u, 3 * u, 1.2 * u); ctx.fill();
  }
  text(String(number), -46.8 * u, 0, 6 * u, "#fff8ea", "center", 900);
  // Rain light.
  circle(-42.5 * u, 0, 1.7 * u, (now / 450) % 2 < 1 ? "#ff3b30" : "#7a1712");

  // Jacks front + rear when lifted.
  if (lift > 0.05) {
    for (const jx of [44, -44]) {
      ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 3 * u; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(jx * u, 9 * u); ctx.lineTo(jx * u, -9 * u); ctx.stroke();
      circle(jx * u, 10.5 * u, 2.6 * u, "#23303a");
      circle(jx * u, -10.5 * u, 2.6 * u, "#23303a");
    }
  }
  ctx.restore();
  return { x: cx - G.carLen / 2, y: cy - G.carW / 2, w: G.carLen, h: G.carW };
}

// --- Particles -----------------------------------------------------------
function spawnParticles(kind, G) {
  const cx = G.cx, cy = G.cy;
  if (kind === "perfect") {
    const colors = ["#ffd23f", "#12b5a5", "#ff8fb2", "#fff3d6", "#7ee0d2"];
    for (let i = 0; i < 46; i++) {
      particles.push({
        x: cx + (Math.random() - 0.5) * G.carLen * 0.9, y: cy - G.carW * 0.4,
        vx: (Math.random() - 0.5) * 300, vy: -160 - Math.random() * 260,
        life: 0.9 + Math.random() * 0.5, t: 0, size: 4 + Math.random() * 6,
        color: colors[i % colors.length], shape: "rect", rot: Math.random() * 6,
      });
    }
  } else if (kind === "launch" || kind === "arrive") {
    for (let i = 0; i < 30; i++) {
      particles.push({
        x: cx - G.carLen * 0.42 + Math.random() * 40,
        y: cy + (Math.random() - 0.5) * G.carW * 0.8,
        vx: -180 - Math.random() * 280, vy: (Math.random() - 0.5) * 50,
        life: 0.7 + Math.random() * 0.5, t: 0, size: (5 + Math.random() * 10) * (G.u / 3.2),
        color: "rgba(220,228,232,0.32)", shape: "smoke", rot: 0,
      });
    }
  } else if (kind === "miss") {
    for (let i = 0; i < 16; i++) {
      particles.push({
        x: cx + (Math.random() - 0.5) * G.carLen * 0.7, y: cy - G.carW * 0.3,
        vx: (Math.random() - 0.5) * 180, vy: -80 - Math.random() * 90,
        life: 0.5, t: 0, size: 5, color: "#ff5d47", shape: "rect", rot: Math.random() * 6,
      });
    }
  }
}
function drawParticles(dt) {
  particles = particles.filter(p => (p.t += dt) < p.life);
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.shape === "rect") p.vy += 560 * dt; else { p.vy -= 26 * dt; p.size += 30 * dt; }
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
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

function drawVignette() {
  const grad = ctx.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.42,
    W / 2, H * 0.52, Math.max(W, H) * 0.78);
  grad.addColorStop(0, "rgba(4,12,16,0)");
  grad.addColorStop(1, "rgba(4,12,16,0.42)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Floodlight pools.
  for (const fx of [0.16, 0.84]) {
    const g2 = ctx.createRadialGradient(W * fx, H * 0.3, 10, W * fx, H * 0.3, W * 0.42);
    g2.addColorStop(0, "rgba(255,243,214,0.07)");
    g2.addColorStop(1, "rgba(255,243,214,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
  }
}

// --- HUD / timing / panels ----------------------------------------------
function drawHUD(L) {
  const hud = L.hud;
  ctx.fillStyle = "rgba(10,26,33,0.88)";
  rr(hud.x, hud.y + 3, hud.w, hud.h, 18); ctx.fill();
  ctx.fillStyle = "rgba(13,36,45,0.92)";
  rr(hud.x, hud.y, hud.w, hud.h, 18); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.4)"; ctx.lineWidth = 2;
  rr(hud.x, hud.y, hud.w, hud.h, 18); ctx.stroke();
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

function drawTimingBar(L) {
  const bar = L.bar;
  const working = view.screen === "playing" && view.phase === "working";
  ctx.fillStyle = "rgba(6,18,24,0.55)";
  rr(bar.x - 10, bar.y - 3, bar.w + 20, bar.h + 12, 20); ctx.fill();
  ctx.fillStyle = "rgba(13,36,45,0.94)";
  rr(bar.x - 10, bar.y - 6, bar.w + 20, bar.h + 12, 20); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.4)"; ctx.lineWidth = 2;
  rr(bar.x - 10, bar.y - 6, bar.w + 20, bar.h + 12, 20); ctx.stroke();
  const label = view.phase === "arriving" ? "CAR INCOMING…"
    : view.phase === "launching" ? "GO GO GO!" : view.task;
  const labelSize = view.phase === "arriving" && L.portrait ? 25
    : L.portrait ? 34 : 30;
  shadowText(label, L.cx, bar.y + 24, labelSize, "#fff8ea");
  const pipY = bar.y + 50;
  for (let i = 0; i < view.taskCount; i++) {
    const px = L.cx + (i - (view.taskCount - 1) / 2) * 30;
    circle(px, pipY, 8, i < view.taskIdx ? "#12b5a5" : i === view.taskIdx ? "#ffd23f" : "rgba(255,248,234,0.25)");
  }
  const trackY = bar.y + bar.h - 34;
  const trackH = 30;
  ctx.fillStyle = "#141c24";
  rr(bar.x, trackY, bar.w, trackH, 15); ctx.fill();
  ctx.strokeStyle = "rgba(255,248,234,0.14)"; ctx.lineWidth = 1.5;
  rr(bar.x, trackY, bar.w, trackH, 15); ctx.stroke();
  const zx = c => bar.x + c * bar.w;
  ctx.fillStyle = "#ffd23f";
  rr(zx(view.zoneCenter - view.goodHalf), trackY + 3, view.goodHalf * 2 * bar.w, trackH - 6, 11); ctx.fill();
  ctx.fillStyle = "#2ee66b";
  rr(zx(view.zoneCenter - view.perfectHalf), trackY + 3, view.perfectHalf * 2 * bar.w, trackH - 6, 11); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  rr(zx(view.zoneCenter - view.perfectHalf), trackY + 3, view.perfectHalf * 2 * bar.w, 7, 4); ctx.fill();
  if (working) {
    const mx = zx(view.marker);
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(mx, trackY - 8); ctx.lineTo(mx, trackY + trackH + 8); ctx.stroke();
    circle(mx, trackY - 14, 10, "#ffffff");
    circle(mx, trackY - 14, 5, "#ff5d47");
  }
  text("CARS " + view.carsDone, bar.x + 4, bar.y + 24, 16, "#7ee0d2", "left");
  if (view.phase === "working") {
    text(view.stopTime.toFixed(1) + "s", bar.x + bar.w - 4, bar.y + 24, 18, "#7ee0d2", "right");
  }
}

function drawJudge(L, G) {
  if (!view.judge || view.judgeT <= 0) return;
  const t = 1 - view.judgeT / 0.85;
  const scale = 1 + Math.max(0, 0.35 - t) * 1.4;
  const colors = { PERFECT: "#2ee66b", GOOD: "#ffd23f", MISS: "#ff5d47" };
  ctx.save();
  ctx.globalAlpha = Math.min(1, view.judgeT / 0.3);
  shadowText(view.judge, G.cx, G.cy - G.carW * 0.94 - t * 26,
    (L.portrait ? 46 : 44) * scale, colors[view.judge] || "#fff");
  ctx.restore();
}

function drawButton(x, y, w, h, label, selected, primary, action) {
  ctx.fillStyle = "rgba(6,18,24,0.5)";
  rr(x, y + 4, w, h, h / 2); ctx.fill();
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  if (primary) { grad.addColorStop(0, "#ff7a5c"); grad.addColorStop(1, "#f04a34"); }
  else { grad.addColorStop(0, "#1d4a57"); grad.addColorStop(1, "#14333e"); }
  ctx.fillStyle = grad;
  rr(x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  rr(x + 8, y + 5, w - 16, h * 0.36, h * 0.2); ctx.fill();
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
  ctx.fillStyle = "rgba(6,18,24,0.6)";
  rr(x, y + 6, w, h, 28); ctx.fill();
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, "#143845"); grad.addColorStop(1, "#0e2a34");
  ctx.fillStyle = grad;
  rr(x, y, w, h, 28); ctx.fill();
  ctx.strokeStyle = "rgba(126,224,210,0.45)"; ctx.lineWidth = 2.5;
  rr(x, y, w, h, 28); ctx.stroke();
  return { x, y, w, h };
}

function drawTitle(L, G, now) {
  const bw = Math.min(300, L.w - 80), bh = 64;
  const buttonY = L.y0 + L.h - bh - 92;
  // Title block with soft dark backing so it reads over the garage.
  const titleSize = Math.min(62, L.w * 0.135);
  const titleY = L.y0 + (L.portrait ? 66 : 52);
  const backH = titleSize * 2.35;
  const grad = ctx.createLinearGradient(0, L.y0, 0, L.y0 + backH + 60);
  grad.addColorStop(0, "rgba(8,28,36,0.92)");
  grad.addColorStop(0.75, "rgba(8,28,36,0.82)");
  grad.addColorStop(1, "rgba(8,28,36,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, L.y0, W, backH + 60);
  shadowText("PIT STOP", L.cx, titleY, titleSize, "#fff8ea");
  shadowText("PANIC", L.cx, titleY + titleSize * 0.95, titleSize, "#ffd23f");
  text("One button. Ninety seconds. Every car counts.",
    L.cx, titleY + titleSize * 1.62, 16, "#cfe8e2", "center", 600);
  // How-to legend.
  const legendW = Math.min(420, L.w - 32);
  const legendY = titleY + titleSize * 1.62 + 30;
  const legendH = 112;
  if (buttonY - legendY > legendH + 170) {
    ctx.fillStyle = "rgba(10,26,33,0.85)";
    rr(L.cx - legendW / 2, legendY + 3, legendW, legendH, 20); ctx.fill();
    ctx.fillStyle = "rgba(13,36,45,0.88)";
    rr(L.cx - legendW / 2, legendY, legendW, legendH, 20); ctx.fill();
    ctx.strokeStyle = "rgba(126,224,210,0.35)"; ctx.lineWidth = 2;
    rr(L.cx - legendW / 2, legendY, legendW, legendH, 20); ctx.stroke();
    const rows = [
      ["#2ee66b", "PERFECT", "combo grows"],
      ["#ffd23f", "GOOD", "safe points"],
      ["#ff5d47", "MISS", "2s off the clock"],
    ];
    rows.forEach(([color, label, desc], i) => {
      const ry = legendY + 27 + i * 33;
      const left = L.cx - legendW / 2;
      circle(left + 26, ry, 9, color);
      text(label, left + 46, ry, 16, "#fff8ea", "left", 900);
      const descX = left + 134;
      const descMax = legendW - 134 - 18;
      ctx.font = `600 15px system-ui, "Segoe UI", Roboto, sans-serif`;
      const descSize = Math.min(15, 15 * descMax / ctx.measureText(desc).width);
      text(desc, descX, ry, descSize, "#cfe8e2", "left", 600);
    });
  }
  if (view.bestScore > 0) {
    const label = `BEST ${view.bestScore.toLocaleString("en-US")}` +
      (view.bestFastest > 0 ? `   ·   FASTEST STOP ${view.bestFastest.toFixed(1)}s` : "");
    ctx.fillStyle = "rgba(10,26,33,0.88)";
    const tw = Math.min(L.w - 60, 430);
    const pillY = L.portrait ? buttonY - 56 : legendY + legendH + 14;
    rr(L.cx - tw / 2, pillY, tw, 40, 20); ctx.fill();
    ctx.strokeStyle = "rgba(255,210,63,0.4)"; ctx.lineWidth = 2;
    rr(L.cx - tw / 2, pillY, tw, 40, 20); ctx.stroke();
    text(label, L.cx, pillY + 21, 16, "#ffd23f");
  }
  drawButton(L.cx - bw / 2, buttonY, bw, bh, "START SHIFT", true, true, "choose0");
  text("Tap or press Space when the marker hits the zone",
    L.cx, L.y0 + L.h - 44, 15, "#e6f4f0", "center", 700);
  const _ = now;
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

// Crew in the pit box, anchored to the box centre (G.cx), never to the
// car. They wait back from the car path during roll-in, move in to the
// corners once it stops, and step back again as it launches, repeating
// for every car. crewIn (0 waiting, 1 in) eases between the two so
// nobody teleports. behind=true draws the far side first.
function drawSceneActors(L, G, now, behind) {
  const u = G.u;
  const working = view.phase === "working" || view.screen === "title";
  const hopBase = view.judge === "PERFECT" && view.judgeT > 0 ? 14 : 5;
  const back = 1 - crewIn * crewIn * (3 - 2 * crewIn); // smoothstep
  const crew = [
    // x offset (car units), y offset, color, angle toward car, phase
    [38, -G.crewY, 0, Math.PI / 2, 0],      // front far
    [-38, -G.crewY, 1, Math.PI / 2, 1.4],   // rear far
    [38, G.crewY, 2, -Math.PI / 2, 2.6],    // front near
    [-38, G.crewY, 3, -Math.PI / 2, 4.0],   // rear near
    [8, -G.crewY - 3, 4, Math.PI / 2, 5.1],     // fuel crew far side
    [-52, 0, 5, 0, 3.3],               // rear jack crew
  ];
  for (const [ox, oy, ci, ang, ph] of crew) {
    const isBehind = oy < 0;
    if (isBehind !== behind) continue;
    // Waiting positions: back toward the wall / lane edge and spread
    // along the box; the rear jack crew steps back along the lane.
    const extraY = Math.sign(oy) * 10 * back;
    const extraX = (oy === 0 ? -10 : Math.sign(ox) * 4) * back;
    // Small anticipation hop while waiting, full hop while working.
    const hop = Math.abs(Math.sin(now / 230 + ph)) *
      (2.5 + (hopBase - 2.5) * crewIn) * (u / 3.4);
    drawCrew(G.cx + (ox + extraX) * u, G.cy + (oy + extraY) * u, u * 0.44,
      CREW_COLORS[ci % CREW_COLORS.length], hop, ang);
  }
}

function drawProps(L, G, now, ground) {
  const u = G.u, r = G.rect;
  const apronMidY = ground.apronY + ground.apronH * 0.52;
  // Tire stacks + toolboxes on the apron.
  const stackY = ground.apronY + Math.min(30, ground.apronH * 0.4);
  drawTireStack(Math.max(36, G.cx - G.carLen * 0.66), stackY, Math.min(1.05, u / 3.2));
  drawTireStack(Math.min(W - 36, G.cx + G.carLen * 0.66), stackY, Math.min(1.05, u / 3.2));
  drawToolbox(Math.max(48, G.cx - G.carLen * 0.42), apronMidY + 10, Math.min(1.0, u / 3.3), "#e5483c");
  drawToolbox(Math.min(W - 48, G.cx + G.carLen * 0.33), apronMidY + 10, Math.min(1.0, u / 3.3), "#12b5a5");
  // Cones at box corners.
  const b = ground.box;
  drawCone(b.x - 8, b.y + 6, Math.min(1.1, u / 3.2));
  drawCone(b.x + b.w + 16, b.y + 6, Math.min(1.1, u / 3.2));
  drawCone(b.x - 8, b.y + b.h - 4, Math.min(1.1, u / 3.2));
  drawCone(b.x + b.w + 16, b.y + b.h - 4, Math.min(1.1, u / 3.2));
  // Fuel rig on the apron, right of the box.
  const rigX = Math.min(W - 54, G.cx + G.carLen * 0.56);
  const rigY = apronMidY - 4;
  drawFuelRig(rigX, rigY, Math.min(1.2, u / 2.9), now);
  return { rigX, rigY };
}

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;
  const now = ts - startTime;
  state = game.tick(state, dt);
  view = JSON.parse(game.view_json(state));

  // Crew converge after the car stops, step back for launch.
  if (!view.paused) {
    const crewTarget = view.phase === "working" || view.screen === "title" ? 1 : 0;
    const step = dt / 0.38;
    crewIn += Math.max(-step, Math.min(step, crewTarget - crewIn));
  }

  // Visual animation triggers from view changes.
  if ((view.wheelsOff === 1) !== prevWheelsOff) {
    prevWheelsOff = view.wheelsOff === 1;
    wheelAnimStart = now / 1000;
  }
  prevTask = view.task;

  const L = layout();
  const isTitle = view.screen === "title";
  const rect = isTitle
    ? { x: L.x0, y: L.y0, w: L.w, h: L.h }
    : L.scene;
  const G = geom(rect, L);
  if (isTitle) {
    G.cy = L.y0 + L.h * (L.portrait ? 0.60 : 0.61);
    if (!L.portrait) { G.carLen *= 0.8; G.carW = G.carLen * 0.44; G.u = G.carLen / 100; }
  } else if (!L.portrait) {
    G.cy = rect.y + rect.h * 0.52;
  }

  if (view.eventId !== lastEventId) {
    lastEventId = view.eventId;
    if (view.event) {
      playEvent(view.event);
      spawnParticles(view.event, G);
    }
    if (view.screen === "results" && savedResultsFor !== view.eventId) {
      savedResultsFor = view.eventId;
      if (view.score > bestScore) localStorage.setItem("pitstop_best_score", String(view.score));
      if (view.fastestStop > 0 && (bestFastest === 0 || view.fastestStop < bestFastest)) {
        localStorage.setItem("pitstop_best_fastest", String(view.fastestStop));
      }
    }
  }

  buttons = [];
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (view.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 10 * view.shake, (Math.random() - 0.5) * 8 * view.shake);
  }
  // Full-bleed base so shake/insets never show edges.
  ctx.fillStyle = "#232830";
  ctx.fillRect(-20, -20, W + 40, H + 40);

  // World layer on the road axis: ground, props, crew, car, hose and
  // particles all rotate together around the box centre, so roll-in and
  // launch travel along the lane and shadows stay consistent. UI below is
  // drawn after restore and stays screen-aligned.
  ctx.save();
  ctx.translate(G.cx, G.cy);
  ctx.rotate(ROAD_ANGLE);
  ctx.translate(-G.cx, -G.cy);
  const ground = drawGround(L, G, now);
  const props = isTitle ? { rigX: -200, rigY: -200 } : drawProps(L, G, now, ground);

  const carCx = isTitle ? G.cx : G.cx + view.carOffset * L.w * 0.66;
  const moving = view.phase !== "working" && !isTitle;
  const wobble = view.judge === "MISS" && view.judgeT > 0
    ? Math.sin(now / 30) * 3 * view.judgeT : 0;

  // Speed streaks while arriving / launching.
  if (moving) {
    ctx.strokeStyle = "rgba(255,248,234,0.35)";
    ctx.lineCap = "round";
    for (let i = 0; i < 7; i++) {
      const sy = G.cy + (hash(i, 7) - 0.5) * G.carW * 1.7;
      const sx = carCx - G.carLen * (0.55 + hash(i, 3) * 0.5) - ((now / 3 + i * 90) % 160);
      ctx.lineWidth = 2 + hash(i, 5) * 3;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 46 + hash(i, 9) * 60, sy); ctx.stroke();
    }
  }

  drawSceneActors(L, G, now, true);
  drawCar(carCx, G.cy, G,
    isTitle ? 0 : view.carColor,
    isTitle ? 17 : view.carDisplayNumber, {
      jack: isTitle ? 0 : view.jack,
      wheelsOff: !isTitle && view.wheelsOff === 1,
      spin: moving ? now / 60 : 0.6,
      wobble, now,
    });
  drawSceneActors(L, G, now, false);

  // Fuel hose from rig to car during the fuel job (and title hero).
  const fueling = !isTitle && view.phase === "working" && view.task === "FUEL UP";
  if (fueling) {
    const hx = carCx + 14 * G.u, hy = G.cy - 13 * G.u;
    ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 7 * (G.u / 3.2); ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(props.rigX - 10, props.rigY + 16);
    ctx.quadraticCurveTo((props.rigX + hx) / 2, Math.min(props.rigY, hy) - 26, hx, hy + 5);
    ctx.stroke();
    ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 5 * (G.u / 3.2);
    ctx.beginPath();
    ctx.moveTo(props.rigX - 10, props.rigY + 12);
    ctx.quadraticCurveTo((props.rigX + hx) / 2, Math.min(props.rigY, hy) - 30, hx, hy);
    ctx.stroke();
    circle(hx, hy, 5 * (G.u / 3.2), "#23303a");
  }

  drawParticles(dt);
  ctx.restore();
  drawVignette();

  if (isTitle) {
    drawTitle(L, G, now);
  } else {
    if (!view.paused && view.screen !== "results") drawHUD(L);
    // Fuel gauge above the car while working.
    if (view.phase === "working" && !view.paused && view.screen === "playing" && (view.task === "FUEL UP" || view.task === "DROP + GO")) {
      const gw = Math.min(190, G.carLen * 0.52);
      const gx = G.cx - gw / 2;
      const gy = rect.y + G.garageH + 10;
      ctx.fillStyle = "rgba(10,26,33,0.85)";
      rr(gx - 8, gy - 4, gw + 16, 30, 12); ctx.fill();
      ctx.strokeStyle = "rgba(126,224,210,0.35)"; ctx.lineWidth = 1.5;
      rr(gx - 8, gy - 4, gw + 16, 30, 12); ctx.stroke();
      text("FUEL", gx, gy + 11, 13, "#7ee0d2", "left", 900);
      ctx.fillStyle = "rgba(255,248,234,0.18)";
      rr(gx + 52, gy + 4, gw - 52, 14, 7); ctx.fill();
      if (view.fuel > 0.01) {
        ctx.fillStyle = "#ffd23f";
        rr(gx + 52, gy + 4, (gw - 52) * view.fuel, 14, 7); ctx.fill();
      }
    }
    if (!view.paused && view.screen !== "results") drawTimingBar(L);
    drawJudge(L, G);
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
