/** Небо вокруг поля: ночной купол со звёздами и названием игры. */
import * as THREE from 'three';

export function skyTexture(): THREE.CanvasTexture {
  const W = 4096, H = 2048;
  const el = document.createElement('canvas');
  el.width = W;
  el.height = H;
  const c = el.getContext('2d')!;
  // горизонт посередине: выше — небо, ниже — глубина, на фоне которой видно поле
  const back = c.createLinearGradient(0, 0, 0, H);
  for (const [at, color] of [[0, '#060916'], [0.35, '#152044'], [0.49, '#5a3f66'], [0.52, '#33294a'], [0.65, '#161c2e'], [1, '#0a0d16']] as const) back.addColorStop(at, color);
  c.fillStyle = back;
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) {
    c.globalAlpha = 0.15 + Math.random() * 0.6;
    c.fillStyle = '#dfe6ff';
    const s = 1 + Math.random() * 3;
    c.fillRect(Math.random() * W, Math.random() * H, s, s);
  }

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '900 40px system-ui, sans-serif';
  // название идёт кольцами: камера смотрит на поле сверху, поэтому большинство колец ниже горизонта
  const rings = [[14, 7, 0.6], [0, 7, 0.55], [-13, 7, 0.55], [-23, 6, 0.55], [-34, 5, 0.75], [-47, 4, 0.5], [-62, 3, 0.45]] as const;
  rings.forEach(([elevation, repeats, alpha], row) => {
    const y = H / 2 - (elevation / 180) * H;
    // на развёртке текст растягиваем, чтобы на куполе он не сплющивался
    const stretch = 1 / Math.cos((elevation * Math.PI) / 180);
    for (let i = 0; i < repeats; i++) {
      // W/4 — направление, куда камера смотрит в начале партии
      const x = (W / 4 + ((i + (row % 2 ? 0.5 : 0)) * W) / repeats) % W;
      for (const shift of [-W, 0, W]) {
        c.save();
        c.translate(x + shift, y);
        c.scale(stretch, 1);
        c.globalAlpha = alpha;
        c.shadowColor = '#ffb020';
        c.shadowBlur = 16;
        c.fillStyle = '#ffd24a';
        c.fillText('♞ ШАХМАТНЫЙ ФРОНТ', 0, 0);
        c.restore();
      }
    }
  });

  const map = new THREE.CanvasTexture(el);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
