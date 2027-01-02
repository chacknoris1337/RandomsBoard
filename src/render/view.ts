/** Рисует World: каждый кадр синхронизирует сцену с симуляцией и проигрывает эффекты событий. */
import * as THREE from 'three';
import { Cinema } from './cinema';
import { titleBackdrop } from './title';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AA, BOMB, CARPET, DRONE, FIGHTER, FLAME, GRENADE, PAWN_ROW, Side, SIZE, TANK, TENT } from '../sim/config';
import type { Move } from '../sim/moves';
import { GameEvent, Piece, World } from '../sim/world';
import { aaModel, bombModel, crateModel, droneModel, grenadeModel, rockModel, tentModel, mineModel, pieceModel, planeModel, rocketModel, setSkin, skinOf, SIDE_COLOR, tankModel, weaponModel } from './models';
import { BOARDS, boardCanvas, BoardStyle, makeSkin, SKY } from './style';
import { Particles } from './particles';
import type { Graphics } from '../ui/settings';

export const wx = (c: number) => c - (SIZE - 1) / 2;
export const wz = (r: number) => (SIZE - 1) / 2 - r;
const AIM_HEIGHT = 0.6;
/** на телефонах экономим: меньше пикселей, теней и частиц */
export const TOUCH = matchMedia('(pointer: coarse)').matches;
const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface Overlay {
  /** клетки, куда может пойти управляемая фигура */
  moves: Move[];
  selected?: number;
  cursor?: { c: number; r: number; kind: 'cell' | 'aa' | 'bomb' | 'carpet' | 'grenade'; ok: boolean };
  /** фигуры, на которые можно сесть: свои отмечаем жёлтым, вражеские — красным */
  picks?: { side: number; c: number; r: number }[];
  /** вид сверху на всё поле, камеру не крутим */
  overview?: boolean;
  /** где отметить управляемую технику */
  ride?: { x: number; y: number };
  /** линия прицела от управляемой фигуры (сенсорный экран) */
  aim?: { x0: number; y0: number; x: number; y: number };
}

interface PieceView { rest: THREE.Mesh; group: THREE.Group; model: THREE.Group; type: string; bar: THREE.Sprite; fill: THREE.Sprite; hp: number; flash: number; ram: null | { x: number; z: number; t: number }; shield?: THREE.Mesh }

const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

export class View {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
  controls: OrbitControls;
  follow = true;
  /** витрина в главном меню: камера сама облетает доску */
  demo = false;
  private cinema = new Cinema();
  private cinemaTime = 0;
  private title = titleBackdrop();
  private fx: Particles;
  private pieces = new Map<number, PieceView>();
  private dying: { group: THREE.Group; t: number }[] = [];
  private planes = new Map<number, THREE.Group>();
  private bombs = new Map<number, THREE.Group>();
  private shells = new Map<number, THREE.Group>();
  private tanks = new Map<number, ReturnType<typeof tankModel> & { bar: THREE.Sprite }>();
  private mines = new Map<number, ReturnType<typeof mineModel>>();
  private tracers: THREE.InstancedMesh;
  private moveMarks: THREE.Mesh[] = [];
  private ownMarks: THREE.Mesh[] = [];
  private foeMarks: THREE.Mesh[] = [];
  private checkMarks: THREE.Mesh[];
  private selRing: THREE.Mesh;
  private cursor = new THREE.Group();
  private cursorKind = '';
  private rings: { mesh: THREE.Mesh; t: number; radius: number }[] = [];
  private scorches: { mesh: THREE.Mesh; t: number }[] = [];
  private lights: THREE.PointLight[] = [];
  private shake = 0;
  private aimLine?: THREE.Mesh;
  /** высота нижней панели телефона: центр кадра поднимаем над ней */
  dock = 0;
  private lift = 0;

  setGraphics(g: Graphics) {
    this.graphics = { ...g };
    this.renderer.setPixelRatio({ low: Math.min(devicePixelRatio, 1) * 0.75, mid: Math.min(devicePixelRatio, 1.5), high: Math.min(devicePixelRatio, 2) }[g.resolution]);
    this.resize();
    const size = g.shadows === 'sharp' ? 2048 : 1024;
    this.sun.castShadow = g.shadows !== 'off';
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.fx.density = { low: 0.35, mid: 0.7, high: 1 }[g.effects];
    this.fx.limit = { low: 350, mid: 1100, high: 2600 }[g.effects];
    this.debrisScale = this.fx.density;
    for (const l of this.lights) l.visible = g.effects !== 'low';
    this.applyLook(g);
  }

  /** стиль фигур, время суток, туман и блеск — меняем и уже стоящие фигуры */
  private applyLook(g: Graphics) {
    for (const side of [0, 1] as Side[]) {
      const old = skinOf(side), next = makeSkin(g.piecesStyle, side, g.gloss);
      setSkin(side, next);
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.material === old) m.material = next;
      });
      old.dispose();
    }
    const sky = SKY[g.time];
    this.scene.background = new THREE.Color(sky.sky);
    this.scene.fog = g.fog === 'on' ? new THREE.Fog(sky.sky, SIZE > 32 ? 120 : 70, SIZE > 32 ? 320 : 160) : null;
    this.hemi.color.set(sky.hemi[0]);
    this.hemi.groundColor.set(sky.hemi[1]);
    this.hemi.intensity = sky.hemi[2];
    this.sun.color.set(sky.sun[0]);
    this.sun.intensity = sky.sun[1];
  }

  /** камера над всем полем: при выборе места бомбардировки её не крутят */
  setOverview(on: boolean, dt: number) {
    if (on && !this.overview) {
      this.overview = { position: this.camera.position.clone(), target: this.controls.target.clone() };
      this.controls.enabled = false;
      this.followed = null;
    }
    if (!on && this.overview) {
      this.camera.position.copy(this.overview.position);
      this.controls.target.copy(this.overview.target);
      this.overview = null;
      this.controls.enabled = !this.demo;
      this.controls.update();
    }
    if (!this.overview) return;
    // поле целиком: по высоте или по ширине экрана, сверху и немного с наклоном
    const half = SIZE / 2 + 2;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const need = half / Math.min(1, this.camera.aspect);
    const dist = need / Math.tan(fov / 2);
    const k = 1 - Math.exp(-dt * 8);
    this.controls.target.lerp(v(0, 0, 0), k);
    this.camera.position.lerp(v(0, dist * 0.9, dist * 0.55), k);
    this.controls.update();
  }

  /** серое поле — в сапёре и захвате точек, если в настройках не выбрано другое */
  private syncBoard(world: World) {
    const style = this.graphics?.board ?? 'auto';
    // по режиму: серое поле — в сапёре и захвате точек
    const key = style === 'auto' ? (world.minefield || world.zones.length > 0 ? 'gray' : 'wood') : style;
    if (key !== this.boardKey) {
      this.boardKey = key;
      this.buildBoard();
    }
  }

  private smallBlast = (r: number) => r;

  private liftView() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    // при слежении то, чем управляют, стоит ровно в центре экрана; иначе поле приподнято над кнопками
    this.lift += ((this.followed === null ? this.dock / 2 : 0) - this.lift) * 0.12;
    if (this.lift > 0.5) this.camera.setViewOffset(w, h, 0, this.lift, w, h);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }
  private tents = new Map<number, THREE.Group>();
  private missiles = new Map<number, THREE.Group>();
  private crates = new Map<number, THREE.Group>();
  private grenades = new Map<number, THREE.Group>();
  private board = new THREE.Group();
  private boardSize = 0;
  private boardKey: Exclude<BoardStyle, 'auto'> = 'wood';
  private hemi!: THREE.HemisphereLight;
  /** вид сверху на всё поле: пока выбираете место бомбардировки */
  private overview: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private graphics?: Graphics;
  private debrisScale = 1;
  private sun!: THREE.DirectionalLight;
  /** сапёр: холст с цифрами поверх доски */
  private hintMap: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; mesh: THREE.Mesh; source: Uint8Array; version: number } | null = null;
  private zoneViews: { fill: THREE.Mesh; edge: THREE.Mesh; flag: THREE.Mesh; pole: THREE.Mesh }[] = [];
  private zoneSource: unknown = null;
  private arcs = Array.from({ length: 12 }, (_, i) => new THREE.RingGeometry(0.54, 0.68, 32, 1, Math.PI / 2, ((i + 1) / 12) * Math.PI * 2).rotateX(-Math.PI / 2));
  private arcMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
  /** ракурс до запуска дрона — вернёмся к нему, когда он взорвётся */
  private beforeDrone: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private drones = new Map<number, ReturnType<typeof droneModel> & { area: THREE.Mesh }>();
  private rocks = new THREE.Group();
  private rockSource: Uint8Array | null = null;
  /** летящие обломки */
  private debris: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; t: number }[] = [];
  private debrisPool: THREE.Mesh[] = [];
  private debrisMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private debrisGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  /** догорающие костры на местах крушений */
  private fires: { x: number; z: number; t: number }[] = [];
  private beams: { mesh: THREE.Mesh; t: number }[] = [];
  private crashes: { group: THREE.Group; v: THREE.Vector3; t: number }[] = [];
  private time = 0;
  private followed: number | null = null;

  constructor(private host: HTMLElement) {
    this.renderer.shadowMap.enabled = true;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#121722');
    this.camera.add(this.title.mesh);
    this.scene.add(this.camera);
    this.hemi = new THREE.HemisphereLight('#dfeaff', '#2a2620', 1.5);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#fff1d8', 1.9);
    sun.position.set(-14, 30, 16);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, far: 90 });
    this.sun = sun;
    this.scene.add(sun, this.board);
    this.buildBoard();
    this.scene.add(this.rocks);
    this.fx = new Particles(this.scene, 2600);

    this.tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: '#ffe680' }), 300);
    this.tracers.frustumCulled = false;
    this.scene.add(this.tracers);

    const ring = (inner: number, outer: number, color: string, opacity: number) =>
      new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2), flat(color, opacity));
    this.selRing = ring(0.58, 0.76, '#ffe23d', 1);
    this.checkMarks = [0, 1].map(() => ring(0.7, 0.95, '#ff1f1f', 0.95));
    this.scene.add(this.selRing, ...this.checkMarks, this.cursor);
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight('#ffa040', 0, 22, 1.4);
      this.lights.push(l);
      this.scene.add(l);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.3;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 90;
    this.controls.screenSpacePanning = false;
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.resetCamera();
  }

  private buildBoard() {
    this.boardSize = SIZE;
    for (const o of this.board.children as THREE.Mesh[]) {
      const m = o.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
      o.geometry.dispose();
    }
    this.board.clear();
    const span = SIZE / 2 + 10;
    Object.assign(this.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: span * 4 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.position.set(-14, 30, 16).multiplyScalar(SIZE / 32);
    const b = BOARDS[this.boardKey];
    const map = new THREE.CanvasTexture(boardCanvas(this.boardKey, SIZE));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: b.rough }));
    top.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 1.2, 0.8, SIZE + 1.2), new THREE.MeshStandardMaterial({ color: b.rim, roughness: 0.6 }));
    rim.position.y = -0.42;
    this.board.add(top, rim);
  }


  private syncHints(world: World) {
    const source = world.minefield;
    if (this.hintMap && this.hintMap.source !== source) {
      this.scene.remove(this.hintMap.mesh);
      this.hintMap.texture.dispose();
      this.hintMap = null;
    }
    if (!source) return;
    const px = 32;
    if (!this.hintMap) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE * px;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
      mesh.position.y = 0.004;
      this.scene.add(mesh);
      this.hintMap = { canvas, texture, mesh, source, version: -1 };
    }
    if (this.hintMap.version === world.hints) return;
    this.hintMap.version = world.hints;
    const c = this.hintMap.canvas.getContext('2d')!;
    c.clearRect(0, 0, SIZE * px, SIZE * px);
    c.font = 'bold 24px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const colors = ['', '#1746d1', '#0c7a1c', '#d01414', '#5b1690', '#8a1010', '#00767a', '#000', '#444'];
    for (let r = 0; r < SIZE; r++)
      for (let col = 0; col < SIZE; col++) {
        const x = col * px, y = (SIZE - 1 - r) * px;
        if (!world.open[r * SIZE + col]) {
          // нераскрытая клетка — «крышка», под которой может быть мина
          c.fillStyle = '#5c6066';
          c.fillRect(x + 1, y + 1, px - 2, px - 2);
          c.fillStyle = '#8a8f96';
          c.fillRect(x + 1, y + 1, px - 2, 3);
          c.fillRect(x + 1, y + 1, 3, px - 2);
          continue;
        }
        const n = world.minesNear(col, r);
        if (!n) continue;
        c.fillStyle = '#ffffffc0';
        c.fillRect(x + 5, y + 4, px - 10, px - 8);
        c.fillStyle = colors[n];
        c.fillText(String(n), x + px / 2, y + px / 2 + 1);
      }
    this.hintMap.texture.needsUpdate = true;
  }

  private syncZones(world: World) {
    if (this.zoneSource !== world.zones) {
      this.zoneSource = world.zones;
      for (const z of this.zoneViews) this.scene.remove(z.fill, z.edge, z.flag, z.pole);
      this.zoneViews = world.zones.map((z) => {
        // область накрывает ровно те клетки, что считает симуляция
        const cells = (at: number) => Math.floor(at + z.half) - Math.ceil(at - z.half) + 1;
        const w = cells(z.x), d = cells(z.y);
        const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), flat('#ffffff', 0.2));
        const edge = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.72, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2).scale(w, 1, d), flat('#ffffff', 0.9));
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5, 8), new THREE.MeshStandardMaterial({ color: '#ddd' }));
        const flag = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.1, 0.06), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        fill.position.set(wx(z.x), 0.012, wz(z.y));
        edge.position.set(wx(z.x), 0.02, wz(z.y));
        pole.position.set(wx(z.x), 2.5, wz(z.y));
        flag.position.set(wx(z.x) + 0.95, 4.4, wz(z.y));
        if (SIZE < 16) {
          pole.scale.set(0.5, 0.35, 0.5);
          pole.position.y *= 0.35;
          flag.scale.setScalar(0.35);
          flag.position.x = wx(z.x) + 0.33;
        }
        this.scene.add(fill, edge, pole, flag);
        return { fill, edge, flag, pole };
      });
    }
    world.zones.forEach((z, i) => {
      const view = this.zoneViews[i];
      const color = z.owner === null ? '#ffffff' : SIDE_COLOR[z.owner];
      (view.edge.material as THREE.MeshBasicMaterial).color.set(color);
      (view.flag.material as THREE.MeshBasicMaterial).color.set(color);
      const fill = view.fill.material as THREE.MeshBasicMaterial;
      fill.color.set(z.progress ? SIDE_COLOR[z.progress > 0 ? 0 : 1] : '#ffffff');
      fill.opacity = 0.12 + Math.abs(z.progress) * 0.28;
      // флаг поднимается по мере захвата
      view.flag.position.y = (1 + Math.abs(z.progress) * 3.4) * (SIZE < 16 ? 0.35 : 1);
      view.flag.rotation.y = Math.sin(this.time * 3 + i) * 0.2;
    });
  }

  resetCamera() {
    this.followed = null;
    const narrow = Math.max(1, 1.25 / this.camera.aspect);
    // на большой доске начинаем ближе к своей армии, а не со всего поля
    const big = SIZE > 32;
    const z = big ? wz(PAWN_ROW) - 14 : 1;
    this.controls.target.set(0, 0, z);
    this.camera.position.set(0, (big ? 42 : 33) * narrow, z + (big ? 34 : 26) * narrow);
    // телефон в вертикали: всё поле не влезет по ширине — смотрим на свою армию крупнее
    if (this.camera.aspect < 0.8) {
      const near = wz(PAWN_ROW) - 9;
      this.controls.target.set(0, 0, near);
      this.camera.position.set(0, 40, near + 27);
    }
    if (SIZE < 16) {
      const k = Math.max(1, 0.75 / this.camera.aspect);
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(0, 11.5 * k, 9 * k);
    }
    this.controls.maxDistance = SIZE > 32 ? 170 : 90;
    this.controls.update();
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setDemo(on: boolean) {
    this.demo = on;
    this.controls.enabled = !on;
  }

  /** при оружии левая кнопка стреляет, а не крутит камеру */
  setArmed(armed: boolean) {
    this.controls.mouseButtons = armed
      ? { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: null }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.touches = { ONE: armed ? null : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  }

  private ray(x: number, y: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    return ray;
  }

  /** точка доски под курсором в клеточных координатах */
  point(x: number, y: number, height = 0) {
    const hit = this.ray(x, y).ray.intersectPlane(new THREE.Plane(v(0, 1, 0), -height), new THREE.Vector3());
    return hit && { c: hit.x + (SIZE - 1) / 2, r: (SIZE - 1) / 2 - hit.z };
  }
  aim(x: number, y: number) { return this.point(x, y, AIM_HEIGHT); }

  /** экранные координаты клетки (для подсказок обучения) */
  project(c: number, r: number) {
    const q = v(wx(c), 0.3, wz(r)).project(this.camera);
    const box = this.renderer.domElement.getBoundingClientRect();
    return { x: box.left + ((q.x + 1) / 2) * box.width, y: box.top + ((1 - q.y) / 2) * box.height, behind: q.z > 1 };
  }

  /** своя техника под пальцем: сравниваем на экране, самолёт летит высоко над доской */
  vehicleAt(world: World, x: number, y: number): number | undefined {
    const box = this.renderer.domElement.getBoundingClientRect();
    let best: number | undefined, near = 48;
    for (const ride of world.vehicles(0)) {
      const h = ride.kind === 'fighter' ? (world.planes.find((p) => p.id === ride.id)?.h ?? 4) : 0.6;
      const q = v(wx(ride.x), h, wz(ride.y)).project(this.camera);
      const d = Math.hypot(box.left + ((q.x + 1) / 2) * box.width - x, box.top + ((1 - q.y) / 2) * box.height - y);
      if (d < near) { near = d; best = ride.id; }
    }
    return best;
  }

  /** фигура под курсором (по 3D-модели) */
  pieceAt(x: number, y: number): number | undefined {
    const hit = this.ray(x, y).intersectObjects([...this.pieces.values()].map((p) => p.model), true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.id === undefined) o = o.parent;
    return o?.userData.id;
  }

  private makePiece(p: Piece): PieceView {
    const group = new THREE.Group();
    const model = pieceModel(p.type, p.side);
    model.userData.id = p.id;
    const sprite = (color: string, order: number) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false }));
      s.renderOrder = order;
      return s;
    };
    const bar = sprite('#111111', 10), fill = sprite(SIDE_COLOR[p.side], 11);
    bar.position.y = fill.position.y = 2;
    const rest = new THREE.Mesh(this.arcs[0], this.arcMaterial);
    rest.position.y = 0.035;
    rest.visible = false;
    group.add(model, bar, fill, rest);
    this.scene.add(group);
    return { rest, group, model, type: p.type, bar, fill, hp: p.hp, flash: 0, ram: null as null | { x: number; z: number; t: number } };
  }

  private syncPieces(world: World, dt: number) {
    const seen = new Set<number>();
    for (const p of world.pieces) {
      if (!p.alive) continue;
      seen.add(p.id);
      let pv = this.pieces.get(p.id);
      if (pv && pv.type !== p.type) {
        this.scene.remove(pv.group);
        pv = undefined;
      }
      if (!pv) this.pieces.set(p.id, (pv = this.makePiece(p)));
      const q = world.pos(p);
      // конь прыгает, остальные скользят
      const hop = p.t < 1 ? Math.sin(p.t * Math.PI) * (p.type === 'n' ? 1.4 : 0.25) : 0;
      pv.group.position.set(wx(q.x), hop, wz(q.y));
      if (pv.ram) {
        // рывок к королю и отскок назад
        pv.ram.t += dt / 0.36;
        if (pv.ram.t >= 1) pv.ram = null;
        else {
          const k = Math.sin(pv.ram.t * Math.PI);
          pv.group.position.x += pv.ram.x * k;
          pv.group.position.z += pv.ram.z * k;
          pv.group.position.y += k * (p.type === 'n' ? 1.4 : 0.35);
        }
      }
      // дуга перезарядки после хода: заполняется, пока фигура отдыхает
      pv.rest.visible = p.rest > 0 && p.wait > 0;
      if (pv.rest.visible) pv.rest.geometry = this.arcs[Math.max(0, Math.min(11, Math.floor((1 - p.wait / p.rest) * 12)))];
      pv.rest.position.y = 0.035 - hop;
      pv.flash = Math.max(0, pv.flash - dt);
      pv.model.position.x = pv.flash ? rnd(0.07) : 0;
      const show = p.type === 'k' || p.hp < p.maxHp;
      pv.bar.visible = pv.fill.visible = show;
      if (show) {
        const w = p.type === 'k' ? 2 : 1, k = Math.max(0, p.hp / p.maxHp);
        pv.bar.scale.set(w + 0.08, 0.22, 1);
        pv.fill.scale.set(w * k, 0.14, 1);
        pv.fill.center.set(k ? 0.5 + (1 - k) / (2 * k) : 0.5, 0.5);
      }
      if (p.shield > 0 && !pv.shield) {
        pv.shield = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 14), flat('#7fd4ff', 0.28));
        pv.shield.position.y = 0.7;
        pv.group.add(pv.shield);
      }
      if (pv.shield) pv.shield.visible = p.shield > 0;
    }
    for (const [id, pv] of this.pieces)
      if (!seen.has(id)) {
        pv.group.remove(pv.bar, pv.fill);
        this.dying.push({ group: pv.group, t: 0.5 });
        this.pieces.delete(id);
      }
    this.dying = this.dying.filter((d) => {
      d.t -= dt;
      d.group.rotation.z += dt * 5;
      d.group.scale.setScalar(Math.max(0.01, d.t * 2));
      if (d.t > 0) return true;
      this.scene.remove(d.group);
      return false;
    });
  }

  private syncMap<T extends { id: number }>(list: T[], map: Map<number, THREE.Group>, make: (x: T) => THREE.Group, place: (x: T, g: THREE.Group) => void) {
    const seen = new Set<number>();
    for (const x of list) {
      seen.add(x.id);
      let g = map.get(x.id);
      if (!g) {
        map.set(x.id, (g = make(x)));
        this.scene.add(g);
      }
      place(x, g);
    }
    for (const [id, g] of map) if (!seen.has(id)) { this.scene.remove(g); map.delete(id); }
  }

  private syncAir(world: World) {
    this.syncMap(world.planes, this.planes, (p) => planeModel(p.kind, p.side), (p, g) => {
      const x = wx(p.x), z = wz(p.y);
      const turn = g.userData.heading === undefined ? 0 : Math.atan2(Math.sin(p.heading - g.userData.heading), Math.cos(p.heading - g.userData.heading));
      g.userData.heading = p.heading;
      for (const o of g.children) if (o.name === 'prop') o.rotation.x = this.time * 28;
      // крен в вираже и время от времени «бочка»
      g.userData.bank = (g.userData.bank ?? 0) * 0.85 - Math.max(-1.1, Math.min(1.1, turn * 22)) * 0.15;
      const phase = (p.age + p.id * 1.7) % 4.5;
      const roll = p.kind === 'fighter' && phase < 0.8 ? (phase / 0.8) * Math.PI * 2 : 0;
      // нос вниз в пике, вверх на выходе из него
      const climb = p.h - (g.userData.h ?? p.h);
      g.userData.h = p.h;
      g.userData.pitch = (g.userData.pitch ?? 0) * 0.85 + Math.max(-0.6, Math.min(0.6, climb * 4)) * 0.15;
      g.position.set(x, p.h, z);
      g.rotation.set(g.userData.bank + (p.phase === 'dive' ? 0 : roll), p.heading, g.userData.pitch, 'YXZ');
      const back = v(x - Math.cos(p.heading) * 1.7, p.h, z + Math.sin(p.heading) * 1.7);
      this.fx.spawn({ pos: back, life: 0.18, size: 0.55, end: 0.1, color: '#ffa53a', glow: true });
      this.fx.spawn({ pos: back, life: 0.7, size: 0.22, end: 0.9, color: '#cfd6dd', alpha: 0.3 });
      // следы с законцовок крыльев
      const span = p.kind === 'fighter' ? 1.5 : 2.5;
      for (const s of [-span, span]) {
        const tip = v(0.1, 0, s).applyQuaternion(g.quaternion).add(g.position);
        this.fx.spawn({ pos: tip, life: 0.45, size: 0.14, end: 0.05, color: SIDE_COLOR[p.side], glow: true, alpha: 0.7 });
      }
      if (p.kind === 'fighter' && p.hp < FIGHTER.hp * 0.6) this.fx.spawn({ pos: back, vel: v(rnd(0.5), 0.5, rnd(0.5)), life: 1.1, size: 0.4, end: 1.4, color: '#1e1a18', alpha: 0.7 });
    });
    this.syncMap(world.bombs, this.bombs, (b) => bombModel(b.radius), (b, g) => {
      g.position.set(wx(b.x), b.h, wz(b.y));
      g.rotation.set(0, Math.atan2(b.vy, b.vx), -Math.atan2(b.vh, Math.hypot(b.vx, b.vy)), 'YZX');
    });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = v(1, 1, 1);
    const n = Math.min(300, world.bullets.length);
    for (let i = 0; i < n; i++) {
      const b = world.bullets[i];
      const dir = v(b.vx, b.vh, -b.vy).normalize();
      q.setFromUnitVectors(v(1, 0, 0), dir);
      m.compose(v(wx(b.x), b.h, wz(b.y)), q, one);
      this.tracers.setMatrixAt(i, m);
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
  }

  private syncTanks(world: World) {
    const seen = new Set<number>();
    for (const t of world.tanks) {
      seen.add(t.id);
      let tv = this.tanks.get(t.id);
      if (!tv) {
        const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: SIDE_COLOR[t.side], depthTest: false }));
        bar.position.y = 1.9;
        bar.renderOrder = 11;
        this.tanks.set(t.id, (tv = { ...tankModel(t.side), bar }));
        tv.group.add(bar);
        this.scene.add(tv.group);
      }
      tv.group.position.set(wx(t.x), 0, wz(t.y));
      tv.hull.rotation.y = t.heading;
      tv.turret.rotation.y = t.turret;
      tv.bar.scale.set(2 * Math.max(0, t.hp / TANK.hp), 0.16, 1);
    }
    for (const [id, tv] of this.tanks) if (!seen.has(id)) { this.scene.remove(tv.group); this.tanks.delete(id); }
    this.syncMap(world.shells, this.shells, (shell) => {
      if (shell.rocket) return rocketModel();
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffd27a' })));
      return g;
    }, (s, g) => {
      g.position.set(wx(s.x), s.rocket ? AIM_HEIGHT : 0.9, wz(s.y));
      if (Math.hypot(s.tx - s.x, s.ty - s.y) > 0.1) g.rotation.y = Math.atan2(s.ty - s.y, s.tx - s.x);
      this.fx.spawn({ pos: g.position.clone(), life: 0.25, size: 0.4, end: 0.1, color: '#ff9a30', glow: true });
      // за ракетой тянется дым
      if (s.rocket) this.fx.spawn({ pos: g.position.clone(), life: 0.6, size: 0.25, end: 0.8, color: '#c9c6bd', alpha: 0.45 });
    });
  }

  private syncDrones(world: World, dt: number) {
    const seen = new Set<number>();
    for (const d of world.drones) {
      seen.add(d.id);
      let dv = this.drones.get(d.id);
      if (!dv) {
        // круг под дроном показывает зону взрыва
        const area = new THREE.Mesh(new THREE.RingGeometry(world.blast(DRONE.radius) - 0.12, world.blast(DRONE.radius), 48).rotateX(-Math.PI / 2), flat(SIDE_COLOR[d.side], 0.55));
        this.drones.set(d.id, (dv = { ...droneModel(d.side), area }));
        this.scene.add(dv.group, dv.area);
      }
      const x = wx(d.x), z = wz(d.y);
      dv.group.position.set(x, DRONE.height + Math.sin(this.time * 5 + d.id) * 0.15, z);
      dv.group.rotation.set(d.dy * 0.25, 0, -d.dx * 0.25);
      for (const r of dv.rotors) r.rotation.y += dt * 40;
      dv.area.position.set(x, 0.06, z);
      if (Math.random() < 0.5) this.fx.spawn({ pos: v(x, dv.group.position.y - 0.25, z), life: 0.3, size: 0.25, end: 0.02, color: SIDE_COLOR[d.side], glow: true });
    }
    for (const [id, dv] of this.drones) if (!seen.has(id)) { this.scene.remove(dv.group, dv.area); this.drones.delete(id); }
  }

  private syncRocks(world: World) {
    if (this.rockSource === world.grid.rocks) return;
    this.rockSource = world.grid.rocks;
    this.rocks.clear();
    world.grid.rocks.forEach((rock, i) => {
      if (!rock) return;
      const g = rockModel((i * 7 + (i >> 5)) % 30);
      g.position.set(wx(i % SIZE), 0, wz(Math.floor(i / SIZE)));
      this.rocks.add(g);
    });
  }

  private chunks(x: number, y: number, z: number, n: number, color: string, speed: number) {
    let mat = this.debrisMaterials.get(color);
    if (!mat) this.debrisMaterials.set(color, (mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 })));
    for (let i = 0; i < Math.ceil(n * this.debrisScale) && this.debris.length < 260 * this.debrisScale; i++) {
      const m = this.debrisPool.pop() ?? new THREE.Mesh(this.debrisGeo, mat);
      m.material = mat;
      m.position.set(x + rnd(0.3), y + Math.random() * 0.4, z + rnd(0.3));
      m.scale.setScalar(0.6 + Math.random() * 0.9);
      this.scene.add(m);
      this.debris.push({ mesh: m, v: v(rnd(speed), 2 + Math.random() * speed * 1.4, rnd(speed)), spin: v(rnd(12), rnd(12), rnd(12)), t: 1 + Math.random() * 0.8 });
    }
  }

  private beam(x: number, z: number, color: string) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 8, 20, 1, true).translate(0, 4, 0), flat(color, 0.6));
    m.position.set(x, 0, z);
    this.scene.add(m);
    this.beams.push({ mesh: m, t: 1 });
  }

  private shockwave(x: number, z: number, radius: number, color: string) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2), flat(color, 0.9));
    ring.position.set(x, 0.1, z);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, t: 0, radius });
  }

  private updateEffects(dt: number) {
    this.debris = this.debris.filter((d) => {
      d.t -= dt;
      d.v.y -= 18 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      // отскок от доски
      if (d.mesh.position.y < 0.08 && d.v.y < 0 && Math.max(Math.abs(d.mesh.position.x), Math.abs(d.mesh.position.z)) < SIZE / 2) {
        d.mesh.position.y = 0.08;
        d.v.y *= -0.4;
        d.v.x *= 0.6;
        d.v.z *= 0.6;
        d.spin.multiplyScalar(0.6);
      }
      if (d.t > 0) return true;
      this.scene.remove(d.mesh);
      this.debrisPool.push(d.mesh);
      return false;
    });
    this.fires = this.fires.filter((f) => {
      f.t -= dt;
      if (Math.random() < dt * 22) this.fx.spawn({ pos: v(f.x + rnd(0.6), 0.2, f.z + rnd(0.6)), vel: v(rnd(0.3), 1.5 + Math.random(), rnd(0.3)), life: 0.6, size: 0.6, end: 0.1, color: Math.random() < 0.5 ? '#ffb327' : '#ff5a14', glow: true });
      if (Math.random() < dt * 8) this.fx.spawn({ pos: v(f.x, 0.9, f.z), vel: v(rnd(0.4) + 0.5, 1.6, rnd(0.4)), life: 2.2, size: 0.5, end: 2, color: '#2b2624', alpha: 0.55 });
      return f.t > 0;
    });
    this.beams = this.beams.filter((b) => {
      b.t -= dt * 1.4;
      b.mesh.scale.set(b.t, 1, b.t);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.t * 0.6);
      if (b.t > 0) return true;
      this.scene.remove(b.mesh);
      return false;
    });
    this.crashes = this.crashes.filter((c) => {
      c.t += dt;
      c.v.y -= 6 * dt;
      c.group.position.addScaledVector(c.v, dt);
      c.group.rotation.x += 7 * dt;
      c.group.rotation.z = Math.max(-0.9, c.group.rotation.z - dt);
      const p = c.group.position;
      this.fx.spawn({ pos: p.clone(), life: 0.3, size: 1, end: 0.2, color: '#ff8a1f', glow: true });
      this.fx.spawn({ pos: p.clone(), life: 1.6, size: 0.6, end: 2, color: '#211d1b', alpha: 0.7 });
      const onBoard = Math.max(Math.abs(p.x), Math.abs(p.z)) < SIZE / 2;
      if (p.y > (onBoard ? 0.3 : -6) && c.t < 5) return true;
      this.explosion(p.x, p.z, 3);
      if (onBoard) this.fires.push({ x: p.x, z: p.z, t: 4 });
      this.scene.remove(c.group);
      return false;
    });
  }

  private syncItems(world: World) {
    this.syncMap(world.tents, this.tents, (t) => {
      const g = t.kind === 'aa' ? aaModel(t.side) : tentModel(t.side);
      const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: SIDE_COLOR[t.side], depthTest: false }));
      bar.position.y = 2.2;
      bar.renderOrder = 11;
      bar.name = 'bar';
      g.add(bar);
      g.position.set(wx(t.c), 0, wz(t.r));
      return g;
    }, (t, g) => {
      g.getObjectByName('bar')!.scale.set(1.6 * Math.max(0, t.hp / (t.kind === 'aa' ? AA.hp : TENT.hp)), 0.14, 1);
      if (t.kind !== 'aa') return;
      g.getObjectByName('head')!.rotation.y = t.aim;
      g.getObjectByName('dish')!.rotation.y = this.time * 2.5;
    });
    this.syncMap(world.missiles, this.missiles, () => rocketModel(), (s, g) => {
      g.position.set(wx(s.x), s.h, wz(s.y));
      g.rotation.set(0, s.heading, s.pitch, 'YXZ');
      this.fx.spawn({ pos: g.position.clone(), life: 0.2, size: 0.45, end: 0.1, color: '#ffb040', glow: true });
      this.fx.spawn({ pos: g.position.clone(), life: 0.9, size: 0.25, end: 0.9, color: '#dfe3e8', alpha: 0.5 });
    });
    this.syncMap(world.crates, this.crates, (q) => {
      const g = crateModel();
      g.position.set(wx(q.c), 0, wz(q.r));
      return g;
    }, (q, g) => {
      g.rotation.y = this.time * 0.8 + q.id;
      g.position.y = 0.08 + Math.sin(this.time * 3 + q.id) * 0.06;
    });
    this.syncMap(world.grenades, this.grenades, () => grenadeModel(), (n, g) => {
      const k = Math.min(1, n.t / GRENADE.flight);
      g.position.set(wx(n.x0 + (n.tx - n.x0) * k), 0.2 + Math.sin(k * Math.PI) * 3, wz(n.y0 + (n.ty - n.y0) * k));
      g.rotation.x = k * 9;
      // лежит и шипит перед взрывом
      if (k === 1 && Math.random() < 0.6) this.fx.spawn({ pos: g.position.clone().setY(0.5), vel: v(rnd(1.5), 2, rnd(1.5)), life: 0.25, size: 0.3, end: 0.05, color: '#ffcf4a', glow: true });
      g.scale.setScalar(k === 1 ? 1.1 + Math.sin(this.time * 24) * 0.25 : 1);
    });
  }

  private syncMines(world: World) {
    // чужие мины не видны
    const own = world.mines.filter((m) => m.side === 0);
    const seen = new Set(own.map((m) => m.id));
    for (const mine of own) {
      let mv = this.mines.get(mine.id);
      if (!mv) {
        this.mines.set(mine.id, (mv = mineModel()));
        mv.group.position.set(wx(mine.c), 0, wz(mine.r));
        this.scene.add(mv.group);
      }
      mv.lamp.visible = Math.sin(this.time * 6 + mine.id) > -0.3;
    }
    for (const [id, mv] of this.mines) if (!seen.has(id)) { this.scene.remove(mv.group); this.mines.delete(id); }
  }

  private marks(pool: THREE.Mesh[], cells: { c: number; r: number; capture?: boolean }[], color: string) {
    while (pool.length < cells.length) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2), flat(color, 0.5));
      pool.push(m);
      this.scene.add(m);
    }
    pool.forEach((m, i) => {
      const cell = cells[i];
      m.visible = !!cell;
      if (!cell) return;
      m.position.set(wx(cell.c), 0.015, wz(cell.r));
      (m.material as THREE.MeshBasicMaterial).color.set(cell.capture ? '#ff3b30' : color);
    });
  }

  private syncAim(aim: Overlay['aim']) {
    if (!this.aimLine) {
      if (!aim) return;
      this.aimLine = new THREE.Mesh(new THREE.BoxGeometry(1, 0.04, 0.14), new THREE.MeshBasicMaterial({ color: '#ff5340', transparent: true, opacity: 0.7, depthTest: false }));
      this.aimLine.renderOrder = 12;
      this.scene.add(this.aimLine);
    }
    this.aimLine.visible = !!aim;
    if (!aim) return;
    const dx = wx(aim.x) - wx(aim.x0), dz = wz(aim.y) - wz(aim.y0);
    this.aimLine.scale.x = Math.hypot(dx, dz);
    this.aimLine.position.set(wx(aim.x0) + dx / 2, 0.6, wz(aim.y0) + dz / 2);
    this.aimLine.rotation.y = -Math.atan2(dz, dx);
  }

  private syncOverlay(world: World, o: Overlay) {
    this.syncAim(o.aim);
    this.marks(this.moveMarks, o.moves, '#35e07a');
    this.marks(this.ownMarks, (o.picks ?? []).filter((p) => p.side === 0), '#ffe23d');
    this.marks(this.foeMarks, (o.picks ?? []).filter((p) => p.side === 1), '#ff5340');
    const sel = o.selected !== undefined ? this.pieces.get(o.selected) : undefined;
    this.selRing.visible = !!sel || !!o.ride;
    if (o.ride) {
      this.selRing.position.set(wx(o.ride.x), 0.05, wz(o.ride.y));
      this.selRing.scale.setScalar(2.2 + Math.sin(this.time * 7) * 0.15);
    } else if (sel) {
      this.selRing.position.set(sel.group.position.x, 0.04, sel.group.position.z);
      this.selRing.scale.setScalar(1 + Math.sin(this.time * 7) * 0.08);
    }
    ([0, 1] as Side[]).forEach((s) => {
      const k = world.king(s);
      this.checkMarks[s].visible = !!k && world.isInCheck(s);
      if (k) this.checkMarks[s].position.set(wx(k.c), 0.03, wz(k.r));
      this.checkMarks[s].scale.setScalar(1 + Math.sin(this.time * 10) * 0.12);
    });
    const cur = o.cursor;
    this.cursor.visible = !!cur;
    if (!cur) return;
    const key = cur.kind + cur.ok;
    if (key !== this.cursorKind) {
      this.cursorKind = key;
      this.cursor.clear();
      const color = cur.ok ? (cur.kind === 'cell' ? '#ffffff' : '#ff8a1f') : '#ff2a2a';
      const shape = cur.kind === 'bomb'
        ? new THREE.CircleGeometry(SIZE < 16 ? this.smallBlast(BOMB.radius) : BOMB.radius, 48)
        : cur.kind === 'grenade' ? new THREE.CircleGeometry(GRENADE.radius, 32)
        : cur.kind === 'carpet' ? new THREE.PlaneGeometry(CARPET.radius * 2 + 1, CARPET.length + 2) : new THREE.PlaneGeometry(1, 1);
      this.cursor.add(new THREE.Mesh(shape.rotateX(-Math.PI / 2), flat(color, cur.kind === 'cell' || cur.kind === 'aa' ? 0.45 : 0.25)));
      if (cur.kind === 'aa') this.cursor.add(new THREE.Mesh(new THREE.RingGeometry(AA.range - 0.2, AA.range, 64).rotateX(-Math.PI / 2), flat('#7fe0ff', 0.6)));
    }
    this.cursor.position.set(wx(cur.c), 0.05, wz(cur.r));
  }

  private syncWeapon(world: World) {
    // оружие показываем у обеих сторон; у игрока и бота одновременно — по одному
    for (const child of [...this.scene.children]) if (child.userData.weapon !== undefined && !world.control[child.userData.weapon as Side]) this.scene.remove(child);
    ([0, 1] as Side[]).forEach((side) => {
      const ctl = world.control[side];
      let g = this.scene.children.find((c) => c.userData.weapon === side) as THREE.Group | undefined;
      if (g && (!ctl || g.userData.kind !== ctl.weapon)) { this.scene.remove(g); g = undefined; }
      const p = world.controlled(side);
      if (!ctl || !p || !ctl.weapon) return;
      if (!g) {
        g = weaponModel(ctl.weapon);
        g.userData = { weapon: side, kind: ctl.weapon };
        this.scene.add(g);
      }
      const q = world.pos(p);
      const a = Math.atan2(ctl.aimR - q.y, ctl.aimC - q.x);
      g.position.set(wx(q.x) + Math.cos(a) * 0.25, AIM_HEIGHT, wz(q.y) - Math.sin(a) * 0.25);
      g.rotation.y = a;
    });
  }

  handle(e: GameEvent, world: World) {
    switch (e.type) {
      case 'hit': {
        const pv = this.pieces.get(e.piece.id);
        if (pv) pv.flash = 0.12;
        break;
      }
      case 'ram': {
        const pv = this.pieces.get(e.piece.id), a = world.pos(e.piece), b = world.pos(e.king);
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        // не доезжаем до середины короля — стукаемся о бок
        const reach = Math.max(0.3, d - 0.55) / d;
        if (pv) pv.ram = { x: dx * reach, z: -dy * reach, t: 0 };
        this.burst(wx(b.x - (dx / d) * 0.35), 0.8, wz(b.y - (dy / d) * 0.35), 10, '#ffd060', 3.5);
        break;
      }
      case 'death': {
        const x = wx(e.piece.c), z = wz(e.piece.r);
        this.burst(x, 0.6, z, 18, e.piece.side ? '#8a3b34' : '#e8dcb8', 5);
        this.chunks(x, 0.5, z, e.piece.type === 'k' ? 40 : 9, e.piece.side ? '#33343f' : '#f4ead0', e.piece.type === 'k' ? 8 : 4);
        if (e.piece.type === 'k') {
          this.explosion(x, z, 5);
          this.beam(x, z, SIDE_COLOR[e.piece.side]);
          this.fires.push({ x, z, t: 8 });
          this.shake = 1.4;
        }
        break;
      }
      case 'capture': {
        const x = wx(e.c), z = wz(e.r);
        this.burst(x, 0.5, z, 22, '#ffd05a', 6);
        this.shockwave(x, z, 1.3, SIDE_COLOR[e.side]);
        this.fx.spawn({ pos: v(x, 0.8, z), life: 0.15, size: 2.2, color: '#fff3c0', glow: true });
        break;
      }
      case 'move': {
        const x = wx(e.piece.c), z = wz(e.piece.r);
        for (let i = 0; i < (e.piece.type === 'n' ? 9 : 3); i++)
          this.fx.spawn({ pos: v(x + rnd(0.3), 0.15, z + rnd(0.3)), vel: v(rnd(1.2), 0.4, rnd(1.2)), life: 0.6, size: 0.3, end: 0.8, color: '#b9a98a', alpha: 0.45 });
        break;
      }
      case 'check': {
        const k = world.king(e.by === 0 ? 1 : 0);
        if (k) { this.shockwave(wx(k.c), wz(k.r), 4, '#ff2a2a'); this.beam(wx(k.c), wz(k.r), '#ff3030'); this.shake = Math.min(1, this.shake + 0.3); }
        break;
      }
      case 'zone':
        this.beam(wx(e.zone.x), wz(e.zone.y), SIDE_COLOR[e.side]);
        this.shockwave(wx(e.zone.x), wz(e.zone.y), 5, SIDE_COLOR[e.side]);
        break;
      case 'chip':
        this.burst(wx(e.x), 0.6, wz(e.y), 4, '#c9c6bd', 3);
        break;
      case 'planedown': {
        const g = planeModel(e.plane.kind, e.plane.side);
        g.position.set(wx(e.plane.x), e.plane.h, wz(e.plane.y));
        g.rotation.set(0, e.plane.heading, 0, 'YXZ');
        this.scene.add(g);
        this.crashes.push({ group: g, v: v(Math.cos(e.plane.heading) * 8, 1.5, -Math.sin(e.plane.heading) * 8), t: 0 });
        this.burst(g.position.x, g.position.y, g.position.z, 40, '#ffb040', 8);
        this.chunks(g.position.x, g.position.y, g.position.z, 14, '#555a63', 6);
        this.fx.spawn({ pos: g.position.clone(), life: 0.3, size: 5, color: '#ffd070', glow: true });
        break;
      }
      case 'dronedown': {
        const x = wx(e.x), z = wz(e.y);
        this.burst(x, DRONE.height, z, 30, '#ffb040', 6);
        this.chunks(x, DRONE.height, z, 10, '#2a2d33', 4);
        break;
      }
      case 'ability':
        if (e.id === 'drone' || e.id === 'tank') {
          const unit = e.id === 'drone' ? world.drone(e.side) : [...world.tanks].reverse().find((t) => t.side === e.side);
          if (unit) this.beam(wx(unit.x), wz(unit.y), SIDE_COLOR[e.side]);
        }
        break;
      case 'promote': this.burst(wx(e.piece.c), 1, wz(e.piece.r), 30, '#ffe866', 4); this.beam(wx(e.piece.c), wz(e.piece.r), '#ffe866'); break;
      case 'revive':
        this.burst(wx(e.piece.c), 0.8, wz(e.piece.r), 30, '#7dffb0', 4);
        this.beam(wx(e.piece.c), wz(e.piece.r), '#7dffb0');
        this.shockwave(wx(e.piece.c), wz(e.piece.r), 1.6, '#7dffb0');
        break;
      case 'cannon': this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir) * 1.9, 0.9, wz(e.y) - Math.sin(e.dir) * 1.9), life: 0.14, size: 1.5, color: '#ffd060', glow: true }); break;
      case 'wreck':
        this.explosion(wx(e.tank.x), wz(e.tank.y), 2.5);
        this.chunks(wx(e.tank.x), 0.8, wz(e.tank.y), 24, '#3c4438', 6);
        this.fires.push({ x: wx(e.tank.x), z: wz(e.tank.y), t: 6 });
        break;
      case 'explosion': this.cinema.boom(e.x, e.y); this.explosion(wx(e.x), wz(e.y), e.radius); break;
      case 'flame': {
        for (let i = 0; i < 3; i++) {
          const a = e.dir + rnd(FLAME.angle * 0.8), speed = 9 + rnd(3);
          this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir), AIM_HEIGHT, wz(e.y) - Math.sin(e.dir)), vel: v(Math.cos(a) * speed, rnd(0.8), -Math.sin(a) * speed), life: (FLAME.range - 1) / 10, size: 0.3, end: 1.6, color: ['#ffcf3a', '#ff7b1c', '#ff4514'][i], glow: true, alpha: 0.8 });
        }
        break;
      }
      case 'rocket':
        this.fx.spawn({ pos: v(wx(e.x) - Math.cos(e.dir) * 0.4, AIM_HEIGHT, wz(e.y) + Math.sin(e.dir) * 0.4), life: 0.2, size: 1.1, color: '#ffb040', glow: true });
        break;
      case 'shot': {
        // у истребителя свои трассеры, вспышка нужна только наземным стволам
        if (world.planes.some((p) => p.x === e.x && p.y === e.y)) break;
        this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir) * 1.3, AIM_HEIGHT, wz(e.y) - Math.sin(e.dir) * 1.3), life: 0.07, size: 0.7, color: '#ffe27a', glow: true });
        this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir) * 1.4, AIM_HEIGHT, wz(e.y) - Math.sin(e.dir) * 1.4), vel: v(rnd(0.4), 0.8, rnd(0.4)), life: 0.5, size: 0.2, end: 0.7, color: '#c9c6bd', alpha: 0.4 });
        break;
      }
      case 'spawn':
        this.shockwave(wx(e.piece.c), wz(e.piece.r), 1.2, SIDE_COLOR[e.piece.side]);
        this.burst(wx(e.piece.c), 0.4, wz(e.piece.r), 10, '#b9a98a', 3);
        break;
      case 'ammo':
        this.beam(wx(e.c), wz(e.r), '#ffd24a');
        this.burst(wx(e.c), 0.5, wz(e.r), 24, '#ffd24a', 5);
        break;
      case 'tentdown':
        this.explosion(wx(e.tent.c), wz(e.tent.r), 2);
        this.chunks(wx(e.tent.c), 0.6, wz(e.tent.r), 18, '#6b6a3c', 5);
        this.fires.push({ x: wx(e.tent.c), z: wz(e.tent.r), t: 4 });
        break;
    }
  }

  private burst(x: number, y: number, z: number, n: number, color: string, speed: number) {
    for (let i = 0; i < n; i++)
      this.fx.spawn({ pos: v(x, y, z), vel: v(rnd(speed), Math.random() * speed, rnd(speed)), life: 0.4 + Math.random() * 0.4, size: 0.28, end: 0.05, color, gravity: 12 });
  }

  private explosion(x: number, z: number, radius: number) {
    const big = radius > 3;
    for (let i = 0; i < radius * 12; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * radius;
      const dir = v(Math.cos(a) * d * 1.6, Math.random() * radius * (big ? 1.8 : 1.2), Math.sin(a) * d * 1.6);
      this.fx.spawn({ pos: v(x, 0.4, z), vel: dir, life: 0.35 + Math.random() * 0.4, size: 0.6 + radius * 0.25, end: 0.2, color: ['#fff0a0', '#ffa51f', '#ff531a'][i % 3], glow: true });
      if (i % 2) this.fx.spawn({ pos: v(x, 0.5, z), vel: dir.clone().multiplyScalar(0.5), life: 1 + Math.random(), size: 0.5, end: 1 + radius * 0.4, color: '#4a423c', alpha: 0.32 });
    }
    // вспышка, огненный столб, искры и комья земли
    this.fx.spawn({ pos: v(x, 1, z), life: 0.16, size: radius * 2.6, color: '#fff6d0', glow: true });
    for (let i = 0; i < radius * 6; i++) {
      this.fx.spawn({ pos: v(x + rnd(0.5), 0.3, z + rnd(0.5)), vel: v(rnd(1), 3 + Math.random() * radius * 2, rnd(1)), life: 0.5 + Math.random() * 0.5, size: 0.9, end: 0.2, color: i % 2 ? '#ff8a1f' : '#ffd060', glow: true });
      this.fx.spawn({ pos: v(x, 0.6, z), vel: v(rnd(radius * 3), 3 + Math.random() * 8, rnd(radius * 3)), life: 0.7 + Math.random() * 0.8, size: 0.16, end: 0.04, color: '#ffc25a', glow: true, gravity: 11 });
    }
    if (big) for (let i = 0; i < 40; i++) this.fx.spawn({ pos: v(x + rnd(1.6), 4 + rnd(1), z + rnd(1.6)), vel: v(rnd(2.5), 1.2, rnd(2.5)), life: 2 + Math.random(), size: 1.4, end: 3.2, color: i % 3 ? '#453e39' : '#7a3a1c', alpha: 0.4 });
    this.chunks(x, 0.2, z, Math.round(radius * 4), '#5a4632', 3 + radius);
    this.shockwave(x, z, radius, '#ffd9a0');
    this.shockwave(x, z, radius * 1.6, '#ffffff');
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.7, 24).rotateX(-Math.PI / 2), flat('#14100c', 0.28));
    scorch.position.set(x, 0.008 + this.scorches.length * 1e-5, z);
    // за краем доски гореть нечему
    if (Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2) {
      if (this.scorches.length > 60) this.scene.remove(this.scorches.shift()!.mesh);
      this.scorches.push({ mesh: scorch, t: 12 });
      this.scene.add(scorch);
    }
    const light = this.lights.sort((a, b) => a.intensity - b.intensity)[0];
    light.position.set(x, 3, z);
    light.intensity = 25 * radius;
    this.shake = Math.min(1, this.shake + radius * 0.12);
  }

  update(world: World, overlay: Overlay, dt: number) {
    this.time += dt;
    this.setOverview(!!overlay.overview, dt);
    this.syncRocks(world);
    this.smallBlast = (r) => world.blast(r);
    this.syncBoard(world);
    this.syncHints(world);
    this.syncZones(world);
    this.syncPieces(world, dt);
    this.syncAir(world);
    this.syncTanks(world);
    this.syncDrones(world, dt);
    this.updateEffects(dt);
    this.syncMines(world);
    this.syncItems(world);
    this.syncOverlay(world, overlay);
    this.syncWeapon(world);
    this.fx.update(dt);
    this.rings = this.rings.filter((r) => {
      r.t += dt * 2.6;
      r.mesh.scale.setScalar(0.3 + r.t * r.radius);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - r.t);
      if (r.t < 1) return true;
      this.scene.remove(r.mesh);
      return false;
    });
    this.scorches = this.scorches.filter((s) => {
      s.t -= dt;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.28, s.t * 0.1);
      if (s.t > 0) return true;
      this.scene.remove(s.mesh);
      return false;
    });
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 7);

    // камера плавно едет за дроном или управляемой фигурой
    const drone = !this.overview && this.follow && !this.demo ? world.drone(0) : undefined;
    const p = this.overview ? undefined : drone ?? (this.follow ? world.controlled(0) ?? world.vehicle(0) : undefined);
    if (drone) this.beforeDrone ??= { position: this.camera.position.clone(), target: this.controls.target.clone() };
    else if (this.beforeDrone) {
      this.camera.position.copy(this.beforeDrone.position);
      this.controls.target.copy(this.beforeDrone.target);
      this.beforeDrone = null;
    }
    if (p) {
      const q = 'type' in p ? world.pos(p) : p;
      // смотрим точно на неё (на технику в воздухе — на её высоте)
      const goal = v(wx(q.x), drone ? DRONE.height : 'h' in p ? p.h : 0.5, wz(q.y));
      const offset = this.camera.position.clone().sub(this.controls.target);
      if (this.followed !== p.id) {
        this.followed = p.id;
        // встаём строго за спину: вперёд на джойстике = вперёд по полю
        offset.set(0, offset.y, Math.hypot(offset.x, offset.z));
        offset.setLength(Math.min(offset.length(), this.camera.aspect < 0.8 ? 40 : 26));
      }
      // за самолётом камера поспевает быстрее
      this.controls.target.lerp(goal, 1 - Math.exp(-dt * 16));
      this.camera.position.copy(this.controls.target).add(offset);
    } else this.followed = null;
    // пока чем-то управляете, палец или мышь мимо кнопок не должны крутить камеру (для поворота — Q и E)
    this.controls.enableRotate = !(world.control[0] || world.drone(0));
    if (this.demo) {
      // оператору нужно настоящее время, а не ускоренное время партии
      const now = performance.now();
      this.cinema.update(this.camera, world, Math.min(0.1, (now - this.cinemaTime) / 1000));
      this.cinemaTime = now;
    } else this.controls.update();

    this.shake *= Math.exp(-dt * 6);
    if (this.graphics?.shake === 'off') this.shake = 0;
    const s = v(rnd(this.shake), rnd(this.shake), rnd(this.shake));
    this.camera.position.add(s);
    this.liftView();
    this.title.fit(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.camera.position.sub(s);
  }

  reset() {
    if (this.boardSize !== SIZE) this.buildBoard();
    for (const pv of this.pieces.values()) this.scene.remove(pv.group);
    for (const d of this.dying) this.scene.remove(d.group);
    for (const g of [...this.planes.values(), ...this.bombs.values(), ...this.shells.values()]) this.scene.remove(g);
    for (const m of this.mines.values()) this.scene.remove(m.group);
    for (const r of [...this.rings, ...this.scorches]) this.scene.remove(r.mesh);
    this.pieces.clear();
    this.planes.clear();
    this.bombs.clear();
    this.shells.clear();
    for (const t of this.tanks.values()) this.scene.remove(t.group);
    this.tanks.clear();
    this.mines.clear();
    this.dying = [];
    this.rings = [];
    this.scorches = [];
    for (const d of this.drones.values()) this.scene.remove(d.group, d.area);
    for (const map of [this.tents, this.missiles, this.crates, this.grenades]) {
      for (const g of map.values()) this.scene.remove(g);
      map.clear();
    }
    for (const d of this.debris) { this.scene.remove(d.mesh); this.debrisPool.push(d.mesh); }
    for (const b of this.beams) this.scene.remove(b.mesh);
    for (const c of this.crashes) this.scene.remove(c.group);
    this.drones.clear();
    this.debris = [];
    this.beams = [];
    this.crashes = [];
    this.fires = [];
    this.beforeDrone = null;
    this.fx.clear();
    this.cinema.cut();
    this.resetCamera();
  }

  /** перевод «вправо/вперёд» относительно камеры в направление по клеткам доски */
  screenToBoard(right: number, ahead: number) {
    const f = this.controls.target.clone().sub(this.camera.position).setY(0).normalize();
    return { x: -f.z * right + f.x * ahead, y: -(f.x * right + f.z * ahead) };
  }

  pan(dx: number, dz: number) {
    if (this.overview) return;
    const fwd = this.controls.target.clone().sub(this.camera.position).setY(0).normalize();
    const right = v(-fwd.z, 0, fwd.x);
    const step = right.multiplyScalar(dx).add(fwd.multiplyScalar(dz));
    this.camera.position.add(step);
    this.controls.target.add(step);
  }
  rotate(a: number) {
    if (this.overview) return;
    const off = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(v(0, 1, 0), a);
    this.camera.position.copy(this.controls.target).add(off);
  }
}
