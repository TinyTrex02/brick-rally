// Real table tennis dimensions, in metres, kilograms and seconds.
// x = right, y = up, z = toward the player. The net is at z = 0.
export const TABLE = { halfW: 0.7625, halfL: 1.37, y: 0.76, net: 0.1525, netHalfW: 0.915 };
export const R = 0.02;
export const STEP = 1 / 240;
const G = 9.81;
const DRAG = 0.112; // 0.5 * air density * Cd * area / mass for a 2.7 g, 40 mm ball
const MAGNUS = 0.0035;
const BOUNCE = 0.88;
const FRICTION = 0.25;
const TOP = TABLE.y + R;

export const makeBall = (p = [0, 1, 0], v = [0, 0, 0], w = [0, 0, 0]) => ({ p: [...p], v: [...v], w: [...w] });
export const cloneBall = (b) => makeBall(b.p, b.v, b.w);

/** Advance the ball one step. Returns 'table', 'net', 'floor' or null. */
export function step(b, dt = STEP) {
  const { p, v, w } = b;
  const speed = Math.hypot(...v);
  const ax = -DRAG * speed * v[0] + MAGNUS * (w[1] * v[2] - w[2] * v[1]);
  const ay = -G - DRAG * speed * v[1] + MAGNUS * (w[2] * v[0] - w[0] * v[2]);
  const az = -DRAG * speed * v[2] + MAGNUS * (w[0] * v[1] - w[1] * v[0]);
  v[0] += ax * dt; v[1] += ay * dt; v[2] += az * dt;
  const oy = p[1], oz = p[2];
  p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;

  const netTop = TABLE.y + TABLE.net;
  if (oz * p[2] <= 0 && oz !== p[2] && Math.abs(p[0]) < TABLE.netHalfW && p[1] < netTop + R && p[1] > TABLE.y - 0.05) {
    if (p[1] > netTop - R * 0.4) { // clips the tape and trickles over
      v[2] *= 0.55; v[1] = Math.abs(v[1]) * 0.3 + 0.5;
      p[1] = netTop + R;
    } else {
      v[2] *= -0.12; v[0] *= 0.3; v[1] *= 0.4;
      p[2] = Math.sign(oz || -v[2]) * R;
    }
    w[0] *= 0.4; w[1] *= 0.4; w[2] *= 0.4;
    return 'net';
  }

  if (v[1] < 0 && oy >= TOP && p[1] < TOP && Math.abs(p[0]) <= TABLE.halfW + R / 2 && Math.abs(p[2]) <= TABLE.halfL + R / 2) {
    const vn = -v[1];
    p[1] = TOP + (TOP - p[1]) * BOUNCE;
    v[1] = vn * BOUNCE;
    // Spin grips the table: topspin kicks forward, backspin holds up.
    const sx = v[0] + w[2] * R, sz = v[2] - w[0] * R;
    const slip = Math.hypot(sx, sz);
    if (slip > 1e-6) {
      const j = Math.min(FRICTION * (1 + BOUNCE) * vn, 0.4 * slip) / slip;
      v[0] -= sx * j; v[2] -= sz * j;
      w[0] += (1.5 / R) * sz * j; w[2] -= (1.5 / R) * sx * j;
    }
    return 'table';
  }

  if (p[1] < R) {
    p[1] = R; v[1] = Math.abs(v[1]) * 0.7; v[0] *= 0.8; v[2] *= 0.8;
    return 'floor';
  }
  return null;
}

/** Fly without collisions until falling through table height. */
function flight(p, v, w, maxT = 2.5) {
  const b = makeBall(p, v, w);
  let netY = null, t = 0;
  while (t < maxT) {
    const oy = b.p[1], oz = b.p[2];
    // The collision checks in step() are avoided by integrating high above the table.
    b.p[1] += 100;
    step(b);
    b.p[1] -= 100;
    t += STEP;
    if (netY === null && oz * b.p[2] <= 0 && oz !== b.p[2]) netY = b.p[1];
    if (b.v[1] < 0 && oy >= TOP && b.p[1] < TOP) break;
  }
  return { ball: b, t, netY };
}

/** Launch velocity that lands on (tx, tz) after about `time` seconds, including drag and spin. */
function aim(p, tx, tz, time, w) {
  const v = [(tx - p[0]) / time, (TOP - p[1]) / time + 0.5 * G * time, (tz - p[2]) / time];
  let f;
  for (let i = 0; i < 10; i++) {
    f = flight(p, v, w);
    const ex = tx - f.ball.p[0], ez = tz - f.ball.p[2], et = time - f.t;
    if (Math.hypot(ex, ez) < 0.01) break;
    v[0] += (ex / time) * 0.8; v[2] += (ez / time) * 0.8; v[1] += et * G * 0.4;
  }
  return { v, f, error: Math.hypot(tx - f.ball.p[0], tz - f.ball.p[2]) };
}

/** Solve a rally shot. Slows the shot until it clears the net. */
export function solveShot(p, target, time, w = [0, 0, 0], margin = 0.04) {
  let best = null;
  for (let t = time; t < 1.3; t *= 1.07) {
    const s = aim(p, target[0], target[1], t, w);
    best = { v: s.v, time: t, error: s.error };
    if (s.error < 0.06 && s.f.netY !== null && s.f.netY > TABLE.y + TABLE.net + R + margin) return best;
  }
  return best;
}

/** Solve a serve: bounce on the server's side, clear the net, land near depth. want: seconds until it lands on the far side. dir = -1 serves away from the player. */
export function solveServe(p, targetX, dir, pace = 0.5, w = [0, 0, 0], want = null) {
  const depth = 0.75 + pace * 0.35;
  let best = null;
  for (const z1 of [1.25, 1.1, 0.95, 0.8, 0.65]) {
    for (const time of [0.04, 0.05, 0.065, 0.08, 0.1, 0.12, 0.16, 0.2, 0.25, 0.3]) {
      const x1 = p[0] + (targetX - p[0]) * 0.35;
      const s = aim(p, x1, -dir * z1, time, w);
      if (s.error > 0.06) continue;
      const b = makeBall(p, s.v, w);
      const hits = [];
      let took = 0;
      for (let i = 0; i < 480 && hits.length < 2; i++) {
        const e = step(b);
        if (e === 'net' || e === 'floor') break;
        if (e === 'table') { hits.push([...b.p]); took = i * STEP; }
      }
      if (hits.length < 2 || hits[0][2] * dir > 0 || hits[1][2] * dir < 0) continue;
      if (want && (Math.abs(hits[1][2]) > 1.33 || Math.abs(hits[1][0]) > TABLE.halfW - 0.04)) continue;
      const cost = (want ? 3 * Math.abs(took - want) : 0) + Math.abs(Math.abs(hits[1][2]) - depth) + 0.3 * Math.abs(hits[1][0] - targetX);
      if (!best || cost < best.cost) best = { v: s.v, cost, landing: hits[1] };
    }
  }
  return best;
}

/** Path the ball will take, for the opponent and for the timing guide. */
export function predict(ball, seconds = 2.5) {
  const b = cloneBall(ball), path = [];
  let bounces = 0;
  for (let t = STEP; t < seconds; t += STEP) {
    const e = step(b);
    if (e === 'table') bounces++;
    path.push({ t, p: [...b.p], v: [...b.v], bounces });
    if (e === 'floor') break;
  }
  return path;
}
