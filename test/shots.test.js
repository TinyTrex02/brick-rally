import test from 'node:test';
import assert from 'node:assert/strict';
import { learn, features, classify, clip, RALLY, SERVES } from '../src/shots.js';
const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
// from, to (hand relative to chest, in shoulder widths, for a right hand) and seconds taken
const PATH = { 'drive-f': [[1.6, -0.7], [-0.3, 0], 0.3], 'drive-b': [[-0.3, -0.5], [1.4, -0.1], 0.3], 'chop-f': [[1.3, 0.7], [0.8, -1.1], 0.28], 'chop-b': [[-0.4, 0.6], [0.3, -1.1], 0.28], 'smash-f': [[1.6, 0.6], [-0.5, -0.4], 0.16], 'smash-b': [[-0.6, 0.1], [1.7, 0.3], 0.16], serve: [[1, -0.8], [0.4, -0.3], 0.3], 'serve-spin': [[1.2, -0.3], [-0.2, -1.1], 0.24], 'serve-fast': [[1.5, -0.6], [-0.3, -0.2], 0.15], other: [[0, 0], [1.4, -0.6], 0.5] };
/** One swing by a person who is never quite consistent, seen at 30 fps through a noisy tracker. */
function swing(shot, wobble = 0.16) {
  const [a, b, d] = PATH[shot], j = () => g() * wobble, A = [a[0] + j(), a[1] + j()], B = [b[0] + j(), b[1] + j()], dur = d * (1 + g() * 0.12), log = [], lag = 0.02 + Math.random() * 0.03;
  for (let t = -0.45 + Math.random() / 30; t < 0.45; t += 1 / 30) { const k = ease((t + lag) / dur), x = A[0] + (B[0] - A[0]) * k + g() * 0.03, y = A[1] + (B[1] - A[1]) * k + g() * 0.03; log.push({ t: 10 + t, x, y, z: g() * 0.2, ex: x * 0.2 + g() * 0.015, ey: y * 0.15 - 0.1 + g() * 0.015 }); }
  return { shot, pts: clip(log, 10, 1) };
}
const many = (names, n) => names.flatMap((s) => Array.from({ length: n }, () => swing(s)));

for (const [title, names] of [['rally shots', RALLY], ['serves', SERVES]]) test(`one session of 8 swings each teaches the ${title}`, () => {
  const from = performance.now(), out = learn(many([...names, 'other'], 8), 15), fresh = many(names, 60);
  const at = (seen) => fresh.filter((s) => classify(out.model, features(s.pts, seen, 15)).id === s.shot).length / fresh.length;
  console.log(`${title}: reported ${(out.accuracy * 100).toFixed(0)}%, new swings ${[0.07, 0.1, 0.16, 0.25].map((s) => `${s * 1000}ms ${(at(s) * 100).toFixed(0)}%`).join(', ')}, trained in ${((performance.now() - from) / 1000).toFixed(1)} s, ${(JSON.stringify(out.model).length / 1024).toFixed(0)} KB`);
  assert.ok(at(0.25) > 0.88); assert.ok(at(0.1) > 0.75); assert.ok(Math.abs(at(0.25) - out.accuracy) < 0.14, 'the reported score should be honest');
});
test('left-handed swings are the mirror image', () => {
  const log = Array.from({ length: 20 }, (_, i) => ({ t: i / 30, x: i / 20, y: 0.1, z: 0, ex: 0.1, ey: 0 })), flipped = log.map((s) => ({ ...s, x: -s.x, ex: -s.ex }));
  assert.deepEqual(clip(log, 0.35, 1).flat().map(Math.abs), clip(flipped, 0.35, -1).flat().map(Math.abs)); assert.equal(clip(flipped, 0.35, -1).at(-1)[1], clip(log, 0.35, 1).at(-1)[1]);
});
