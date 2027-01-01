// Searches for solutions to each hole, to check that par is fair.
//   node tools/solve.js <hole> [seconds per object count]
// Simulated annealing on the walkable distance (around walls, trees and water)
// left between the ball's closest approach and the hole. For each object count
// it reports how many restarts reached the hole and the most forgiving
// solutions found (share of random +-6 unit nudges that still score).
import { LEVELS } from "../js/levels.js";
import { WORLD_W, WORLD_H, canPlace, simulate, wallSegment } from "../js/physics.js";

const hole = Number(process.argv[2] ?? 1);
const seconds = Number(process.argv[3] ?? 10);
const level = LEVELS[hole - 1];

let seed = 12345;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const TYPES = ["plus", "minus", "metal"];

// Dijkstra (Bellman-style relaxation) over a coarse grid from the hole.
const C = 20;
const GW = WORLD_W / C;
const GH = WORLD_H / C;
const blocked = (x, y) =>
  (level.walls ?? []).some((w) => {
    const s = wallSegment(w);
    const vx = s.x2 - s.x1, vy = s.y2 - s.y1;
    const t = Math.max(0, Math.min(1, ((x - s.x1) * vx + (y - s.y1) * vy) / (vx * vx + vy * vy)));
    return Math.hypot(s.x1 + t * vx - x, s.y1 + t * vy - y) < s.r + 9;
  }) ||
  (level.trees ?? []).some((t) => Math.hypot(t.x - x, t.y - y) < t.r) ||
  (level.water ?? []).some((e) => ((x - e.x) / e.rx) ** 2 + ((y - e.y) / e.ry) ** 2 < 1);
const walk = new Float64Array(GW * GH).fill(Infinity);
const queue = [[Math.floor(level.hole.x / C), Math.floor(level.hole.y / C)]];
walk[queue[0][1] * GW + queue[0][0]] = 0;
while (queue.length) {
  const [cx, cy] = queue.shift();
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = cx + dx, ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || blocked((nx + 0.5) * C, (ny + 0.5) * C)) continue;
    const d = walk[cy * GW + cx] + C * Math.hypot(dx, dy);
    if (d < walk[ny * GW + nx] - 1e-6) { walk[ny * GW + nx] = d; queue.push([nx, ny]); }
  }
}

function evaluate(objs) {
  const r = simulate(level, objs);
  if (r.result === "hole") return { cost: 0, r };
  let best = 1e4;
  for (const p of r.points) {
    const gx = Math.floor(p.x / C), gy = Math.floor(p.y / C);
    if (gx >= 0 && gy >= 0 && gx < GW && gy < GH) best = Math.min(best, walk[gy * GW + gx]);
  }
  return { cost: Math.min(best, 5000) + 1, r };
}
const valid = (objs) =>
  objs.every((o, i) => canPlace(level, objs.filter((_, j) => j !== i), o.type, o.x, o.y));
const randomObj = () => ({
  type: TYPES[Math.floor(rnd() * 3)], x: Math.round(rnd() * WORLD_W), y: Math.round(rnd() * WORLD_H),
});
function mutate(objs, amount, retype = true) {
  for (;;) {
    const next = objs.map((o) => ({ ...o }));
    const i = Math.floor(rnd() * next.length);
    if (retype && rnd() < 0.12) next[i] = randomObj();
    else {
      next[i].x = Math.round(next[i].x + (rnd() * 2 - 1) * amount);
      next[i].y = Math.round(next[i].y + (rnd() * 2 - 1) * amount);
    }
    if (valid(next)) return next;
  }
}
function forgiveness(objs, n = 40) {
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const j = objs.map((o) => ({ ...o, x: o.x + (rnd() * 2 - 1) * 6, y: o.y + (rnd() * 2 - 1) * 6 }));
    if (simulate(level, j).result === "hole") ok++;
  }
  return ok / n;
}

const zero = simulate(level, []);
console.log(`#${hole} ${level.name} par ${level.par} | untouched: ${zero.result}, misses by ${zero.minDist.toFixed(0)}`);
for (let n = 1; n <= level.par; n++) {
  const end = Date.now() + seconds * 1000;
  const found = [];
  let runs = 0;
  let nearest = Infinity;
  while (Date.now() < end) {
    runs++;
    let cur;
    do cur = Array.from({ length: n }, randomObj); while (!valid(cur));
    let cost = evaluate(cur).cost;
    for (let k = 0; k < 500 && cost > 0 && Date.now() < end; k++) {
      const temp = 60 * (1 - k / 500) + 1;
      const next = mutate(cur, 10 + 190 * rnd() ** 2);
      const c = evaluate(next).cost;
      if (c <= cost || rnd() < Math.exp((cost - c) / temp)) { cur = next; cost = c; }
      nearest = Math.min(nearest, c);
    }
    if (cost > 0) continue;
    let rob = forgiveness(cur);
    for (let k = 0; k < 50; k++) {
      const next = mutate(cur, 30, false);
      if (evaluate(next).cost > 0) continue;
      const f = forgiveness(next);
      if (f >= rob) { cur = next; rob = f; }
    }
    found.push({ objs: cur, rob, length: simulate(level, cur).length });
  }
  found.sort((a, b) => b.rob - a.rob || a.length - b.length);
  console.log(`  ${n} obj: ${found.length}/${runs} restarts solved${found.length ? "" : `, nearest ${nearest.toFixed(0)}`}`);
  for (const f of found.slice(0, 3)) {
    console.log(`    forgiveness ${(f.rob * 100).toFixed(0)}% length ${f.length.toFixed(0)} ${JSON.stringify(f.objs)}`);
  }
}
