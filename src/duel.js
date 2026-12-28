// Two-computer play. Each player's own computer decides whether they hit the ball, so your swings
// never wait for the internet. Only shots, points and poses are sent.
import { Game, MODES } from './game.js';
import { predict, step, STEP } from './physics.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), flip = ([x, y, z]) => [-x, y, -z]; // across the net
const turn = (s) => (s === 'you' ? 'cpu' : 'you');
export const RULES = { label: 'Friend', early: 0.32, late: 0.22, assist: 0.75 };

/** Stands in for the computer opponent, moved by the other player. */
export class Remote {
  constructor(hand = 'Left') { this.side = hand === 'Left' ? 1 : -1; this.x = 0; this.goal = 0; this.body = null; this.pos = [0, 1, -1.6]; this.swing = 0; this.plan = null; }
  pose({ x, body }) { this.goal = -x; this.body = body; }
  read(ball, now) {
    const ok = predict(ball).filter((s) => s.bounces === 1 && s.p[2] < -0.3), s = ok.find((q) => q.p[2] <= -1.55) ?? ok.at(-1);
    this.plan = s ? { at: now + s.t, p: s.p } : null;
  }
  update(now, dt = STEP) {
    this.swing = Math.max(0, this.swing - dt * 3.5); this.x += (this.goal - this.x) * Math.min(1, dt * 14);
    const to = this.plan?.p ?? [this.x + this.side * 0.42, 1.05, -1.6]; this.pos = this.pos.map((v, i) => v + (to[i] - v) * Math.min(1, dt * 9));
    return false;
  }
}

export class Duel extends Game {
  constructor({ host, mode = 'quick', hand, theirHand, bias, emit, send }) {
    super({ mode: mode === 'practice' ? 'quick' : mode, hand, bias, emit, first: host ? 'you' : 'cpu', rules: RULES, cpu: new Remote(theirHand) });
    Object.assign(this, { send, rtt: 0.04, slip: 0, epoch: 0, nudge: [0, 0, 0] });
  }
  serveSpot() { return this.server === 'cpu' ? [this.cpu.x + this.cpu.side * 0.42, 1.08, -1.55] : super.serveSpot(); }
  theirServe() {} // arrives as a message

  /** While the ball is on its way to them, run it slightly slow so their reply lands on time. */
  advance() {
    if (this.nudge[0] || this.nudge[1] || this.nudge[2]) this.nudge = this.nudge.map((v) => (Math.abs(v) < 0.002 ? 0 : v * 0.965));
    if (this.rally.hitter === 'you') {
      this.slip += this.drag; if (this.slip >= 1) { this.slip -= 1; return null; }
    }
    return step(this.ball);
  }
  launch(side, shot) {
    const serve = this.phase === 'serve', p = [...this.ball.p];
    super.launch(side, shot);
    if (side !== 'you') return;
    const flight = this.cpu.plan ? this.cpu.plan.at - this.now : 0.7, lag = clamp(this.rtt, 0, 0.35);
    this.drag = lag / (flight + lag); if (this.cpu.plan) this.cpu.plan.at += lag;
    this.send({ t: 'hit', e: this.epoch, serve, p, v: shot.v, w: shot.w, kind: shot.kind, power: shot.power, quality: shot.quality });
  }
  /** Whoever the ball is flying toward decides how it ended. */
  finish(result) {
    if (this.rally.hitter === 'you') { this.phase = 'wait'; return; }
    this.send({ t: 'point', e: this.epoch, winner: result.winner && turn(result.winner), reason: result.reason, let: !!result.let });
    super.finish(result);
  }
  receive(m) {
    if (m.t === 'pose') { this.cpu.pose(m); return; }
    if (m.t === 'replay') { if (m.e > this.epoch && this.phase !== 'finished') { this.epoch = m.e; this.setup(); } return; }
    if (m.e !== this.epoch || this.phase === 'finished') return;
    if (m.t === 'hit') {
      if (m.serve) { if (this.phase === 'over' && this.after !== 'match') this.setup(); if (this.phase !== 'serve' || this.server !== 'cpu') return; }
      else if (!this.rally || this.rally.hitter !== 'you' || !['rally', 'wait'].includes(this.phase)) return;
      else { this.phase = 'rally'; this.rally.done = false; }
      const p = flip(m.p); this.nudge = this.ball.p.map((v, i) => clamp(v - p[i], -0.6, 0.6)); this.ball.p = p;
      this.cpu.swing = 1; this.cpu.plan = null; this.slip = 0;
      this.launch('cpu', { v: flip(m.v), w: flip(m.w), kind: m.kind, power: m.power, quality: m.quality });
    } else if (m.t === 'point' && this.rally?.hitter === 'you' && ['rally', 'wait'].includes(this.phase)) {
      super.finish(m.let ? { let: true } : { winner: m.winner, reason: m.reason });
    }
  }
  replay() { this.epoch++; this.send({ t: 'replay', e: this.epoch }); this.setup(); }
}

/** Never trust what arrives over the network: keep only known fields with sane values. */
export function clean(m) {
  if (!m || typeof m !== 'object') return null;
  const num = (v, lim) => (Number.isFinite(v) ? clamp(v, -lim, lim) : null), vec = (a, lim) => { if (!Array.isArray(a) || a.length !== 3) return null; const o = a.map((v) => num(v, lim)); return o.includes(null) ? null : o; };
  const word = (v, list, or) => (list.includes(v) ? v : or), e = num(m.e, 1e6) ?? 0;
  if (m.t === 'hit') { const p = vec(m.p, 5), v = vec(m.v, 40), w = vec(m.w, 400); return p && v && w && { t: 'hit', e, serve: !!m.serve, p, v, w, kind: word(m.kind, ['drive', 'topspin', 'backspin', 'smash', 'serve'], 'drive'), power: clamp(num(m.power, 1) ?? 0.4, 0, 1), quality: clamp(num(m.quality, 1) ?? 1, 0, 1) }; }
  if (m.t === 'point') return m.let === true ? { t: 'point', e, let: true } : ['you', 'cpu'].includes(m.winner) ? { t: 'point', e, let: false, winner: m.winner, reason: String(m.reason ?? '').slice(0, 20) } : null;
  if (m.t === 'pose') { const x = num(m.x, 2); if (x === null) return null; const L = vec(m.L, 1.2), R = vec(m.R, 1.2); return { t: 'pose', x, body: L && R ? { Left: { hand: L }, Right: { hand: R }, tilt: num(m.tilt, 0.6) ?? 0 } : null }; }
  if (m.t === 'hello') return { t: 'hello', v: num(m.v, 1e4) ?? 0, name: String(m.name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 14) || 'Friend', hand: word(m.hand, ['Left', 'Right'], 'Right'), mode: word(m.mode, Object.keys(MODES), 'quick') };
  if (m.t === 'ping' || m.t === 'pong') return { t: m.t, at: num(m.at, 1e12) ?? 0 };
  if (m.t === 'replay') return { t: 'replay', e };
  if (['ready', 'pause', 'bye'].includes(m.t)) return { t: m.t };
  return null;
}
