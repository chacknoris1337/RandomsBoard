import { pick, rand, shuffle } from './random';

export class Minefield {
  mine: boolean[];
  open: boolean[];
  flag: boolean[];
  constructor(public n: number, mines: number) {
    const cells = n * n;
    this.mine = Array(cells).fill(false);
    this.open = Array(cells).fill(false);
    this.flag = Array(cells).fill(false);
    shuffle([...Array(cells).keys()]).slice(0, mines).forEach((i) => (this.mine[i] = true));
  }
  around(i: number): number[] {
    const r = Math.floor(i / this.n), c = i % this.n, out: number[] = [];
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const y = r + dr, x = c + dc;
        if ((dr || dc) && y >= 0 && x >= 0 && y < this.n && x < this.n) out.push(y * this.n + x);
      }
    return out;
  }
  num(i: number) { return this.around(i).filter((j) => this.mine[j]).length; }
  closed(i: number) { return !this.open[i] && !this.flag[i]; }
  get left() { return this.mine.filter((m, i) => !m && !this.open[i]).length; }

  /** Открывает клетку (с раскрытием пустот). Мина остаётся помеченной открытой. */
  reveal(i: number): { boom: boolean; opened: number[] } {
    if (!this.closed(i)) return { boom: false, opened: [] };
    if (this.mine[i]) {
      this.open[i] = true;
      return { boom: true, opened: [] };
    }
    const opened: number[] = [], stack = [i];
    while (stack.length) {
      const j = stack.pop()!;
      if (!this.closed(j) || this.mine[j]) continue;
      this.open[j] = true;
      opened.push(j);
      if (!this.num(j)) stack.push(...this.around(j));
    }
    return { boom: false, opened };
  }

  /** Бот-сапёр: простая дедукция по открытым числам, иначе наименее рискованная клетка. */
  solve(): { i: number; mine?: boolean } {
    const risk = new Map<number, number>();
    for (let i = 0; i < this.mine.length; i++) {
      if (!this.open[i] || this.mine[i]) continue;
      const around = this.around(i);
      const unknown = around.filter((j) => this.closed(j));
      if (!unknown.length) continue;
      const need = this.num(i) - around.filter((j) => this.flag[j] || (this.open[j] && this.mine[j])).length;
      if (need <= 0) return { i: pick(unknown), mine: false };
      if (need === unknown.length) return { i: pick(unknown), mine: true };
      for (const j of unknown) risk.set(j, Math.max(risk.get(j) ?? 0, need / unknown.length));
    }
    const closed = [...this.mine.keys()].filter((i) => this.closed(i));
    const scored = closed.map((i) => ({ i, v: (risk.get(i) ?? 0.22) + rand(100) / 2000 }));
    return { i: scored.sort((a, b) => a.v - b.v)[0]?.i ?? -1 };
  }
}
