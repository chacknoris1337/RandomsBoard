import { pick, rand, shuffle } from './random';

export const N = 8;
export const FLEET = [4, 3, 3, 2, 2];
export interface Ship { cells: number[]; hits: number }

export function around(i: number, diagonal = true): number[] {
  const r = Math.floor(i / N), c = i % N, out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if ((!dr && !dc) || (!diagonal && dr && dc)) continue;
      const y = r + dr, x = c + dc;
      if (y >= 0 && x >= 0 && y < N && x < N) out.push(y * N + x);
    }
  return out;
}

export class Sea {
  ships: Ship[] = [];
  shots: ('hit' | 'miss' | undefined)[] = Array(N * N).fill(undefined);
  constructor() { this.place(); }

  place() {
    for (;;) {
      this.ships = [];
      const ok = FLEET.every((len) => {
        for (let t = 0; t < 200; t++) {
          const h = rand(2) === 0;
          const r = rand(h ? N : N - len + 1), c = rand(h ? N - len + 1 : N);
          const cells = [...Array(len).keys()].map((k) => (r + (h ? 0 : k)) * N + c + (h ? k : 0));
          if (cells.some((i) => this.shipAt(i) || around(i).some((j) => this.shipAt(j)))) continue;
          this.ships.push({ cells, hits: 0 });
          return true;
        }
        return false;
      });
      if (ok) return;
    }
  }

  shipAt(i: number) { return this.ships.find((s) => s.cells.includes(i)); }
  sunk(s: Ship) { return s.hits >= s.cells.length; }
  get allSunk() { return this.ships.every((s) => this.sunk(s)); }
  get alive() { return this.ships.filter((s) => !this.sunk(s)).length; }
  adjacent(i: number) { return around(i).filter((j) => this.shipAt(j)).length; }

  fire(i: number): 'miss' | 'hit' | 'sunk' | 'repeat' {
    if (this.shots[i]) return 'repeat';
    const s = this.shipAt(i);
    if (!s) {
      this.shots[i] = 'miss';
      return 'miss';
    }
    this.shots[i] = 'hit';
    s.hits++;
    if (!this.sunk(s)) return 'hit';
    for (const c of s.cells) for (const j of around(c)) this.shots[j] ??= 'miss';
    return 'sunk';
  }

  /** Выбор цели ботом. useNumbers — читать «сапёрные» цифры на промахах. */
  aim(useNumbers = false): number {
    const free = [...Array(N * N).keys()].filter((i) => !this.shots[i]);
    const wounded = [...Array(N * N).keys()].filter((i) => this.shots[i] === 'hit' && !this.sunk(this.shipAt(i)!));
    if (wounded.length) {
      let c = wounded.flatMap((i) => around(i, false)).filter((i) => !this.shots[i]);
      if (wounded.length > 1) {
        const h = Math.floor(wounded[0] / N) === Math.floor(wounded[1] / N);
        const line = c.filter((i) => (h ? Math.floor(i / N) === Math.floor(wounded[0] / N) : i % N === wounded[0] % N));
        if (line.length) c = line;
      }
      if (c.length) return pick(c);
    }
    if (!useNumbers) {
      const checker = free.filter((i) => (Math.floor(i / N) + i) % 2 === 0);
      return pick(checker.length ? checker : free);
    }
    const score = (i: number) => {
      let v = 0.25;
      for (const j of around(i)) if (this.shots[j] === 'miss') {
        const n = this.adjacent(j);
        if (!n) return -1;
        v += n / around(j).filter((k) => !this.shots[k]).length;
      }
      return v + Math.random() * 0.1;
    };
    return shuffle(free).map((i) => [i, score(i)]).sort((a, b) => b[1] - a[1])[0][0];
  }
}

export const block = (i: number) => [i, ...around(i)];
export const cross = (i: number) => [i, ...around(i, false)];
