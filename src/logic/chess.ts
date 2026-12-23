import { Cells, Move, Side, PieceType, applyMove, cloneCells, colOf, inside, newPiece, other, rowOf, sq } from './board';

export interface ChessOptions {
  /** «Шашматы»: любая фигура может ещё и перепрыгивать врагов по диагонали */
  jumps?: boolean;
}

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KNIGHT = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

export function initialChess(): Cells {
  const b: Cells = Array(64).fill(null);
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  for (let c = 0; c < 8; c++) {
    b[sq(0, c)] = newPiece(back[c], 0);
    b[sq(1, c)] = newPiece('p', 0);
    b[sq(6, c)] = newPiece('p', 1);
    b[sq(7, c)] = newPiece(back[c], 1);
  }
  return b;
}

export function attacked(b: Cells, target: number, by: Side): boolean {
  const tr = rowOf(target), tc = colOf(target);
  const at = (r: number, c: number) => (inside(r, c) ? b[sq(r, c)] : null);
  const is = (r: number, c: number, ...types: PieceType[]) => {
    const p = at(r, c);
    return !!p && p.side === by && types.includes(p.type);
  };
  const pr = tr - (by === 0 ? 1 : -1);
  if (is(pr, tc - 1, 'p') || is(pr, tc + 1, 'p')) return true;
  if (KNIGHT.some(([dr, dc]) => is(tr + dr, tc + dc, 'n'))) return true;
  if ([...DIAG, ...ORTHO].some(([dr, dc]) => is(tr + dr, tc + dc, 'k'))) return true;
  for (const [dirs, types] of [[DIAG, ['b', 'q']], [ORTHO, ['r', 'q']]] as const) {
    for (const [dr, dc] of dirs) {
      let r = tr + dr, c = tc + dc;
      while (inside(r, c)) {
        if (b[sq(r, c)]) {
          if (is(r, c, ...types)) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }
  }
  return false;
}

export const kingSquare = (b: Cells, side: Side) => b.findIndex((p) => p?.type === 'k' && p.side === side);
export function inCheck(b: Cells, side: Side): boolean {
  const k = kingSquare(b, side);
  return k >= 0 && attacked(b, k, other(side));
}

export function pseudoMoves(b: Cells, side: Side, opts: ChessOptions = {}): Move[] {
  const out: Move[] = [];
  const add = (from: number, to: number, captures: number[] = b[to] ? [to] : []) => out.push({ from, to, captures, path: [to] });
  for (let from = 0; from < 64; from++) {
    const p = b[from];
    if (!p || p.side !== side) continue;
    const r = rowOf(from), c = colOf(from);
    const step = (dirs: number[][], slide: boolean) => {
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inside(nr, nc)) {
          const t = b[sq(nr, nc)];
          if (t?.side === side) break;
          add(from, sq(nr, nc));
          if (t || !slide) break;
          nr += dr;
          nc += dc;
        }
      }
    };
    switch (p.type) {
      case 'p': {
        const d = side === 0 ? 1 : -1;
        if (inside(r + d, c) && !b[sq(r + d, c)]) {
          add(from, sq(r + d, c));
          if (r === (side === 0 ? 1 : 6) && !b[sq(r + 2 * d, c)]) add(from, sq(r + 2 * d, c));
        }
        for (const dc of [-1, 1]) {
          if (!inside(r + d, c + dc)) continue;
          const t = b[sq(r + d, c + dc)];
          const beside = b[sq(r, c + dc)];
          if (t && t.side !== side) add(from, sq(r + d, c + dc));
          else if (!t && beside?.doubled && beside.side !== side) add(from, sq(r + d, c + dc), [sq(r, c + dc)]);
        }
        break;
      }
      case 'n': step(KNIGHT, false); break;
      case 'b': step(DIAG, true); break;
      case 'r': step(ORTHO, true); break;
      case 'q': step([...DIAG, ...ORTHO], true); break;
      case 'k': {
        step([...DIAG, ...ORTHO], false);
        const home = side === 0 ? 0 : 7;
        if (!p.moved && r === home && c === 4 && !attacked(b, from, other(side))) {
          for (const [rookC, dir] of [[7, 1], [0, -1]]) {
            const rook = b[sq(home, rookC)];
            if (!rook || rook.type !== 'r' || rook.side !== side || rook.moved) continue;
            let free = true;
            for (let x = c + dir; x !== rookC; x += dir) if (b[sq(home, x)]) free = false;
            if (free && !attacked(b, sq(home, c + dir), other(side)))
              out.push({ from, to: sq(home, c + 2 * dir), captures: [], path: [sq(home, c + 2 * dir)], castle: { from: sq(home, rookC), to: sq(home, c + dir) } });
          }
        }
        break;
      }
    }
    if (opts.jumps) addJumps(b, side, from, out);
  }
  return out;
}

/** Шашечные прыжки для шахматных фигур. Короля перепрыгиванием съесть нельзя. */
function addJumps(b: Cells, side: Side, from: number, out: Move[]) {
  const walk = (at: number, captures: number[], path: number[]) => {
    for (const [dr, dc] of DIAG) {
      const mr = rowOf(at) + dr, mc = colOf(at) + dc;
      const lr = mr + dr, lc = mc + dc;
      if (!inside(lr, lc)) continue;
      const mid = sq(mr, mc), land = sq(lr, lc);
      const victim = b[mid];
      if (!victim || victim.side === side || victim.type === 'k' || captures.includes(mid)) continue;
      if (b[land] && land !== from) continue;
      const cap = [...captures, mid], p = [...path, land];
      if (land !== from) out.push({ from, to: land, captures: cap, path: p });
      walk(land, cap, p);
    }
  };
  walk(from, [], []);
}

export function legalChess(b: Cells, side: Side, opts: ChessOptions = {}): Move[] {
  return pseudoMoves(b, side, opts).filter((m) => {
    const n = cloneCells(b);
    applyMove(n, m);
    return !inCheck(n, side);
  });
}
