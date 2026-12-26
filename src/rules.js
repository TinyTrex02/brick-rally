// Scoring and rally rules. Sides: 'you' (z > 0) and 'cpu' (z < 0).
export const other = (s) => (s === 'you' ? 'cpu' : 'you');
export const sideOf = (z) => (z > 0 ? 'you' : 'cpu');

export class Match {
  constructor({ target = 11, bestOf = 1, first = 'you' } = {}) {
    Object.assign(this, { target, bestOf, first, games: { you: 0, cpu: 0 }, winner: null });
    this.score = { you: 0, cpu: 0 };
  }
  get server() {
    const { you, cpu } = this.score, n = you + cpu;
    const deuce = you >= this.target - 1 && cpu >= this.target - 1;
    const turn = deuce ? n : Math.floor(n / 2);
    const start = (this.games.you + this.games.cpu) % 2 ? other(this.first) : this.first;
    return turn % 2 ? other(start) : start;
  }
  /** Returns 'point', 'game' or 'match'. */
  award(side) {
    if (this.winner) return 'match';
    this.score[side]++;
    if (this.score[side] < this.target || this.score[side] - this.score[other(side)] < 2) return 'point';
    this.games[side]++;
    if (this.games[side] > this.bestOf / 2) { this.winner = side; return 'match'; }
    this.score = { you: 0, cpu: 0 };
    return 'game';
  }
}

export class Rally {
  constructor(server) {
    Object.assign(this, { hitter: server, serving: true, bounces: [], net: false, shots: 1, done: false });
  }
  hit(side) {
    Object.assign(this, { hitter: side, serving: false, bounces: [], net: false });
    this.shots++;
  }
  /** Is `side` allowed to play the ball now? */
  canHit(side) {
    if (this.done || this.hitter === side) return false;
    return this.bounces.length === (this.serving ? 2 : 1) && this.bounces.at(-1) === side;
  }
  /** Feed a physics event. Returns null, {let:true} or {winner, reason}. */
  event(type, z) {
    if (this.done) return null;
    const me = this.hitter, them = other(me);
    const end = (winner, reason) => { this.done = true; return { winner, reason }; };
    if (type === 'net') { this.net = true; return null; }
    const legal = this.serving ? 2 : 1;
    if (type === 'floor') {
      if (this.bounces.length >= legal) return end(me, this.serving ? 'Ace' : 'Winner');
      return end(them, this.net ? 'Into the net' : 'Out');
    }
    const side = sideOf(z);
    this.bounces.push(side);
    const n = this.bounces.length;
    if (this.serving && n === 1) return side === me ? null : end(them, 'Serve fault');
    if (n === legal) {
      if (side !== them) return end(them, this.net ? 'Into the net' : this.serving ? 'Serve fault' : 'Hit own side');
      if (this.serving && this.net) { this.done = true; return { let: true }; }
      return null;
    }
    return end(me, 'Double bounce');
  }
}
