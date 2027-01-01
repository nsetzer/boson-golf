// Headless Boson Golf simulation (no DOM access).
//
// Extracted from the original Boson Basketball game and kept as-is:
//   * softened inverse-square force   F = FORCE_K * q / (r^2 + SOFTENING^2)
//   * semi-implicit Euler with SUB_STEPS sub-steps per tick
//   * MAX_SPEED velocity clamp
//   * capsule walls that reflect the normal velocity by `restitution`
// Added for golf: rolling friction, sand, water, trees, a round hole, and metal
// discs that bend the field. Vortex emitters are not used: only a radial force
// has a potential, and the contour lines are drawn from that potential.

export const WORLD_W = 800;
export const WORLD_H = 1400;

export const FORCE_K = 100;
export const SOFTENING = 25;
export const SUB_STEPS = 4;
export const MAX_SPEED = 12;

export const CHARGE = 120;
export const BALL_R = 9;
export const HOLE_R = 24;
export const GREEN_R = 85;
export const TEE_R = 90;
export const CHARGE_R = 30;
export const METAL_R = 46;
export const MAX_OBJECTS = 8;
export const MAX_STEPS = 720;

const ROLL_CONST = 0.015;
const ROLL_LINEAR = 0.004;
const SAND_LINEAR = 0.07;
const METAL_RESTITUTION = 0.9;
const TREE_RESTITUTION = 0.6;
const WALL_RESTITUTION = 0.75;

export const objectRadius = (o) => (o.type === "metal" ? METAL_R : CHARGE_R);

const chargeOf = (o) => o.charge ?? (o.type === "minus" ? -CHARGE : CHARGE);

/**
 * Flatten charges and metal into point sources {x, y, q}.
 *
 * A neutral conducting disc of radius R at distance D from charge q responds
 * like an image charge -qR/D placed R^2/D from its centre, plus +qR/D at the
 * centre (method of images). Metal-to-metal reflections are ignored.
 */
export function buildSources(level, objects) {
  const all = [...(level.charges ?? []), ...objects];
  const charges = all.filter((o) => o.type !== "metal");
  const sources = charges.map((c) => ({ x: c.x, y: c.y, q: chargeOf(c) }));
  for (const m of all) {
    if (m.type !== "metal") continue;
    for (const c of charges) {
      const dx = c.x - m.x;
      const dy = c.y - m.y;
      const d = Math.max(Math.hypot(dx, dy), METAL_R + 1);
      const q = (chargeOf(c) * METAL_R) / d;
      const k = (METAL_R * METAL_R) / (d * d);
      sources.push({ x: m.x + dx * k, y: m.y + dy * k, q: -q }, { x: m.x, y: m.y, q });
    }
  }
  return sources;
}

/** Potential energy of the ball: low = attracts, high = repels. Force = -grad. */
export function potential(sources, x, y) {
  let u = 0;
  for (const s of sources) {
    const dx = s.x - x;
    const dy = s.y - y;
    u -= (FORCE_K * s.q) / Math.sqrt(dx * dx + dy * dy + SOFTENING * SOFTENING);
  }
  return u;
}

export function force(sources, x, y) {
  let ax = 0;
  let ay = 0;
  for (const s of sources) {
    const dx = s.x - x;
    const dy = s.y - y;
    const d2 = dx * dx + dy * dy + SOFTENING * SOFTENING;
    const f = (FORCE_K * s.q) / (d2 * Math.sqrt(d2));
    ax += dx * f;
    ay += dy * f;
  }
  return { x: ax, y: ay };
}

/** Basketball wall format (centre, length, angle) to segment end points. */
export function wallSegment(w) {
  const a = (w.angle * Math.PI) / 180;
  const hx = (Math.cos(a) * w.length) / 2;
  const hy = (Math.sin(a) * w.length) / 2;
  return { x1: w.x - hx, y1: w.y - hy, x2: w.x + hx, y2: w.y + hy, r: (w.thickness ?? 20) / 2 };
}

function closestOnSegment(s, x, y) {
  const vx = s.x2 - s.x1;
  const vy = s.y2 - s.y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - s.x1) * vx + (y - s.y1) * vy) / len2)) : 0;
  return { x: s.x1 + t * vx, y: s.y1 + t * vy };
}

const inEllipse = (e, x, y, pad = 0) =>
  ((x - e.x) / (e.rx + pad)) ** 2 + ((y - e.y) / (e.ry + pad)) ** 2 <= 1;

/** Can an object of this type sit at x, y? `others` excludes the object itself. */
export function canPlace(level, others, type, x, y) {
  const r = type === "metal" ? METAL_R : CHARGE_R;
  if (x < r || y < r || x > WORLD_W - r || y > WORLD_H - r) return false;
  const near = (p, d) => Math.hypot(p.x - x, p.y - y) < d;
  if (near(level.hole, GREEN_R + r) || near(level.tee, TEE_R + r)) return false;
  for (const o of [...(level.charges ?? []), ...others]) if (near(o, r + objectRadius(o) + 4)) return false;
  for (const t of level.trees ?? []) if (near(t, t.r + r)) return false;
  for (const e of level.water ?? []) if (inEllipse(e, x, y, r)) return false;
  for (const w of level.walls ?? []) {
    const s = wallSegment(w);
    if (near(closestOnSegment(s, x, y), s.r + r)) return false;
  }
  return true;
}

/**
 * Simulate a whole shot. The game previews `points` and then replays the very
 * same array, so the shot always follows the line the player was shown.
 * result: "hole" | "water" | "out" | "stop"
 */
export function simulate(level, objects) {
  const sources = buildSources(level, objects);
  const solids = [];
  for (const w of level.walls ?? []) {
    solids.push({ seg: wallSegment(w), e: w.restitution ?? WALL_RESTITUTION, kind: "wall" });
  }
  for (const t of level.trees ?? []) {
    solids.push({ seg: { x1: t.x, y1: t.y, x2: t.x, y2: t.y, r: t.r * 0.8 }, e: TREE_RESTITUTION, kind: "tree" });
  }
  for (const m of objects) {
    if (m.type === "metal") {
      solids.push({ seg: { x1: m.x, y1: m.y, x2: m.x, y2: m.y, r: METAL_R }, e: METAL_RESTITUTION, kind: "metal" });
    }
  }

  let { x, y, vx, vy } = level.tee;
  const { hole } = level;
  const dt = 1 / SUB_STEPS;
  const points = [{ x, y }];
  const bounces = [];
  let length = 0;
  let minDist = Infinity;
  let idle = 0;
  let result = "stop";

  outer: for (let step = 1; step <= MAX_STEPS; step++) {
    const sand = (level.sand ?? []).some((s) => inEllipse(s, x, y));
    for (let i = 0; i < SUB_STEPS; i++) {
      const a = force(sources, x, y);
      vx += a.x * dt;
      vy += a.y * dt;
      let spd = Math.hypot(vx, vy);
      if (spd > 0) {
        const loss = (ROLL_CONST + spd * (ROLL_LINEAR + (sand ? SAND_LINEAR : 0))) * dt;
        const k = Math.min(MAX_SPEED, Math.max(0, spd - loss)) / spd;
        vx *= k;
        vy *= k;
        spd *= k;
      }
      x += vx * dt;
      y += vy * dt;
      length += spd * dt;

      for (const s of solids) {
        const c = closestOnSegment(s.seg, x, y);
        const dx = x - c.x;
        const dy = y - c.y;
        const d = Math.hypot(dx, dy);
        const min = s.seg.r + BALL_R;
        if (d >= min || d === 0) continue;
        const nx = dx / d;
        const ny = dy / d;
        x = c.x + nx * min;
        y = c.y + ny * min;
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          vx -= (1 + s.e) * vn * nx;
          vy -= (1 + s.e) * vn * ny;
          if (vn < -0.6) bounces.push({ step, kind: s.kind, speed: -vn });
        }
      }

      const hd = Math.hypot(hole.x - x, hole.y - y);
      minDist = Math.min(minDist, hd);
      if (hd < HOLE_R) result = "hole";
      else if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) result = "out";
      else if ((level.water ?? []).some((w) => inEllipse(w, x, y))) result = "water";
      if (result !== "stop") {
        points.push({ x, y });
        break outer;
      }
    }
    points.push({ x, y });
    // At rest: barely moving for a while (either flat ground or a field well).
    const p = points[Math.max(0, step - 20)];
    idle = Math.hypot(x - p.x, y - p.y) < 1.5 ? idle + 1 : 0;
    if (idle > 20) break;
  }
  return { points, bounces, length, minDist, result };
}

export const SCORE = { base: 1000, path: 1000, perObject: 150 };

/** Shorter path = more points; every placed object costs points. */
export function scoreShot(level, shot, objectCount) {
  const direct = Math.hypot(level.hole.x - level.tee.x, level.hole.y - level.tee.y) - HOLE_R;
  const path = Math.round(SCORE.path * Math.min(1, direct / shot.length));
  const penalty = SCORE.perObject * objectCount;
  const total = Math.max(0, SCORE.base + path - penalty);
  let stars = 1;
  if (objectCount <= level.par) stars++;
  if (objectCount < level.par || (objectCount === level.par && shot.length <= level.pathPar)) stars++;
  return { base: SCORE.base, path, penalty, total, stars };
}
