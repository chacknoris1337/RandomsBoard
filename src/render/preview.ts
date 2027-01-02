/** Окошко в настройках: мини-поле с теми же фигурами, стилем доски и освещением, что в игре. */
import * as THREE from 'three';
import type { Graphics } from '../ui/settings';
import { pieceModel } from './models';
import { BoardStyle, boardCanvas, BOARDS, SKY } from './style';

const N = 8;
/** стартовая расстановка для показа: четыре фигуры каждой стороны и пешки */
const LINEUP: [number, number, 'p' | 'k' | 'q' | 'n' | 'r'][] = [];
for (let c = 0; c < 4; c++) {
  LINEUP.push([c, 0, (['r', 'n', 'q', 'k'] as const)[c]], [c, 1, 'p']);
  LINEUP.push([c + 4, N - 1, (['k', 'q', 'n', 'r'] as const)[c]], [c + 4, N - 2, 'p']);
}

export class StylePreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private hemi = new THREE.HemisphereLight('#dfeaff', '#2a2620', 1.5);
  private sun = new THREE.DirectionalLight('#fff1d8', 1.9);
  private pieces = new THREE.Group();
  private board: THREE.Group | null = null;
  private boardKey = '';

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.sun.position.set(-7, 13, 8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, far: 40 });
    this.scene.add(this.hemi, this.sun, this.pieces);
    // камера смотрит на поле сбоку и сверху, как в игре
    this.camera.position.set(0, 7.5, 8.5);
    this.camera.lookAt(0, 0, 0);
  }

  /** перерисовать окошко по текущим настройкам */
  set(g: Graphics, width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const sky = SKY[g.time];
    this.scene.background = new THREE.Color(sky.sky);
    this.scene.fog = g.fog === 'on' ? new THREE.Fog(sky.sky, 14, 34) : null;
    this.hemi.color.set(sky.hemi[0]);
    this.hemi.groundColor.set(sky.hemi[1]);
    this.hemi.intensity = sky.hemi[2];
    this.sun.color.set(sky.sun[0]);
    this.sun.intensity = sky.sun[1];
    this.renderer.shadowMap.enabled = g.shadows !== 'off';
    this.sun.castShadow = g.shadows !== 'off';
    this.buildBoard(g.board === 'auto' ? 'wood' : g.board);
    // фигуры берём из игровых моделей: стиль уже применён к общим материалам
    this.pieces.clear();
    for (const [c, r, type] of LINEUP) {
      const model = pieceModel(type, r < N / 2 ? 1 : 0);
      model.position.set(c - (N - 1) / 2, 0, r - (N - 1) / 2);
      this.pieces.add(model);
    }
    this.renderer.render(this.scene, this.camera);
  }

  private buildBoard(key: Exclude<BoardStyle, 'auto'>) {
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.board?.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
    this.board?.removeFromParent();
    const map = new THREE.CanvasTexture(boardCanvas(key, N));
    map.colorSpace = THREE.SRGBColorSpace;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: BOARDS[key].rough }));
    top.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(N + 0.6, 0.4, N + 0.6), new THREE.MeshStandardMaterial({ color: BOARDS[key].rim, roughness: 0.6 }));
    rim.position.y = -0.22;
    rim.receiveShadow = true;
    this.board = new THREE.Group();
    this.board.add(top, rim);
    this.scene.add(this.board);
  }
}
