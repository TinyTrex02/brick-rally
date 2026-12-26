// Body tracking on its own thread, so reading your arm never makes the game stutter.
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
// The page's privacy rule does not reach this thread, so allow only our own files and the model.
const open = self.fetch.bind(self);
self.fetch = (what, init) => {
  const url = new URL(what.url ?? what, self.location.href);
  const ok = url.origin === self.location.origin || url.protocol === 'blob:' || url.protocol === 'data:' || url.href.startsWith('https://storage.googleapis.com/mediapipe-models/');
  return ok ? open(what, init) : Promise.reject(new TypeError('blocked'));
};
let model;
onmessage = async ({ data }) => {
  if (data.load) {
    try {
      const files = await FilesetResolver.forVisionTasks(data.wasm, true);
      const make = (delegate) => PoseLandmarker.createFromOptions(files, { ...data.options, baseOptions: { modelAssetPath: data.model, delegate } });
      try { model = await make('GPU'); } catch { model = await make('CPU'); }
      postMessage({ ready: true });
    } catch (e) { postMessage({ failed: String(e?.message ?? e) }); }
    return;
  }
  const from = performance.now();
  try {
    const r = model.detectForVideo(data.frame, data.stamp);
    postMessage({ id: data.id, result: { landmarks: r.landmarks.slice(0, 1), worldLandmarks: r.worldLandmarks.slice(0, 1) }, cost: performance.now() - from });
  } catch (e) { postMessage({ id: data.id, result: { landmarks: [], worldLandmarks: [] }, cost: 0, error: String(e) }); }
  data.frame.close();
};
