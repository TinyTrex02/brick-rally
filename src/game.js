import { makeBall, cloneBall, step, STEP, TABLE, predict, solveShot, solveServe } from './physics.js';
import { Match, Rally } from './rules.js';
import { Opponent, LEVELS } from './opponent.js';

export const MODES = {
  practice: { label: 'Endless rally', target: Infinity, bestOf: 1 },
  quick: { label: 'First to 5', target: 5, bestOf: 1 },
  match: { label: 'First to 11', target: 11, bestOf: 1 },
  best3: { label: 'Best of 3', target: 11, bestOf: 3 },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const IDEAL = -0.05; // a swing starting this long before the ball arrives is perfect

/**
 * Whole game state, with no graphics or camera, so it can be tested in Node.
 * Your player runs to the ball. You decide when to swing, how hard, and with what spin.
 */
export class Game {
  constructor({ level = 'easy', mode = 'quick', hand = 'Left', bias = 0, emit = () => {} } = {}) {
    Object.assign(this, { mode, hand, emit, bias, now: 0, best: 0, returns: 0, swing: null, strike: null });
    this.level = LEVELS[level];
    this.match = new Match(MODES[mode]);
    this.cpu = new Opponent(level);
    this.me = { x: 0, side: hand === 'Left' ? -1 : 1, stroke: 'forehand' };
    this.setup();
  }
  get server() { return this.mode === 'practice' ? 'cpu' : this.match.server; }

  setup() {
    this.phase = 'serve'; this.since = this.now; this.rally = null; this.strike = null; this.swing = null;
    this.cpu.plan = null;
    this.ball = makeBall(this.serveSpot());
    this.emit('serve', { server: this.server });
  }
  serveSpot() { return this.server === 'cpu' ? [this.cpu.pos[0], 1.0, -1.6] : [this.me.x + this.me.side * 0.42, 1.08, 1.55]; }

  /** A swing began `ago` seconds in the past (camera delay). `swing` keeps updating while it is live. */
  onSwing(swing, ago = 0) {
    this.swing = { data: swing, at: this.now - ago, used: false };
    if (this.phase === 'over' && this.missed && this.swing.at - this.missed < 0.7) { this.missed = null; this.emit('timing', { word: 'Too late' }); }
    else if (this.phase === 'rally' && this.strike && this.rally.hitter === 'cpu' && this.swing.at < this.strike.at - this.level.early + this.bias) this.emit('timing', { word: 'Too early' });
  }

  launch(side, shot) {
    this.ball.v = [...shot.v]; this.ball.w = [...shot.w];
    if (this.phase === 'serve') { this.rally = new Rally(side); this.phase = 'rally'; } else this.rally.hit(side);
    if (side === 'you') { this.strike = null; this.brief(shot.threat ?? 0); } else this.planStrike();
    this.emit('hit', { side, power: 0.4, ...shot, p: [...this.ball.p] });
  }
  /** The opponent reads the shot. On a serve, skip past the first bounce on your side. */
  brief(threat) {
    const b = cloneBall(this.ball);
    let skip = 0;
    if (this.rally.serving) while (skip < 1) { skip += STEP; if (step(b) === 'table') break; }
    this.cpu.read(b, this.now + skip, threat);
  }
  /** Decide where your player will meet the ball. */
  planStrike() {
    const need = this.rally.serving ? 2 : 1;
    const ok = predict(this.ball).filter((s) => s.bounces === need && s.p[2] > 0.3);
    const s = ok.find((q) => q.p[2] >= 1.55) ?? ok.at(-1);
    this.strike = s ? { at: this.now + s.t, p: s.p, from: this.now } : null;
    if (!s) return;
    // Prefer the forehand; switch to backhand when the ball is wide on the other side.
    this.me.stroke = s.p[0] * this.me.side > -0.28 ? 'forehand' : 'backhand';
  }

  shotFrom(sw, serve) {
    const { level: L, ball } = this, { dir, power } = sw.data;
    const window = this.err < 0 ? L.early : L.late, off = serve ? 0 : clamp(this.err / window, -1, 1);
    const quality = 1 - Math.abs(off), side = this.me.side;
    let kind = 'drive', top = 45 + power * 70;
    if (dir[1] > 0.72) { kind = 'topspin'; top = 130 + power * 70; }
    else if (dir[1] < -0.72) { kind = 'backspin'; top = -110; }
    else if (power > 0.78 && quality > 0.45) { kind = 'smash'; top = 70; }
    const w = [-top, 0, 0];
    if (serve) {
      const spin = [kind === 'backspin' ? 50 : -20, 0, 0], tx = clamp(-side * dir[0] * -0.3, -0.45, 0.45);
      const s = solveServe(ball.p, tx, -1, power, spin);
      return s ? { v: s.v, w: spin, kind: 'serve', power, quality: 1, threat: power * 0.25 } : { v: solveServe(ball.p, 0, -1, 0.4).v, w: [0, 0, 0], kind: 'serve', power, quality: 1, threat: 0 };
    }
    // Early pulls the ball across your body, late pushes it the other way (as in Wii Sports).
    const across = this.me.stroke === 'forehand' ? -side : side;
    const tx = clamp(across * (0.12 - off * 0.5), -0.6, 0.6);
    const time = kind === 'backspin' ? 0.8 : kind === 'smash' ? 0.34 : 0.72 - power * 0.26;
    const s = solveShot(ball.p, [tx, -(0.85 + power * 0.22)], time, w);
    const err = (1 - L.assist) * (0.01 + 0.07 * off * off) + 0.03 * Math.max(0, Math.abs(off) - 0.8);
    const threat = clamp(quality * (0.35 + power * 0.65) + (kind === 'smash' ? 0.2 : 0), 0, 1);
    return { v: s.v.map((c) => c * (1 + gauss() * err)), w, kind, power, quality, off, threat };
  }

  finish(result) {
    this.phase = 'over'; this.since = this.now; this.cpu.plan = null;
    this.missed = this.strike && this.rally.hitter === 'cpu' ? this.now : null;
    if (result.let) { this.after = 'point'; this.emit('let', {}); return; }
    this.best = Math.max(this.best, this.returns);
    this.after = this.mode === 'practice' ? 'point' : this.match.award(result.winner);
    this.emit('point', { ...result, after: this.after, returns: this.returns });
    this.returns = 0;
  }

  tick(ready = true) {
    this.now += STEP;
    if (this.phase === 'finished') return;
    const { ball, cpu, me } = this, cpuHits = cpu.update(this.now);
    // Your player runs to the ball, standing beside it on the correct side.
    const reach = me.stroke === 'forehand' ? 0.42 : -0.3;
    const goal = this.strike ? this.strike.p[0] - me.side * reach : this.phase === 'rally' ? -me.side * 0.2 : -me.side * 0.3;
    me.x += clamp(goal - me.x, -3.6 * STEP, 3.6 * STEP);

    if (this.phase === 'serve') {
      ball.p = this.serveSpot(); ball.v = [0, 0, 0]; ball.w = [0, 0, 0];
      const waited = this.now - this.since;
      if (this.server === 'cpu') { if (waited > 1.3 && ready) this.launch('cpu', cpu.serve(ball.p)); }
      else if (this.swing && this.swing.at - this.since > 0.6 && this.now - this.swing.at > 0.1) {
        const sw = this.swing; this.launch('you', this.shotFrom(sw, true)); sw.used = true;
      }
      return;
    }
    const event = step(ball);
    if (event) {
      this.emit('bounce', { type: event, p: [...ball.p], speed: Math.hypot(...ball.v) });
      const result = this.phase === 'rally' && this.rally.event(event, ball.p[2]);
      if (result) this.finish(result);
    }
    if (this.phase === 'over') {
      if (this.now - this.since > (this.after === 'point' ? 1.7 : 3.4)) {
        if (this.after === 'match') { this.phase = 'finished'; this.emit('finished', { winner: this.match.winner }); } else this.setup();
      }
      return;
    }
    if (cpuHits && this.rally.canHit('cpu')) this.launch('cpu', cpu.shot(ball, me.x));

    const sw = this.swing;
    if (sw && !sw.used && this.strike && this.now >= this.strike.at && this.rally.canHit('you')) {
      const err = sw.at - this.strike.at - IDEAL - this.bias;
      if (err > -this.level.early && err < this.level.late) {
        this.err = err; sw.used = true; this.returns++;
        // Everyone reacts, and every camera lags, a little differently: drift toward this player's rhythm.
        this.bias = clamp(this.bias + err * 0.12, -0.15, 0.15);
        this.launch('you', this.shotFrom(sw, false));
      }
    }
  }
}
export { TABLE };
