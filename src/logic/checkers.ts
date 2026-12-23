import { Cells, Move, Side, colOf, inside, newPiece, rowOf, sq } from './board';

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
export const dark = (r: number, c: number) => (r + c) % 2 === 0;

export function initialCheckers(): Cells {
  const b: Cells = Array(64).fill(null);
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      if (!dark(r, c)) continue;
      if (r < 3) b[sq(r, c)] = newPiece('man', 0);
      if (r > 4) b[sq(r, c)] = newPiece('man', 1);
    }
  return b;
}

/** Русские шашки: бой обязателен, простые бьют назад, дамки «летают». */
export function checkersMoves(b: Cells, side: Side): Move[] {
  const captures: Move[] = [];
  const quiet: Move[] = [];
  for (let from = 0; from < 64; from++) {
    const p = b[from];
    if (!p || p.side !== side) continue;
    const walk = (at: number, king: boolean, taken: number[], path: number[]): boolean => {
      let extended = false;
      for (const [dr, dc] of DIAG) {
        let r = rowOf(at) + dr, c = colOf(at) + dc;
        if (king) while (inside(r, c) && (!b[sq(r, c)] || sq(r, c) === from)) { r += dr; c += dc; }
        if (!inside(r, c)) continue;
        const mid = sq(r, c);
        const victim = b[mid];
        if (!victim || victim.side === side || taken.includes(mid)) continue;
        r += dr;
        c += dc;
        while (inside(r, c) && (!b[sq(r, c)] || sq(r, c) === from)) {
          const land = sq(r, c);
          extended = true;
          const nowKing = king || r === (side === 0 ? 7 : 0);
          const t = [...taken, mid], pth = [...path, land];
          if (!walk(land, nowKing, t, pth)) captures.push({ from, to: land, captures: t, path: pth });
          if (!king) break;
          r += dr;
          c += dc;
        }
      }
      return extended;
    };
    walk(from, p.type === 'dama', [], []);
    for (const [dr, dc] of DIAG) {
      if (p.type === 'man' && dr !== (side === 0 ? 1 : -1)) continue;
      let r = rowOf(from) + dr, c = colOf(from) + dc;
      while (inside(r, c) && !b[sq(r, c)]) {
        quiet.push({ from, to: sq(r, c), captures: [], path: [sq(r, c)] });
        if (p.type === 'man') break;
        r += dr;
        c += dc;
      }
    }
  }
  return captures.length ? captures : quiet;
}
