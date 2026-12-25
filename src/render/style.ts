/** Стили фигур, досок и освещения. Одни и те же определения берут и игра, и окно предпросмотра. */
import * as THREE from 'three';
import type { Side } from '../sim/config';

export type PieceStyle = 'classic' | 'wood' | 'glass' | 'metal' | 'marble';
export type BoardStyle = 'auto' | 'wood' | 'gray' | 'marble' | 'night';
export type TimeOfDay = 'day' | 'dusk' | 'night';
export type Gloss = 'matte' | 'normal' | 'glossy';

export const PIECE_STYLES: Record<PieceStyle, string> = { classic: 'Классика', wood: 'Дерево', glass: 'Стекло', metal: 'Металл', marble: 'Мрамор' };
export const BOARD_STYLES: Record<BoardStyle, string> = { auto: 'По режиму', wood: 'Дерево', gray: 'Серое', marble: 'Мрамор', night: 'Ночное' };
export const TIMES: Record<TimeOfDay, string> = { day: 'День', dusk: 'Закат', night: 'Ночь' };

/** цвета сторон: светлые и тёмные фигуры по стилю */
const PALETTE: Record<PieceStyle, { light: string; dark: string }> = {
  classic: { light: '#f4ead0', dark: '#33343f' },
  wood: { light: '#e3b77d', dark: '#6b3d22' },
  glass: { light: '#d8f3ff', dark: '#6fc8ff' },
  metal: { light: '#dfe4ea', dark: '#4a5160' },
  marble: { light: '#f4f3ef', dark: '#2b2f38' },
};

const GLOSS: Record<Gloss, number> = { matte: 1.35, normal: 1, glossy: 0.55 };

/** материал тела фигуры: цвет стороны, стиль и блеск */
export function makeSkin(style: PieceStyle, side: Side, gloss: Gloss): THREE.Material {
  const color = side === 0 ? PALETTE[style].light : PALETTE[style].dark;
  const rough = (base: number) => Math.min(1, base * GLOSS[gloss]);
  switch (style) {
    case 'wood': return new THREE.MeshStandardMaterial({ color, roughness: rough(0.62), metalness: 0 });
    case 'glass': return new THREE.MeshPhysicalMaterial({ color, roughness: rough(0.05), metalness: 0, transmission: 0.85, thickness: 0.6, ior: 1.45, transparent: true, opacity: 0.95 });
    case 'metal': return new THREE.MeshStandardMaterial({ color, roughness: rough(0.25), metalness: 1 });
    case 'marble': return new THREE.MeshPhysicalMaterial({ color, roughness: rough(0.3), metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    default: return new THREE.MeshStandardMaterial({ color, roughness: rough(side === 0 ? 0.4 : 0.35), metalness: side === 0 ? 0.15 : 0.4 });
  }
}

/** цвета клеток, рамы и грани для каждой доски */
export const BOARDS: Record<Exclude<BoardStyle, 'auto'>, { light: string; dark: string; rim: string; rough: number; veins?: boolean; grain: 'wood' | 'dots' | 'marble' | 'none' }> = {
  wood: { light: '#d9c8a0', dark: '#87603f', rim: '#3b2a1d', rough: 0.85, grain: 'wood' },
  gray: { light: '#b4b8bd', dark: '#8b9097', rim: '#3a3e45', rough: 0.85, grain: 'dots' },
  marble: { light: '#ecebe6', dark: '#8e949c', rim: '#50565e', rough: 0.35, veins: true, grain: 'marble' },
  night: { light: '#3a4358', dark: '#1c2231', rim: '#0d1018', rough: 0.6, grain: 'none' },
};

/** текстура доски: клетки, фаска, зерно и граница половин */
export function boardCanvas(key: Exclude<BoardStyle, 'auto'>, size: number, px = 32): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = el.height = size * px;
  const c = el.getContext('2d')!;
  const b = BOARDS[key];
  for (let r = 0; r < size; r++)
    for (let col = 0; col < size; col++) {
      const x = col * px, y = r * px;
      c.fillStyle = (r + col) % 2 ? b.light : b.dark;
      c.fillRect(x, y, px, px);
      c.fillStyle = '#ffffff24';
      c.fillRect(x, y, px, 1);
      c.fillRect(x, y, 1, px);
      c.fillStyle = '#00000030';
      c.fillRect(x, y + px - 1, px, 1);
      c.fillRect(x + px - 1, y, 1, px);
      for (let i = 0; i < 9; i++) {
        c.fillStyle = Math.random() < 0.5 ? '#ffffff12' : '#00000016';
        if (b.grain === 'dots') c.fillRect(x + Math.random() * (px - 3), y + Math.random() * (px - 3), 1 + Math.random() * 2, 1 + Math.random() * 2);
        else if (b.grain === 'wood') c.fillRect(x + 1, y + 2 + Math.random() * (px - 5), px - 2, 1);
      }
      if (b.veins) {
        c.strokeStyle = '#ffffff40';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x + Math.random() * px, y);
        c.bezierCurveTo(x + px * 0.3, y + px * 0.3, x + px * 0.7, y + px * 0.6, x + Math.random() * px, y + px);
        c.stroke();
      }
    }
  c.fillStyle = '#ffffff70';
  c.fillRect(0, (size / 2) * px - 2, size * px, 4);
  return el;
}

/** освещение и небо по времени суток */
export const SKY: Record<TimeOfDay, { sky: string; hemi: [string, string, number]; sun: [string, number] }> = {
  day: { sky: '#1b2433', hemi: ['#dfeaff', '#2a2620', 1.5], sun: ['#fff1d8', 1.9] },
  dusk: { sky: '#2a2038', hemi: ['#ffd2b0', '#2a1c18', 1.1], sun: ['#ffb07a', 2.3] },
  night: { sky: '#0a0e16', hemi: ['#8ea6e0', '#141820', 0.7], sun: ['#9fb6ff', 0.9] },
};
