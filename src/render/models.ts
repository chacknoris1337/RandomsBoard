import * as THREE from 'three';
import type { PieceType, Side } from '../sim/config';

const std = (color: string, rough = 0.5, metal = 0.15) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export const SIDE_COLOR = ['#3fa9ff', '#ff5340'];
const SKIN = [std('#f4ead0', 0.4), std('#33343f', 0.35, 0.4)];
const TEAM = SIDE_COLOR.map((c) => new THREE.MeshBasicMaterial({ color: c }));
const DARK = std('#22252b', 0.4, 0.6);
const METAL = std('#8a929c', 0.35, 0.7);

const geos = new Map<string, THREE.BufferGeometry>();
const geo = (key: string, make: () => THREE.BufferGeometry) => geos.get(key) ?? (geos.set(key, make()).get(key) as THREE.BufferGeometry);
const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const ball = (r: number) => geo(`s${r}`, () => new THREE.SphereGeometry(r, 16, 12));
const cyl = (a: number, b: number, h: number) => geo(`c${a},${b},${h}`, () => new THREE.CylinderGeometry(a, b, h, 20));

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

const lathe = (key: string, pts: [number, number][]) => geo('l' + key, () => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 24));

export function pieceModel(type: PieceType, side: Side): THREE.Group {
  const g = new THREE.Group();
  const m = SKIN[side];
  // цветное кольцо, чтобы на большой доске стороны читались издалека
  const ring = mesh(geo('team', () => new THREE.RingGeometry(0.4, 0.52, 24).rotateX(-Math.PI / 2)), TEAM[side], 0, 0.02, 0);
  ring.castShadow = false;
  g.add(ring);
  const base: [number, number][] = [[0, 0], [0.36, 0], [0.36, 0.08], [0.27, 0.14]];
  const body = (name: string, neck: number, h: number, collar: number) =>
    g.add(mesh(lathe(name, [...base, [neck, h - 0.1], [collar, h - 0.06], [collar, h], [neck * 0.8, h + 0.04], [0, h + 0.04]]), m));
  switch (type) {
    case 'p': body('p', 0.11, 0.46, 0.2); g.add(mesh(ball(0.17), m, 0, 0.65, 0)); break;
    case 'r':
      body('r', 0.21, 0.66, 0.3);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        g.add(mesh(box(0.16, 0.16, 0.16), m, Math.cos(a) * 0.2, 0.75, Math.sin(a) * 0.2));
      }
      break;
    case 'b': {
      body('b', 0.12, 0.7, 0.22);
      const head = mesh(ball(0.18), m, 0, 0.93, 0);
      head.scale.y = 1.4;
      g.add(head, mesh(ball(0.06), m, 0, 1.22, 0));
      break;
    }
    case 'q':
      body('q', 0.13, 0.92, 0.28);
      for (let i = 0; i < 6; i++) g.add(mesh(ball(0.07), m, Math.cos((i * Math.PI) / 3) * 0.23, 1.03, Math.sin((i * Math.PI) / 3) * 0.23));
      g.add(mesh(ball(0.13), m, 0, 1.08, 0));
      break;
    case 'k':
      body('k', 0.15, 1.02, 0.28);
      g.add(mesh(box(0.1, 0.36, 0.1), m, 0, 1.24, 0), mesh(box(0.28, 0.1, 0.1), m, 0, 1.28, 0));
      break;
    case 's': {
      // солдат: фигурка в каске и с ружьём
      body('s', 0.14, 0.46, 0.2);
      g.add(mesh(ball(0.15), m, 0, 0.64, 0));
      const helmet = mesh(geo('helmet', () => new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)), std(side ? '#6b3128' : '#4f6b35', 0.7, 0.3), 0, 0.68, 0);
      const rifle = mesh(box(0.07, 0.07, 0.75), DARK, 0.27, 0.45, side ? 0.12 : -0.12);
      rifle.rotation.x = side ? -0.35 : 0.35;
      g.add(helmet, rifle);
      break;
    }
    case 'n': {
      body('n', 0.24, 0.28, 0.3);
      const head = geo('knight', () => {
        const s = new THREE.Shape();
        s.moveTo(-0.22, 0);
        s.lineTo(0.22, 0);
        s.bezierCurveTo(0.24, 0.3, 0.02, 0.34, 0.06, 0.42);
        s.lineTo(0.34, 0.34);
        s.lineTo(0.38, 0.5);
        s.lineTo(0.08, 0.72);
        s.lineTo(0.04, 0.86);
        s.lineTo(-0.08, 0.74);
        s.bezierCurveTo(-0.36, 0.62, -0.32, 0.26, -0.22, 0);
        return new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 }).translate(0, 0, -0.1);
      });
      const h = mesh(head, m, 0, 0.3, 0);
      h.rotation.y = side ? Math.PI + 0.3 : 0.3;
      g.add(h);
      break;
    }
  }
  g.scale.setScalar(1.15);
  return g;
}

/** Модели оружия смотрят вдоль +X. */
export function weaponModel(kind: 'gun' | 'flame' | 'rifle' | 'grenade'): THREE.Group {
  const g = new THREE.Group();
  const barrel = (r: number, len: number, x: number, m: THREE.Material) => {
    const b = mesh(cyl(r, r, len), m, x, 0, 0);
    b.rotation.z = Math.PI / 2;
    return b;
  };
  if (kind === 'grenade') {
    g.add(mesh(ball(0.16), std('#3f5a2a', 0.6, 0.4), 0.45, 0, 0));
  } else if (kind === 'rifle') {
    g.add(barrel(0.04, 1.2, 0.85, DARK), mesh(box(0.55, 0.14, 0.11), std('#6b4a2b'), 0.12, -0.04, 0), mesh(box(0.22, 0.08, 0.08), METAL, 0.6, 0.09, 0));
  } else if (kind === 'gun') {
    g.add(mesh(box(0.6, 0.18, 0.14), DARK, 0.35, 0, 0), barrel(0.045, 0.7, 0.95, METAL), mesh(box(0.12, 0.34, 0.1), DARK, 0.4, -0.2, 0), mesh(box(0.22, 0.16, 0.12), std('#6b4a2b'), -0.02, -0.04, 0));
  } else {
    g.add(barrel(0.09, 0.7, 0.55, METAL), barrel(0.14, 0.14, 0.95, DARK), barrel(0.17, 0.5, -0.05, std('#c0392b', 0.4, 0.4)), mesh(ball(0.07), new THREE.MeshBasicMaterial({ color: '#ffb020' }), 1.05, 0.08, 0));
  }
  return g;
}

/** Нос самолёта смотрит вдоль +X. */
export function planeModel(kind: 'fighter' | 'bomber', side: Side): THREE.Group {
  const g = new THREE.Group();
  const hull = std(side ? '#7d3a32' : '#57799a', 0.4, 0.5);
  const big = kind === 'bomber';
  const len = big ? 3.4 : 2.4;
  const fus = mesh(cyl(big ? 0.34 : 0.22, big ? 0.24 : 0.14, len), hull);
  fus.rotation.z = -Math.PI / 2;
  const nose = mesh(geo(`cone${kind}`, () => new THREE.ConeGeometry(big ? 0.34 : 0.22, 0.6, 20)), DARK, len / 2 + 0.3, 0, 0);
  nose.rotation.z = -Math.PI / 2;
  g.add(fus, nose, mesh(box(big ? 0.9 : 0.7, 0.08, big ? 5 : 3), hull, 0.1, 0, 0), mesh(box(0.45, 0.06, big ? 1.8 : 1.2), hull, -len / 2, 0.02, 0), mesh(box(0.45, 0.65, 0.07), hull, -len / 2, 0.35, 0));
  g.add(mesh(ball(0.18), std('#9fe3ff', 0.1, 0.3), big ? 0.9 : 0.5, big ? 0.28 : 0.18, 0));
  for (const s of [-1, 1]) {
    g.add(mesh(ball(0.1), TEAM[side], 0.1, 0.05, s * (big ? 2.5 : 1.5)));
    if (big) {
      const engine = mesh(cyl(0.18, 0.18, 0.8), DARK, 0.45, -0.12, s * 1.2);
      engine.rotation.z = Math.PI / 2;
      g.add(engine);
    }
  }
  return g;
}

export function bombModel(radius: number): THREE.Group {
  const g = new THREE.Group();
  const k = radius > 3 ? 1.7 : 0.8;
  const body = mesh(ball(0.22), DARK);
  body.scale.set(1.9, 1, 1);
  g.add(body, mesh(box(0.2, 0.36, 0.04), METAL, -0.42, 0, 0), mesh(box(0.2, 0.04, 0.36), METAL, -0.42, 0, 0));
  g.scale.setScalar(k);
  return g;
}

/** Корпус смотрит вдоль +X; башня вращается отдельно. */
export function tankModel(side: Side): { group: THREE.Group; hull: THREE.Group; turret: THREE.Group } {
  const group = new THREE.Group(), hull = new THREE.Group(), turret = new THREE.Group();
  const paint = std(side ? '#8a3f34' : '#4d6f52', 0.6, 0.3);
  hull.add(mesh(box(2, 0.45, 1.05), paint, 0, 0.42, 0));
  for (const s of [-1, 1]) {
    hull.add(mesh(box(2.2, 0.45, 0.36), DARK, 0, 0.24, s * 0.66), mesh(box(1.8, 0.06, 0.1), TEAM[side], 0, 0.5, s * 0.8));
  }
  const gun = mesh(cyl(0.09, 0.09, 1.5), METAL, 1.05, 0.9, 0);
  gun.rotation.z = Math.PI / 2;
  turret.add(mesh(cyl(0.4, 0.5, 0.42), paint, 0, 0.86, 0), gun, mesh(cyl(0.17, 0.17, 0.12), DARK, -0.1, 1.12, 0));
  group.add(hull, turret);
  return { group, hull, turret };
}

export function mineModel(): { group: THREE.Group; lamp: THREE.Mesh } {
  const group = new THREE.Group();
  const lamp = mesh(ball(0.09), new THREE.MeshBasicMaterial({ color: '#ff2a2a' }), 0, 0.22, 0);
  group.add(mesh(cyl(0.3, 0.38, 0.16), DARK, 0, 0.08, 0), lamp);
  for (let i = 0; i < 6; i++) group.add(mesh(ball(0.05), METAL, Math.cos(i) * 0.3, 0.14, Math.sin(i) * 0.3));
  return { group, lamp };
}

const STONE = ['#77767c', '#68666b', '#8a8883'].map((c) => std(c, 0.95, 0.05));

/** Каменный блок на одну клетку; variant меняет высоту и форму. */
export function rockModel(variant: number): THREE.Group {
  const g = new THREE.Group();
  const h = 0.6 + ((variant * 37) % 10) / 22;
  const m = STONE[variant % 3];
  g.add(mesh(box(0.96, 1, 0.96), m, 0, h / 2, 0));
  g.children[0].scale.y = h;
  const top = mesh(geo('boulder', () => new THREE.DodecahedronGeometry(0.34)), STONE[(variant + 1) % 3], ((variant % 5) - 2) * 0.08, h, ((variant % 3) - 1) * 0.12);
  top.rotation.set(variant, variant * 2, 0);
  top.receiveShadow = true;
  g.add(top);
  return g;
}

export function droneModel(side: Side): { group: THREE.Group; rotors: THREE.Object3D[] } {
  const group = new THREE.Group();
  const rotors: THREE.Object3D[] = [];
  group.add(mesh(box(0.55, 0.22, 0.55), DARK), mesh(ball(0.16), TEAM[side], 0, 0.16, 0), mesh(ball(0.12), new THREE.MeshBasicMaterial({ color: '#ffdb4a' }), 0, -0.18, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4, x = Math.cos(a) * 0.65, z = Math.sin(a) * 0.65;
    const arm = mesh(box(0.65, 0.07, 0.08), METAL, x / 2, 0, z / 2);
    arm.rotation.y = -a;
    const rotor = mesh(box(0.7, 0.02, 0.08), TEAM[side], x, 0.14, z);
    rotors.push(rotor);
    group.add(arm, rotor, mesh(cyl(0.06, 0.06, 0.14), DARK, x, 0.06, z));
  }
  group.scale.setScalar(1.15);
  return { group, rotors };
}

export function crateModel(): THREE.Group {
  const g = new THREE.Group();
  const wood = std('#7a6a2c', 0.8, 0.05);
  g.add(mesh(box(0.62, 0.42, 0.62), wood, 0, 0.21, 0), mesh(box(0.66, 0.08, 0.66), DARK, 0, 0.3, 0));
  for (let i = -1; i <= 1; i++) g.add(mesh(cyl(0.05, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: '#ffd24a' }), i * 0.17, 0.52, 0));
  return g;
}

export function tentModel(side: Side): THREE.Group {
  const g = new THREE.Group();
  const cloth = std(side ? '#8a4a38' : '#566b3c', 0.95, 0);
  // двускатная палатка: два наклонных полотнища и коньковый брус
  const slopes = [-1, 1].map((s) => {
    const slope = mesh(box(0.08, 1.25, 1.6), s < 0 ? cloth : std(side ? '#73382c' : '#455a30', 0.95, 0), s * 0.43, 0.5, 0);
    slope.rotation.z = s * 0.75;
    return slope;
  });
  const door = mesh(box(0.45, 0.6, 0.05), DARK, 0, 0.3, side ? 0.72 : -0.72);
  g.add(...slopes, mesh(box(0.1, 0.1, 1.75), METAL, 0, 0.96, 0), door, mesh(cyl(0.03, 0.03, 0.9), METAL, 0, 1.4, 0), mesh(box(0.5, 0.3, 0.04), TEAM[side], 0.27, 1.65, 0));
  return g;
}

export function grenadeModel(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(ball(0.2), std('#3f5a2a', 0.6, 0.4)), mesh(box(0.08, 0.14, 0.08), METAL, 0, 0.22, 0));
  return g;
}
