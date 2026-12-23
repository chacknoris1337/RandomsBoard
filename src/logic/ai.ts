import { Cells, Move, Side, applyMove, cloneCells, colOf, other, rowOf, PieceType } from './board';

const VALUE: Record<PieceType, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000, man: 100, dama: 350 };

function evaluate(b: Cells, side: Side): number {
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const r = rowOf(i), c = colOf(i);
    let v = VALUE[p.type];
    if (p.type !== 'k') v += 14 - 2 * (Math.abs(3.5 - r) + Math.abs(3.5 - c));
    if (p.type === 'p' || p.type === 'man') v += 6 * (p.side === 0 ? r : 7 - r);
    s += p.side === side ? v : -v;
  }
  return s;
}

export type MoveGen = (b: Cells, side: Side) => Move[];

function search(b: Cells, side: Side, depth: number, alpha: number, beta: number, gen: MoveGen): number {
  if (depth <= 0) return evaluate(b, side);
  const moves = gen(b, side).sort((x, y) => y.captures.length - x.captures.length);
  if (!moves.length) return -15000 - depth;
  for (const m of moves) {
    const victimKing = m.captures.some((c) => b[c]?.type === 'k');
    let v: number;
    if (victimKing) v = 100000 + depth;
    else {
      const n = cloneCells(b);
      applyMove(n, m);
      v = -search(n, other(side), depth - 1, -beta, -alpha, gen);
    }
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

/** Ходы из rootMoves, отсортированные от лучшего к худшему (с долей случайности). */
export function rankMoves(b: Cells, side: Side, rootMoves: Move[], gen: MoveGen, depth: number): Move[] {
  return rootMoves
    .map((m) => {
      const n = cloneCells(b);
      applyMove(n, m);
      const king = m.captures.some((c) => b[c]?.type === 'k');
      const score = king ? 1e6 : -search(n, other(side), depth - 1, -Infinity, Infinity, gen);
      return { m, score: score + Math.random() * 15 };
    })
    .sort((x, y) => y.score - x.score)
    .map((x) => x.m);
}
