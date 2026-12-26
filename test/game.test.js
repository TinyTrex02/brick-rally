import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBall, step, solveShot, solveServe, STEP, TABLE } from '../src/physics.js';
import { Match, Rally } from '../src/rules.js';
import { Game } from '../src/game.js';
import { LEVELS } from '../src/opponent.js';

const until = (b, type) => { for (let i = 0; i < 2000; i++) { const e = step(b); if (e) { assert.equal(e, type); return b; } } assert.fail('nothing hit'); };

test('bounce height matches the ITTF standard (30 cm drop -> 24-26 cm, allowing for simple model)', () => {
  const b = until(makeBall([0, TABLE.y + 0.32, 0.6]), 'table');
  let top = 0; for (let i = 0; i < 100; i++) { step(b); top = Math.max(top, b.p[1]); }
  const h = top - TABLE.y - 0.02;
  assert.ok(h > 0.21 && h < 0.26, `rebound ${h}`);
});

test('topspin dips and kicks forward, backspin floats and holds up', () => {
  const run = (w) => { const b = until(makeBall([0, 1.1, 1.3], [0, 1, -6], [w, 0, 0]), 'table'); return { z: b.p[2], vz: -b.v[2] }; };
  const top = run(-150), flat = run(0), back = run(150);
  assert.ok(top.z > flat.z && flat.z > back.z);
  assert.ok(top.vz > back.vz);
});

test('shots land where they are aimed at every pace and spin', () => {
  for (const time of [0.33, 0.45, 0.7]) for (const w of [-200, 0, 120]) for (const y of [0.85, 1.05, 1.3]) {
    const s = solveShot([0.3, y, 1.6], [-0.4, -1], time, [w, 0, 0]);
    const b = until(makeBall([0.3, y, 1.6], s.v, [w, 0, 0]), 'table');
    assert.ok(Math.hypot(b.p[0] + 0.4, b.p[2] + 1) < 0.15, `t=${time} w=${w} y=${y} landed ${b.p}`);
  }
});

test('serves are legal from anywhere the player can stand, both ways', () => {
  for (const dir of [-1, 1]) for (const x of [-0.7, 0, 0.7]) for (const y of [0.95, 1.1, 1.25]) for (const pace of [0, 0.5, 1]) {
    const s = solveServe([x, y, -dir * 1.5], 0.3, dir, pace);
    assert.ok(s, `no serve dir=${dir} x=${x} y=${y} pace=${pace}`);
    const b = makeBall([x, y, -dir * 1.5], s.v), hits = [];
    while (hits.length < 2) { const e = step(b); if (e) { assert.equal(e, 'table'); hits.push(Math.sign(b.p[2])); } }
    assert.deepEqual(hits, [-dir, dir]);
  }
});

test('scoring: win by two, serve swaps every two then every one at deuce', () => {
  const m = new Match({ target: 11 });
  const servers = []; for (let i = 0; i < 6; i++) { servers.push(m.server); m.award(i % 2 ? 'cpu' : 'you'); }
  assert.deepEqual(servers, ['you', 'you', 'cpu', 'cpu', 'you', 'you']);
  const d = new Match({ target: 11 }); d.score = { you: 10, cpu: 10 };
  const a = d.server; assert.equal(d.award('you'), 'point'); assert.notEqual(d.server, a);
  assert.equal(d.award('you'), 'match'); assert.equal(d.winner, 'you');
});

test('best of 3 needs two games', () => {
  const m = new Match({ target: 2, bestOf: 3 });
  assert.equal(m.award('you'), 'point'); assert.equal(m.award('you'), 'game');
  m.award('you'); assert.equal(m.award('you'), 'match');
});

test('rally rules', () => {
  const r = () => { const x = new Rally('you'); x.event('table', 1); x.event('table', -1); return x; };
  assert.ok(r().canHit('cpu')); assert.ok(!r().canHit('you'));
  assert.equal(r().event('table', -1).winner, 'you');
  assert.equal(r().event('floor', -2).reason, 'Ace');
  const own = r(); own.hit('cpu'); assert.equal(own.event('table', -1).winner, 'you');
  const out = r(); out.hit('cpu'); assert.deepEqual(out.event('floor', 3), { winner: 'you', reason: 'Out' });
  const l = new Rally('you'); l.event('table', 1); l.event('net', 0); assert.ok(l.event('table', -1).let);
  assert.equal(new Rally('you').event('table', -1).reason, 'Serve fault');
});

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** Scripted human: timing is off by about `sd` seconds, sometimes no swing at all, seen through 80 ms of camera lag. */
function play(level, points, { sd = 0.07, skip = 0.06, offset = 0, mode = 'practice' } = {}) {
  const g = new Game({ level, mode });
  let won = 0, total = 0, shots = 0, plan = null, best = 0;
  const reasons = {};
  g.emit = (t, d) => {
    if (t === 'point') { total++; if (d.winner === 'you') won++; best = Math.max(best, d.returns); const k = `${d.winner} ${d.reason}`; reasons[k] = (reasons[k] ?? 0) + 1; }
    if (t === 'hit') { shots++; if (d.side === 'cpu') plan = Math.random() < skip ? null : g.strike && g.strike.at - 0.05 + offset + gauss() * sd; }
    if (t === 'serve') plan = d.server === 'you' ? g.now + 1 : null;
  };
  if (g.server === 'you') plan = 1;
  for (let i = 0; g.phase !== 'finished' && total < points && i < 240 * 3600 * 4; i++) {
    if (plan && g.now >= plan + 0.08) { g.onSwing({ dir: [0.9, 0.2], power: Math.random(), peak: 9 }, 0.08); plan = null; }
    g.tick();
  }
  assert.ok(total === points || g.phase === 'finished', 'game stalled');
  return { won: +(won / total).toFixed(2), shots: +(shots / total).toFixed(1), best, bias: +g.bias.toFixed(3), reasons, g };
}

test('difficulty gets steadily harder, and easy is generous', () => {
  const res = Object.keys(LEVELS).map((l) => play(l, 400));
  res.forEach((r, i) => console.log(Object.keys(LEVELS)[i], r.won, 'shots', r.shots, 'best', r.best, JSON.stringify(r.reasons)));
  assert.ok(res[0].won > 0.6); assert.ok(res[3].won < 0.4);
  assert.ok(res[0].won > res[1].won && res[1].won > res[2].won && res[2].won > res[3].won);
});
test('better timing wins more points', () => assert.ok(play('hard', 400, { sd: 0.03, skip: 0 }).won > play('hard', 400, { sd: 0.12 }).won + 0.1));
test('the game adapts to someone who always swings late', () => { const r = play('medium', 100, { offset: 0.12, sd: 0.04 }); assert.ok(r.bias > 0.07, `bias ${r.bias}`); });
test('never swinging never hits', () => assert.equal(play('easy', 20, { skip: 1 }).best, 0));
test('full matches finish in every mode, with player serves', () => { for (const mode of ['quick', 'match', 'best3']) assert.ok(play('medium', 1e9, { mode }).g.match.winner); });
test('the opponent returns most gentle serves', () => {
  let serves = 0, back = 0; const g = new Game({ level: 'medium', mode: 'match' });
  Object.defineProperty(g, 'server', { get: () => 'you' });
  g.emit = (t, d) => { if (t === 'hit' && g.rally.shots === 1) serves++; if (t === 'hit' && g.rally.shots === 2) back++; if (t === 'point') g.match.score = { you: 0, cpu: 0 }; };
  for (let i = 0; serves < 80; i++) { if (g.phase === 'serve' && g.now - g.since > 0.8 && !g.swing) g.onSwing({ dir: [1, 0], power: 0.3 }, 0.08); g.tick(); }
  assert.ok(back / serves > 0.75, `${back}/${serves}`);
});
test('early and late swings go to opposite sides; hands mirror', () => {
  const aim = (hand, err) => { const g = new Game({ hand }); g.err = err; g.ball = makeBall([0, 1, 1.6]); g.me.stroke = 'forehand'; return g.shotFrom({ data: { dir: [1, 0], power: 0.4 } }).v[0]; };
  assert.ok(aim('Left', -0.2) > 0 && aim('Left', 0.2) < 0); assert.ok(aim('Right', -0.2) < 0 && aim('Right', 0.2) > 0);
});
