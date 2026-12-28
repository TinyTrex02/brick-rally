import { Scene } from './scene.js';
import { CAST } from './figure.js';
import { Game, MODES } from './game.js';
import { LEVELS } from './opponent.js';
import { STEP } from './physics.js';
import { SwingDetector } from './swing.js';
import { BodyTracker } from './tracker.js';
import { Training } from './training.js';
import { RALLY, SERVES, SHOTS } from './shots.js';
import { Duel } from './duel.js';
import { Link, newCode, tidyCode } from './net.js';
import { sound, say, unlock, mute } from './audio.js';

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), clock = () => performance.now() / 1000;
const SAVE = 'brick-rally-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVE)) ?? {}; } catch { return {}; } })();
const prefs = { level: 'easy', mode: 'quick', hand: 'Left', muted: false, ref: null, bias: 0, name: '', ...saved };
const save = () => localStorage.setItem(SAVE, JSON.stringify(prefs));

const scene = new Scene($('view'));
let game = new Game({ hand: prefs.hand });
let state = 'menu', input = 'camera', body = null, bodyAt = -9, swingAnim = 0, slow = 1, slowUntil = 0, cancelled = false, onSwingSeen = null;
let link = null, rival = null, iAmReady = false, theyAreReady = false; // a friend on another computer
const training = new Training(prefs.hand), arms = []; // arms: the last second of arm positions, in camera time
const rivalName = () => rival?.name ?? LEVELS[prefs.level].name;
const log = { samples: [], events: [] }; // last ~40 s of arm positions, only written to disk if you ask

/* ---------- body and swings ---------- */
const detector = new SwingDetector({ ref: prefs.ref ?? 15, onSwing: swung });
const tracker = new BodyTracker($('video'), (b, t) => {
  if (!b || b.shoulders < 0.4) return;
  body = b; bodyAt = clock();
  const arm = b[prefs.hand];
  detector.push({ t, x: arm.x, y: arm.y, z: arm.z });
  arms.push({ t, x: arm.x, y: arm.y, z: arm.z, ex: arm.elbow[0], ey: arm.elbow[1] }); while (arms[0].t < t - 2.5) arms.shift();
  log.samples.push([t, arm.x, arm.y, arm.z, arm.visible, b.width, detector.speed].map((v) => +v.toFixed(3))); if (log.samples.length > 2400) log.samples.shift();
});
const seen = (within = 0.6) => clock() - bodyAt < within;
const track = (type, data = {}) => { log.events.push({ t: +clock().toFixed(3), type, ...data }); if (log.events.length > 400) log.events.shift(); };

function swung(swing) {
  const ago = clamp(clock() - swing.t, 0, 0.35);
  track('swing', { start: +swing.t.toFixed(3), dir: swing.dir.map((v) => +v.toFixed(2)), ago: +ago.toFixed(3) });
  if (state === 'warm') return onSwingSeen?.(swing);
  if (state !== 'play') return;
  swing.read = (serving) => training.read(arms, swing.t, serving);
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
  $('train').textContent = training.rally || training.serves ? 'Shot training' : 'Train my shots';
  $('hand').textContent = `Playing hand: ${prefs.hand.toLowerCase()}`; $('sound').textContent = `Sound: ${prefs.muted ? 'off' : 'on'}`; $('warm').hidden = !prefs.ref;
  if (dressed !== prefs.level) { dressed = prefs.level; scene.cpu.dress(CAST[prefs.level]); }
  mute(prefs.muted);
}
$('hand').onclick = () => { prefs.hand = prefs.hand === 'Left' ? 'Right' : 'Left'; prefs.bias = 0; detector.reset(); arms.length = 0; training.load(prefs.hand); save(); refresh(); };
$('sound').onclick = () => { prefs.muted = !prefs.muted; save(); refresh(); };

function note(text, ms = 900) { const n = $('note'); n.textContent = text; n.classList.remove('show'); void n.offsetWidth; if (text) n.classList.add('show'); clearTimeout(note.t); if (ms) note.t = setTimeout(() => n.classList.remove('show'), ms); }
const hint = (text) => { if ($('hint').textContent !== text) $('hint').textContent = text; };
function show(name) {
  for (const id of ['menu', 'setup', 'result', 'trainer', 'lobby', 'hud']) $(id).hidden = id !== name && !(id === 'hud' && name === 'play');
  document.body.classList.toggle('guiding', name === 'setup'); hint('');
}
function toMenu() { leave(); state = 'menu'; onSwingSeen = null; $('g-undo').hidden = $('g-done').hidden = true; note(''); scene.restore(); show('menu'); refresh(); }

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
  onSwingSeen = (s) => { if (clock() - last < 0.7) return; last = clock(); sound.paddle(0.4); setTimeout(() => { peaks.push(s.peak); pips(peaks.length, NEED); }, 260); };
  const from = clock();
  while (peaks.length < NEED) { if (clock() - from > 15 && peaks.length < 2) guide('Warm up', 'Try a bigger, faster swing, and keep your whole arm in view.'); await nap(80); }
  onSwingSeen = null; prefs.ref = detector.learn(peaks); prefs.bias = 0; save(); track('warm', { peaks: peaks.map((p) => +p.toFixed(1)), ref: prefs.ref });
  guide('Got it', 'The game now knows your swing.'); sound.win(); await nap(1100);
}
/** Camera, position and warm-up, then `next`. Anything going wrong leads back to the menu with a reason. */
async function prepare(next, rewarm = false) {
  unlock(); cancelled = false; state = 'setup'; $('error').textContent = ''; pips(0, 0); show('setup');
  try {
    await camera(); await position();
    if (!prefs.ref || rewarm) await warmUp();
    await next();
  } catch (e) { onSwingSeen = null; detector.setRef(prefs.ref ?? 15); toMenu(); if (e !== STOP) { console.error(e); $('error').textContent = e.message; } }
}
const start = (rewarm) => prepare(() => begin('camera'), rewarm);
$('play').onclick = () => start(); $('warm').onclick = () => start(true); $('mouse').onclick = () => { unlock(); begin('mouse'); };

/* ---------- shot training ---------- */
const ROUND = 4, title = (s) => SHOTS[s].name;
for (const [id, group] of [['t-rally', RALLY], ['t-serve', SERVES]]) for (const shot of group) {
  const b = document.createElement('button'), sub = document.createElement('small'); b.className = 'card'; b.dataset.dwell = ''; b.append(title(shot), sub);
  b.refresh = () => {
    const n = training.count(shot), r = (RALLY.includes(shot) ? training.rally : training.serves)?.score[shot], pct = r && Math.round((r[0] / r[1]) * 100);
    sub.textContent = !n ? 'Not recorded yet' : `${n} recorded${r ? `, ${pct}% right` : ''}`; b.classList.toggle('good', !!r && pct >= 80); b.classList.toggle('weak', !!r && pct < 80);
  };
  b.onclick = () => record([shot]); $(id).append(b);
}
function openTrainer(text) {
  state = 'trainer'; onSwingSeen = null; show('trainer'); refresh();
  const need = training.missing(RALLY).length, tips = [training.rally, training.serves].flatMap((m) => (m ? Object.entries(m.mixed) : [])).map(([s, w]) => { const [o, n] = Object.entries(w).sort((a, b) => b[1] - a[1])[0]; return { s, o, n }; }).filter((t) => t.n > 1 && SHOTS[t.o]).sort((a, b) => b.n - a.n);
  $('t-text').textContent = text ?? (tips.length ? `${title(tips[0].s)} is sometimes mistaken for ${title(tips[0].o).toLowerCase()}. Make the two look more different, or choose the card to record more.` : need ? 'Record each shot a few times and the game learns how you play it. About 3 minutes for rally shots.' : 'Your shots are used in every camera game. Choose a card to record more of one shot.');
}
/** Swings that come in one burst are one try: the hardest is the shot, weaker ones are the wind-up. */
function nextTry() {
  return new Promise((ok, no) => {
    let burst = []; onSwingSeen = (s) => { burst.push(s); sound.paddle(0.35); };
    const t = setInterval(() => {
      if (cancelled || nextTry.skip) { clearInterval(t); onSwingSeen = null; return cancelled ? no(STOP) : ok(null); }
      if (!burst.length || clock() - burst.at(-1).t < 0.75) return;
      clearInterval(t); onSwingSeen = null; const main = burst.reduce((a, b) => (b.peak > a.peak ? b : a)); ok({ main, others: burst.filter((s) => s !== main && s.peak < main.peak * 0.8) });
    }, 40);
  });
}
const record = (shots) => prepare(async () => {
  state = 'warm'; const added = [], plan = [...shots, ...shots]; $('g-undo').hidden = false; // two rounds, so each shot is recorded fresh and warmed up
  for (const [i, shot] of plan.entries()) {
    let n = 0; const head = `${title(shot)} (${i + 1} of ${plan.length})`; guide(head, SHOTS[shot].how); pips(0, ROUND); say(title(shot));
    $('g-undo').onclick = () => { if (!n) return; const k = added.pop(); training.samples.splice(-k, k); n--; pips(n, ROUND); };
    await nap(1500);
    while (n < ROUND) {
      const got = await nextTry(), before = training.samples.length;
      for (const o of got.others) training.add('other', arms, o.t);
      if (!training.add(shot, arms, got.main.t)) { training.samples.length = before; guide(head, 'Your arm went out of view. Try that one again.'); continue; }
      // If an old recording made way for a new one, the list did not grow by the number added.
      added.push(1 + got.others.length); n++; pips(n, ROUND); sound.streak(n); guide(head, SHOTS[shot].how);
    }
  }
  $('g-undo').hidden = true; pips(0, 0); guide('Learning your shots', 'This takes a few seconds.');
  const kept = await training.learn(prefs.ref ?? 15); refresh(); sound.win(); if (cancelled) throw STOP;
  const serves = shots.every((s) => SERVES.includes(s)); if (serves ? training.serves : training.rally) await tryOut(serves);
  openTrainer(kept ? undefined : 'Learned, but this browser would not store it. Use Save to a file to keep it.');
});
/** Swing freely and see what the game thinks each shot was. */
async function tryOut(serves) {
  nextTry.skip = false; $('g-done').hidden = false; $('g-done').onclick = () => { nextTry.skip = true; };
  guide('Try it out', `Play any ${serves ? 'serve' : 'shot'} and see if the game gets it right.`);
  for (;;) {
    const got = await nextTry(); if (!got) break;
    const r = training.read(arms, got.main.t, serves); guide(r && SHOTS[r.id] ? title(r.id) : 'Not sure', r && SHOTS[r.id] ? `${Math.round(r.confidence * 100)}% sure. Try another, or choose Done.` : 'That did not look like one of your shots. Try another.');
  }
  nextTry.skip = false; $('g-done').hidden = true;
}
$('train').onclick = () => openTrainer(); $('t-go').onclick = () => record(RALLY); $('t-serves').onclick = () => record(SERVES); $('t-home').onclick = toMenu;
$('t-save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([training.export()], { type: 'application/json' })); a.download = `brick-rally-shots-${prefs.hand.toLowerCase()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('t-load').onclick = () => $('t-file').click();
$('t-file').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try { if (file.size > 8e6) throw new Error('That file is too big.'); prefs.hand = training.import(await file.text()); save(); $('t-text').textContent = 'Learning your shots.'; await training.learn(prefs.ref ?? 15); openTrainer('Recordings loaded.'); }
  catch (err) { training.load(prefs.hand); openTrainer(err instanceof SyntaxError ? 'That is not a Brick Rally file.' : err.message); }
};
let eraseAt = 0;
$('t-erase').onclick = () => { if (clock() - eraseAt > 4) { eraseAt = clock(); $('t-erase').textContent = 'Click again to erase'; setTimeout(() => { $('t-erase').textContent = 'Erase training'; }, 4000); return; } eraseAt = 0; $('t-erase').textContent = 'Erase training'; training.erase(); openTrainer(); };

/* ---------- a friend on another computer ---------- */
const VERSION = 1, LIVE = 'https://tinytrex02.github.io/brick-rally/';
function lobby(view, head, text) { state = 'lobby'; show('lobby'); $('f-title').textContent = head; $('f-text').textContent = text; for (const v of ['form', 'share', 'ready']) $(`f-${v}`).hidden = v !== view; }
const lobbyForm = (text = 'Each of you needs a computer with a webcam.') => { lobby('form', 'Play with a friend', text); $('f-name').value = prefs.name; };
function leave() { const l = link; link = rival = null; iAmReady = theyAreReady = false; if (l) { l.send({ t: 'bye' }); l.close(); } $('ping').textContent = ''; dressed = null; }
function connect(code) {
  leave(); prefs.name = $('f-name').value.trim() || 'Player'; save(); unlock(); const hosting = !code; code ||= newCode();
  const mine = link = new Link({
    onOpen: ({ waiting }) => {
      if (link !== mine) return;
      if (!waiting) link.send({ t: 'hello', v: VERSION, name: prefs.name, hand: prefs.hand, mode: prefs.mode === 'practice' ? 'quick' : prefs.mode });
      else if (hosting) { const base = /^(localhost|127\.|\[::1)/.test(location.hostname) ? LIVE : location.origin + location.pathname; $('f-show').textContent = `${code.slice(0, 4)} ${code.slice(4)}`; $('f-copy').textContent = 'Copy link'; $('f-copy').onclick = async () => { try { await navigator.clipboard.writeText(`${base}#join=${code}`); $('f-copy').textContent = 'Copied'; } catch { $('f-copy').textContent = 'Copy the code instead'; } }; lobby('share', 'Send this to your friend', 'They open the link, or type this code. Keep this window open.'); }
    },
    onMessage: (m) => { if (link === mine) heard(m); },
    onClose: () => { if (link !== mine) return; const who = rival?.name ?? 'Your friend'; cancelled = true; toMenu(); $('error').textContent = `${who} left the game, or the connection dropped.`; },
    onError: (text) => { if (link !== mine) return; link = null; lobbyForm(text); },
  });
  lobby('', 'Connecting', 'One moment.'); hosting ? link.host(code) : link.join(code);
}
function heard(m) {
  if (m.t === 'hello') {
    if (rival) return; if (m.v !== VERSION) { leave(); return lobbyForm('You have different versions of the game. Both of you should reload the page.'); }
    rival = { name: m.name, hand: m.hand, mode: link.isHost ? (prefs.mode === 'practice' ? 'quick' : prefs.mode) : m.mode }; sound.win(); choose();
  } else if (!rival) return;
  else if (m.t === 'ready') { theyAreReady = true; if (state === 'lobby' && !iAmReady) $('f-text').textContent = `${rival.name} is ready and waiting for you.`; go(); }
  else if (m.t === 'bye') link.close(true);
  else if (m.t === 'pause') pause(true);
  else if (game instanceof Duel) { game.receive(m); if (m.t === 'replay' && state === 'paused') { state = 'play'; show('play'); emit('serve', { server: game.server }); } }
}
const choose = () => lobby('ready', `Connected to ${rival.name}`, `${MODES[rival.mode].label}. How do you want to play?`);
function ready(kind) { input = kind; iAmReady = true; link.send({ t: 'ready' }); if (!theyAreReady) lobby('', 'Ready', `Waiting for ${rival.name}.`); go(); }
function go() { if (!iAmReady || !theyAreReady) return; iAmReady = theyAreReady = false; begin(input); }
$('friend').onclick = () => { $('error').textContent = ''; lobbyForm(); }; $('f-create').onclick = () => connect();
$('f-join').onclick = () => { const code = tidyCode($('f-code').value); code.length === 8 ? connect(code) : ($('f-text').textContent = 'The code has 8 letters and numbers.'); };
$('f-code').onkeydown = (e) => { if (e.key === 'Enter') $('f-join').click(); };
$('f-camera').onclick = () => prepare(() => ready('camera')); $('f-mouse').onclick = () => { unlock(); ready('mouse'); }; $('f-cancel').onclick = () => toMenu();
addEventListener('pagehide', leave);
/** Your arms, about 30 times a second, so your friend sees you move. Positions only, never video. */
let posedAt = 0;
function sharePose() {
  if (!link || clock() - posedAt < 0.032) return; posedAt = clock();
  const near = (a) => a.map((v) => +v.toFixed(3)), b = input === 'camera' && seen() ? body : null;
  link.sendPose({ t: 'pose', x: +game.me.x.toFixed(3), ...(b && { L: near(b.Left.hand), R: near(b.Right.hand), tilt: +b.tilt.toFixed(3) }) });
  if (link.rtt !== null) { game.rtt = link.rtt / 1000; const text = `${Math.round(link.rtt)} ms to ${rival.name}`; if ($('ping').textContent !== text) $('ping').textContent = text; }
}

/* ---------- playing ---------- */
function begin(kind) {
  input = kind; state = 'play'; bank = 0; scene.restore(); scene.lastWinner = null; show('play');
  scene.me.moodUntil = scene.cpu.moodUntil = 0;
  const bias = kind === 'camera' ? prefs.bias : 0;
  if (rival) { scene.cpu.dress(CAST.friend); game = new Duel({ host: link.isHost, mode: rival.mode, hand: prefs.hand, theirHand: rival.hand, bias, emit, send: (m) => link?.send(m) }); }
  else { refresh(); game = new Game({ level: prefs.level, mode: prefs.mode, hand: prefs.hand, bias, emit }); }
  $('n-cpu').textContent = game.mode === 'practice' ? 'Best' : rivalName(); $('n-you').textContent = game.mode === 'practice' ? 'Rally' : 'You';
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
  if (type === 'serve') { score(); scene.path = []; hint(d.server === 'you' ? `Your serve: ${verb()}` : `${game.mode === 'practice' || !game.match || game.match.score.you + game.match.score.cpu < 2 ? `When the ring closes, ${verb()}` : ''}`); }
  else if (type === 'hit') {
    if (d.side === 'you') hint('');
    scene.impact(d.side === 'you' || rival ? d.kind : 'drive'); d.kind === 'smash' ? sound.smash() : null; sound.paddle(d.power);
    if (d.side === 'you') {
      if (d.kind !== 'serve') {
        const n = game.returns; if (game.mode === 'practice') score(); sound.streak(n - 1);
        $('streak').textContent = n >= 3 ? `${n} in a row` : '';
        const word = d.shot ? `${SHOTS[d.shot].name}${d.quality > 0.8 ? '!' : d.off < -0.55 ? ', early' : d.off > 0.55 ? ', late' : ''}` : d.kind === 'smash' ? 'Smash!' : d.quality > 0.8 ? 'Perfect!' : d.kind === 'topspin' ? 'Topspin' : d.kind === 'backspin' ? 'Backspin' : d.off < -0.55 ? 'Early' : d.off > 0.55 ? 'Late' : 'Good';
        note(word, 520); if (d.kind === 'smash') { if (!rival) { slow = 0.45; slowUntil = now + 0.32; } scene.cpu.feel('shock', 0.9, now); }
        if (n === 5 || (n && n % 10 === 0)) { scene.cheer = 0.8; sound.crowd(false); }
      }
      else if (d.shot) note(SHOTS[d.shot].name, 520);
      if (input === 'camera') { prefs.bias = game.bias; }
    } else scene.cpu.feel('focus', 1, now);
  } else if (type === 'timing') note(d.word, 600);
  else if (type === 'bounce') { if (d.type === 'table') sound.table(d.speed); else sound[d.type](); }
  else if (type === 'let') note('Let');
  else if (type === 'point') {
    save(); const won = d.winner === 'you'; scene.lastWinner = d.winner; $('streak').textContent = ''; score(); hint('');
    const hold = d.after === 'match' ? 60 : 1.7; scene.me.feel(won ? 'happy' : 'sad', hold, now); scene.cpu.feel(won ? 'sad' : 'happy', hold, now);
    if (game.mode === 'practice') { note(d.returns ? `${d.returns} in a row` : 'Try again', 1300); if (d.returns >= 5) { scene.cheer = 1; sound.crowd(true); } scene.lastWinner = null; return; }
    if (won) { scene.cheer = 1; sound.crowd(d.after !== 'point'); } else sound.aww();
    if (d.after === 'point') { const { you, cpu } = game.match.score; note(won ? 'Your point!' : d.reason === 'Ace' ? 'Ace' : `${rivalName()}'s point`, 1300); say(game.server === 'you' ? `${you}, ${cpu}` : `${cpu}, ${you}`); }
    else {
      const over = d.after === 'match'; note(over ? (won ? 'You win!' : 'Game over') : won ? 'You take the game' : `${rivalName()} takes the game`, 2800); say(over ? (won ? 'Game, and match! You win!' : 'Game over.') : 'Game!');
      if (over) { scene.shatter(won ? 'cpu' : 'me'); sound.crumble(); if (won) { scene.confetti(); sound.win(); } }
    }
  } else if (type === 'finished') { const { you, cpu } = game.match.score; finish(d.winner === 'you' ? 'You win!' : `${rivalName()} wins`, `Final score ${you}–${cpu}.`); }
}
function finish(title, text) { state = 'result'; note(''); show('result'); $('r-title').textContent = title; $('r-text').textContent = `${text}${input === 'camera' ? ' Hold your hand over a button to choose it.' : ''}`; $('again').textContent = 'Play again'; $('report').hidden = input !== 'camera' || !import.meta.env.DEV; $('report').textContent = 'Save tracking report'; }
let pausedAt = 0;
function pause(theirs = false) {
  if (state !== 'play' || (rival && game.phase === 'over' && game.after === 'match')) return;
  if (rival && !theirs) link.send({ t: 'pause' });
  finish('Paused', theirs ? `${rival.name} paused the game.` : 'Take a breather.'); state = 'paused'; pausedAt = clock(); $('again').textContent = 'Resume';
}
function resume() {
  if (rival && clock() - pausedAt < 0.6) return; // let any point already on its way arrive first
  state = 'play'; show('play'); if (rival) game.replay(); else if (game.phase === 'rally') game.setup(); else emit('serve', { server: game.server });
}
$('pause').onclick = () => pause(); $('again').onclick = () => { sound.click(); if (state === 'paused') resume(); else if (rival) ready(input); else begin(input); }; $('home').onclick = () => { sound.click(); toMenu(); };
$('report').onclick = async () => {
  const body = JSON.stringify({ when: new Date().toISOString(), fps: tracker.fps, latency: tracker.latency, cost: tracker.cost, ref: detector.ref, trigger: detector.trigger, bias: game.bias, level: prefs.level, ...log });
  try { const r = await fetch('/__report', { method: 'POST', headers: { 'content-type': 'application/json' }, body }); $('report').textContent = r.ok ? 'Saved to reports/last.json' : 'Could not save'; } catch { $('report').textContent = 'Could not save'; }
};
for (const id of ['play', 'mouse', 'pause', 'again', 'home', 'train', 'friend', 't-go', 't-serves', 't-home', 'f-camera', 'f-cancel']) $(id).dataset.dwell = '';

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
  const live = ['menu', 'paused', 'result', 'trainer', 'lobby'].includes(state) && tracker.running && seen(0.4), arm = live && body[prefs.hand], up = arm && arm.visible > 0.5 && arm.y > -1.25;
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
  if (state === 'play' && rival) sharePose();
  swingAnim = Math.max(0, swingAnim - dt * 3.4);
  scene.render(game, { menu: ['menu', 'trainer', 'lobby'].includes(state), body: input === 'camera' && state !== 'menu' && seen() ? body : null, hand: prefs.hand, time: now / 1000, dt, swingAnim, fire: game.returns >= 5 });
  cursor(dt); if (tracker.running && ++frames % 2 === 0) preview();
}
refresh(); show('menu'); requestAnimationFrame(frame);
const invite = tidyCode(new URLSearchParams(location.hash.slice(1)).get('join'));
if (invite.length === 8) { history.replaceState(null, '', location.pathname + location.search); lobbyForm('Type your name, then choose Join.'); $('f-code').value = invite; }
if (import.meta.env.DEV) window.__br = { training, arms, get link() { return link; }, get rival() { return rival; }, scene, tracker, detector, prefs, log, begin, pause, swung, frame, get game() { return game; }, get state() { return state; }, get body() { return body; } };
