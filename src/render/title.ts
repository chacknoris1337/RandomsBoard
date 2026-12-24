/** Название игры за доской. */
import * as THREE from 'three';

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
