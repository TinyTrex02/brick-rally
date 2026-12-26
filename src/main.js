import { Scene } from './scene.js';
import { CAST } from './figure.js';
import { Game, MODES } from './game.js';
import { LEVELS } from './opponent.js';
import { STEP } from './physics.js';
import { SwingDetector } from './swing.js';
import { BodyTracker } from './tracker.js';
import { sound, say, unlock, mute } from './audio.js';

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), clock = () => performance.now() / 1000;
const SAVE = 'brick-rally-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVE)) ?? {}; } catch { return {}; } })();
const prefs = { level: 'easy', mode: 'quick', hand: 'Left', muted: false, ref: null, bias: 0, ...saved };
const save = () => localStorage.setItem(SAVE, JSON.stringify(prefs));

const scene = new Scene($('view'));
let game = new Game({ hand: prefs.hand });
let state = 'menu', input = 'camera', body = null, bodyAt = -9, swingAnim = 0, slow = 1, slowUntil = 0, cancelled = false, onWarm = null;
const log = { samples: [], events: [] }; // last ~40 s of arm positions, only written to disk if you ask

/* ---------- body and swings ---------- */
const detector = new SwingDetector({ ref: prefs.ref ?? 15, onSwing: swung });
const tracker = new BodyTracker($('video'), (b, t) => {
  if (!b || b.shoulders < 0.4) return;
  body = b; bodyAt = clock();
  const arm = b[prefs.hand];
  detector.push({ t, x: arm.x, y: arm.y, z: arm.z });
  log.samples.push([t, arm.x, arm.y, arm.z, arm.visible, b.width, detector.speed].map((v) => +v.toFixed(3))); if (log.samples.length > 2400) log.samples.shift();
});
const seen = (within = 0.6) => clock() - bodyAt < within;
const track = (type, data = {}) => { log.events.push({ t: +clock().toFixed(3), type, ...data }); if (log.events.length > 400) log.events.shift(); };

function swung(swing) {
  const ago = clamp(clock() - swing.t, 0, 0.35);
  track('swing', { start: +swing.t.toFixed(3), dir: swing.dir.map((v) => +v.toFixed(2)), ago: +ago.toFixed(3) });
  if (state === 'warm') return onWarm?.(swing);
  if (state !== 'play') return;
  swingAnim = 1; sound.swoosh(swing.power); game.onSwing(swing, ago);
}

/* ---------- menu ---------- */
function cards(id, items, key) {
  for (const [value, title, sub, color] of items) {
    const b = document.createElement('button'); b.className = 'card'; b.dataset.dwell = '';
    if (color !== undefined) { const i = document.createElement('i'); i.style.setProperty('--c', `#${color.toString(16).padStart(6, '0')}`); b.append(i); }
    b.append(title); if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
    b.onclick = () => { prefs[key] = value; save(); unlock(); sound.click(); refresh(); if (key === 'level') scene.cpu.feel('happy', 1.4, clock()); };
    b.refresh = () => b.setAttribute('aria-pressed', prefs[key] === value); $(id).append(b);
  }
}
cards('levels', Object.entries(LEVELS).map(([k, v]) => [k, v.name, v.label, CAST[k].shirt]), 'level');
cards('modes', Object.entries(MODES).map(([k, v]) => [k, v.label]), 'mode');
let dressed = null;
function refresh() {
  document.querySelectorAll('.card').forEach((c) => c.refresh());
  $('hand').textContent = `Playing hand: ${prefs.hand.toLowerCase()}`; $('sound').textContent = `Sound: ${prefs.muted ? 'off' : 'on'}`; $('warm').hidden = !prefs.ref;
  if (dressed !== prefs.level) { dressed = prefs.level; scene.cpu.dress(CAST[prefs.level]); }
  mute(prefs.muted);
}
$('hand').onclick = () => { prefs.hand = prefs.hand === 'Left' ? 'Right' : 'Left'; prefs.bias = 0; detector.reset(); save(); refresh(); };
$('sound').onclick = () => { prefs.muted = !prefs.muted; save(); refresh(); };

function note(text, ms = 900) { const n = $('note'); n.textContent = text; n.classList.remove('show'); void n.offsetWidth; if (text) n.classList.add('show'); clearTimeout(note.t); if (ms) note.t = setTimeout(() => n.classList.remove('show'), ms); }
const hint = (text) => { if ($('hint').textContent !== text) $('hint').textContent = text; };
function show(name) {
  for (const id of ['menu', 'setup', 'result', 'hud']) $(id).hidden = id !== name && !(id === 'hud' && name === 'play');
  document.body.classList.toggle('guiding', name === 'setup'); hint('');
}
function toMenu() { state = 'menu'; note(''); scene.restore(); show('menu'); refresh(); }

/* ---------- getting ready ---------- */
const STOP = Symbol('cancelled');
const nap = async (ms) => { await new Promise((r) => setTimeout(r, ms)); if (cancelled) throw STOP; };
$('g-cancel').onclick = () => { cancelled = true; };
const guide = (title, text) => { if ($('g-title').textContent !== title) $('g-title').textContent = title; if ($('g-text').textContent !== text) $('g-text').textContent = text; };
const pips = (n, total) => { $('pips').replaceChildren(...Array.from({ length: total }, (_, i) => { const e = document.createElement('i'); if (i < n) e.className = 'on'; return e; })); };

async function camera() {
  if (tracker.running) return;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera here. Open http://localhost:5173 in Chrome.');
  guide('Starting the camera', 'Choose Allow if your browser asks. The first start takes a few seconds.');
  try { await tracker.start(); } catch (e) {
    tracker.stop();
    const why = { NotAllowedError: 'Camera access is blocked. Allow it from the address bar, and in System Settings under Privacy & Security, Camera.', NotFoundError: 'No camera was found.', NotReadableError: 'Another app is using the camera. Close it and try again.' };
    throw new Error(why[e.name] ?? `Body tracking could not start. Check your internet connection. (${e.message ?? e})`);
  }
  $('cam').hidden = false; if (cancelled) throw STOP;
}
/** Wait until the player is well placed, telling them exactly what to fix. */
async function position() {
  let good = 0;
  while (good < 1) {
    const h = prefs.hand.toLowerCase(), arm = body?.[prefs.hand];
    let say = null;
    if (!seen(0.5)) say = "I can't see you yet. Stand facing the camera with a light in front of you.";
    else if (body.width > 0.44) say = 'Too close. Take a step back.';
    else if (body.width < 0.09) say = 'Too far away. Come a little closer.';
    else if (body.chest.x < 0.2 || body.chest.x > 0.8) say = `Move to your ${body.chest.x < 0.2 ? 'right' : 'left'}, toward the middle.`;
    else if (!arm.inFrame || arm.visible < 0.5) say = `Hold your ${h} hand up in front of you, as if gripping a paddle.`;
    good = say ? 0 : good + 0.12; guide('Get in position', say ?? 'Perfect. Hold it there.');
    pips(Math.ceil(good * 5), 5); await nap(110);
  }
  sound.click();
}
/** Four real swings teach the game how hard this player swings. */
async function warmUp() {
  state = 'warm'; const peaks = [], NEED = 4; detector.setRef(10); // start sensitive
  const text = `Swing your ${prefs.hand.toLowerCase()} arm like you are hitting a ball. Pause between swings.`;
  guide('Warm up', text); pips(0, NEED);
  let last = 0;
  onWarm = (s) => { if (clock() - last < 0.7) return; last = clock(); sound.paddle(0.4); setTimeout(() => { peaks.push(s.peak); pips(peaks.length, NEED); }, 260); };
  const from = clock();
  while (peaks.length < NEED) { if (clock() - from > 15 && peaks.length < 2) guide('Warm up', 'Try a bigger, faster swing, and keep your whole arm in view.'); await nap(80); }
  onWarm = null; prefs.ref = detector.learn(peaks); prefs.bias = 0; save(); track('warm', { peaks: peaks.map((p) => +p.toFixed(1)), ref: prefs.ref });
  guide('Got it', 'The game now knows your swing.'); sound.win(); await nap(1100);
}
async function start({ rewarm = false } = {}) {
  unlock(); cancelled = false; state = 'setup'; $('error').textContent = ''; pips(0, 0); show('setup');
  try {
    await camera(); await position();
    if (!prefs.ref || rewarm) await warmUp();
    begin('camera');
  } catch (e) { onWarm = null; detector.setRef(prefs.ref ?? 15); toMenu(); if (e !== STOP) { console.error(e); $('error').textContent = e.message; } }
}
$('play').onclick = () => start(); $('warm').onclick = () => start({ rewarm: true }); $('mouse').onclick = () => { unlock(); begin('mouse'); };

/* ---------- playing ---------- */
function begin(kind) {
  input = kind; state = 'play'; bank = 0; scene.restore(); scene.lastWinner = null; show('play');
  scene.me.moodUntil = scene.cpu.moodUntil = 0;
  game = new Game({ level: prefs.level, mode: prefs.mode, hand: prefs.hand, bias: kind === 'camera' ? prefs.bias : 0, emit });
  $('n-cpu').textContent = prefs.mode === 'practice' ? 'Best' : LEVELS[prefs.level].name; $('n-you').textContent = prefs.mode === 'practice' ? 'Rally' : 'You';
  emit('serve', { server: game.server }); note('Ready', 900); say('Ready. Play!');
}
function score() {
  const p = game.mode === 'practice', m = game.match, g = (s) => (m.bestOf > 1 ? ` (${m.games[s]})` : '');
  $('s-you').textContent = p ? game.returns : m.score.you + g('you'); $('s-cpu').textContent = p ? game.best : m.score.cpu + g('cpu');
  $('serve-you').className = !p && game.server === 'you' ? 'on' : ''; $('serve-cpu').className = !p && game.server === 'cpu' ? 'on' : '';
}
const verb = () => (input === 'mouse' ? 'flick the mouse or press Space' : 'swing');
function emit(type, d) {
  const now = clock(); if (type !== 'bounce') track(type, { side: d.side ?? d.winner, reason: d.reason, kind: d.kind, off: d.off && +d.off.toFixed(2), word: d.word });
  if (type === 'serve') { score(); scene.path = []; hint(d.server === 'you' ? `Your serve: ${verb()}` : `${prefs.mode === 'practice' || !game.match || game.match.score.you + game.match.score.cpu < 2 ? `When the ring closes, ${verb()}` : ''}`); }
  else if (type === 'hit') {
    if (d.side === 'you') hint('');
    scene.impact(d.p, d.side === 'you' ? d.kind : 'drive', d.power); d.kind === 'smash' ? sound.smash() : null; sound.paddle(d.power);
    if (d.side === 'you') {
      if (d.kind !== 'serve') {
        const n = game.returns; if (game.mode === 'practice') score(); sound.streak(n - 1);
        $('streak').textContent = n >= 3 ? `${n} in a row` : '';
        const word = d.kind === 'smash' ? 'Smash!' : d.quality > 0.8 ? 'Perfect!' : d.kind === 'topspin' ? 'Topspin' : d.kind === 'backspin' ? 'Backspin' : d.off < -0.55 ? 'Early' : d.off > 0.55 ? 'Late' : 'Good';
        note(word, 520); if (d.kind === 'smash') { slow = 0.45; slowUntil = now + 0.32; $('flash').className = ''; void $('flash').offsetWidth; $('flash').className = 'go'; scene.cpu.feel('shock', 0.9, now); }
        if (n === 5 || (n && n % 10 === 0)) { scene.cheer = 0.8; sound.crowd(false); }
      }
      if (input === 'camera') { prefs.bias = game.bias; }
    } else scene.cpu.feel('focus', 1, now);
  } else if (type === 'timing') note(d.word, 600);
  else if (type === 'bounce') { if (d.type === 'table') { sound.table(d.speed); scene.burst([d.p[0], 0.77, d.p[2]], 2, 0.5, [0xffffff], 0.012, 1); } else sound[d.type](); }
  else if (type === 'let') note('Let');
  else if (type === 'point') {
    save(); const won = d.winner === 'you'; scene.lastWinner = d.winner; $('streak').textContent = ''; score(); hint('');
    const hold = d.after === 'match' ? 60 : 1.7; scene.me.feel(won ? 'happy' : 'sad', hold, now); scene.cpu.feel(won ? 'sad' : 'happy', hold, now);
    if (game.mode === 'practice') { note(d.returns ? `${d.returns} in a row` : 'Try again', 1300); if (d.returns >= 5) { scene.cheer = 1; sound.crowd(true); } scene.lastWinner = null; return; }
    if (won) { scene.cheer = 1; sound.crowd(d.after !== 'point'); } else sound.aww();
    if (d.after === 'point') { const { you, cpu } = game.match.score; note(won ? 'Your point!' : d.reason === 'Ace' ? 'Ace' : `${LEVELS[prefs.level].name}'s point`, 1300); say(game.server === 'you' ? `${you}, ${cpu}` : `${cpu}, ${you}`); }
    else {
      const over = d.after === 'match'; note(over ? (won ? 'You win!' : 'Game over') : won ? 'You take the game' : `${LEVELS[prefs.level].name} takes the game`, 2800); say(over ? (won ? 'Game, and match! You win!' : 'Game over.') : 'Game!');
      if (over) { scene.shatter(won ? 'cpu' : 'me'); sound.crumble(); if (won) { scene.confetti(); sound.win(); } }
    }
  } else if (type === 'finished') { const { you, cpu } = game.match.score; finish(d.winner === 'you' ? 'You win!' : `${LEVELS[prefs.level].name} wins`, `Final score ${you}–${cpu}.`); }
}
function finish(title, text) { state = 'result'; note(''); show('result'); $('r-title').textContent = title; $('r-text').textContent = `${text}${input === 'camera' ? ' Hold your hand over a button to choose it.' : ''}`; $('again').textContent = 'Play again'; $('report').hidden = input !== 'camera' || !import.meta.env.DEV; $('report').textContent = 'Save tracking report'; }
function pause() {
  if (state !== 'play') return;
  finish('Paused', 'Take a breather.'); state = 'paused'; $('again').textContent = 'Resume';
}
function resume() { state = 'play'; show('play'); if (game.phase === 'rally') game.setup(); else emit('serve', { server: game.server }); }
$('pause').onclick = pause; $('again').onclick = () => { sound.click(); if (state === 'paused') resume(); else begin(input); }; $('home').onclick = () => { sound.click(); toMenu(); };
$('report').onclick = async () => {
  const body = JSON.stringify({ when: new Date().toISOString(), fps: tracker.fps, latency: tracker.latency, cost: tracker.cost, ref: detector.ref, trigger: detector.trigger, bias: game.bias, level: prefs.level, ...log });
  try { const r = await fetch('/__report', { method: 'POST', headers: { 'content-type': 'application/json' }, body }); $('report').textContent = r.ok ? 'Saved to reports/last.json' : 'Could not save'; } catch { $('report').textContent = 'Could not save'; }
};
for (const id of ['play', 'mouse', 'pause', 'again', 'home']) $(id).dataset.dwell = '';

/* ---------- mouse and keyboard stand-in ---------- */
const flick = (dir, peak) => { if (input !== 'mouse' || state !== 'play') return; const p = clamp(peak, 0, 1); swingAnim = 1; sound.swoosh(p); game.onSwing({ dir, power: p, peak }, 0); };
let mouse = null, flicked = 0;
addEventListener('pointermove', (e) => {
  const t = clock();
  if (mouse && t > mouse.t) {
    const dx = (e.clientX - mouse.x) / innerWidth, dy = (mouse.y - e.clientY) / innerHeight, v = Math.hypot(dx, dy) / Math.max(0.004, t - mouse.t);
    if (v > 1.6 && t - flicked > 0.35) { flicked = t; const d = Math.hypot(dx, dy); flick([dx / d, dy / d], (v - 1.2) / 4); }
  }
  mouse = { x: e.clientX, y: e.clientY, t };
});
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && state === 'play') { e.preventDefault(); if (!e.repeat) flick([0.95, 0.2], 0.55); }
  if (e.key === 'Escape') state === 'paused' ? resume() : pause();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

/* ---------- choose buttons by holding your hand over them ---------- */
const cur = { x: innerWidth / 2, y: innerHeight / 2, on: null, since: 0 };
function cursor(dt) {
  const live = ['menu', 'paused', 'result'].includes(state) && tracker.running && seen(0.4), arm = live && body[prefs.hand], up = arm && arm.visible > 0.5 && arm.y > -1.25;
  $('cursor').hidden = !up;
  if (!up) { cur.on?.classList.remove('aim'); cur.on = null; return; }
  const side = prefs.hand === 'Left' ? -1 : 1, k = 1 - Math.exp(-dt * 11);
  cur.x += (clamp((arm.x - side * 0.85) / 2.3 + 0.5, 0.02, 0.98) * innerWidth - cur.x) * k; cur.y += (clamp(0.5 - (arm.y + 0.1) / 1.7, 0.02, 0.98) * innerHeight - cur.y) * k;
  $('cursor').style.transform = `translate(${cur.x}px, ${cur.y}px)`;
  const el = document.elementFromPoint(cur.x, cur.y)?.closest('[data-dwell]') ?? null;
  if (el !== cur.on) { cur.on?.classList.remove('aim'); el?.classList.add('aim'); cur.on = el; cur.since = clock(); }
  const f = el ? (clock() - cur.since) / 1.1 : 0; $('dwell').style.strokeDashoffset = 1 - clamp(f, 0, 1);
  if (f >= 1) { cur.since = clock() + 0.9; el.click(); }
}

/* ---------- camera preview ---------- */
const pen = $('overlay').getContext('2d'), BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24]];
function preview() {
  pen.clearRect(0, 0, 480, 360); const lm = tracker.landmarks, mine = prefs.hand === 'Left' ? 15 : 16;
  if (lm) {
    const x = (i) => (1 - lm[i].x) * 480, y = (i) => lm[i].y * 360; pen.lineCap = 'round'; pen.lineWidth = 9; pen.strokeStyle = '#ffcb2e';
    pen.beginPath(); for (const [a, b] of BONES) if (lm[a].visibility > 0.4 && lm[b].visibility > 0.4) { pen.moveTo(x(a), y(a)); pen.lineTo(x(b), y(b)); } pen.stroke();
    pen.fillStyle = detector.swing ? '#2fb457' : '#f23b2f'; pen.beginPath(); pen.arc(x(mine), y(mine), detector.swing ? 24 : 16, 0, 7); pen.fill();
  }
  $('stats').textContent = `${Math.round(tracker.fps)} fps, ${Math.round(tracker.latency)} ms delay`;
}

/* ---------- frame loop ---------- */
let last = performance.now(), bank = 0, frames = 0, level = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  if (clock() > slowUntil) slow = 1;
  if (state === 'play') {
    const present = input === 'mouse' || seen();
    if (!present) hint('Step back into view'); else if ($('hint').textContent === 'Step back into view') hint(game.phase === 'serve' && game.server === 'you' ? `Your serve: ${verb()}` : '');
    if (!present && clock() - bodyAt > 2.5) pause();
    bank += dt * slow; while (bank >= STEP && state === 'play') { game.tick(present); bank -= STEP; }
    level = Math.max(level - dt * 2.2, input === 'mouse' ? swingAnim * 0.7 : detector.speed / (detector.ref * 1.4));
    $('m-fill').style.height = `${clamp(level, 0, 1) * 100}%`; $('m-fill').className = level > detector.trigger / (detector.ref * 1.4) ? 'hot' : ''; $('m-line').style.bottom = `${(detector.trigger / (detector.ref * 1.4)) * 100}%`;
  }
  swingAnim = Math.max(0, swingAnim - dt * 3.4);
  scene.render(game, { menu: state === 'menu', body: input === 'camera' && state !== 'menu' && seen() ? body : null, hand: prefs.hand, time: now / 1000, dt, swingAnim, fire: game.returns >= 5 });
  cursor(dt); if (tracker.running && ++frames % 2 === 0) preview();
}
refresh(); show('menu'); requestAnimationFrame(frame);
if (import.meta.env.DEV) window.__br = { scene, tracker, detector, prefs, log, begin, pause, swung, frame, get game() { return game; }, get state() { return state; }, get body() { return body; } };
