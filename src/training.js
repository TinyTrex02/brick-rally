// Stores your shot recordings and the models learned from them, separately for each hand.
import { RALLY, SERVES, SHOTS, KEEP, clip, features, classify } from './shots.js';
const NEED = 6, key = (hand) => `brick-rally-shots-${hand}`;
const okSample = (s) => (s.shot === 'other' || SHOTS[s.shot]) && Array.isArray(s.pts) && s.pts.length < 80 && s.pts.every((p) => Array.isArray(p) && p.length === 6 && p.every(Number.isFinite));

export class Training {
  constructor(hand) { this.load(hand); }
  load(hand) { this.hand = hand; this.side = hand === 'Left' ? -1 : 1; let d = {}; try { d = JSON.parse(localStorage.getItem(key(hand))) ?? {}; } catch { /* start fresh */ } this.samples = d.samples ?? []; this.rally = d.rally ?? null; this.serves = d.serves ?? null; }
  save() { try { localStorage.setItem(key(this.hand), JSON.stringify({ samples: this.samples, rally: this.rally, serves: this.serves })); return true; } catch { return false; } }
  add(shot, log, t0) {
    const pts = clip(log, t0, this.side); if (pts.length < 8) return false;
    this.samples.push({ shot, pts });
    const same = this.samples.filter((s) => s.shot === shot); if (same.length > (shot === 'other' ? KEEP * 2 : KEEP)) this.samples.splice(this.samples.indexOf(same[0]), 1);
    return true;
  }
  count(shot) { return this.samples.filter((s) => s.shot === shot).length; }
  missing(group) { return group.filter((s) => this.count(s) < NEED); }
  /** Learn each complete group in the background so the page stays responsive. */
  async learn(ref) {
    for (const [name, group] of [['rally', RALLY], ['serves', SERVES]]) {
      if (this.missing(group).length) continue;
      const others = this.count('other') >= NEED ? ['other'] : [], samples = this.samples.filter((s) => group.includes(s.shot) || others.includes(s.shot));
      const worker = new Worker(new URL('./train-worker.js', import.meta.url), { type: 'module' });
      try { this[name] = await new Promise((ok, no) => { worker.onmessage = ({ data }) => (data.ok ? ok(data.ok) : no(new Error(data.error))); worker.onerror = () => no(new Error('Training could not run')); worker.postMessage({ samples, ref }); }); this[name].ref = ref; } finally { worker.terminate(); }
    }
    return this.save();
  }
  read(log, t0, serving) {
    const m = serving ? this.serves : this.rally; if (!m || !log.length) return null;
    const x = features(clip(log, t0, this.side), Math.min(0.3, log.at(-1).t - t0), m.ref); return x && classify(m.model, x);
  }
  export() { return JSON.stringify({ app: 'brick-rally', hand: this.hand, samples: this.samples }); }
  import(text) { const d = JSON.parse(text), good = d.app === 'brick-rally' && Array.isArray(d.samples) ? d.samples.filter(okSample).slice(0, KEEP * 12) : []; if (!good.length) throw new Error('That file has no shot recordings in it.'); this.load(d.hand === 'Right' ? 'Right' : 'Left'); this.samples = good.map(({ shot, pts }) => ({ shot, pts })); this.rally = this.serves = null; return this.hand; }
  erase() { this.samples = []; this.rally = this.serves = null; this.save(); }
}
