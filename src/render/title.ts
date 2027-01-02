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
  // цветом чуть светлее фона: название читается, но не спорит с полем
  c.fillStyle = '#2b3449';
  c.font = '900 270px system-ui, sans-serif';
  c.fillText('ШАХМАТЫ', 768, 180, 1480);
  c.font = '900 130px system-ui, sans-serif';
  c.fillText('БОЕВОЕ ОБНОВЛЕНИЕ', 768, 390, 1480);
  c.font = '700 70px system-ui, sans-serif';
  c.fillText('♞ CHESS: COMBAT UPDATE ♞', 768, 525, 1480);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, el.height / el.width), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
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
