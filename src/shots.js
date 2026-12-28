// Learns your own shots from short recordings of your arm. Small enough to train in the browser.
export const RALLY = ['drive-f', 'drive-b', 'chop-f', 'chop-b', 'smash-f', 'smash-b'];
export const SERVES = ['serve', 'serve-spin', 'serve-fast'];
export const SHOTS = {
  'drive-f': { name: 'Forehand', how: 'Start with your hand out to your playing side. Drive across your body at a normal, relaxed speed.' },
  'drive-b': { name: 'Backhand', how: 'Start with your hand in front of your chest. Push outward at a normal, relaxed speed.' },
  'chop-f': { name: 'Forehand chop', how: 'Start high on your playing side. Slice downward.' },
  'chop-b': { name: 'Backhand chop', how: 'Start high, near your opposite shoulder. Slice downward.' },
  'smash-f': { name: 'Forehand smash', how: 'Start high and wide on your playing side. Hit across your body as hard as you would in a real point.' },
  'smash-b': { name: 'Backhand smash', how: 'Start with your hand across your body. Whip it outward, hard.' },
  serve: { name: 'Normal serve', how: 'A calm, easy serve, the way you would start a friendly rally.' },
  'serve-spin': { name: 'Spin serve', how: 'Brush under or around the ball, the way you would to make it curve.' },
  'serve-fast': { name: 'Fast serve', how: 'A quick, flat serve, hit hard.' },
};
export const KEEP = 40; // recordings kept per shot; the oldest are replaced
const BEFORE = 0.3, AFTER = 0.3, STEP = 0.05, HIDDEN = 32;
const STAGES = [0.07, 0.11, 0.16, 0.22, 0.3]; // the game must decide mid-swing, so practise on unfinished ones

/** log: [{t, x, y, z, ex, ey}]. side -1 is left-handed: mirrored so both hands share one description. */
export function clip(log, t0, side) {
  return log.filter((s) => s.t > t0 - BEFORE - 0.12 && s.t < t0 + AFTER + 0.08).map((s) => [s.t - t0, s.x * side, s.y, s.z, s.ex * side, s.ey].map((v) => +v.toFixed(3)));
}

/** Describe a swing using only what had been seen `seen` seconds after it began. */
export function features(pts, seen, ref = 15) {
  const known = pts.filter((p) => p[0] <= seen + 1e-6);
  if (known.length < 4) return null;
  const at = (t) => {
    if (t >= known.at(-1)[0]) return known.at(-1);
    const i = known.findIndex((p) => p[0] >= t); if (i <= 0) return known[0];
    const a = known[i - 1], b = known[i], f = (t - a[0]) / (b[0] - a[0] || 1); return a.map((v, k) => v + (b[k] - v) * f);
  };
  const out = [Math.min(seen, AFTER) / AFTER]; let prev = null, top = 0;
  for (let t = -BEFORE; t <= AFTER + 1e-6; t += STEP) {
    const p = at(t); out.push(p[1], p[2], p[3] * 0.3, p[4] * 2, p[5] * 2);
    if (prev) { const dx = (p[1] - prev[1]) / STEP / ref, dy = (p[2] - prev[2]) / STEP / ref; out.push(dx, dy); top = Math.max(top, Math.hypot(dx, dy)); }
    prev = p;
  }
  out.push(top * 1.5); return out;
}

export function classify(m, x) {
  const n = x.length, h = new Float64Array(HIDDEN), o = [];
  for (let j = 0; j < HIDDEN; j++) { const r = j * (n + 1); let s = m.W1[r + n]; for (let i = 0; i < n; i++) s += (m.W1[r + i] * (x[i] - m.mean[i])) / m.std[i]; h[j] = Math.tanh(s); }
  for (let k = 0; k < m.names.length; k++) { const r = k * (HIDDEN + 1); let s = m.W2[r + HIDDEN]; for (let j = 0; j < HIDDEN; j++) s += m.W2[r + j] * h[j]; o.push(s); }
  const top = Math.max(...o), e = o.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b), p = e.map((v) => v / sum), best = p.indexOf(Math.max(...p));
  return { id: m.names[best], confidence: p[best], p, h };
}

/** samples: [{shot, pts}] */
export function fit(samples, ref, { epochs = 26, copies = 3, rate = 0.004 } = {}) {
  const names = [...new Set(samples.map((s) => s.shot))].sort(), data = [], rand = (a) => (Math.random() - 0.5) * 2 * a;
  const count = Object.fromEntries(names.map((n) => [n, samples.filter((s) => s.shot === n).length])), most = Math.max(...Object.values(count));
  for (const s of samples) {
    // Fewer recordings of a shot get more varied copies, so no shot dominates.
    const times = Math.max(1, Math.round((copies * Math.min(most, 24)) / count[s.shot]));
    for (let c = 0; c < times; c++) for (const seen of STAGES) {
      const dt = c ? rand(0.03) : 0, k = 1 + (c ? rand(0.09) : 0), ox = c ? rand(0.08) : 0, oy = c ? rand(0.08) : 0;
      const x = features(s.pts.map((p) => [p[0] + dt, p[1] * k + ox, p[2] * k + oy, p[3], p[4] * k, p[5] * k]), seen + rand(0.02), ref);
      if (x) data.push({ x, y: names.indexOf(s.shot), w: 0.5 + seen });
    }
  }
  const n = data[0].x.length, mean = new Array(n).fill(0), std = new Array(n).fill(0);
  for (const d of data) for (let i = 0; i < n; i++) mean[i] += d.x[i] / data.length;
  for (const d of data) for (let i = 0; i < n; i++) std[i] += (d.x[i] - mean[i]) ** 2 / data.length;
  const m = { names, mean, std: std.map((v) => Math.sqrt(v) + 0.05), W1: Array.from({ length: HIDDEN * (n + 1) }, () => rand(0.12)), W2: Array.from({ length: names.length * (HIDDEN + 1) }, () => rand(0.12)) };
  const opt = [m.W1, m.W2].map((w) => ({ w, g: new Float64Array(w.length), a: new Float64Array(w.length), b: new Float64Array(w.length) })), [g1, g2] = opt.map((o) => o.g), order = data.map((_, i) => i), z = new Float64Array(n);
  let t = 0;
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    for (let b = 0; b < order.length; b += 24) {
      const size = Math.min(24, order.length - b);
      for (let q = b; q < b + size; q++) {
        const { x, y, w } = data[order[q]], { p, h } = classify(m, x), back = new Float64Array(HIDDEN);
        for (let i = 0; i < n; i++) z[i] = (x[i] - m.mean[i]) / m.std[i];
        for (let k = 0; k < p.length; k++) { const d = ((p[k] - (k === y ? 1 : 0)) * w) / size, r = k * (HIDDEN + 1); for (let j = 0; j < HIDDEN; j++) { g2[r + j] += d * h[j]; back[j] += d * m.W2[r + j]; } g2[r + HIDDEN] += d; }
        for (let j = 0; j < HIDDEN; j++) { const d = back[j] * (1 - h[j] * h[j]), r = j * (n + 1); for (let i = 0; i < n; i++) g1[r + i] += d * z[i]; g1[r + n] += d; }
      }
      t++; const c1 = 1 - 0.9 ** t, c2 = 1 - 0.999 ** t, lr = rate * (1 - (0.7 * e) / epochs);
      for (const o of opt) for (let i = 0; i < o.w.length; i++) { const g = o.g[i] + 6e-4 * o.w[i]; o.g[i] = 0; o.a[i] = 0.9 * o.a[i] + 0.1 * g; o.b[i] = 0.999 * o.b[i] + 0.001 * g * g; o.w[i] -= (lr * (o.a[i] / c1)) / (Math.sqrt(o.b[i] / c2) + 1e-8); }
    }
  }
  return m;
}
const squeeze = (m) => ({ ...m, ...Object.fromEntries(['mean', 'std', 'W1', 'W2'].map((k) => [k, m[k].map((v) => +v.toFixed(4))])) });

/** Test on swings held back from training (4 rounds), then train the model you play with on everything. */
export function learn(samples, ref) {
  const counts = {}, tagged = samples.map((s) => ({ ...s, fold: (counts[s.shot] = (counts[s.shot] ?? -1) + 1) % 4 })), score = {}, mixed = {};
  let early = 0, late = 0, total = 0;
  for (let f = 0; f < 4; f++) {
    const seen = tagged.filter((s) => s.fold !== f), m = fit(seen, ref, { epochs: 18, copies: 2 });
    for (const s of tagged) if (s.fold === f && s.shot !== 'other') {
      const a = features(s.pts, 0.1, ref), b = features(s.pts, 0.25, ref); if (!a || !b) continue;
      const full = classify(m, b).id; total++; early += classify(m, a).id === s.shot; late += full === s.shot;
      const r = (score[s.shot] ??= [0, 0]); r[1]++; if (full === s.shot) r[0]++; else (mixed[s.shot] ??= {})[full] = (mixed[s.shot][full] ?? 0) + 1;
    }
  }
  return { model: squeeze(fit(samples, ref)), early: early / total, accuracy: late / total, score, mixed };
}
