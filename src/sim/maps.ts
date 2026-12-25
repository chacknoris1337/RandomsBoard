/** Карты: размер доски и расстановка камней. Камни зеркальны (поворот на 180°), стороны в равных условиях. */
import type { ModeId } from './config';

export type MapId = 'random' | 'chess' | 'field' | 'river' | 'fortress' | 'arena' | 'corridors';
type Cell = [number, number];

export interface MapDef {
  name: string;
  desc: string;
  /** своя доска вместо доски режима */
  size?: number;
  /** камни половины игрока; вторая половина получается отражением. Без него камни случайные */
  rocks?: (size: number, pawnRow: number) => Cell[];
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

export const MAPS: Record<MapId, MapDef> = {
  random: { name: 'Случайная', desc: 'каменные гряды каждый раз новые' },
  chess: { name: 'Шахматная доска 8×8', desc: 'классическая расстановка, бой лицом к лицу', size: 8, rocks: () => [] },
  field: { name: 'Чистое поле', desc: 'ни одного камня — спрятаться негде', rocks: () => [] },
  river: {
    name: 'Река', desc: 'каменное русло и три переправы',
    rocks: (size) => {
      const mid = (size - 1) / 2;
      const bridge = (c: number) => Math.abs(c - mid) < 3 || Math.abs(Math.abs(c - mid) - size * 0.32) < 2;
      return range(0, size - 1).filter((c) => !bridge(c)).map((c) => [c, size / 2 - 1] as Cell);
    },
  },
  fortress: {
    name: 'Крепости', desc: 'стены с воротами перед каждой армией',
    rocks: (size, pawnRow) => {
      const row = pawnRow + 7, mid = (size - 1) / 2;
      // в тотальной войне крепостей три — по одной перед каждым полком
      return (size > 32 ? [-16, 0, 16] : [0]).flatMap((shift) => [
        ...range(0, size - 1).filter((c) => { const d = Math.abs(c - mid - shift); return d > 2 && d < 8; }).map((c) => [c, row] as Cell),
        ...range(row - 3, row - 1).flatMap((r) => [[size / 2 - 8 + shift, r], [size / 2 + 7 + shift, r]] as Cell[]),
      ]);
    },
  },
  arena: {
    name: 'Арена', desc: 'кольцо с четырьмя входами в центре',
    rocks: (size) => {
      const mid = (size - 1) / 2, radius = size === 64 ? 14 : 8;
      return range(0, size / 2 - 1).flatMap((r) => range(0, size - 1).filter((c) => {
        const dx = c - mid, dy = r - mid, d = Math.hypot(dx, dy);
        return (Math.abs(d - radius) < 0.75 && Math.abs(dx) > 1.6 && Math.abs(dy) > 1.6) || (Math.abs(dx) < 1 && Math.abs(dy) < 1);
      }).map((c) => [c, r] as Cell));
    },
  },
  corridors: {
    name: 'Коридоры', desc: 'длинные стены делят поле на проходы',
    rocks: (size, pawnRow) => {
      const rows = range(pawnRow + (size > 32 ? 12 : 6), size / 2 - 3);
      const cols = size > 32 ? [7, 15, 23, 31, 32, 40, 48, 56] : [6, 12, 19, 25];
      return cols.flatMap((c) => rows.map((r) => [c, r] as Cell));
    },
  },
};

/** тотальной войне нужно три полка — на 8×8 они не помещаются */
export const mapAllowed = (map: MapId, mode: ModeId) => mode !== 'total' || !MAPS[map].size;
