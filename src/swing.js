// Finds swings in the motion of one arm. Distances are in shoulder widths, measured from the
// chest, so it works at any distance from the camera and ignores you stepping around.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class SwingDetector {
  constructor({ ref = 15, onSwing = () => {} } = {}) { this.onSwing = onSwing; this.setRef(ref); this.reset(); }
  /** ref is your normal swing speed. The trigger scales with it, so gentle and hard swingers both work. */
  setRef(ref) { this.ref = clamp(ref, 5, 30); this.trigger = clamp(this.ref * 0.33, 4.15, 6); }
  reset() { this.track = []; this.swing = null; this.speed = 0; this.endedAt = -1; }

  /** s: {t, x, y, z}. t is when the camera saw it. Returns the live swing or null. */
  push(s) {
    const prev = this.track.at(-1);
    if (prev && s.t <= prev.t) return this.swing;
    if (!prev || s.t - prev.t > 0.3) { this.track = [s]; this.finish(s.t); return null; }
    const dt = s.t - prev.t;
    const v = [(s.x - prev.x) / dt, (s.y - prev.y) / dt, (s.z - prev.z) / dt];
    // Depth from one camera is noisy, so it helps but never triggers a swing alone.
    const flat = Math.hypot(v[0], v[1]);
    const speed = Math.hypot(flat, Math.min(Math.abs(v[2]) * 0.4, flat));
    if (speed > 60) { // the tracker jumped to something else
      this.jumps = (this.jumps ?? 0) + 1;
      if (this.jumps > 2) { this.track = [s]; this.jumps = 0; }
      return this.swing;
    }
    this.jumps = 0;
    this.track.push({ ...s, v, speed });
    while (this.track[0].t < s.t - 0.6) this.track.shift();
    this.speed = speed;

    const w = this.swing;
    if (w) {
      const along = v[0] * w.dir[0] + v[1] * w.dir[1];
      if (along < -0.3 * speed && speed > this.trigger && s.t - w.t > 0.08) { // backswing turned into the real swing
        this.finish(s.t); this.begin(prev, s, speed);
      } else if (speed < this.trigger * 0.5 || s.t - w.t > 0.5) this.finish(s.t);
      else {
        w.peak = Math.max(w.peak, speed);
        const dx = s.x - w.from.x, dy = s.y - w.from.y, d = Math.hypot(dx, dy);
        if (d > 0.1) w.dir = [dx / d, dy / d];
        w.power = this.power(w.peak);
      }
    } else {
      // Speed over about two frames cancels camera noise. A very fast frame counts straight away.
      const back = this.track.findLast((q) => q.t <= s.t - 0.055) ?? prev;
      const moved = Math.hypot(s.x - back.x, s.y - back.y), steady = moved / (s.t - back.t);
      if ((steady > this.trigger && speed > this.trigger * 0.8 && moved > 0.24) || flat > this.trigger * 2.2) this.begin(steady > this.trigger ? back : prev, s, speed);
    }
    return this.swing;
  }
  power(peak) { return clamp((peak / this.ref - 0.35) / 1.15, 0, 1); }
  begin(prev, s, speed) {
    const dx = s.x - prev.x, dy = s.y - prev.y, d = Math.hypot(dx, dy) || 1;
    this.swing = { t: prev.t, from: { x: prev.x, y: prev.y }, dir: [dx / d, dy / d], peak: speed, power: this.power(speed * 1.25), live: true };
    this.onSwing(this.swing);
  }
  finish(t) { if (this.swing) { this.swing.live = false; this.swing.end = t; this.last = this.swing; this.swing = null; } }

  /** Learn from a few warm-up swings. */
  learn(peaks) { const a = [...peaks].sort((m, n) => m - n); this.setRef(a[Math.floor(a.length / 2)]); return this.ref; }
}
