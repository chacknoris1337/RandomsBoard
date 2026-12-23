import { shuffle } from './random';

/** Мини-«Косынка»: 4 масти по 7 карт (Т–7), 5 колонок. */
export const RANKS = 7;
export const SUITS = ['♠', '♥', '♣', '♦'];
export const rankName = (r: number) => (r === 1 ? 'Т' : String(r));
export const isRed = (s: number) => s === 1 || s === 3;
export interface Card { id: number; suit: number; rank: number }
export type Spot = { kind: 'stock' } | { kind: 'waste' } | { kind: 'col'; col: number; index: number } | { kind: 'found'; suit: number };
export type SolResult = 'none' | 'select' | 'moved' | 'drawn' | 'foundation';

export class Klondike {
  cols: Card[][] = [];
  down: number[] = [];
  stock: Card[] = [];
  waste: Card[] = [];
  found = [0, 0, 0, 0];
  selected: { col: number; index: number } | 'waste' | null = null;

  constructor() {
    const deck: Card[] = [];
    let id = 0;
    for (let suit = 0; suit < 4; suit++) for (let rank = 1; rank <= RANKS; rank++) deck.push({ id: id++, suit, rank });
    shuffle(deck);
    for (let i = 0; i < 5; i++) {
      this.cols.push(deck.splice(0, i + 1));
      this.down.push(i);
    }
    this.stock = deck;
  }

  get total() { return this.found.reduce((a, b) => a + b, 0); }
  get complete() { return this.total === RANKS * 4; }

  private fitsFound(c: Card) { return this.found[c.suit] === c.rank - 1; }
  private fitsCol(c: Card, col: number) {
    const top = this.cols[col].at(-1);
    return top ? isRed(top.suit) !== isRed(c.suit) && top.rank === c.rank + 1 : c.rank === RANKS;
  }
  private flip(col: number) {
    if (this.down[col] >= this.cols[col].length) this.down[col] = Math.max(0, this.cols[col].length - 1);
  }

  draw(): SolResult {
    this.selected = null;
    if (!this.stock.length) {
      if (!this.waste.length) return 'none';
      this.stock = this.waste.reverse();
      this.waste = [];
      return 'drawn';
    }
    this.waste.push(this.stock.pop()!);
    return 'drawn';
  }

  private toFoundation(from: { col: number; index: number } | 'waste'): boolean {
    const pile = from === 'waste' ? this.waste : this.cols[from.col];
    if (from !== 'waste' && from.index !== pile.length - 1) return false;
    const c = pile.at(-1);
    if (!c || !this.fitsFound(c)) return false;
    pile.pop();
    this.found[c.suit]++;
    if (from !== 'waste') this.flip(from.col);
    return true;
  }

  private moveTo(from: { col: number; index: number } | 'waste', col: number): boolean {
    if (from === 'waste') {
      const c = this.waste.at(-1);
      if (!c || !this.fitsCol(c, col)) return false;
      this.cols[col].push(this.waste.pop()!);
      return true;
    }
    if (from.col === col || !this.fitsCol(this.cols[from.col][from.index], col)) return false;
    this.cols[col].push(...this.cols[from.col].splice(from.index));
    this.flip(from.col);
    return true;
  }

  /** Клик игрока. Карту, которую можно положить в «дом», кладём сразу. */
  click(spot: Spot): SolResult {
    if (spot.kind === 'stock') return this.draw();
    const sel = this.selected;
    if (sel) {
      this.selected = null;
      if (spot.kind === 'col') {
        const same = sel !== 'waste' && sel.col === spot.col;
        if (!same && this.moveTo(sel, spot.col)) return 'moved';
        if (same) return 'select';
      }
      if (spot.kind === 'found') return this.toFoundation(sel) ? 'foundation' : 'select';
      if (sel === 'waste' && spot.kind === 'waste') return 'select';
    }
    if (spot.kind === 'waste' && this.waste.length) {
      if (this.toFoundation('waste')) return 'foundation';
      this.selected = 'waste';
      return 'select';
    }
    if (spot.kind === 'col' && spot.index >= this.down[spot.col] && spot.index < this.cols[spot.col].length) {
      const from = { col: spot.col, index: spot.index };
      if (this.toFoundation(from)) return 'foundation';
      this.selected = from;
      return 'select';
    }
    return 'select';
  }

  /** Одно действие «бота-пасьянсиста». */
  auto(): SolResult {
    this.selected = null;
    if (this.toFoundation('waste')) return 'foundation';
    for (let col = 0; col < 5; col++)
      if (this.cols[col].length && this.toFoundation({ col, index: this.cols[col].length - 1 })) return 'foundation';
    for (let col = 0; col < 5; col++) {
      const index = this.down[col];
      // переносим только если это открывает карту или освобождает колонку под семёрку
      const c = this.cols[col][index];
      if (!c || (index === 0 && c.rank === RANKS)) continue;
      for (let to = 0; to < 5; to++) if (this.moveTo({ col, index }, to)) return 'moved';
    }
    for (let to = 0; to < 5; to++) if (this.moveTo('waste', to)) return 'moved';
    return this.draw();
  }
}
