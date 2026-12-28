import { mkdirSync, writeFileSync } from 'node:fs';
// Local-only: "Save tracking report" writes arm positions (numbers, no video) to reports/last.json.
// Also covers the tracking thread, which does not inherit the rule in index.html.
const headers = { 'Content-Security-Policy': "connect-src 'self' ws://localhost:5173 blob: data: https://storage.googleapis.com/mediapipe-models/ https://0.peerjs.com wss://0.peerjs.com" };
export default {
  base: './', // so the build also works from a subfolder
  worker: { format: 'es' },
  preview: { headers },
  server: { headers, watch: { ignored: ['**/reports/**'] } },
  plugins: [{
    name: 'tracking-report',
    configureServer(server) {
      server.middlewares.use('/__report', (req, res) => {
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') { res.statusCode = 405; return res.end(); }
        let body = '';
        req.on('data', (d) => { body += d; if (body.length > 4e6) req.destroy(); });
        req.on('end', () => { try { JSON.parse(body); mkdirSync('reports', { recursive: true }); writeFileSync('reports/last.json', body); res.end('ok'); } catch { res.statusCode = 400; res.end(); } });
      });
    },
  }],
};
