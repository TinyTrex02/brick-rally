import test from 'node:test';
import assert from 'node:assert/strict';
import { SwingDetector } from '../src/swing.js';
const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

/** Play a list of moves [{at, dur, to:[x,y]}] through a noisy, laggy, frame-dropping camera. */
function run(moves, { fps = 30, noise = 0.025, drop = 0, blur = true, seconds = 3, ref } = {}) {
  const got = [], d = new SwingDetector({ ref, onSwing: (s) => got.push(s) });
  let sx = -0.8, sy = -1;
  for (let t = Math.random() / fps; t < seconds; t += 1 / fps) {
    let x = -0.8, y = -1;
    for (const m of moves) { const k = ease((t - m.at) / m.dur); x += (m.to[0] - x) * k; y += (m.to[1] - y) * k; }
    if (Math.random() < drop) continue;
    // the pose model smooths fast motion a little
    sx += (x - sx) * (blur ? 0.75 : 1); sy += (y - sy) * (blur ? 0.75 : 1);
    d.push({ t, x: sx + g() * noise, y: sy + g() * noise, z: g() * noise * 3 });
  }
  return got;
}
const rate = (n, f) => { let k = 0; for (let i = 0; i < n; i++) k += f() ? 1 : 0; return k / n; };

// Gentle swingers get a lower trigger from the warm-up, which every camera player does first.
test('finds swings in all directions, gentle (after warm-up) to hard', () => {
  for (const [name, to] of Object.entries({ across: [1.2, -0.3], outward: [-2, -0.6], up: [-0.4, 0.9], down: [-0.6, -2.2] })) for (const dur of [0.18, 0.28, 0.4]) {
    let late = 0, hits = 0;
    const r = rate(200, () => { const s = run([{ at: 1, dur, to }], { ref: dur > 0.3 ? 7 : 15 }); if (s.length >= 1) { hits++; late += s[0].t - 1; } return s.length === 1; });
    console.log(name, `${dur}s`, `found once ${(r * 100).toFixed(0)}%`, `start error ${(late / hits * 1000).toFixed(0)} ms`);
    assert.ok(r > 0.93, `${name} ${dur} ${r}`);
  }
});
test('still works when a fifth of frames drop out', () => assert.ok(rate(200, () => run([{ at: 1, dur: 0.28, to: [1.2, -0.3] }], { drop: 0.2 }).length >= 1) > 0.95));
test('standing, swaying and slowly moving the hand do not trigger', () => {
  const r = rate(200, () => run([{ at: 0.5, dur: 1.3, to: [0.6, 0.2] }], { noise: 0.03, ref: 10 }).length > 0);
  console.log(`false swings during slow movement: ${(r * 100).toFixed(1)}%`); assert.ok(r < 0.03);
});
test('a backswing then a swing counts the forward swing last, with its direction', () => {
  const r = rate(200, () => { const s = run([{ at: 1, dur: 0.25, to: [-1.8, -0.8] }, { at: 1.27, dur: 0.25, to: [1.2, -0.2] }]); return s.length && s.at(-1).dir[0] > 0.7; });
  assert.ok(r > 0.95, `${r}`);
});
test('harder swings give more power; warm-up adapts the trigger', () => {
  const p = (dur) => run([{ at: 1, dur, to: [1.2, -0.3] }], { noise: 0.01 })[0].power;
  assert.ok(p(0.16) > p(0.26) && p(0.26) > p(0.42));
  const d = new SwingDetector(); d.learn([5, 6, 7]); const soft = d.trigger; d.learn([14, 15, 18]); assert.ok(d.trigger > soft);
});
