// Small synthesized sound effects, in the style of Boson Basketball's SoundFX.
let ctx = null;
let muted = false;

export const setMuted = (m) => { muted = m; };

/** Browsers only allow audio after a user gesture, so call this from one. */
export function unlock() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!ctx && Ctx) ctx = new Ctx();
  if (ctx?.state === "suspended") ctx.resume();
}

function tone(from, to, dur, type = "sine", vol = 0.1, delay = 0) {
  if (muted || !ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur);
}

export const sfx = {
  launch: () => { tone(900, 300, 0.05, "square", 0.05); tone(240, 520, 0.12, "triangle", 0.08); },
  place: () => tone(150, 210, 0.14, "triangle", 0.12),
  remove: () => tone(260, 110, 0.1, "sine", 0.1),
  bounce: (speed) => tone(200 + speed * 35, 120 + speed * 15, 0.08, "triangle", 0.06 + speed * 0.005),
  splash: () => { tone(500, 90, 0.3, "sine", 0.12); tone(800, 200, 0.18, "triangle", 0.05, 0.08); },
  miss: () => tone(220, 130, 0.25, "triangle", 0.08),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.28, "triangle", 0.11, i * 0.09)),
};
