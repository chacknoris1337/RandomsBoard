/** Рисует World: каждый кадр синхронизирует сцену с симуляцией и проигрывает эффекты событий. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BOMB, CARPET, FIGHTER, FLAME, Side, SIZE, TANK } from '../sim/config';
import type { Move } from '../sim/moves';
import { GameEvent, Piece, World } from '../sim/world';
import { bombModel, mineModel, pieceModel, planeModel, SIDE_COLOR, tankModel, weaponModel } from './models';
import { Particles } from './particles';

export const wx = (c: number) => c - (SIZE - 1) / 2;
export const wz = (r: number) => (SIZE - 1) / 2 - r;
const AIM_HEIGHT = 0.6;
const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface Overlay {
  /** клетки, куда может пойти управляемая фигура */
  moves: Move[];
  selected?: number;
  cursor?: { c: number; r: number; kind: 'cell' | 'bomb' | 'carpet'; ok: boolean };
  pickOwn: boolean;
}

interface PieceView { group: THREE.Group; model: THREE.Group; type: string; bar: THREE.Sprite; fill: THREE.Sprite; hp: number; flash: number; shield?: THREE.Mesh }

const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

export class View {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
  controls: OrbitControls;
  follow = true;
  /** витрина в главном меню: камера сама облетает доску */
  demo = false;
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
  private checkMarks: THREE.Mesh[];
  private selRing: THREE.Mesh;
  private cursor = new THREE.Group();
  private cursorKind = '';
  private rings: { mesh: THREE.Mesh; t: number; radius: number }[] = [];
  private scorches: { mesh: THREE.Mesh; t: number }[] = [];
  private lights: THREE.PointLight[] = [];
  private shake = 0;
  private time = 0;
  private followed: number | null = null;

  constructor(private host: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#121722');
    this.scene.add(new THREE.HemisphereLight('#dfeaff', '#2a2620', 1.5));
    const sun = new THREE.DirectionalLight('#fff1d8', 1.9);
    sun.position.set(-14, 30, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, far: 90 });
    this.scene.add(sun);
    this.buildBoard();
    this.fx = new Particles(this.scene);

    this.tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: '#ffe680' }), 300);
    this.tracers.frustumCulled = false;
    this.scene.add(this.tracers);

    const ring = (inner: number, outer: number, color: string, opacity: number) =>
      new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2), flat(color, opacity));
    this.selRing = ring(0.58, 0.76, '#ffe23d', 1);
    this.checkMarks = [0, 1].map(() => ring(0.7, 0.95, '#ff1f1f', 0.95));
    this.scene.add(this.selRing, ...this.checkMarks, this.cursor);
    for (let i = 0; i < 3; i++) {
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
    const px = 32;
    const el = document.createElement('canvas');
    el.width = el.height = SIZE * px;
    const c = el.getContext('2d')!;
    for (let r = 0; r < SIZE; r++)
      for (let col = 0; col < SIZE; col++) {
        c.fillStyle = (r + col) % 2 ? '#d9c8a0' : '#87603f';
        c.fillRect(col * px, r * px, px, px);
      }
    // граница половин — мины можно ставить только на своей
    c.fillStyle = '#ffffff70';
    c.fillRect(0, (SIZE / 2) * px - 2, SIZE * px, 4);
    const map = new THREE.CanvasTexture(el);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.85 }));
    top.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 1.2, 0.8, SIZE + 1.2), new THREE.MeshStandardMaterial({ color: '#3b2a1d', roughness: 0.6 }));
    rim.position.y = -0.42;
    this.scene.add(top, rim);
  }

  resetCamera() {
    this.followed = null;
    const narrow = Math.max(1, 1.25 / this.camera.aspect);
    this.controls.target.set(0, 0, 1);
    this.camera.position.set(0, 33 * narrow, 27 * narrow);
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

  private orbit() {
    const angle = Math.sin(performance.now() / 9000) * 0.35;
    const k = Math.max(1.2, 1.3 / this.camera.aspect);
    this.camera.position.set(Math.sin(angle) * 30 * k, 33 * k, Math.cos(angle) * 30 * k);
    this.camera.lookAt(0, 0, 1);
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
    group.add(model, bar, fill);
    this.scene.add(group);
    return { group, model, type: p.type, bar, fill, hp: p.hp, flash: 0 };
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
      const h = p.kind === 'fighter' ? FIGHTER.height : 7.4;
      g.position.set(wx(p.x), h, wz(p.y));
      g.rotation.y = p.heading;
      this.fx.spawn({ pos: v(wx(p.x) - Math.cos(p.heading) * 2, h, wz(p.y) + Math.sin(p.heading) * 2), life: 0.5, size: 0.25, end: 0.8, color: '#cfd6dd', alpha: 0.35 });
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
    this.syncMap(world.shells, this.shells, () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffd27a' })));
      return g;
    }, (s, g) => {
      g.position.set(wx(s.x), 0.9, wz(s.y));
      this.fx.spawn({ pos: g.position.clone(), life: 0.25, size: 0.4, end: 0.1, color: '#ff9a30', glow: true });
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

  private syncOverlay(world: World, o: Overlay) {
    this.marks(this.moveMarks, o.moves, '#35e07a');
    this.marks(this.ownMarks, o.pickOwn ? world.army(0) : [], '#ffe23d');
    const sel = o.selected !== undefined ? this.pieces.get(o.selected) : undefined;
    this.selRing.visible = !!sel;
    if (sel) {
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
        ? new THREE.CircleGeometry(BOMB.radius, 48)
        : cur.kind === 'carpet' ? new THREE.PlaneGeometry(CARPET.radius * 2 + 1, CARPET.length + 2) : new THREE.PlaneGeometry(1, 1);
      this.cursor.add(new THREE.Mesh(shape.rotateX(-Math.PI / 2), flat(color, cur.kind === 'cell' ? 0.45 : 0.25)));
    }
    this.cursor.position.set(wx(cur.c), 0.05, wz(cur.r));
  }

  private syncWeapon(world: World) {
    // оружие показываем у обеих сторон; у игрока и бота одновременно — по одному
    for (const child of [...this.scene.children]) if (child.userData.weapon !== undefined && !world.control[child.userData.weapon as Side]) this.scene.remove(child);
    ([0, 1] as Side[]).forEach((side) => {
      const ctl = world.control[side];
      let g = this.scene.children.find((c) => c.userData.weapon === side) as THREE.Group | undefined;
      if (g && (!ctl || g.userData.kind !== ctl.kind)) { this.scene.remove(g); g = undefined; }
      const p = world.controlled(side);
      if (!ctl || !p || ctl.kind === 'control') return;
      if (!g) {
        g = weaponModel(ctl.kind);
        g.userData = { weapon: side, kind: ctl.kind };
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
      case 'death': this.burst(wx(e.piece.c), 0.6, wz(e.piece.r), 18, e.piece.side ? '#8a3b34' : '#e8dcb8', 5); break;
      case 'capture': this.burst(wx(e.c), 0.5, wz(e.r), 10, '#ffd05a', 4); break;
      case 'promote': this.burst(wx(e.piece.c), 1, wz(e.piece.r), 30, '#ffe866', 4); break;
      case 'revive': this.burst(wx(e.piece.c), 0.8, wz(e.piece.r), 30, '#7dffb0', 4); break;
      case 'cannon': this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir) * 1.9, 0.9, wz(e.y) - Math.sin(e.dir) * 1.9), life: 0.14, size: 1.5, color: '#ffd060', glow: true }); break;
      case 'wreck': this.explosion(wx(e.tank.x), wz(e.tank.y), 2.5); break;
      case 'explosion': this.explosion(wx(e.x), wz(e.y), e.radius); break;
      case 'flame': {
        for (let i = 0; i < 3; i++) {
          const a = e.dir + rnd(FLAME.angle * 0.8), speed = 9 + rnd(3);
          this.fx.spawn({ pos: v(wx(e.x) + Math.cos(e.dir), AIM_HEIGHT, wz(e.y) - Math.sin(e.dir)), vel: v(Math.cos(a) * speed, rnd(0.8), -Math.sin(a) * speed), life: (FLAME.range - 1) / 10, size: 0.3, end: 1.6, color: ['#ffcf3a', '#ff7b1c', '#ff4514'][i], glow: true, alpha: 0.8 });
        }
        break;
      }
      case 'shot': {
        const p = world.controlled(e.side), ctl = world.control[e.side];
        if (p && ctl?.kind === 'gun') {
          const q = world.pos(p), a = Math.atan2(ctl.aimR - q.y, ctl.aimC - q.x);
          this.fx.spawn({ pos: v(wx(q.x) + Math.cos(a) * 1.55, AIM_HEIGHT, wz(q.y) - Math.sin(a) * 1.55), life: 0.06, size: 0.7, color: '#ffe27a', glow: true });
        }
        break;
      }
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
      if (i % 2) this.fx.spawn({ pos: v(x, 0.5, z), vel: dir.clone().multiplyScalar(0.5), life: 1 + Math.random(), size: 0.5, end: 1 + radius * 0.4, color: '#3a3430', alpha: 0.6 });
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), flat('#ffd9a0', 0.9));
    ring.position.set(x, 0.08, z);
    this.rings.push({ mesh: ring, t: 0, radius });
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.7, 24).rotateX(-Math.PI / 2), flat('#14100c', 0.5));
    scorch.position.set(x, 0.008 + this.scorches.length * 1e-5, z);
    this.scene.add(ring);
    // за краем доски гореть нечему
    if (Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2) {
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
    this.syncPieces(world, dt);
    this.syncAir(world);
    this.syncTanks(world);
    this.syncMines(world);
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
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.5, s.t * 0.1);
      if (s.t > 0) return true;
      this.scene.remove(s.mesh);
      return false;
    });
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 7);

    // камера плавно едет за управляемой фигурой
    const p = this.follow ? world.controlled(0) : undefined;
    if (p) {
      const q = world.pos(p);
      // смотрим чуть впереди фигуры — туда, куда стреляем
      const goal = v(wx(q.x), 0, wz(q.y) - 6);
      const offset = this.camera.position.clone().sub(this.controls.target);
      if (this.followed !== p.id) {
        this.followed = p.id;
        offset.setLength(Math.min(offset.length(), 26));
      }
      this.controls.target.lerp(goal, 1 - Math.exp(-dt * 4));
      this.camera.position.copy(this.controls.target).add(offset);
    } else this.followed = null;
    if (this.demo) this.orbit();
    else this.controls.update();

    this.shake *= Math.exp(-dt * 6);
    const s = v(rnd(this.shake), rnd(this.shake), rnd(this.shake));
    this.camera.position.add(s);
    this.renderer.render(this.scene, this.camera);
    this.camera.position.sub(s);
  }

  reset() {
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
    this.fx.clear();
    this.resetCamera();
  }

  pan(dx: number, dz: number) {
    const fwd = this.controls.target.clone().sub(this.camera.position).setY(0).normalize();
    const right = v(-fwd.z, 0, fwd.x);
    const step = right.multiplyScalar(dx).add(fwd.multiplyScalar(dz));
    this.camera.position.add(step);
    this.controls.target.add(step);
  }
  rotate(a: number) {
    const off = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(v(0, 1, 0), a);
    this.camera.position.copy(this.controls.target).add(off);
  }
}
