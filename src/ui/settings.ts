import type { Difficulty } from '../sim/bot';
import type { BoardStyle, Gloss, PieceStyle, TimeOfDay } from '../render/style';

/** Настройки игры и графики: живут в localStorage, применяются сразу. */
export interface Graphics {
  resolution: 'low' | 'mid' | 'high';
  shadows: 'off' | 'soft' | 'sharp';
  effects: 'low' | 'mid' | 'high';
  shake: 'on' | 'off';
  board: BoardStyle;
  /** стиль фигур: классика, дерево, стекло, металл, мрамор */
  piecesStyle: PieceStyle;
  /** блеск материалов: матовые, обычные, глянцевые */
  gloss: Gloss;
  /** время суток: небо, освещение */
  time: TimeOfDay;
  /** туман вдали */
  fog: 'on' | 'off';
  /** сложность бота */
  level: Difficulty;
}

export const PRESETS = {
  low: { resolution: 'low', shadows: 'off', effects: 'low' },
  mid: { resolution: 'mid', shadows: 'soft', effects: 'mid' },
  high: { resolution: 'high', shadows: 'sharp', effects: 'high' },
} as const;

const KEY = 'chess-front-graphics';

/** на сенсорных устройствах по умолчанию среднее качество */
export function loadGraphics(touch: boolean): Graphics {
  const base: Graphics = { ...PRESETS[touch ? 'mid' : 'high'], shake: 'on', board: 'auto', piecesStyle: 'classic', gloss: 'normal', time: 'day', fog: 'off', level: touch ? 'easy' : 'normal' };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return base;
  }
}

export function saveGraphics(g: Graphics) {
  try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* приватный режим — не сохраняем */ }
}
