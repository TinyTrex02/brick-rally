let ctx, out, hiss;
export let muted = false;
export const mute = (m) => { muted = m; if (out) out.gain.value = m ? 0 : 1; if (m) speechSynthesis?.cancel(); };
export function unlock() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' }); out = ctx.createGain(); out.gain.value = muted ? 0 : 1; out.connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  ctx.resume();
}
function tone(freq, length, gain, type = 'sine', slide = 1, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + length); o.connect(g).connect(out); o.start(t); o.stop(t + length);
}
function noise(freq, length, gain, { q = 1, attack = 0.005, slide = 1 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = hiss; s.loop = true; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + length);
}
export const sound = {
  table: (v) => tone(1150, 0.05, Math.min(0.32, 0.06 + v * 0.03), 'triangle', 0.75),
  paddle: (p) => { tone(600 + p * 260, 0.07, 0.25 + p * 0.3, 'triangle', 0.6); noise(2400, 0.04, 0.2 + p * 0.3); },
  smash: () => { tone(150, 0.3, 0.6, 'sine', 0.35); noise(1400, 0.22, 0.6, { slide: 0.3 }); },
  swoosh: (p) => noise(700 + p * 900, 0.16, 0.1 + p * 0.12, { q: 2, attack: 0.05, slide: 1.8 }),
  streak: (n) => tone(523 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.min(n, 7)] / 12), 0.14, 0.09),
  net: () => tone(180, 0.12, 0.2, 'triangle', 0.6), floor: () => tone(420, 0.06, 0.08, 'triangle', 0.7),
  click: () => tone(760, 0.06, 0.16, 'square', 1.4), cue: () => tone(880, 0.12, 0.22),
  crowd: (big) => { noise(900, big ? 2.6 : 1.3, big ? 0.32 : 0.15, { q: 0.6, attack: 0.18 }); noise(1900, big ? 2.2 : 1, big ? 0.14 : 0.06, { q: 0.8, attack: 0.25 }); },
  aww: () => tone(240, 0.5, 0.1, 'triangle', 0.7),
  crumble: () => { for (let i = 0; i < 9; i++) setTimeout(() => noise(1200 + Math.random() * 2200, 0.05, 0.22, { q: 4 }), i * 55 + Math.random() * 40); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 0.14, 'triangle', 1, i * 0.1)),
};
export function say(text) {
  if (muted || !window.speechSynthesis) return;
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.12; u.volume = 0.8; u.lang = 'en-US'; speechSynthesis.speak(u);
}
