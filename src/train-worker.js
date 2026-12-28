import { learn } from './shots.js';
onmessage = ({ data }) => { try { postMessage({ ok: learn(data.samples, data.ref) }); } catch (e) { postMessage({ error: String(e?.message ?? e) }); } };
