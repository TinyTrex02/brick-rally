// Serve the body-tracking runtime from our own site instead of a CDN.
import { cpSync, rmSync } from 'node:fs';
rmSync('public/wasm', { recursive: true, force: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true, filter: (f) => !f.includes('mask_tracker') });
