import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TABLE, R } from './physics.js';
import { Figure, CAST, makePaddle, plastic } from './figure.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, rand = (a, b) => a + Math.random() * (b - a);
const BRICKS = [0xf23b2f, 0xffcb2e, 0x2f7df6, 0x2fb457, 0xff8a1f, 0xf4f4f4];
const TINT = { drive: 0xffffff, topspin: 0xffa21f, backspin: 0x4fc3ff, smash: 0xff3b2f, serve: 0xffffff };
const LONG = 14;
const m4 = new THREE.Matrix4(), col = new THREE.Color(), quat = new THREE.Quaternion(), eul = new THREE.Euler();

function canvasTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

export class Scene {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5)); r.shadowMap.enabled = true; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.92;
    const s = this.scene = new THREE.Scene();
    s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; s.environmentIntensity = 0.32;
    s.background = canvasTexture(8, 512, (g, w, h) => { const k = g.createLinearGradient(0, 0, 0, h); k.addColorStop(0, '#2a86e8'); k.addColorStop(0.6, '#8fd0ff'); k.addColorStop(1, '#d9f1ff'); g.fillStyle = k; g.fillRect(0, 0, w, h); });
    this.camera = new THREE.PerspectiveCamera(46, 1, 0.05, 60);
    this.camPos = V(-0.4, 1.5, 0.6); this.camLook = V(-0.7, 1, -2.1);
    s.add(new THREE.HemisphereLight(0xdff0ff, 0x4c8a4a, 0.62));
    const sun = new THREE.DirectionalLight(0xfff2d8, 2.3); sun.position.set(3.2, 6.5, 3.6); sun.target.position.set(0, 0, -0.4);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; sun.castShadow = true;
    s.add(sun, sun.target);
    this.ground(); this.table(); this.stands(); this.sky();

    this.cpu = new Figure(s, CAST.easy, 1); this.cpuPaddle = makePaddle(0x2456b8); s.add(this.cpuPaddle);
    this.me = new Figure(s, { shirt: 0x2f7df6, legs: 0x23242b, hair: 'tousled', hairColor: 0x4a2a14, number: '10' }, -1); this.me.root.scale.setScalar(0.9); this.myPaddle = makePaddle(); s.add(this.myPaddle);
    this.cpuX = 0.42; this.magnet = 0; this.cheer = 0; this.shake = 0; this.meStride = 0;

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R * 1.6, 28, 20), plastic(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.55 })); this.ball.castShadow = true;
    // A dark rim keeps the ball easy to see in front of the crowd.
    this.ball.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.95, 24, 16), new THREE.MeshBasicMaterial({ color: 0x1b2536, side: THREE.BackSide })));
    // One smooth streak behind the ball. No loose pieces that could be mistaken for a second ball.
    const streak = new THREE.BufferGeometry(), idx = []; for (let i = 0; i < LONG - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    streak.setIndex(idx); streak.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LONG * 6), 3)); streak.setAttribute('color', new THREE.BufferAttribute(new Float32Array(LONG * 8), 4));
    this.trail = new THREE.Mesh(streak, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.trail.frustumCulled = false; this.path = []; this.tint = 0xffffff;
    const ring = (a, b, o) => { const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 56), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: o, depthTest: false })); m.renderOrder = 5; m.visible = false; s.add(m); return m; };
    this.goal = ring(0.105, 0.125, 0.95); this.closing = ring(0.112, 0.128, 0.9);
    this.bits = Array.from({ length: 220 }, () => ({ life: 0, p: V(0, -5, 0), v: V(0, 0, 0), r: V(0, 0, 0), w: V(0, 0, 0), s: 0 }));
    this.bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.6, 0.6), plastic(0xffffff), 220); this.bitMesh.frustumCulled = false; this.bitMesh.castShadow = true;
    this.bits.forEach((_, i) => this.bitMesh.setColorAt(i, col.set(0xffffff)));
    s.add(this.ball, this.trail, this.bitMesh);
    const fit = () => { r.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.baseFov = this.camera.aspect < 1.2 ? 60 : 46; };
    addEventListener('resize', fit); fit();
  }

  instances(geo, list, cast = false) {
    const m = new THREE.InstancedMesh(geo, plastic(0xffffff), list.length);
    list.forEach(([x, y, z, c], i) => { m.setMatrixAt(i, m4.makeTranslation(x, y, z)); m.setColorAt(i, col.set(c)); });
    m.castShadow = cast; m.receiveShadow = true; this.scene.add(m); return m;
  }
  ground() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), plastic(0x37a34a, { roughness: 0.55 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; this.scene.add(g);
    const studs = []; for (let x = -3.1; x <= 3.15; x += 0.2) for (let z = -4; z <= 3.7; z += 0.2) studs.push([x, 0.015, z, 0x3cb152]);
    this.instances(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 10), studs);
    const wall = [], tops = [];
    const line = (n, f) => { for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) { const [x, z] = f(i + (row % 2) * 0.5); const c = BRICKS[(i * 3 + row * 2) % 5]; wall.push([x, 0.1 + row * 0.2, z, c]); if (row === 2) for (const k of [-0.1, 0.1]) tops.push([x + k, 0.615, z, c]); } };
    line(17, (i) => [-3.3 + i * 0.41, -4.25]);
    this.instances(new THREE.BoxGeometry(0.4, 0.192, 0.2), wall, true); this.instances(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 12), tops);
    const side = [], st = []; for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 18; i++) { const c = BRICKS[(i * 2 + row) % 5], z = -4 + (i + (row % 2) * 0.5) * 0.41; side.push([s * 3.45, 0.1 + row * 0.2, z, c]); if (row === 2) st.push([s * 3.45, 0.615, z, c]); }
    this.instances(new THREE.BoxGeometry(0.2, 0.192, 0.4), side, true); this.instances(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 12), st);
  }
  table() {
    const { halfW: w, halfL: l, y, net, netHalfW } = TABLE, g = new THREE.Group();
    const box = (sx, sy, sz, x, py, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, py, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    const white = plastic(0xffffff), blue = plastic(0x1668d8, { roughness: 0.38 });
    box(w * 2, 0.06, l * 2, 0, y - 0.03, 0, blue);
    for (const s of [-1, 1]) {
      box(0.022, 0.002, l * 2, s * (w - 0.011), y + 0.0006, 0, white); box(w * 2, 0.002, 0.022, 0, y + 0.0008, s * (l - 0.011), white);
      box(0.06, net + 0.05, 0.06, s * netHalfW, y + net / 2 - 0.01, 0, plastic(0xffcb2e));
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14), plastic(0xffcb2e)); knob.position.set(s * netHalfW, y + net + 0.025, 0); g.add(knob);
      for (const z of [-1, 1]) for (let i = 0; i < 4; i++) box(0.17, 0.168, 0.17, s * 0.55, 0.087 + i * 0.174, z * 0.98, plastic(i % 2 ? 0xffcb2e : 0xf23b2f));
    }
    box(0.005, 0.002, l * 2, 0, y + 0.0006, 0, white); box(netHalfW * 2, 0.016, 0.01, 0, y + net - 0.008, 0, white);
    const tex = canvasTexture(32, 32, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(0, 0, 32, 32); }); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(60, 5);
    const n = new THREE.Mesh(new THREE.PlaneGeometry(netHalfW * 2, net), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.75, side: THREE.DoubleSide })); n.position.set(0, y + net / 2, 0); g.add(n);
    this.scene.add(g);
  }
  stands() {
    const steps = [], fans = this.fans = [];
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 26; i++) { const x = (i - 12.5) * 0.52; steps.push([x, 0.35 + row * 0.36, -5 - row * 0.62, row % 2 ? 0xcfd6df : 0xe9edf2]); if (Math.random() < 0.93) fans.push({ x: x + rand(-0.05, 0.05), y: 0.53 + row * 0.36, z: -4.98 - row * 0.62 }); }
    }
    this.instances(new THREE.BoxGeometry(0.515, 0.36, 0.62), steps);
    const face = canvasTexture(512, 128, (g, w, h) => { g.fillStyle = '#ffcb2e'; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = '#17130f'; g.lineWidth = 6; g.lineCap = 'round'; for (const x of [-22, 22]) { g.beginPath(); g.arc(128 + x, 52, 8, 0, 7); g.fill(); } g.beginPath(); g.arc(128, 66, 24, 0.5, 2.64); g.stroke(); }); face.offset.x = 0.25; face.wrapS = THREE.RepeatWrapping;
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, fans.length); m.frustumCulled = false; this.scene.add(m); return m; };
    const torso = new THREE.CylinderGeometry(0.13, 0.2, 0.32, 4); torso.rotateY(Math.PI / 4); torso.scale(1, 1, 0.65);
    this.fanParts = [[mk(torso, plastic(0xffffff)), 0.16], [mk(new THREE.CylinderGeometry(0.1, 0.1, 0.17, 16), plastic(0xffffff, { map: face })), 0.42], [mk(new THREE.CylinderGeometry(0.106, 0.112, 0.07, 14), plastic(0xffffff)), 0.52]];
    fans.forEach((f, i) => { f.phase = rand(0, 6.3); f.pep = rand(0.6, 1); this.fanParts[0][0].setColorAt(i, col.set(BRICKS[(Math.random() * 6) | 0])); this.fanParts[2][0].setColorAt(i, col.set([0x2b1a10, 0x7a3b18, 0xf23b2f, 0x23242b, 0xd8a520, 0x2f7df6][(Math.random() * 6) | 0])); });
    this.moveFans(0);
    const board = (text, x, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 0.42, 0.06), [0, 1, 2, 3, 4, 5].map((i) => (i === 4 ? new THREE.MeshBasicMaterial({ map: canvasTexture(512, 108, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 66px "Arial Rounded MT Bold", system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); }) }) : plastic(0xffffff)))); m.position.set(x, 3.05, -8); this.scene.add(m); };
    board('BRICK RALLY', 0, '#f23b2f'); board('GO GO GO', -2.4, '#2f7df6'); board('SMASH!', 2.4, '#2fb457');
  }
  sky() {
    const puffs = []; this.clouds = [];
    for (const [x, y, z, k] of [[-6, 6.2, -14, 1.3], [1.5, 7.4, -16, 1.6], [7, 5.6, -13, 1.1]]) for (const [a, b, c] of [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [-0.5, 0.45, 0], [0.5, 0.45, 0], [0, 0.45, 0.4]]) puffs.push([x + a * k, y + b * k, z + c * k, 0xffffff]);
    this.cloudMesh = this.instances(new THREE.BoxGeometry(1.35, 0.6, 0.9), puffs); this.cloudMesh.material.emissive.set(0x9fc4e6); this.cloudMesh.material.emissiveIntensity = 0.5;
  }
  moveFans(time) {
    const wild = 0.02 + this.cheer * 0.22 || 0.02;
    for (const [mesh, h] of this.fanParts) { this.fans.forEach((f, i) => mesh.setMatrixAt(i, m4.makeTranslation(f.x, f.y + h + Math.abs(Math.sin(time * (3 + (this.cheer || 0) * 5) * f.pep + f.phase)) * wild, f.z))); mesh.instanceMatrix.needsUpdate = true; }
  }

  burst(p, n, power, colors = BRICKS, size = 0.05, up = 1.2) {
    for (let k = 0; k < n; k++) {
      this.nextBit = ((this.nextBit ?? 0) + 1) % this.bits.length; const b = this.bits[this.nextBit];
      b.life = rand(1.6, 2.8); b.s = size * rand(0.7, 1.4); b.p.set(p[0], p[1], p[2]).add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(size));
      b.v.set(rand(-1, 1), rand(0, 1) * up + 0.2, rand(-1, 1)).multiplyScalar(power); b.w.set(rand(-9, 9), rand(-9, 9), rand(-9, 9));
      this.bitMesh.setColorAt(this.nextBit, col.set(colors[(Math.random() * colors.length) | 0]));
    }
    this.bitMesh.instanceColor.needsUpdate = true;
  }
  confetti() { for (let i = 0; i < 9; i++) this.burst([rand(-1.6, 1.6), rand(2.2, 3), rand(-2.5, 1)], 12, 1.4); }
  /** Knock a character into loose bricks. */
  shatter(who) {
    const f = this[who], p = f.root.position; f.visible = false; (who === 'me' ? this.myPaddle : this.cpuPaddle).visible = false;
    for (const h of [0.3, 0.7, 1.0, 1.35]) this.burst([p.x, h, p.z], 20, 2.3, [f.look.shirt, f.look.legs, 0xffcb2e, f.look.hairColor], 0.085, 1.5);
  }
  restore() { for (const f of [this.me, this.cpu]) f.visible = true; this.myPaddle.visible = this.cpuPaddle.visible = true; }
  moveBits(dt) {
    this.bits.forEach((b, i) => {
      if (b.life > 0) {
        b.life -= dt; b.v.y -= 9.81 * dt; b.p.addScaledVector(b.v, dt); b.r.addScaledVector(b.w, dt);
        const onTable = Math.abs(b.p.x) < TABLE.halfW && Math.abs(b.p.z) < TABLE.halfL && b.p.y > TABLE.y - 0.1, floor = (onTable ? TABLE.y : 0) + b.s * 0.3;
        if (b.p.y < floor && b.v.y < 0) { b.p.y = floor; b.v.y *= -0.45; b.v.x *= 0.7; b.v.z *= 0.7; b.w.multiplyScalar(0.5); }
      }
      const s = b.life > 0 ? b.s * Math.min(1, b.life * 3) : 0;
      m4.compose(b.p, quat.setFromEuler(eul.set(b.r.x, b.r.y, b.r.z)), V(s, s, s)); this.bitMesh.setMatrixAt(i, m4);
    });
    this.bitMesh.instanceMatrix.needsUpdate = true;
  }
  /** The ball stays in plain view: a hit only colours its streak, and a smash nudges the camera closer. */
  impact(kind) { this.tint = TINT[kind] ?? 0xffffff; if (kind === 'smash') this.shake = 1; }

  /** view: {menu, body, hand, time, dt, swingAnim, fire} */
  render(game, view) {
    const { time, dt, body, hand } = view, nd = game.nudge, me = game.me, rival = 'body' in game.cpu ? game.cpu : null;
    const bp = nd ? game.ball.p.map((v, i) => v + nd[i]) : game.ball.p;
    this.cheer = Math.max(0, this.cheer - dt * 0.45);
    // --- opponent
    const [px, py, pz] = game.cpu.pos, sw = Math.sin(game.cpu.swing * Math.PI), over = game.phase === 'over' || game.phase === 'finished';
    this.cpuX += ((rival ? rival.x : px + 0.42) - this.cpuX) * Math.min(1, dt * (rival ? 30 : 11));
    const cx = this.cpuX, joy = over && this.lastWinner === 'cpu', party = over && this.lastWinner === 'you', jump = (on) => (on ? Math.abs(Math.sin(time * 8)) * 0.22 : 0);
    const cs = rival ? rival.side : -1, ci = cs === -1 ? 0 : 1; // which hand holds the paddle, on screen
    const cHands = [-1, 1].map((s) => {
      if (joy) return [cx + s * 0.36, 1.75 + jump(true), -2.0];
      const arm = rival?.body?.[s === -1 ? 'Right' : 'Left']; // they face us, so their right is on our left
      if (arm) return [cx + s * 0.28 - arm.hand[0], Math.max(0.5, 1.07 + arm.hand[1]), -2.05 + clamp(-arm.hand[2], -0.1, 0.55)];
      if (s !== cs) return [cx - cs * 0.34, 0.92, -1.86];
      return rival ? [cx + s * 0.46 - s * sw * 0.5, 0.95 + sw * 0.25, -1.8 + sw * 0.25] : [px, py - 0.12 + sw * 0.1, pz - 0.04 + sw * 0.2];
    });
    if (rival && !joy) { // bring their paddle to the ball around contact
      if (rival.plan) this.rivalAt = rival.plan.p;
      const k = Math.max(rival.swing, rival.plan ? clamp(1 - (rival.plan.at - game.now) / 0.14, 0, 1) : 0);
      if (this.rivalAt) cHands[ci] = cHands[ci].map((v, n) => v + (this.rivalAt[n] + [0, -0.12, -0.05][n] - v) * Math.min(1, k * 1.3));
    }
    this.cpu.update({ x: cx, z: -2.12, lean: rival ? -(rival.body?.tilt ?? 0) * 0.6 : clamp((cx - px - 0.42) * 0.5, -0.2, 0.2), hop: jump(joy), stride: clamp(Math.abs((rival ? rival.goal : px + 0.42) - cx) * 4, 0, 0.6), lookAt: view.menu ? [this.camera.position.x, 1.5, this.camera.position.z] : bp }, cHands, time, dt);
    const ctip = this.cpu.arms[ci];
    this.hold(this.cpuPaddle, V(...cHands[ci]), 0.25 + sw * 0.4, rival ? clamp(-ctip.dir.x * 1.1, -1.5, 1.5) : 0.35 - sw * 0.5, 0);

    // --- you
    const mx = me.x, z = 2.05, side = me.side, shoulderY = 0.85;
    this.meStride += (clamp(Math.abs(mx - (this.lastX ?? mx)) / Math.max(dt, 1e-3) * 0.35, 0, 0.65) - this.meStride) * Math.min(1, dt * 14); this.lastX = mx;
    const turn = party ? Math.PI : 0, targets = [-1, 1].map((s) => {
      if (party) return [mx + s * 0.32, 1.45 + jump(true), z + 0.1];
      const arm = body?.[s === -1 ? 'Left' : 'Right'];
      if (arm) { const [hx, hy, hz] = arm.hand; return [mx + s * 0.25 + hx * 0.95, Math.max(0.42, shoulderY + hy * 0.95), z + clamp(hz, -0.55, 0.15) * 0.8 - 0.12]; }
      const a = s === side ? view.swingAnim : 0, k = Math.sin(a * Math.PI);
      return s === side ? [mx + s * 0.44 - s * k * 0.55, 0.84 + k * 0.28, z - 0.3 - k * 0.25] : [mx + s * 0.3, 0.68, z - 0.2];
    });
    // Around contact, bring the paddle to the ball so hits always look clean.
    const i = side === -1 ? 0 : 1;
    if (game.strike && game.phase === 'rally') { const left = game.strike.at - game.now, live = game.swing && !game.swing.used && game.now - game.swing.at < 0.5; if (live && left < 0.16) { this.magnet = 1; this.magnetAt = game.strike.p; } }
    this.magnet = Math.max(0, this.magnet - dt * 4.5);
    if (this.magnet > 0 && this.magnetAt) { const k = Math.min(1, this.magnet * 1.6), p = this.magnetAt; targets[i] = targets[i].map((v, n) => v + ([p[0], p[1] - 0.11, p[2] + 0.05][n] - v) * k); }
    const tilt = body ? clamp(body.tilt, -0.35, 0.35) : 0;
    this.me.update({ x: mx, z, yaw: turn, lean: tilt * 0.6, hop: jump(party), stride: this.meStride, lookAt: party ? null : bp }, targets, time, dt);
    const tip = this.me.arms[i];
    this.hold(this.myPaddle, tip.at, -0.2, clamp(-tip.dir.x * 1.1, -1.5, 1.5), 0);

    // --- ball, trail, timing ring
    this.ball.position.set(...bp); this.ball.visible = !view.menu;
    this.path.unshift([...bp]); this.path.length = Math.min(this.path.length, LONG);
    this.trail.visible = ['rally', 'wait'].includes(game.phase) && !view.menu && this.path.length > 2;
    if (this.trail.visible) {
      const P = this.trail.geometry.attributes.position, C = this.trail.geometry.attributes.color, tint = col.set(view.fire ? 0xff7a1a : this.tint), eye = this.camera.position;
      for (let n = 0; n < LONG; n++) {
        const a = V(...this.path[Math.min(n, this.path.length - 1)]), b = V(...this.path[Math.min(n + 1, this.path.length - 1)]), k = 1 - n / (LONG - 1);
        const side = a.clone().sub(b); if (side.lengthSq() < 1e-8) side.set(0, 0, 1); side.cross(eye.clone().sub(a)).normalize().multiplyScalar(R * 1.1 * k);
        P.setXYZ(n * 2, a.x + side.x, a.y + side.y, a.z + side.z); P.setXYZ(n * 2 + 1, a.x - side.x, a.y - side.y, a.z - side.z);
        for (const q of [0, 1]) C.setXYZW(n * 2 + q, tint.r, tint.g, tint.b, 0.55 * k);
      }
      P.needsUpdate = C.needsUpdate = true;
    }
    const st = game.phase === 'rally' && game.strike; this.goal.visible = this.closing.visible = !!st;
    if (st) {
      const left = st.at - game.now, u = clamp(left / Math.max(0.2, st.at - st.from), 0, 1), hot = left < 0.14;
      this.goal.position.set(...st.p); this.closing.position.set(...st.p); this.goal.lookAt(this.camera.position); this.closing.lookAt(this.camera.position);
      this.closing.scale.setScalar(1 + u * 2.6); const c = hot ? 0x5dff7f : 0xffffff; this.goal.material.color.set(c); this.closing.material.color.set(hot ? c : 0xffcb2e); this.goal.scale.setScalar(hot ? 1.18 : 1);
    }
    this.moveBits(dt); this.moveFans(time);
    this.cloudMesh.position.x = Math.sin(time * 0.03) * 1.5;

    // --- camera
    const narrow = this.camera.aspect < 1.1;
    const [pos, look] = view.menu ? (narrow ? [V(0.3, 1.5, 0.9), V(0.42, 0.45, -2.1)] : [V(-0.25, 1.42, 0.55), V(-0.42, 0.98, -2.1)])
      : party && game.phase !== 'finished' ? [V(mx * 0.6 + 0.4, 2.0, 4.6), V(mx * 0.7, 1.0, 0)] : [V(mx * 0.3 + side * 0.1, 2.55, 4.2), V(mx * 0.12, 0.8, -0.8)];
    const k = 1 - Math.exp(-dt * (view.menu ? 3 : 4.5)); this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    this.camera.fov = this.baseFov - this.shake * 2.5; this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }
  hold(paddle, at, rx, rz) { paddle.position.copy(at); paddle.rotation.set(rx, 0, rz); paddle.scale.setScalar(1.25); }
}
