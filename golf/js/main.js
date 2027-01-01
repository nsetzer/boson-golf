import { LEVELS } from "./levels.js";
import { MAX_OBJECTS, canPlace, objectRadius, scoreShot, simulate } from "./physics.js";
import { burstConfetti, drawCourse, drawField, drawFrame, resize, stepConfetti, toWorld, view } from "./render.js";
import { setMuted, sfx, unlock } from "./audio.js";

const $ = (id) => document.getElementById(id);
const palette = $("palette");
const trash = $("trash");
const ghost = $("ghost");
const canvas = $("game");

const TICKS_PER_SECOND = 60; // simulation steps replayed per second
const LIFT = 56; // px: new objects float above the finger so it doesn't hide them
const GRAB = 30; // px: minimum touch radius when picking an object up

// --- Saved progress ---------------------------------------------------------

const SAVE_KEY = "boson-golf";
const save = { best: {}, muted: false };
try {
  Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY)) ?? {});
} catch { /* storage blocked or corrupt: start fresh */ }
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* storage blocked */ }
}
setMuted(save.muted);

// --- State ------------------------------------------------------------------

const TITLE_SCENE = {
  tee: { x: 400, y: 1700, vx: 0, vy: 0 },
  hole: { x: 620, y: 200 },
  charges: [{ x: 190, y: 330, charge: 150 }, { x: 560, y: 760, charge: -150 }, { x: 200, y: 1130, charge: 120 }],
};

let mode = "title"; // title | aim | shoot | settle | won
let paused = false;
let index = 0;
let level = TITLE_SCENE;
let objects = [];
let shot = null;
let drag = null;
let ball = null;
let tick = 0;
let settleUntil = 0;
let confetti = [];
let dirty = true;
let fieldDirty = true; // field layers are redrawn at most once per frame

function refresh() {
  fieldDirty = true;
  shot = mode === "title" ? null : simulate(level, objects);
  if (mode !== "title") {
    const n = objects.length;
    $("holeInfo").textContent = `Hole ${index + 1} · Par ${level.par} · ${n} placed`;
  }
  dirty = true;
}

function layout() {
  const css = getComputedStyle(document.documentElement);
  const probe = palette.hidden ? parseInt(css.getPropertyValue("--palette-h"), 10) : palette.offsetHeight;
  resize($("hud").hidden ? 48 : $("hud").getBoundingClientRect().bottom, probe);
  drawCourse(level);
  refresh();
}

function setMode(next) {
  mode = next;
  const inGame = mode !== "title";
  $("title").hidden = inGame;
  $("hud").hidden = !inGame;
  palette.hidden = !inGame;
  $("win").hidden = true;
  palette.classList.toggle("busy", mode !== "aim");
  $("playBtn").classList.toggle("running", mode === "shoot");
  $("playBtn").setAttribute("aria-label", mode === "shoot" ? "Stop" : "Shoot");
  dirty = true;
}

let toastTimer;
function toast(text, ms = 1400) {
  clearTimeout(toastTimer);
  $("toast").textContent = text;
  $("toast").classList.toggle("show", Boolean(text));
  if (text) toastTimer = setTimeout(() => $("toast").classList.remove("show"), ms);
}

function resetBall() {
  ball = { x: level.tee.x, y: level.tee.y, scale: 1 };
  setMode("aim");
}

function startLevel(i) {
  index = i;
  level = LEVELS[i];
  objects = [];
  confetti = [];
  cancelDrag();
  resetBall();
  layout();
  toast(level.hint ?? level.name, level.hint ? 4500 : 1600);
}

function showTitle() {
  setPaused(false);
  cancelDrag();
  toast("");
  level = TITLE_SCENE;
  objects = [];
  confetti = [];
  ball = null;
  setMode("title");
  buildLevelSelect();
  layout();
}

const starsHtml = (n) => `${"★".repeat(n)}<i>${"★".repeat(3 - n)}</i>`;

function buildLevelSelect() {
  $("levels").replaceChildren(
    ...LEVELS.map((l, i) => {
      const best = save.best[i];
      const b = document.createElement("button");
      b.innerHTML = `<b>${i + 1}</b><small>Par ${l.par}</small><span class="stars">${starsHtml(best?.stars ?? 0)}</span>`;
      b.setAttribute("aria-label", `Hole ${i + 1}, ${l.name}, par ${l.par}${best ? `, best ${best.total}` : ""}`);
      b.onclick = () => { unlock(); startLevel(i); };
      return b;
    }),
  );
  const done = Object.values(save.best);
  const sum = done.reduce((t, b) => t + b.total, 0);
  $("total").textContent = done.length ? `${sum.toLocaleString()} points · ${done.length}/${LEVELS.length} holes` : "";
}

// --- Dragging ---------------------------------------------------------------

const over = (el, e) => {
  const r = el.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
};

function beginDrag(e, object, original, dx, dy) {
  drag = { id: e.pointerId, object, original, dx, dy, invalid: true, startX: e.clientX, startY: e.clientY, moved: false };
}

/** Take the dragged object in or out of the live field as it becomes valid. */
function moveDrag(e) {
  const o = drag.object;
  if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) drag.moved = true;
  if (!drag.moved) return;
  const p = toWorld(e.clientX + drag.dx, e.clientY + drag.dy);
  o.x = p.x;
  o.y = p.y;
  const others = objects.filter((x) => x !== o);
  const onTrash = over(trash, e);
  drag.invalid = onTrash || !canPlace(level, others, o.type, o.x, o.y);
  objects = drag.invalid ? others : [...others, o];
  trash.classList.toggle("hot", onTrash);

  // Below the course the canvas is covered by the palette: show an icon instead.
  const covered = e.clientY + drag.dy > palette.getBoundingClientRect().top;
  ghost.style.display = covered ? "block" : "none";
  ghost.style.transform = `translate(${e.clientX}px, ${e.clientY + Math.min(0, drag.dy)}px)`;
  drag.covered = covered;
  refresh();
}

function endDrag(e) {
  const { object, original, moved } = drag;
  const trashed = moved && over(trash, e);
  if (moved && drag.invalid) {
    if (trashed && original) sfx.remove();
    else if (original) {
      Object.assign(object, original);
      objects = [...objects, object];
      toast("Can't place that there");
    } else if (!trashed && e.clientY < palette.getBoundingClientRect().top) {
      toast("Can't place that there");
    }
  } else if (moved) sfx.place();
  else if (!original) toast("Drag it onto the grass");
  clearDrag();
}

function clearDrag() {
  drag = null;
  ghost.style.display = "none";
  trash.classList.remove("hot");
  refresh();
}

function cancelDrag() {
  if (!drag) return;
  objects = objects.filter((o) => o !== drag.object);
  if (drag.original) objects.push(Object.assign(drag.object, drag.original));
  clearDrag();
}

for (const item of palette.querySelectorAll(".item")) {
  item.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    unlock();
    if (mode !== "aim" || drag || paused) return;
    if (objects.length >= MAX_OBJECTS) return toast(`${MAX_OBJECTS} objects is the limit`);
    ghost.replaceChildren(item.firstElementChild.cloneNode(true));
    beginDrag(e, { type: item.dataset.type, x: 0, y: 0 }, null, 0, e.pointerType === "mouse" ? 0 : -LIFT);
  });
}

canvas.addEventListener("pointerdown", (e) => {
  unlock();
  if (mode !== "aim" || drag || paused) return;
  const p = toWorld(e.clientX, e.clientY);
  let best = null;
  let bestDist = Infinity;
  for (const o of objects) {
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d < Math.max(objectRadius(o), GRAB / view.scale) && d < bestDist) [best, bestDist] = [o, d];
  }
  if (!best) return;
  e.preventDefault();
  ghost.replaceChildren(palette.querySelector(`[data-type=${best.type}] svg`).cloneNode(true));
  // Keep the grab offset so small adjustments are precise.
  beginDrag(e, best, { x: best.x, y: best.y }, (best.x - p.x) * view.scale, (best.y - p.y) * view.scale);
});

window.addEventListener("pointermove", (e) => { if (drag?.id === e.pointerId) moveDrag(e); });
window.addEventListener("pointerup", (e) => {
  if (drag?.id !== e.pointerId) return;
  moveDrag(e);
  endDrag(e);
});
window.addEventListener("pointercancel", (e) => { if (drag?.id === e.pointerId) cancelDrag(); });
window.addEventListener("contextmenu", (e) => e.preventDefault());

// --- Shooting ---------------------------------------------------------------

function togglePlay() {
  unlock();
  if (paused || drag) return;
  if (mode === "shoot") return resetBall();
  if (mode !== "aim") return;
  tick = 0;
  toast("");
  setMode("shoot");
  sfx.launch();
}

function finishShot(now) {
  if (shot.result === "hole") {
    setMode("won");
    sfx.win();
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    confetti = burstConfetti(level.hole, calm ? 40 : 220);
    settleUntil = now + 1000;
    return;
  }
  setMode("settle");
  settleUntil = now + 900;
  if (shot.result === "water") sfx.splash();
  else sfx.miss();
  toast({ water: "Splash!", out: "Out of bounds", stop: "Didn't make it" }[shot.result]);
}

function golfTerm(diff) {
  if (diff <= -3) return "Albatross!";
  return { "-2": "Eagle!", "-1": "Birdie!", 0: "Par", 1: "Bogey", 2: "Double bogey" }[diff] ?? `${diff} over par`;
}

function showWin() {
  const n = objects.length;
  const s = scoreShot(level, shot, n);
  const prev = save.best[index];
  save.best[index] = { total: Math.max(s.total, prev?.total ?? 0), stars: Math.max(s.stars, prev?.stars ?? 0) };
  persist();
  $("winTitle").textContent = golfTerm(n - level.par);
  $("winStars").innerHTML = starsHtml(s.stars);
  $("winStars").setAttribute("aria-label", `${s.stars} of 3 stars`);
  $("winScore").textContent = s.total.toLocaleString();
  $("winRows").innerHTML =
    `<dt>In the hole</dt><dd>+${s.base}</dd><dt>Short path</dt><dd>+${s.path}</dd>` +
    `<dt>${n} object${n === 1 ? "" : "s"}</dt><dd>−${s.penalty}</dd>`;
  $("nextBtn").textContent = index + 1 < LEVELS.length ? "Next hole" : "Finish round";
  $("win").hidden = false;
  $("nextBtn").focus({ preventScroll: true });
}

// --- Buttons ----------------------------------------------------------------

function setPaused(p) {
  paused = p;
  $("pause").hidden = !p;
  if (p) cancelDrag();
}
const showSound = () => { $("soundBtn").textContent = `Sound: ${save.muted ? "off" : "on"}`; };
showSound();

/**
 * Chrome can swallow the click of a tap that follows a flicked drag, so for
 * touch act on pointerup and ignore the click if one does arrive.
 */
function onPress(el, action) {
  let handledAt = -Infinity;
  let pressId = null;
  el.addEventListener("pointerdown", (e) => { pressId = e.pointerId; });
  el.addEventListener("pointerup", (e) => {
    if (e.pointerType === "mouse" || e.pointerId !== pressId || !over(el, e)) return;
    handledAt = e.timeStamp;
    action();
  });
  el.addEventListener("click", (e) => { if (e.timeStamp - handledAt > 600) action(); });
}

$("startBtn").onclick = () => {
  unlock();
  const next = LEVELS.findIndex((_, i) => !save.best[i]);
  startLevel(Math.max(0, next));
};
onPress($("playBtn"), togglePlay);
onPress($("pauseBtn"), () => setPaused(true));
$("resumeBtn").onclick = () => setPaused(false);
$("clearBtn").onclick = () => {
  setPaused(false);
  if (mode === "won") return;
  objects = [];
  resetBall();
  refresh();
};
$("soundBtn").onclick = () => {
  save.muted = !save.muted;
  setMuted(save.muted);
  persist();
  showSound();
};
$("homeBtn").onclick = showTitle;
$("nextBtn").onclick = () => (index + 1 < LEVELS.length ? startLevel(index + 1) : showTitle());
$("againBtn").onclick = () => { confetti = []; resetBall(); };
window.addEventListener("keydown", (e) => {
  if (mode === "title" || !$("win").hidden) return;
  if (e.key === "Escape") setPaused(!paused);
  else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); togglePlay(); }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && (mode === "aim" || mode === "shoot")) setPaused(true);
});
window.addEventListener("resize", layout);

// --- Main loop --------------------------------------------------------------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) {
    if (mode === "shoot") {
      const before = Math.floor(tick);
      const end = shot.points.length - 1;
      tick = Math.min(end, tick + dt * TICKS_PER_SECOND);
      const i = Math.floor(tick);
      for (const b of shot.bounces) if (b.step > before && b.step <= i) sfx.bounce(b.speed);
      const a = shot.points[i];
      const b = shot.points[Math.min(end, i + 1)];
      const t = tick - i;
      ball = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, scale: 1 };
      if (tick >= end) finishShot(now);
      dirty = true;
    } else if (mode === "won" && ball) {
      // Drop into the cup.
      const k = 1 - Math.exp(-14 * dt);
      ball.x += (level.hole.x - ball.x) * k;
      ball.y += (level.hole.y - ball.y) * k;
      ball.scale -= dt * 2.5;
      if (ball.scale <= 0.1) ball = null;
      dirty = true;
    } else if (mode === "settle") {
      if (shot.result === "water") ball.scale = Math.max(0, ball.scale - dt * 3);
      if (now > settleUntil) resetBall();
      dirty = true;
    }
    if (mode === "won" && settleUntil && now > settleUntil) {
      settleUntil = 0;
      showWin();
    }
    if (confetti.length) {
      confetti = stepConfetti(confetti, dt);
      dirty = true;
    }
  }
  if (dirty) {
    dirty = false;
    if (fieldDirty) drawField(level, objects);
    fieldDirty = false;
    drawFrame({
      level,
      objects: drag?.moved ? objects.filter((o) => o !== drag.object) : objects,
      drag: drag?.moved && !drag.covered ? drag : null,
      shot,
      pathAlpha: mode === "aim" ? 0.95 : mode === "shoot" ? 0.35 : 0,
      ball,
      confetti,
    });
  }
  requestAnimationFrame(frame);
}

showTitle();
requestAnimationFrame(frame);
