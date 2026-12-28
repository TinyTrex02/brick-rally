// A direct connection between two browsers. A public PeerJS server introduces them; after that,
// game data goes straight from one computer to the other when their networks allow it.
import { Peer } from 'peerjs';
import { clean } from './duel.js';
const PREFIX = 'brick-rally-v1-', LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => LETTERS[n % LETTERS.length]).join('');
export const tidyCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

export class Link {
  constructor({ onOpen, onMessage, onClose, onError }) { Object.assign(this, { onOpen, onMessage, onClose, onError, rtt: null, open: false }); }
  host(code) { this.isHost = true; this.make(PREFIX + code); this.peer.on('connection', (c) => { if (c.label === 'pose') { if (c.peer === this.main?.peer) this.wire(c); return; } if (this.main) c.on('open', () => c.close()); else this.wire(c); }); }
  join(code) {
    this.isHost = false; this.make();
    this.peer.on('open', () => { this.wire(this.peer.connect(PREFIX + code, { label: 'game', reliable: true, serialization: 'json' })); this.slow = setTimeout(() => !this.open && this.fail('Could not reach the other computer. Check the code, or try a different network.'), 20000); });
  }
  make(id) {
    this.peer = id ? new Peer(id) : new Peer();
    this.peer.on('open', () => { this.online = true; this.onOpen?.({ waiting: true }); });
    this.peer.on('disconnected', () => { if (!this.dead && !this.open) this.peer.reconnect(); });
    this.peer.on('error', (e) => { if (this.open || this.dead) return; this.fail({ 'peer-unavailable': 'No game found with that code. Ask for a new link and keep the other window open.', 'unavailable-id': 'That code is taken. Try again.', 'browser-incompatible': 'This browser cannot connect directly. Try Chrome.' }[e.type] ?? 'Could not reach the matchmaking service. Check your internet connection.'); });
  }
  wire(c) {
    const pose = c.label === 'pose'; if (pose) this.fast = c; else this.main = c;
    c.on('data', (raw) => {
      const m = clean(raw); if (!m) return; this.heard = performance.now();
      if (m.t === 'ping') return this.send({ t: 'pong', at: m.at });
      if (m.t === 'pong') { const r = performance.now() - m.at; if (r >= 0 && r < 5000) this.rtt = this.rtt === null ? r : this.rtt + (r - this.rtt) * 0.25; return; }
      this.onMessage(m);
    });
    if (pose) return;
    c.on('open', () => {
      clearTimeout(this.slow); this.open = true; this.heard = performance.now();
      // Poses go on their own channel, so a lost one never holds up a shot.
      if (!this.isHost) this.wire(this.peer.connect(c.peer, { label: 'pose', reliable: false, serialization: 'json' }));
      this.beat = setInterval(() => { this.send({ t: 'ping', at: performance.now() }); if (performance.now() - this.heard > 9000) this.close(true); }, 700);
      this.onOpen?.({ waiting: false });
    });
    c.on('close', () => this.close(true));
  }
  send(m) { if (this.main?.open) this.main.send(m); }
  sendPose(m) { if (this.fast?.open && (this.fast.dataChannel?.bufferedAmount ?? 0) < 4000) this.fast.send(m); }
  fail(text) { if (this.dead) return; this.close(); this.onError(text); }
  close(theirs = false) { if (this.dead) return; this.dead = true; this.open = false; clearInterval(this.beat); clearTimeout(this.slow); setTimeout(() => this.peer?.destroy(), 150); if (theirs) this.onClose(); }
}
