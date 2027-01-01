// Canvas rendering. Turf shading, ground, field contours and solids are cached in off-screen
// layers and only redrawn when the level, size or placed objects change.
import {
  BALL_R, CHARGE_R, GREEN_R, HOLE_R, METAL_R, TEE_R, WORLD_H, WORLD_W,
  buildSources, potential, wallSegment,
} from "./physics.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const layer = () => document.createElement("canvas").getContext("2d");
const turf = layer();
const ground = layer();
const field = layer();
const solids = layer();
const TAU = Math.PI * 2;

/** World to CSS-pixel transform: css = world * scale + (ox, oy). */
export const view = { scale: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
export const toWorld = (px, py) => ({ x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale });

export function resize(top, bottom) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const scale = Math.min((w - 8) / WORLD_W, (h - top - bottom - 6) / WORLD_H);
  Object.assign(view, {
    w, h, dpr, scale,
    ox: (w - WORLD_W * scale) / 2,
    oy: top + (h - top - bottom - WORLD_H * scale) / 2,
  });
  for (const c of [ctx, turf, ground, field, solids]) {
    c.canvas.width = Math.round(w * dpr);
    c.canvas.height = Math.round(h * dpr);
  }
}

const worldSpace = (c) => {
  const k = view.scale * view.dpr;
  c.setTransform(k, 0, 0, k, view.ox * view.dpr, view.oy * view.dpr);
};
const wipe = (c) => {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
};

function disc(c, x, y, r, fill) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

function ellipse(c, e, pad, fill) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(e.x, e.y, e.rx + pad, e.ry + pad, 0, 0, TAU);
  c.fill();
}

function seededRandom(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function drawCourse(level) {
  const rnd = seededRandom(4242);
  const g = ground;
  wipe(g);
  worldSpace(g);

  g.save();
  g.beginPath();
  g.roundRect(0, 0, WORLD_W, WORLD_H, 26);
  g.clip();
  g.lineWidth = 2;
  for (const [style, count] of [["#ffffff12", 1500], ["#00000016", 1500]]) {
    g.strokeStyle = style;
    g.beginPath();
    for (let i = 0; i < count; i++) {
      const x = rnd() * WORLD_W;
      const y = rnd() * WORLD_H;
      g.moveTo(x, y);
      g.lineTo(x + rnd() * 6 - 3, y - 6 - rnd() * 7);
    }
    g.stroke();
  }

  for (const s of level.sand ?? []) {
    ellipse(g, s, 7, "#b99a58");
    ellipse(g, s, 0, "#e6cf93");
    g.fillStyle = "#b99a5866";
    for (let i = 0; i < 70; i++) {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * 0.92;
      g.fillRect(s.x + Math.cos(a) * r * s.rx, s.y + Math.sin(a) * r * s.ry, 3, 3);
    }
  }
  for (const w of level.water ?? []) {
    ellipse(g, w, 9, "#2a6633");
    ellipse(g, w, 0, "#2f86c9");
    ellipse(g, { ...w, y: w.y + 5 }, -9, "#3d9be0");
    g.strokeStyle = "#ffffff66";
    g.lineWidth = 4;
    g.lineCap = "round";
    for (const [dx, dy] of [[-0.35, -0.25], [0.2, 0.05], [-0.15, 0.4]]) {
      const x = w.x + dx * w.rx;
      const y = w.y + dy * w.ry;
      g.beginPath();
      g.moveTo(x - 20, y);
      g.quadraticCurveTo(x - 10, y - 7, x, y);
      g.quadraticCurveTo(x + 10, y + 7, x + 20, y);
      g.stroke();
    }
  }
  disc(g, level.hole.x, level.hole.y, GREEN_R, "#4a9f50");
  disc(g, level.hole.x, level.hole.y, GREEN_R - 9, "#5cb45f");
  disc(g, level.tee.x, level.tee.y, TEE_R, "#ffffff10");
  g.restore();

  g.strokeStyle = "#ffffff80";
  g.lineWidth = 3;
  g.setLineDash([12, 12]);
  g.beginPath();
  g.roundRect(0, 0, WORLD_W, WORLD_H, 26);
  g.stroke();
  g.setLineDash([]);

  const s = solids;
  wipe(s);
  worldSpace(s);
  s.save();
  s.beginPath();
  s.roundRect(0, 0, WORLD_W, WORLD_H, 26);
  s.clip();
  s.lineCap = "round";
  const stroke = (seg, width, style, dy = 0) => {
    s.strokeStyle = style;
    s.lineWidth = width;
    s.beginPath();
    s.moveTo(seg.x1, seg.y1 + dy);
    s.lineTo(seg.x2, seg.y2 + dy);
    s.stroke();
  };
  for (const w of level.walls ?? []) {
    const seg = wallSegment(w);
    const t = seg.r * 2;
    stroke(seg, t, "#0005", 7);
    if (w.restitution > 1) {
      stroke(seg, t, "#fff");
      s.lineCap = "butt";
      s.setLineDash([22, 22]);
      stroke(seg, t, "#e5484d");
      s.setLineDash([]);
      s.lineCap = "round";
    } else {
      stroke(seg, t, "#6b4a2c");
      stroke(seg, t - 8, "#9a6f45", -2);
      stroke(seg, 3, "#c19465", -5);
    }
  }
  for (const t of level.trees ?? []) {
    disc(s, t.x + 7, t.y + 11, t.r, "#0005");
    disc(s, t.x, t.y, t.r, "#1c5a2a");
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + t.x;
      disc(s, t.x + Math.cos(a) * t.r * 0.5, t.y + Math.sin(a) * t.r * 0.5, t.r * 0.42, i % 2 ? "#26713a" : "#226835");
    }
    disc(s, t.x - t.r * 0.15, t.y - t.r * 0.2, t.r * 0.4, "#328a49");
  }
  s.restore();
}

// --- Field contours ------------------------------------------------------

const CELL = 10;
const COLS = WORLD_W / CELL + 1;
const ROWS = WORLD_H / CELL + 1;
const values = new Float32Array(COLS * ROWS);
const SHADE = 3; // shading pixels per grid cell
const shade = layer();
shade.canvas.width = (COLS - 1) * SHADE;
shade.canvas.height = (ROWS - 1) * SHADE;
const STEP = 0.22;
// asinh is monotonic, so these are true equipotentials, just spaced for reading.
const squash = (u) => Math.asinh(u / 20);

const LOW = [20, 74, 38];
const FLAT = [55, 133, 65];
const HIGH = [150, 196, 88];

/** Grass colour of the band between contour k and k + 1: dark = low, light = high. */
function bandColor(k) {
  const h = Math.max(-1, Math.min(1, ((k + 0.5) * STEP) / 3.2));
  const end = h < 0 ? LOW : HIGH;
  const mow = k % 2 ? 1.035 : 0.965; // alternate bands, like mowing stripes
  return FLAT.map((c, i) => (c + (end[i] - c) * Math.abs(h)) * mow);
}

/** Shade the grass in bands whose edges are exactly the contour lines. */
function drawTurf(lo, hi) {
  turf.setTransform(1, 0, 0, 1, 0, 0);
  turf.fillStyle = "#1d4a26";
  turf.fillRect(0, 0, turf.canvas.width, turf.canvas.height);
  worldSpace(turf);
  turf.save();
  turf.beginPath();
  turf.roundRect(0, 0, WORLD_W, WORLD_H, 26);
  turf.clip();
  if (lo > hi) {
    // No field: plain mowing stripes.
    for (let y = 0, i = 0; y < WORLD_H; y += 100, i++) {
      turf.fillStyle = i % 2 ? "#3a8a44" : "#35813f";
      turf.fillRect(0, y, WORLD_W, 100);
    }
    turf.restore();
    return;
  }
  const first = Math.floor(lo / STEP);
  const colors = [];
  for (let k = first; k <= hi / STEP; k++) colors.push(bandColor(k));
  const { width, height } = shade.canvas;
  const img = shade.createImageData(width, height);
  const px = img.data;
  for (let y = 0, p = 0; y < height; y++) {
    const gy = (y + 0.5) / SHADE;
    const r = Math.floor(gy);
    const fy = gy - r;
    for (let x = 0; x < width; x++, p += 4) {
      const gx = (x + 0.5) / SHADE;
      const c = Math.floor(gx);
      const fx = gx - c;
      const i = r * COLS + c;
      const top = values[i] + (values[i + 1] - values[i]) * fx;
      const bottom = values[i + COLS] + (values[i + COLS + 1] - values[i + COLS]) * fx;
      const rgb = colors[Math.floor((top + (bottom - top) * fy) / STEP) - first];
      px[p] = rgb[0];
      px[p + 1] = rgb[1];
      px[p + 2] = rgb[2];
      px[p + 3] = 255;
    }
  }
  shade.putImageData(img, 0, 0);
  turf.drawImage(shade.canvas, 0, 0, WORLD_W, WORLD_H);
  turf.restore();
}

/** Equipotentials of the ball's energy: warm lines = valley, cool lines = hill. */
export function drawField(level, objects) {
  wipe(field);
  const sources = buildSources(level, objects);
  if (!sources.length) return drawTurf(Infinity, -Infinity);

  let lo = Infinity;
  let hi = -Infinity;
  for (let r = 0, i = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++, i++) {
      const v = squash(potential(sources, c * CELL, r * CELL));
      values[i] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  drawTurf(lo, hi);

  worldSpace(field);
  field.save();
  field.beginPath();
  field.roundRect(0, 0, WORLD_W, WORLD_H, 26);
  field.clip();
  field.lineCap = "round";
  for (let k = Math.ceil(lo / STEP); k <= hi / STEP; k++) {
    const major = k % 4 === 0;
    field.strokeStyle = k < 0 ? "#ffe0d2" : "#dbe9ff";
    field.globalAlpha = major ? 0.8 : 0.4;
    field.lineWidth = major ? 3 : 2;
    field.beginPath();
    traceContour(k * STEP);
    field.stroke();
  }
  field.restore();
}

/** Marching squares: add every segment of the iso-line at `level` to the path. */
function traceContour(level) {
  const cut = (a, b) => (level - a) / (b - a);
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const i = r * COLS + c;
      const a = values[i];
      const b = values[i + 1];
      const d = values[i + COLS];
      const e = values[i + COLS + 1];
      const A = a > level;
      const B = b > level;
      const D = d > level;
      const E = e > level;
      if (A === B && B === D && D === E) continue;
      const pts = [];
      if (A !== B) pts.push(c + cut(a, b), r);
      if (B !== E) pts.push(c + 1, r + cut(b, e));
      if (D !== E) pts.push(c + cut(d, e), r + 1);
      if (A !== D) pts.push(c, r + cut(a, d));
      for (let p = 0; p < pts.length; p += 4) {
        field.moveTo(pts[p] * CELL, pts[p + 1] * CELL);
        field.lineTo(pts[p + 2] * CELL, pts[p + 3] * CELL);
      }
    }
  }
}

// --- Per-frame drawing ----------------------------------------------------

function drawObject(c, o, { fixed = false, invalid = false } = {}) {
  const r = o.type === "metal" ? METAL_R : CHARGE_R;
  c.save();
  c.translate(o.x, o.y);
  c.globalAlpha = invalid ? 0.5 : 1;
  disc(c, 3, 7, r, "#0005");
  if (o.type === "metal") {
    const steel = c.createLinearGradient(-r, -r, r, r);
    steel.addColorStop(0, "#f2f5f8");
    steel.addColorStop(0.45, "#9aa6b2");
    steel.addColorStop(0.6, "#c6ced6");
    steel.addColorStop(1, "#6f7b87");
    disc(c, 0, 0, r, "#5d6873");
    disc(c, 0, 0, r - 4, steel);
    for (let i = 0; i < 4; i++) {
      const a = (i + 0.5) * (TAU / 4);
      disc(c, Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, 4.5, "#5d6873");
    }
  } else {
    const positive = o.charge ? o.charge > 0 : o.type === "plus";
    disc(c, 0, 0, r, fixed ? "#ffd34d" : "#fff");
    disc(c, 0, 0, r - 4, positive ? "#e5484d" : "#3b82f6");
    c.fillStyle = "#fff";
    c.fillRect(-13, -3.5, 26, 7);
    if (positive) c.fillRect(-3.5, -13, 7, 26);
  }
  if (invalid) {
    c.globalAlpha = 1;
    c.strokeStyle = "#ff3b3b";
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 0, r + 7, 0, TAU);
    c.moveTo(-r * 0.7, -r * 0.7);
    c.lineTo(r * 0.7, r * 0.7);
    c.stroke();
  }
  c.restore();
}

function drawPath(shot, fade) {
  const good = shot.result === "hole";
  ctx.globalAlpha = fade;
  ctx.fillStyle = good ? "#ffe27a" : "#fff";
  ctx.strokeStyle = "#0006";
  ctx.lineWidth = 2;
  let next = 26;
  let travelled = 0;
  const pts = shot.points;
  ctx.beginPath();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    while (d > 0 && travelled + d >= next) {
      const t = (next - travelled) / d;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      ctx.moveTo(x + 5, y);
      ctx.arc(x, y, 5, 0, TAU);
      next += 20;
    }
    travelled += d;
  }
  ctx.stroke();
  ctx.fill();
  if (!good) {
    const end = pts[pts.length - 1];
    ctx.translate(end.x, end.y);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(10, 10);
    ctx.moveTo(10, -10);
    ctx.lineTo(-10, 10);
    ctx.strokeStyle = "#0008";
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = shot.result === "stop" ? "#fff" : "#ff5b5b";
    ctx.lineWidth = 5;
    ctx.stroke();
    worldSpace(ctx);
  }
  ctx.globalAlpha = 1;
}

/**
 * scene: { level, objects, drag: {object, invalid} | null, shot, pathAlpha,
 *          ball: {x, y, scale} | null, confetti }
 */
export function drawFrame(scene) {
  const { level } = scene;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(turf.canvas, 0, 0);
  ctx.drawImage(ground.canvas, 0, 0);
  ctx.drawImage(field.canvas, 0, 0);
  worldSpace(ctx);

  disc(ctx, level.hole.x, level.hole.y, HOLE_R, "#e9f5e6");
  disc(ctx, level.hole.x, level.hole.y, HOLE_R - 3, "#0c1c10");
  ctx.fillStyle = "#ffffffc0";
  ctx.fillRect(level.tee.x - 34, level.tee.y + 18, 12, 12);
  ctx.fillRect(level.tee.x + 22, level.tee.y + 18, 12, 12);

  for (const c of level.charges ?? []) drawObject(ctx, c, { fixed: true });
  for (const o of scene.objects) drawObject(ctx, o);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(solids.canvas, 0, 0);
  worldSpace(ctx);

  if (scene.shot && scene.pathAlpha > 0) drawPath(scene.shot, scene.pathAlpha);
  if (scene.ball) {
    const { x, y, scale } = scene.ball;
    const r = (BALL_R + 2) * scale;
    disc(ctx, x + 3, y + 5, r, "#0005");
    disc(ctx, x, y, r, "#fff");
    disc(ctx, x + r * 0.2, y + r * 0.25, r * 0.6, "#e3e8ec");
    disc(ctx, x - r * 0.2, y - r * 0.2, r * 0.5, "#fff");
  }

  // Flag
  const { x, y } = level.hole;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#f4f4f4";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x, y - 4);
  ctx.lineTo(x, y - 92);
  ctx.stroke();
  ctx.fillStyle = "#e5484d";
  ctx.beginPath();
  ctx.moveTo(x + 2, y - 94);
  ctx.lineTo(x + 52, y - 77);
  ctx.lineTo(x + 2, y - 60);
  ctx.fill();

  if (scene.drag) drawObject(ctx, scene.drag.object, { invalid: scene.drag.invalid });

  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  for (const p of scene.confetti) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, (-p.size / 2) * Math.cos(p.angle * 2), p.size, p.size * 0.65 * Math.cos(p.angle * 2) + 1);
    ctx.restore();
  }
}

const CONFETTI = ["#ffd34d", "#e5484d", "#3b82f6", "#ffffff", "#ff8ad1", "#7ee081"];

export function burstConfetti(world, count) {
  const x = world.x * view.scale + view.ox;
  const y = world.y * view.scale + view.oy;
  return Array.from({ length: count }, () => {
    const a = Math.random() * TAU;
    const v = 120 + Math.random() * 480;
    return {
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 220,
      angle: Math.random() * TAU,
      spin: (Math.random() - 0.5) * 14,
      size: 6 + Math.random() * 7,
      color: CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
      life: 1.8 + Math.random() * 1.4,
    };
  });
}

export function stepConfetti(list, dt) {
  const drag = Math.exp(-1.6 * dt);
  for (const p of list) {
    p.vx *= drag;
    p.vy = p.vy * drag + 620 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += p.spin * dt;
    p.life -= dt;
  }
  return list.filter((p) => p.life > 0 && p.y < view.h + 20);
}
