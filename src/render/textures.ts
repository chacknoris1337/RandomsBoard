import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

export function canvasTexture(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  let t = cache.get(key);
  if (t) return t;
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

export const FONT = 'system-ui, "Segoe UI Symbol", "Noto Sans Symbols2", sans-serif';

/** Текст по центру, ужимается по ширине. */
export function fit(c: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, color: string) {
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  do c.font = `bold ${size}px ${FONT}`;
  while (c.measureText(text).width > maxW && --size > 10);
  c.fillText(text, x, y);
}
