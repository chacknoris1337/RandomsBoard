import { Cells, Move, PieceType, Side, applyMove, cloneCells, colOf, other, rowOf, sq } from '../logic/board';
import { initialChess, inCheck, legalChess, pseudoMoves } from '../logic/chess';
import { initialCheckers, checkersMoves, dark } from '../logic/checkers';
import { rankMoves } from '../logic/ai';
import { Button, Game, Item } from './core';

export interface Addon {
  fog?: boolean;
  setup?(g: BoardMode): void;
  visible?(g: BoardMode, s: number): boolean;
  items?(g: BoardMode): Item[];
  buttons?(g: BoardMode): Button[];
  info?(g: BoardMode): string[];
  /** причина, по которой пока нельзя ходить фигурой */
  blocked?(g: BoardMode): string | null;
  /** true — клик по доске «поглощён» добавкой */
  click?(g: BoardMode, s: number): boolean;
  tile?(g: BoardMode, s: number): Partial<Item> | undefined;
  moved?(g: BoardMode, side: Side, m: Move): void;
  startTurn?(g: BoardMode, side: Side): void;
  botPre?(g: BoardMode): void;
  botAvoid?(g: BoardMode, m: Move): boolean;
}

export const xOf = (s: number) => colOf(s) - 3.5;
export const zOf = (s: number) => 3.5 - rowOf(s);

export class BoardMode extends Game {
  cells: Cells;
  selected: number | null = null;
  halfMoves = 0;

  constructor(public kind: 'chess' | 'checkers', public addon: Addon = {}, public jumps = false) {
    super();
    this.cells = kind === 'chess' ? initialChess() : initialCheckers();
    addon.setup?.(this);
    this.startTurn(0);
  }

  moves(side: Side, cells = this.cells): Move[] {
    if (this.kind === 'checkers') return checkersMoves(cells, side);
    return this.addon.fog ? pseudoMoves(cells, side, { jumps: this.jumps }) : legalChess(cells, side, { jumps: this.jumps });
  }

  override startTurn(side: Side) {
    this.selected = null;
    this.addon.startTurn?.(this, side);
  }

  private clickSquare(s: number) {
    if (this.addon.click?.(this, s)) return;
    const p = this.cells[s];
    if (this.selected !== null) {
      const options = this.moves(0).filter((m) => m.from === this.selected && m.to === s);
      if (options.length) {
        const why = this.addon.blocked?.(this);
        if (why) return this.say(why);
        this.move(0, options.sort((a, b) => b.captures.length - a.captures.length)[0]);
        void this.endTurn();
        return;
      }
    }
    this.selected = p?.side === 0 ? s : null;
    if (this.kind === 'checkers' && this.selected !== null) {
      const all = this.moves(0);
      if (all[0]?.captures.length && !all.some((m) => m.from === s)) this.say('Бой обязателен: ходите той шашкой, что может бить');
    }
  }

  move(side: Side, m: Move) {
    applyMove(this.cells, m);
    this.halfMoves++;
    this.selected = null;
    this.addon.moved?.(this, side, m);
    this.resolve(side);
  }

  pieces(side: Side) { return this.cells.filter((p) => p?.side === side).length; }

  /** Проверка конца игры после хода стороны mover. */
  resolve(mover: Side) {
    const opp = other(mover);
    if (this.over) return;
    if (this.kind === 'chess') {
      const has = (s: Side) => this.cells.some((p) => p?.type === 'k' && p.side === s);
      if (!has(opp)) return this.end(mover, 'Король повержен!');
      if (!has(mover)) return this.end(opp, 'Король повержен!');
      if (!this.addon.fog && inCheck(this.cells, mover)) return this.end(opp, 'Король остался под ударом');
      if (this.cells.filter(Boolean).length === 2) return this.end(null, 'Ничья: остались только короли');
    } else {
      if (!this.pieces(opp)) return this.end(mover, 'Все шашки соперника уничтожены');
      if (!this.pieces(mover)) return this.end(opp, 'Все шашки уничтожены');
    }
    // нельзя получить добавочный ход, объявив шах: иначе короля просто съедят
    if (this.kind === 'chess' && this.skip[opp] > 0 && inCheck(this.cells, opp)) this.skip[opp] = 0;
    const next = this.skip[opp] > 0 ? mover : opp;
    if (!this.moves(next).length) {
      if (this.kind === 'checkers') return this.end(other(next), 'Не осталось ходов');
      if (inCheck(this.cells, next)) return this.end(other(next), 'Мат!');
      return this.end(null, 'Пат — ничья');
    }
    if (this.halfMoves > 300) this.end(null, 'Ничья: слишком долгая партия');
  }

  botTurn() {
    this.addon.botPre?.(this);
    if (this.over) return;
    let legal = this.moves(1);
    if (!legal.length) return this.end(this.kind === 'checkers' || inCheck(this.cells, 1) ? 0 : null, 'У бота нет ходов');
    if (this.addon.botAvoid) {
      const safe = legal.filter((m) => !this.addon.botAvoid!(this, m));
      if (safe.length) legal = safe;
    }
    const chess = this.kind === 'chess';
    const gen = chess
      ? (b: Cells, s: Side) => pseudoMoves(b, s, { jumps: this.jumps })
      : checkersMoves;
    let board = cloneCells(this.cells);
    let roots = legal;
    if (this.addon.fog) {
      // бот тоже играет «в тумане»: дальних фигур игрока он не видит
      board = board.map((p, i) => (p && p.side === 0 && p.type !== 'k' && !this.near(1, i) ? null : p));
      const seen = pseudoMoves(board, 1, { jumps: this.jumps });
      roots = seen;
    }
    const ranked = rankMoves(board, 1, roots, gen, chess ? 3 : 5);
    const same = (a: Move, b: Move) => a.from === b.from && a.to === b.to;
    const best = ranked.map((r) => legal.find((m) => same(m, r))).find(Boolean) ?? legal[0];
    this.move(1, best);
  }

  /** клетка в пределах двух шагов от фигуры стороны side */
  near(side: Side, s: number) {
    return this.cells.some((p, i) => p?.side === side && Math.max(Math.abs(rowOf(i) - rowOf(s)), Math.abs(colOf(i) - colOf(s))) <= 2);
  }

  override buttons() { return this.addon.buttons?.(this) ?? []; }

  info() {
    const lines = [`Фигуры: вы ${this.pieces(0)} · бот ${this.pieces(1)}`];
    if (this.kind === 'chess' && !this.addon.fog && inCheck(this.cells, 0)) lines.push('⚠ Вам шах!');
    return [...lines, ...(this.addon.info?.(this) ?? [])];
  }

  view(): Item[] {
    const out: Item[] = [];
    const targets = this.selected === null ? [] : this.moves(0).filter((m) => m.from === this.selected);
    for (let s = 0; s < 64; s++) {
      const r = rowOf(s), c = colOf(s);
      const seen = this.addon.visible?.(this, s) ?? true;
      const t = targets.find((m) => m.to === s);
      const click = this.act(() => this.clickSquare(s));
      const base = dark(r, c) ? '#8a5a3b' : '#ead9b5';
      out.push({
        key: `t${s}`, kind: 'tile', x: xOf(s), z: zOf(s), color: seen ? base : dark(r, c) ? '#2b3a4d' : '#3b4d63',
        mark: this.selected === s ? 'sel' : t ? (t.captures.length ? 'capture' : 'move') : undefined,
        onClick: click, ...this.addon.tile?.(this, s),
      });
      const p = this.cells[s];
      if (p && (p.side === 0 || seen)) {
        const man = p.type === 'man' || p.type === 'dama';
        out.push({ key: `p${p.id}`, kind: man ? 'disc' : 'piece', type: p.type, side: p.side, x: xOf(s), z: zOf(s), onClick: click });
      }
    }
    return [...out, ...(this.addon.items?.(this) ?? [])];
  }
}

export const summonOrder: PieceType[] = ['n', 'b', 'r', 'n', 'q'];
