/** Общая модель доски 8×8 для шахмат и шашек. Сторона 0 — игрок (внизу), 1 — бот. */
export type Side = 0 | 1;
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k' | 'man' | 'dama';
export interface Piece {
  id: number;
  type: PieceType;
  side: Side;
  moved?: boolean;
  /** пешка только что сделала двойной ход (для взятия на проходе) */
  doubled?: boolean;
}
export type Cells = (Piece | null)[];
export interface Move {
  from: number;
  to: number;
  captures: number[];
  /** клетки приземления по порядку (для цепочек взятий) */
  path: number[];
  castle?: { from: number; to: number };
}

let nextId = 1;
export const newPiece = (type: PieceType, side: Side): Piece => ({ id: nextId++, type, side });

export const rowOf = (s: number) => s >> 3;
export const colOf = (s: number) => s & 7;
export const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
export const sq = (r: number, c: number) => r * 8 + c;
export const cloneCells = (b: Cells): Cells => b.map((p) => (p ? { ...p } : null));
export const other = (s: Side): Side => (s === 0 ? 1 : 0);

export function applyMove(b: Cells, m: Move): void {
  const p = b[m.from]!;
  for (const x of b) if (x) x.doubled = false;
  b[m.from] = null;
  for (const c of m.captures) b[c] = null;
  b[m.to] = p;
  if (p.type === 'p' && Math.abs(rowOf(m.to) - rowOf(m.from)) === 2 && !m.captures.length && colOf(m.to) === colOf(m.from)) p.doubled = true;
  p.moved = true;
  if (m.castle) {
    const rook = b[m.castle.from]!;
    b[m.castle.from] = null;
    b[m.castle.to] = rook;
    rook.moved = true;
  }
  const last = (side: Side) => (side === 0 ? 7 : 0);
  if (p.type === 'p' && rowOf(m.to) === last(p.side)) p.type = 'q';
  // русские шашки: дамкой становятся и посреди боя
  if (p.type === 'man' && m.path.some((s) => rowOf(s) === last(p.side))) p.type = 'dama';
}
