import { PAWN_ROW, PieceType, Side, SIZE, SLIDE } from './config';

export interface Unit { id: number; type: PieceType; side: Side; c: number; r: number }
export type Grid<T extends Unit = Unit> = (T | null)[] & { rocks: Uint8Array };

export const idx = (c: number, r: number) => r * SIZE + c;
export const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < SIZE && r < SIZE;
export const forward = (side: Side) => (side === 0 ? 1 : -1);
export const isRock = (grid: Grid, c: number, r: number) => inside(c, r) && !!grid.rocks[idx(c, r)];
export const startRow = (side: Side) => (side === 0 ? PAWN_ROW : SIZE - 1 - PAWN_ROW);

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ALL = [...ORTHO, ...DIAG];
const KNIGHT = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

export interface Move { c: number; r: number; capture: boolean }

export function movesOf(grid: Grid, p: Unit): Move[] {
  const out: Move[] = [];
  const at = (c: number, r: number) => grid[idx(c, r)];
  const ray = (dirs: number[][], range: number) => {
    for (const [dc, dr] of dirs)
      for (let k = 1; k <= range; k++) {
        const c = p.c + dc * k, r = p.r + dr * k;
        if (!inside(c, r) || isRock(grid, c, r)) break;
        const t = at(c, r);
        if (t?.side === p.side) break;
        out.push({ c, r, capture: !!t });
        if (t) break;
      }
  };
  switch (p.type) {
    case 'p': {
      const d = forward(p.side), r = p.r + d;
      if (r < 0 || r >= SIZE) break;
      const rock = isRock(grid, p.c, r);
      const blocked = rock || !!at(p.c, r);
      // перед камнем пешка может шагнуть вбок, чтобы обойти его
      if (rock)
        for (const c of [p.c - 1, p.c + 1])
          if (inside(c, p.r) && !isRock(grid, c, p.r) && !at(c, p.r)) out.push({ c, r: p.r, capture: false });
      if (!blocked) {
        out.push({ c: p.c, r, capture: false });
        if (p.r === startRow(p.side) && !at(p.c, r + d) && !isRock(grid, p.c, r + d)) out.push({ c: p.c, r: r + d, capture: false });
      }
      for (const c of [p.c - 1, p.c + 1]) {
        if (!inside(c, r) || isRock(grid, c, r)) continue;
        const t = at(c, r);
        if (t && t.side !== p.side) out.push({ c, r, capture: true });
        // упёрлась лоб в лоб — можно обойти по диагонали, иначе пешки встанут намертво
        else if (!t && blocked) out.push({ c, r, capture: false });
      }
      break;
    }
    case 'n':
      for (const [dc, dr] of KNIGHT) {
        const c = p.c + dc, r = p.r + dr;
        if (inside(c, r) && !isRock(grid, c, r) && at(c, r)?.side !== p.side) out.push({ c, r, capture: !!at(c, r) });
      }
      break;
    case 'b': ray(DIAG, SLIDE); break;
    case 'r': ray(ORTHO, SLIDE); break;
    case 'q': ray(ALL, SLIDE); break;
    case 'k':
    case 's': ray(ALL, 1); break;
  }
  return out;
}

/** Бьёт ли сторона by клетку (c, r). ignore — фигура, которую считаем убранной с доски. */
export function attacked(grid: Grid, c: number, r: number, by: Side, ignore?: Unit): boolean {
  const is = (x: number, y: number, types: string) => {
    if (!inside(x, y)) return false;
    const p = grid[idx(x, y)];
    return !!p && p !== ignore && p.side === by && types.includes(p.type);
  };
  const pr = r - forward(by);
  if (is(c - 1, pr, 'p') || is(c + 1, pr, 'p')) return true;
  if (KNIGHT.some(([dc, dr]) => is(c + dc, r + dr, 'n'))) return true;
  if (ALL.some(([dc, dr]) => is(c + dc, r + dr, 'ks'))) return true;
  for (const [dirs, types] of [[DIAG, 'bq'], [ORTHO, 'rq']] as const)
    for (const [dc, dr] of dirs)
      for (let k = 1; k <= SLIDE; k++) {
        const x = c + dc * k, y = r + dr * k;
        if (!inside(x, y) || isRock(grid, x, y)) break;
        const p = grid[idx(x, y)];
        if (!p || p === ignore) continue;
        if (is(x, y, types)) return true;
        break;
      }
  return false;
}
