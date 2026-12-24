/** Настройки графики: живут в localStorage, применяются сразу. */
export interface Graphics {
  resolution: 'low' | 'mid' | 'high';
  shadows: 'off' | 'soft' | 'sharp';
  effects: 'low' | 'mid' | 'high';
  shake: 'on' | 'off';
  board: 'auto' | 'wood' | 'gray';
}

export const PRESETS = {
  low: { resolution: 'low', shadows: 'off', effects: 'low' },
  mid: { resolution: 'mid', shadows: 'soft', effects: 'mid' },
  high: { resolution: 'high', shadows: 'sharp', effects: 'high' },
} as const;

const KEY = 'chess-front-graphics';

/** на сенсорных устройствах по умолчанию среднее качество */
export function loadGraphics(touch: boolean): Graphics {
  const base: Graphics = { ...PRESETS[touch ? 'mid' : 'high'], shake: 'on', board: 'auto' };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return base;
  }
}

export function saveGraphics(g: Graphics) {
  try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* приватный режим — не сохраняем */ }
}
