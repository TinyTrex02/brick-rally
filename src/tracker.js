import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const SIDE = { Left: { shoulder: 11, elbow: 13, wrist: 15, finger: 19 }, Right: { shoulder: 12, elbow: 14, wrist: 16, finger: 20 } };

/** Webcam to upper-body pose. Video is processed on this computer and never uploaded or saved. */
export class BodyTracker {
  constructor(video, onBody) { Object.assign(this, { video, onBody, latency: 60, fps: 0, cost: 0, width: 0, running: false, seenAt: -9 }); }

  async load() {
    if (this.ready) return;
    const options = { runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 };
    try {
      this.worker = new Worker(new URL('./pose-worker.js', import.meta.url), { type: 'module' });
      await new Promise((ok, no) => {
        this.worker.onmessage = ({ data }) => (data.ready ? ok() : no(new Error(data.failed)));
        this.worker.onerror = (e) => no(new Error(e.message || 'worker failed'));
        this.worker.postMessage({ load: true, wasm: new URL('wasm', document.baseURI).href, model: MODEL, options });
      });
      this.worker.onmessage = ({ data }) => this.finish(data);
    } catch (e) { // older browsers: track on the main thread instead
      console.warn('Background tracking unavailable', e); this.worker?.terminate(); this.worker = null;
      const files = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
      this.model = await PoseLandmarker.createFromOptions(files, { ...options, baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' } });
    }
    this.ready = true;
  }
  async start() {
    if (this.running) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    await this.load();
    this.running = true; this.next();
  }
  stop() { this.running = this.busy = false; this.stream?.getTracks().forEach((t) => t.stop()); }
  next() {
    if (!this.running) return;
    this.video.requestVideoFrameCallback((now, meta) => this.frame(meta.captureTime ?? now - 35));
  }
  async frame(captured) {
    if (!this.running) return;
    this.next();
    if (this.busy) return; // always work on the newest picture, never a backlog
    this.busy = true;
    const stamp = this.stamp = Math.max(performance.now(), (this.stamp ?? 0) + 1);
    if (this.worker) {
      try { const frame = await createImageBitmap(this.video); this.worker.postMessage({ id: captured, frame, stamp }, [frame]); } catch { this.busy = false; }
    } else { const from = performance.now(), result = this.model.detectForVideo(this.video, stamp); this.finish({ id: captured, result, cost: performance.now() - from }); }
  }
  finish({ id: captured, result, cost }) {
    this.busy = false;
    if (!this.running) return;
    const done = performance.now();
    this.cost += (cost - this.cost) * 0.1; this.latency += (done - captured - this.latency) * 0.1;
    if (this.prev) this.fps += (1000 / Math.max(1, done - this.prev) - this.fps) * 0.1;
    this.prev = done;
    this.read(result, captured / 1000);
  }

  read(result, t) {
    const lm = result.landmarks[0], world = result.worldLandmarks[0];
    this.landmarks = lm ?? null;
    if (!lm) return this.onBody(null, t);
    const aspect = this.video.videoWidth / this.video.videoHeight || 4 / 3;
    const pt = (i) => ({ x: (1 - lm[i].x) * aspect, y: lm[i].y }); // mirrored: your left is screen left
    const a = pt(11), b = pt(12), chest = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // Shoulders look narrower when you turn into a swing, so hold on to the wider value.
    const seen = Math.hypot(a.x - b.x, a.y - b.y), dt = Math.min(0.2, t - (this.at ?? t)); this.at = t;
    this.width = this.width ? Math.max(seen, this.width - this.width * 0.15 * dt) : seen;
    const W = Math.max(this.width, 0.05);
    const arm = (name) => {
      const k = SIDE[name], w = pt(k.wrist), f = pt(k.finger);
      const joint = (i) => [-(world[i].x), -world[i].y, world[i].z]; // game axes: right, up, toward the player's back
      const base = joint(k.shoulder), rel = (i) => joint(i).map((v, n) => v - base[n]);
      return {
        x: ((w.x + f.x) / 2 - chest.x) / W, y: (chest.y - (w.y + f.y) / 2) / W, z: world[k.wrist].z / 0.36,
        visible: lm[k.wrist].visibility, elbow: rel(k.elbow), hand: rel(k.wrist),
        inFrame: lm[k.wrist].x > 0 && lm[k.wrist].x < 1 && lm[k.wrist].y > 0 && lm[k.wrist].y < 1,
      };
    };
    this.onBody({
      Left: arm('Left'), Right: arm('Right'), width: W, shoulders: Math.min(lm[11].visibility, lm[12].visibility),
      chest: { x: chest.x / aspect, y: chest.y }, tilt: Math.atan2(a.y - b.y, b.x - a.x),
      nose: { x: 1 - lm[0].x, y: lm[0].y },
    }, t);
  }
}
