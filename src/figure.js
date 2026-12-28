// Toy-brick people: chunky plastic bodies, block hair and faces that react.
import * as THREE from 'three';
export const plastic = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0, envMapIntensity: 0.75, ...extra });
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const YELLOW = 0xffcb2e, INK = '#17130f';

export const CAST = {
  easy: { shirt: 0x2fb457, legs: 0x2456b8, hair: 'cap', hairColor: 0xf23b2f, number: '1' },
  medium: { shirt: 0xe8354a, legs: 0xf4f4f4, hair: 'pony', hairColor: 0x7a3b18, number: '7' },
  hard: { shirt: 0x7a3fe0, legs: 0x23242b, hair: 'mohawk', hairColor: 0x19d3e6, number: '23' },
  friend: { shirt: 0xff8a1f, legs: 0x23242b, hair: 'tousled', hairColor: 0x1d1512, number: '11' },
  pro: { shirt: 0x202228, legs: 0x8d1420, hair: 'helmet', hairColor: 0xd8a520, number: '99' },
};

function faceTexture(mood) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 300;
  const g = c.getContext('2d'); g.fillStyle = g.strokeStyle = INK; g.lineCap = 'round'; g.lineWidth = 13;
  const eye = (x) => {
    if (mood === 'blink' || mood === 'happy') { g.beginPath(); if (mood === 'happy') g.arc(x, 128, 25, Math.PI * 1.1, Math.PI * 1.9); else { g.moveTo(x - 24, 115); g.lineTo(x + 24, 115); } g.stroke(); return; }
    const r = mood === 'shock' ? 32 : 25;
    g.beginPath(); g.ellipse(x, 115, r * 0.85, r, 0, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 8, 104, 8, 0, 7); g.fill(); g.fillStyle = INK;
  };
  eye(170); eye(342);
  const brow = { focus: [58, 80], sad: [78, 54], shock: [38, 38], happy: [62, 62] }[mood] ?? [64, 64]; // outer, inner
  g.beginPath(); g.moveTo(128, brow[0]); g.lineTo(204, brow[1]); g.moveTo(384, brow[0]); g.lineTo(308, brow[1]); g.stroke();
  g.beginPath();
  if (mood === 'happy') { g.moveTo(176, 190); g.quadraticCurveTo(256, 300, 336, 190); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.fillRect(200, 191, 112, 20); }
  else if (mood === 'shock') { g.ellipse(256, 226, 30, 38, 0, 0, 7); g.fill(); }
  else if (mood === 'sad') { g.arc(256, 268, 52, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
  else if (mood === 'focus') { g.moveTo(206, 222); g.lineTo(306, 214); g.stroke(); }
  else { g.arc(256, 166, 66, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
let faces;
const getFaces = () => (faces ??= Object.fromEntries(['calm', 'blink', 'happy', 'focus', 'sad', 'shock'].map((m) => [m, faceTexture(m)])));

function numberTexture(text) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.font = '900 86px "Arial Rounded MT Bold", system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 12; g.strokeStyle = '#0006'; g.strokeText(text, 64, 68); g.fillStyle = '#fff'; g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function hair(style, color) {
  const g = new THREE.Group(), m = plastic(color);
  if (style === 'cap') {
    add(g, new THREE.SphereGeometry(0.172, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0.07); add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.025, 14), m, 0, 0.245);
    const v = add(g, new THREE.CylinderGeometry(0.15, 0.15, 0.022, 28, 1, false, -Math.PI / 2, Math.PI), m, 0, 0.08, 0.1); v.scale.z = 1.05;
  } else if (style === 'pony') {
    add(g, new THREE.SphereGeometry(0.176, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2.05), m, 0, 0.05); add(g, box(0.3, 0.2, 0.09), m, 0, 0, -0.125);
    const t = add(g, new THREE.CapsuleGeometry(0.055, 0.2, 6, 14), m, 0, 0.0, -0.24); t.rotation.x = 0.5; add(g, box(0.1, 0.05, 0.06), plastic(0xffd23f), 0, 0.11, -0.18);
  } else if (style === 'mohawk') {
    for (let i = 0; i < 6; i++) { const h = [0.1, 0.16, 0.2, 0.2, 0.16, 0.1][i]; const b = add(g, box(0.07, h, 0.062), m, 0, 0.13 + h / 2, 0.14 - i * 0.056); b.rotation.x = -0.05 * i; }
  } else if (style === 'helmet') {
    add(g, new THREE.SphereGeometry(0.185, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0.04); add(g, box(0.34, 0.2, 0.08), m, 0, -0.03, -0.13);
    for (const s of [-1, 1]) { add(g, box(0.05, 0.22, 0.14), m, s * 0.165, -0.05, 0); const h = add(g, new THREE.ConeGeometry(0.045, 0.2, 14), plastic(0xfff3d6), s * 0.21, 0.19, 0); h.rotation.z = -s * 0.5; }
  } else { // tousled block hair
    add(g, new THREE.SphereGeometry(0.176, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0.055, -0.008); add(g, new THREE.CylinderGeometry(0.176, 0.17, 0.13, 28, 1, false, Math.PI * 0.62, Math.PI * 0.76), m, 0, -0.008, -0.008);
    for (const [x, y, z, r] of [[-0.09, 0.19, 0.07, 0.4], [0.02, 0.22, 0.09, 0.1], [0.1, 0.19, 0.05, -0.4]]) { const b = add(g, box(0.08, 0.05, 0.12), m, x, y, z); b.rotation.set(0.4, 0, r); }
  }
  return g;
}

export function makePaddle(color = 0xd6202c) {
  const g = new THREE.Group(), s = new THREE.Shape(); s.absellipse(0, 0.11, 0.1, 0.105, 0, Math.PI * 2);
  const slab = (d, m, z) => add(g, new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 28 }), m, 0, 0, z);
  slab(0.012, plastic(0xe0b070), -0.006); slab(0.006, plastic(color, { roughness: 0.55 }), 0.006); slab(0.006, plastic(0x18181c, { roughness: 0.55 }), -0.012);
  add(g, new THREE.CylinderGeometry(0.018, 0.02, 0.13, 14), plastic(0x9a6232), 0, -0.05, 0);
  return g;
}

export class Figure {
  /** facing: 1 looks toward the camera, -1 looks away. */
  constructor(scene, look, facing = 1) {
    this.scene = scene; this.facing = facing; this.yaw = facing === 1 ? 0 : Math.PI;
    this.root = new THREE.Group(); this.root.scale.setScalar(1.13); scene.add(this.root);
    this.limbs = new THREE.Group(); scene.add(this.limbs);
    this.mood = 'calm'; this.moodUntil = 0; this.hop = 0; this.nextBlink = 2; this.dress(look);
  }
  dress(look) {
    this.look = look;
    this.root.clear(); this.limbs.clear();
    const shirt = plastic(look.shirt), legs = plastic(look.legs), skin = plastic(YELLOW), r = this.root;
    this.legs = [-1, 1].map((s) => { const g = new THREE.Group(); g.position.set(s * 0.12, 0.46, 0); add(g, box(0.215, 0.4, 0.2), legs, 0, -0.2, 0); add(g, box(0.215, 0.09, 0.3), legs, 0, -0.415, 0.05); r.add(g); return g; });
    add(r, box(0.46, 0.09, 0.22), legs, 0, 0.495, 0);
    const torso = new THREE.Shape(); torso.moveTo(-0.24, 0); torso.lineTo(0.24, 0); torso.lineTo(0.175, 0.47); torso.lineTo(-0.175, 0.47);
    this.upper = new THREE.Group(); this.upper.position.y = 0.54; r.add(this.upper);
    add(this.upper, new THREE.ExtrudeGeometry(torso, { depth: 0.22, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 }), shirt, 0, 0, -0.11);
    for (const s of [1, -1]) {
      const n = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.25), new THREE.MeshBasicMaterial({ map: numberTexture(look.number), transparent: true }));
      n.position.set(0, 0.25, s * 0.125); if (s < 0) n.rotation.y = Math.PI; this.upper.add(n);
    }
    add(this.upper, new THREE.CylinderGeometry(0.075, 0.075, 0.06, 20), skin, 0, 0.5, 0);
    this.head = new THREE.Group(); this.head.position.y = 0.655; this.upper.add(this.head);
    const profile = [[0, -0.135], [0.12, -0.135], [0.15, -0.11], [0.155, -0.09], [0.155, 0.09], [0.15, 0.11], [0.12, 0.135], [0, 0.135]].map(([x, y]) => new THREE.Vector2(x, y));
    add(this.head, new THREE.LatheGeometry(profile, 36), skin); add(this.head, new THREE.CylinderGeometry(0.072, 0.072, 0.05, 20), skin, 0, 0.155, 0);
    this.face = new THREE.Mesh(new THREE.CylinderGeometry(0.157, 0.157, 0.2, 30, 1, true, -0.95, 1.9), new THREE.MeshBasicMaterial({ map: getFaces().calm, transparent: true }));
    this.head.add(this.face, hair(look.hair, look.hairColor));
    this.arms = [-1, 1].map((s) => {
      const a = { side: s, up: add(this.limbs, new THREE.CylinderGeometry(0.075, 0.066, 1, 16), shirt), ball: add(this.limbs, new THREE.SphereGeometry(0.082, 18, 12), shirt), elbow: add(this.limbs, new THREE.SphereGeometry(0.066, 18, 12), shirt), fore: add(this.limbs, new THREE.CylinderGeometry(0.066, 0.055, 1, 16), shirt) };
      a.hand = new THREE.Group(); const claw = add(a.hand, new THREE.TorusGeometry(0.05, 0.024, 10, 20, Math.PI * 1.55), skin); claw.rotation.set(Math.PI / 2, 0, -Math.PI * 0.27 - Math.PI / 2);
      this.limbs.add(a.hand); a.at = V(0, 0, 0); return a;
    });
  }
  set visible(v) { this.root.visible = this.limbs.visible = v; }
  feel(mood, seconds, time) { this.mood = mood; this.moodUntil = time + seconds; }

  /** Move the body, then the arms. targets: world position for each hand, screen-left first. */
  update({ x, z, lean = 0, yaw = 0, hop = 0, stride = 0, lookAt }, targets, time, dt) {
    const base = this.facing === 1 ? 0 : Math.PI;
    this.yaw += (base + yaw - this.yaw) * Math.min(1, dt * 10);
    this.root.position.set(x, hop, z); this.root.rotation.set(0, this.yaw, 0);
    this.upper.rotation.z = lean * this.facing; this.upper.position.y = 0.54 + Math.sin(time * 5) * 0.006;
    this.legs[0].rotation.x = Math.sin(time * 16) * stride; this.legs[1].rotation.x = -Math.sin(time * 16) * stride;
    this.root.updateMatrixWorld(true);
    if (lookAt) { const l = this.upper.worldToLocal(V(...lookAt)).sub(this.head.position); this.head.rotation.y += (THREE.MathUtils.clamp(Math.atan2(l.x, Math.max(0.2, l.z)), -0.7, 0.7) - this.head.rotation.y) * Math.min(1, dt * 12); }
    if (time > this.nextBlink) { this.blink = time + 0.12; this.nextBlink = time + 2 + Math.random() * 3; }
    const mood = time < this.moodUntil ? this.mood : 'calm';
    this.face.material.map = getFaces()[mood === 'calm' && time < (this.blink ?? 0) ? 'blink' : mood];

    const flip = Math.cos(this.yaw) >= 0 ? 1 : -1; // which side of the body is on screen left
    for (const [i, a] of this.arms.entries()) {
      const s = this.upper.localToWorld(V(a.side * flip * 0.225, 0.4, 0)), t = V(...targets[i]);
      const d = t.clone().sub(s), len = d.length() || 1e-3, bone = Math.max(0.26, len / 2 + 0.004);
      const mid = s.clone().addScaledVector(d, 0.5), bend = Math.sqrt(Math.max(0, bone * bone - (len / 2) ** 2));
      const out = V(a.side * 0.6, -1, 0).projectOnPlane(d.clone().normalize()).normalize();
      const e = mid.addScaledVector(out, bend);
      const span = (m, p, q) => { const k = q.clone().sub(p), l = k.length() || 1e-3; m.position.copy(p).addScaledVector(k, 0.5); m.scale.y = l; m.quaternion.setFromUnitVectors(UP, k.divideScalar(l)); };
      span(a.up, s, e); span(a.fore, e, t); a.ball.position.copy(s); a.elbow.position.copy(e);
      a.hand.position.copy(t); a.hand.quaternion.setFromUnitVectors(UP, t.clone().sub(e).normalize()); a.at.copy(t); a.dir = t.clone().sub(e).normalize();
    }
  }
}
