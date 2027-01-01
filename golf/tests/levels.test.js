import test from "node:test";
import assert from "node:assert/strict";
import { LEVELS } from "../js/levels.js";
import {
  CHARGE_R, METAL_R, buildSources, canPlace, force, potential, scoreShot, simulate,
} from "../js/physics.js";

test("there are ten holes and par never drops", () => {
  assert.equal(LEVELS.length, 10);
  for (let i = 1; i < 10; i++) assert.ok(LEVELS[i].par >= LEVELS[i - 1].par);
});

LEVELS.forEach((level, i) => {
  test(`hole ${i + 1} "${level.name}"`, () => {
    assert.notEqual(simulate(level, []).result, "hole", "must need at least one object");
    const objs = level.solution;
    assert.equal(objs.length, level.par);
    objs.forEach((o, k) => {
      assert.ok(canPlace(level, objs.filter((_, j) => j !== k), o.type, o.x, o.y), `object ${k} placement`);
    });
    const shot = simulate(level, objs);
    assert.equal(shot.result, "hole");
    assert.equal(scoreShot(level, shot, objs.length).stars, 3);
  });
});

test("force is the downhill gradient of the contoured potential", () => {
  const objs = [{ type: "plus", x: 300, y: 500 }, { type: "minus", x: 600, y: 700 }, { type: "metal", x: 420, y: 620 }];
  const src = buildSources({}, objs);
  const h = 0.01;
  for (const [x, y] of [[100, 100], [400, 480], [520, 800], [350, 700]]) {
    const f = force(src, x, y);
    assert.ok(Math.abs(f.x + (potential(src, x + h, y) - potential(src, x - h, y)) / (2 * h)) < 1e-5);
    assert.ok(Math.abs(f.y + (potential(src, x, y + h) - potential(src, x, y - h)) / (2 * h)) < 1e-5);
  }
});

test("metal adds no net charge, and does nothing to the field alone", () => {
  const metal = { type: "metal", x: 400, y: 600 };
  assert.equal(buildSources({}, [metal]).length, 0);
  const src = buildSources({}, [metal, { type: "plus", x: 550, y: 600 }]);
  assert.ok(Math.abs(src.slice(1).reduce((t, s) => t + s.q, 0)) < 1e-9);
});

test("objects cannot overlap or cover the green", () => {
  const level = LEVELS[0];
  const a = { type: "plus", x: 300, y: 700 };
  assert.equal(canPlace(level, [a], "metal", 300 + CHARGE_R + METAL_R, 700), false);
  assert.equal(canPlace(level, [], "plus", level.hole.x, level.hole.y), false);
  assert.equal(canPlace(level, [], "plus", -5, 700), false);
});

test("shorter paths and fewer objects score more", () => {
  const level = LEVELS[3];
  const score = (length, n) => scoreShot(level, { length }, n).total;
  assert.ok(score(900, 2) > score(1500, 2));
  assert.equal(score(900, 2) - score(900, 3), 150);
});
