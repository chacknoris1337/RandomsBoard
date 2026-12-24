/** Небо вокруг поля: ночной купол со звёздами и название игры за доской. */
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

  const map = new THREE.CanvasTexture(el);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** насколько далеко от камеры висит название — дальше любой точки поля */
const DEPTH = 350;

/**
 * Одна надпись по центру экрана, позади всего. Она ребёнок камеры, поэтому не уезжает
 * при повороте, а доска закрывает её по глубине: отведёте камеру — станет видно.
 */
export function titleBackdrop(): { mesh: THREE.Mesh; fit: (camera: THREE.PerspectiveCamera) => void } {
  const el = document.createElement('canvas');
  el.width = 1536;
  el.height = 640;
  const c = el.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#ffd24a';
  c.shadowColor = '#ffb020';
  c.shadowBlur = 40;
  c.font = '900 220px system-ui, sans-serif';
  c.fillText('ШАХМАТНЫЙ', 768, 210, 1450);
  c.fillText('♞ ФРОНТ ♞', 768, 440, 1450);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, el.height / el.width), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.8, depthWrite: false }));
  mesh.position.z = -DEPTH;
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return {
    mesh,
    fit: (camera) => {
      const height = 2 * DEPTH * Math.tan((camera.fov * Math.PI) / 360);
      // по ширине — большую часть экрана, на низком экране не выше его половины
      mesh.scale.setScalar(Math.min(height * camera.aspect * 0.8, height * 1.2));
    },
  };
}
