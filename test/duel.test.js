import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel, clean } from '../src/duel.js';
import { solveServe, makeBall, step } from '../src/physics.js';
import { Game } from '../src/game.js';
const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** Two games joined by a delayed line, each played by an imperfect scripted human. */
function match({ delay = 0.03, jitter = 0.01, mode = 'quick', sd = 0.07, skip = 0.05, hands = ['Left', 'Right'] } = {}) {
  const wires = [[], []], sides = []; let time = 0, jumps = [], gaps = [];
  for (const i of [0, 1]) {
    let last = 0; const s = { plan: null };
    s.g = new Duel({ host: i === 0, mode, hand: hands[i], theirHand: hands[1 - i], bias: 0, send: (m) => { last = Math.max(last, time + delay + Math.random() * jitter); wires[1 - i].push({ at: last, m: JSON.parse(JSON.stringify(m)) }); },
      emit: (t, d) => { if (!s.g) return; if (t === 'hit') s.plan = d.side === 'cpu' && s.g.strike && Math.random() > skip ? s.g.strike.at - 0.05 + g() * sd : null; if (t === 'serve') s.plan = d.server === 'you' ? s.g.now + 1 : null; if (t === 'point') s.points = (s.points ?? 0) + 1; } });
    s.g.rtt = delay * 2; if (i === 0) s.plan = 1; sides.push(s);
  }
  for (; time < 1800 && sides.some((s) => s.g.phase !== 'finished'); time += 1 / 240) for (const i of [0, 1]) {
    const s = sides[i];
    while (wires[i][0]?.at <= time) { const m = clean(wires[i].shift().m); assert.ok(m); s.g.receive(m); if (m.t === 'hit' && !m.serve) jumps.push(Math.hypot(...s.g.nudge)); }
    if (s.plan && s.g.now >= s.plan + 0.08) { s.g.onSwing({ dir: [0.9, 0.2], power: Math.random(), peak: 9 }, 0.08); s.plan = null; }
    s.g.tick();
  }
  jumps.sort((a, b) => a - b); return { a: sides[0].g, b: sides[1].g, points: sides.map((s) => s.points), jump: jumps[jumps.length >> 1], jump90: jumps[(jumps.length * 0.9) | 0], time };
}
test('both computers always agree on the score and winner, from same-house to overseas delay', () => {
  for (const delay of [0.002, 0.03, 0.08, 0.16]) for (const mode of ['quick', 'match', 'best3']) for (let k = 0; k < 4; k++) {
    const { a, b, points } = match({ delay, mode, jitter: delay * 0.4 });
    assert.equal(a.phase, 'finished', `stuck at ${delay} ${mode}`); assert.equal(b.phase, 'finished');
    assert.notEqual(a.match.winner, b.match.winner); assert.equal(points[0], points[1]);
    assert.deepEqual([a.match.score.you, a.match.score.cpu, a.match.games.you], [b.match.score.cpu, b.match.score.you, b.match.games.cpu]);
  }
});
test('the ball barely jumps when a reply arrives', () => {
  for (const delay of [0.005, 0.04, 0.1]) { const r = match({ delay, mode: 'match' }); console.log(`one-way ${delay * 1000} ms: ball correction median ${(r.jump * 100).toFixed(1)} cm, 90th percentile ${(r.jump90 * 100).toFixed(1)} cm`); assert.ok(r.jump < 0.2); }
});
test('equal players win about equally often as host and guest', () => { let w = 0; for (let i = 0; i < 120; i++) w += match({ delay: 0.06 }).a.match.winner === 'you'; console.log(`host won ${w}/120`); assert.ok(w > 36 && w < 84); });
test('bad or hostile messages are dropped or limited', () => {
  for (const m of [null, 5, 'x', {}, { t: 'hit' }, { t: 'hit', p: [NaN, 0, 0], v: [0, 0, 0], w: [0, 0, 0] }, { t: 'point', winner: 'me' }, { t: 'pose', x: 'a' }]) assert.equal(clean(m) || null, null);
  assert.equal(clean({ t: 'hit', p: [0, 1, 1], v: [1e9, 0, 0], w: [0, 0, 0] }).v[0], 40); assert.equal(clean({ t: 'hello', name: '<img onerror=x>'.repeat(9) }).name.includes('<'), false);
});
test('a replay after a pause restarts the point on both sides', () => { const out = []; const a = new Duel({ host: true, hand: 'Left', theirHand: 'Left', send: (m) => out.push(m), emit() {} }), b = new Duel({ host: false, hand: 'Left', theirHand: 'Left', send() {}, emit() {} }); a.replay(); b.receive(clean(out[0])); assert.equal(a.epoch, b.epoch); assert.equal(b.phase, 'serve'); });
test('trained serves are legal and clearly different', () => {
  for (const hand of ['Left', 'Right']) { const pace = {};
    for (const shot of ['serve', 'serve-spin', 'serve-fast']) for (const x of [-0.5, 0, 0.5]) for (const dx of [-1, 0, 1]) {
      const game = new Game({ hand }); game.ball = makeBall([x, 1.08, 1.55]); const s = game.serveFrom([dx, 0], 0.5, shot), b = makeBall(game.ball.p, s.v, s.w), hits = []; let n = 0;
      assert.ok(s.w[1] || shot !== 'serve-spin', 'spin serve fell back'); while (hits.length < 2) { n++; const e = step(b); if (e) { assert.equal(e, 'table', `${shot} ${x} ${dx}`); hits.push(Math.sign(b.p[2])); } } assert.deepEqual(hits, [1, -1]); (pace[shot] ??= []).push(n / 240);
    }
    const mean = (k) => pace[k].reduce((a, b) => a + b) / pace[k].length; console.log(`${hand}: seconds to land: normal ${mean('serve').toFixed(2)}, spin ${mean('serve-spin').toFixed(2)}, fast ${mean('serve-fast').toFixed(2)}`);
    assert.ok(mean('serve-fast') < mean('serve') * 0.75); }
});
