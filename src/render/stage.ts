import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Item } from '../game/core';
import { build, signature } from './factory';
import { canvasTexture, fit } from './textures';

interface Entry { obj: THREE.Object3D; sig: string; item: Item; goal: THREE.Vector3 }
export interface WheelSlot { name: string; icon: string; color: string }

export class Stage {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 300);
  private controls: OrbitControls;
  private entries = new Map<string, Entry>();
  private board = new THREE.Group();
  private bounds = new THREE.Box3();
  private wheels: { mesh: THREE.Mesh; to: number; dur: number }[] = [];
  private wheelGroup = new THREE.Group();
  private spinStart = 0;
  private spinDone?: () => void;
  private felt!: THREE.Mesh;
  private clock = new THREE.Clock();

  constructor(private host: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#14181f');
    this.scene.add(this.board, this.wheelGroup);
    this.scene.add(new THREE.HemisphereLight('#fff6e8', '#2b3140', 1.5));
    const sun = new THREE.DirectionalLight('#fff2dd', 1.8);
    sun.position.set(-6, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
    this.scene.add(sun);
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1f4a3c', roughness: 1 }));
    felt.position.y = -0.22;
    felt.receiveShadow = true;
    this.scene.add((this.felt = felt));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.25;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 80;

    let down = { x: 0, y: 0 };
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (e.button === 0 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) this.pick(e)?.onClick?.();
    });
    el.addEventListener('pointermove', (e) => (el.style.cursor = this.pick(e) ? 'pointer' : 'default'));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private pick(e: PointerEvent): Item | undefined {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    for (const hit of ray.intersectObjects(this.board.children, true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && o.userData.key === undefined) o = o.parent;
      const item = o && this.entries.get(o.userData.key)?.item;
      if (item?.onClick) return item;
    }
  }

  /** Синхронизирует стол со списком объектов: новые падают, старые переезжают. */
  sync(items: Item[]) {
    const seen = new Set<string>();
    const box = new THREE.Box3();
    for (const it of items) {
      seen.add(it.key);
      const goal = new THREE.Vector3(it.x, it.y ?? 0, it.z);
      const hw = (it.w ?? 1) / 2, hh = (it.h ?? 1) / 2;
      box.expandByPoint(new THREE.Vector3(it.x - hw, 0, it.z - hh));
      box.expandByPoint(new THREE.Vector3(it.x + hw, 0.5, it.z + hh));
      let e = this.entries.get(it.key);
      const sig = signature(it);
      if (!e || e.sig !== sig) {
        const obj = build(it);
        const wrap = new THREE.Group();
        wrap.add(obj);
        wrap.userData.key = it.key;
        wrap.position.copy(e ? e.obj.position : goal);
        if (!e && it.kind !== 'tile' && it.kind !== 'label') wrap.position.y += 1.5;
        if (e) this.board.remove(e.obj);
        this.board.add(wrap);
        e = { obj: wrap, sig, item: it, goal };
        this.entries.set(it.key, e);
      } else Object.assign(e, { item: it, goal });
    }
    for (const [key, e] of this.entries)
      if (!seen.has(key)) {
        this.board.remove(e.obj);
        this.entries.delete(key);
      }
    if (!items.length) this.bounds.makeEmpty();
    else if (this.bounds.isEmpty() || !this.bounds.containsBox(box)) {
      this.bounds.union(box);
      this.frameBoard();
    }
  }

  private frameBoard() {
    if (this.bounds.isEmpty()) return;
    const center = this.bounds.getCenter(new THREE.Vector3()).setY(0);
    const dir = new THREE.Vector3(0, Math.sin(1.02), Math.cos(1.02));
    this.fitCamera(center, dir, this.bounds);
  }

  /** Подбирает дистанцию, чтобы весь прямоугольник поместился в кадр. */
  private fitCamera(center: THREE.Vector3, dir: THREE.Vector3, box: THREE.Box3) {
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    let lo = 4, hi = 200;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      this.camera.position.copy(center).addScaledVector(dir, mid);
      this.camera.lookAt(center);
      this.camera.updateMatrixWorld();
      const inside = corners.every((c) => {
        const p = c.clone().project(this.camera);
        return Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95;
      });
      if (inside) hi = mid;
      else lo = mid;
    }
    this.camera.position.copy(center).addScaledVector(dir, hi);
    this.controls.target.copy(center);
    this.controls.update();
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.wheels.length) this.frameWheels();
    else this.frameBoard();
  }

  private frameWheels() {
    this.fitCamera(new THREE.Vector3(0, 4, 0), new THREE.Vector3(0, 0, 1), new THREE.Box3(new THREE.Vector3(-7.6, 0, 0), new THREE.Vector3(7.6, 8.4, 0)));
  }

  private wheelTexture(slots: WheelSlot[]) {
    return canvasTexture('wheel', 1024, 1024, (c) => {
      const step = (Math.PI * 2) / slots.length;
      slots.forEach((s, i) => {
        c.save();
        c.translate(512, 512);
        c.rotate(i * step);
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, 505, -Math.PI / 2, -Math.PI / 2 + step);
        c.closePath();
        c.fillStyle = s.color;
        c.fill();
        c.strokeStyle = '#f4e3b0';
        c.lineWidth = 7;
        c.stroke();
        c.rotate(step / 2);
        fit(c, s.icon, 0, -395, 140, 100, '#fff');
        fit(c, s.name, 0, -285, 270, 48, '#fff');
        c.restore();
      });
    });
  }

  /** Показывает два барабана рулетки. */
  showWheels(slots: WheelSlot[]) {
    this.sync([]);
    this.wheelGroup.clear();
    this.felt.visible = false;
    const map = this.wheelTexture(slots);
    this.wheels = [-3.8, 3.8].map((x) => {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(3.4, 96), new THREE.MeshBasicMaterial({ map }));
      mesh.position.set(x, 3.9, 0.1);
      const gold = new THREE.MeshStandardMaterial({ color: '#d9a93a', metalness: 0.6, roughness: 0.3 });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.14, 16, 96), gold);
      rim.position.copy(mesh.position);
      const pin = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 4), gold);
      pin.position.set(x, 7.45, 0.6);
      pin.rotation.z = Math.PI;
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16), gold);
      hub.position.set(x, 3.9, 0.2);
      this.wheelGroup.add(mesh, rim, pin, hub);
      return { mesh, to: 0, dur: 0 };
    });
    this.frameWheels();
  }

  spin(a: number, b: number, count: number): Promise<void> {
    const step = (Math.PI * 2) / count;
    [a, b].forEach((k, i) => {
      const w = this.wheels[i];
      w.mesh.rotation.z = 0;
      w.to = (5 + i * 2) * Math.PI * 2 + (k + 0.5) * step + (Math.random() - 0.5) * step * 0.6;
      w.dur = 3 + i * 0.9;
    });
    this.spinStart = this.clock.getElapsedTime();
    return new Promise((r) => (this.spinDone = r));
  }

  hideWheels() {
    this.wheels = [];
    this.wheelGroup.clear();
    this.felt.visible = true;
    this.spinDone = undefined;
  }

  private frame() {
    const t = this.clock.getElapsedTime();
    for (const e of this.entries.values()) e.obj.position.lerp(e.goal, 0.2);
    if (this.spinDone) {
      let done = true;
      for (const w of this.wheels) {
        const p = Math.min(1, (t - this.spinStart) / w.dur);
        w.mesh.rotation.z = w.to * (1 - Math.pow(1 - p, 3));
        if (p < 1) done = false;
      }
      if (done) {
        const resolve = this.spinDone;
        this.spinDone = undefined;
        resolve();
      }
    }
    this.controls.enabled = !this.wheels.length;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
