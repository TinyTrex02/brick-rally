import { predict, solveShot, solveServe, TABLE, STEP } from './physics.js';

// pace: seconds of flight. early/late: how far off your timing can be, in seconds.
// crack: how likely a strong, well-timed shot of yours is to beat them.
export const LEVELS = {
  easy:   { label: 'Easy',   name: 'Pip',   pace: 0.86, react: 0.28, speed: 2.0, miss: 0.12, crack: 0.48, scatter: 0.12, spin: 15,  place: 0.25, early: 0.42, late: 0.30, assist: 0.95 },
  medium: { label: 'Medium', name: 'Ruby',  pace: 0.70, react: 0.22, speed: 2.8, miss: 0.05, crack: 0.27, scatter: 0.11, spin: 50,  place: 0.50, early: 0.32, late: 0.23, assist: 0.80 },
  hard:   { label: 'Hard',   name: 'Bolt',  pace: 0.56, react: 0.16, speed: 3.8, miss: 0.03, crack: 0.20, scatter: 0.09, spin: 95,  place: 0.75, early: 0.24, late: 0.17, assist: 0.60 },
  pro:    { label: 'Pro',    name: 'Titan', pace: 0.45, react: 0.11, speed: 5.0, miss: 0.015, crack: 0.15, scatter: 0.06, spin: 140, place: 0.95, early: 0.18, late: 0.13, assist: 0.40 },
};
const HOME = [0, 0.98, -1.75];
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Opponent {
  constructor(level) { this.level = LEVELS[level]; this.pos = [...HOME]; this.plan = null; this.swing = 0; }

  /** Work out where and when to meet the player's shot. threat 0..1 is how good that shot was. */
  read(ball, now, threat = 0) {
    const inPlay = predict(ball).filter((s) => s.bounces === 1 && s.p[2] < -0.9 && s.p[1] > TABLE.y - 0.05);
    if (!inPlay.length) { this.plan = null; return; }
    const pick = inPlay.find((s) => s.v[1] <= 0 && s.p[2] <= -1.45) ?? inPlay.at(-1);
    const L = this.level;
    this.plan = { at: now + pick.t, from: now + L.react, p: pick.p, whiff: Math.random() < L.miss + L.crack * threat * threat };
  }
  /** Move. Returns true on the step where the opponent strikes the ball. */
  update(now, dt = STEP) {
    this.swing = Math.max(0, this.swing - dt * 3.5);
    const goal = this.plan ? (now >= this.plan.from ? this.plan.p : this.pos) : HOME;
    const d = goal.map((g, i) => g - this.pos[i]), len = Math.hypot(...d), move = Math.min(len, this.level.speed * dt);
    if (len > 1e-6) this.pos = this.pos.map((v, i) => v + (d[i] / len) * move);
    if (this.plan && now >= this.plan.at) {
      const { p, whiff } = this.plan;
      this.plan = null; this.swing = 1;
      return !whiff && Math.hypot(p[0] - this.pos[0], p[1] - this.pos[1], p[2] - this.pos[2]) < 0.16;
    }
    return false;
  }
  shot(ball, playerX = 0) {
    const L = this.level, away = playerX > 0 ? -1 : 1;
    const side = Math.random() < L.place ? away : -away;
    const tx = clamp(side * (0.08 + L.place * 0.42 * Math.random()) + gauss() * L.scatter, -0.95, 0.95);
    const pressure = Math.min(1, Math.hypot(...ball.w) / 250) * L.scatter;
    const spin = L.spin * (0.5 + Math.random() * 0.7), w = [Math.random() < 0.2 ? -spin * 0.6 : spin, 0, 0];
    const s = solveShot(ball.p, [tx, 0.92 + gauss() * L.scatter], L.pace * (0.92 + Math.random() * 0.2), w);
    return { v: s.v.map((c) => c * (1 + gauss() * pressure * 0.35)), w, power: 1 - L.pace };
  }
  serve(p) {
    const L = this.level, w = [L.spin * 0.4 * (Math.random() < 0.5 ? 1 : -1), 0, 0];
    this.swing = 1;
    const s = solveServe(p, (Math.random() * 2 - 1) * 0.5 * L.place, 1, 0.3 + L.place * 0.4, w);
    return s ? { v: s.v, w } : { v: solveServe(p, 0, 1, 0.4).v, w: [0, 0, 0] };
  }
}
