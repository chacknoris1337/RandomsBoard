import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PieceType, Side } from '../sim/config';

const std = (color: string, rough = 0.5, metal = 0.15) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export const SIDE_COLOR = ['#3fa9ff', '#ff5340'];
/** материал тела фигур: меняется стилем в настройках */
const SKIN: THREE.Material[] = [std('#f4ead0', 0.4), std('#33343f', 0.35, 0.4)];
export const skinOf = (side: Side) => SKIN[side];
export function setSkin(side: Side, m: THREE.Material) { SKIN[side] = m; }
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
  const m = SKIN[side] as THREE.MeshStandardMaterial;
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
export function weaponModel(kind: 'gun' | 'flame' | 'rifle' | 'grenade' | 'rocket'): THREE.Group {
  const g = new THREE.Group();
  const barrel = (r: number, len: number, x: number, m: THREE.Material) => {
    const b = mesh(cyl(r, r, len), m, x, 0, 0);
    b.rotation.z = Math.PI / 2;
    return b;
  };
  if (kind === 'grenade') {
    g.add(mesh(ball(0.16), std('#3f5a2a', 0.6, 0.4), 0.45, 0, 0));
  } else if (kind === 'rocket') {
    const green = std('#4d6b34', 0.55, 0.4);
    g.add(barrel(0.13, 1.1, 0.45, green), barrel(0.17, 0.14, 1.02, DARK), barrel(0.17, 0.18, -0.14, DARK), mesh(ball(0.11), std('#c0392b', 0.4, 0.4), 1.08, 0, 0), mesh(box(0.1, 0.26, 0.09), DARK, 0.4, -0.2, 0));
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
// ───────────── техника: собирается один раз и склеивается по материалам ─────────────

const GLASS = std('#9fe3ff', 0.08, 0.5);
const RUBBER = std('#15171b', 0.9, 0.1);
const templates = new Map<string, THREE.Group>();

/** склеивает неподвижные детали в один меш на материал — детализация не бьёт по телефонам */
function bake(source: THREE.Group): THREE.Group {
  source.updateMatrixWorld(true);
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  source.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const list = parts.get(o.material as THREE.Material) ?? [];
    list.push(g);
    parts.set(o.material as THREE.Material, list);
  });
  const out = new THREE.Group();
  for (const [material, list] of parts) out.add(mesh(mergeGeometries(list)!, material));
  return out;
}

const cached = (key: string, make: () => THREE.Group) => {
  if (!templates.has(key)) templates.set(key, make());
  return templates.get(key)!.clone(true);
};

/** плоская деталь по контуру, лежит в плоскости XZ */
function slab(points: [number, number][], thick: number) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: thick * 0.25, bevelThickness: thick * 0.25, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, thick / 2, 0);
}

/** деталь по боковому контуру (XY), выдавлена в ширину */
function side3d(points: [number, number][], width: number, bevel = 0.04) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 }).translate(0, 0, -width / 2);
}

/** цилиндр вдоль оси X (стволы, гондолы) или Z (катки) */
function rod(a: number, b: number, len: number, m: THREE.Material, x: number, y: number, z: number, axis: 'x' | 'z' = 'x') {
  const o = mesh(cyl(a, b, len), m, x, y, z);
  if (axis === 'x') o.rotation.z = -Math.PI / 2;
  else o.rotation.x = Math.PI / 2;
  return o;
}

function propeller(radius: number, x: number, y: number, z: number) {
  const p = new THREE.Group();
  p.name = 'prop';
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group();
    arm.rotation.x = (i * Math.PI * 2) / 3;
    arm.add(mesh(box(0.03, radius, 0.09), DARK, 0, radius / 2, 0), mesh(box(0.035, 0.08, 0.095), std('#ffd24a'), 0, radius - 0.04, 0));
    p.add(arm);
  }
  p.position.set(x, y, z);
  return p;
}

export function planeModel(kind: 'fighter' | 'bomber', side: Side): THREE.Group {
  return cached(`plane-${kind}-${side}`, () => {
    const body = new THREE.Group(), props: THREE.Group[] = [];
    const hull = std(side ? '#7d3a32' : '#57799a', 0.4, 0.5);
    const camo = std(side ? '#5a2824' : '#3d5873', 0.5, 0.4);
    const big = kind === 'bomber';
    const len = big ? 3.6 : 2.5, rad = big ? 0.36 : 0.24;
    // фюзеляж — тело вращения с сужающимся хвостом
    const profile: [number, number][] = [[0, -len / 2 - 0.25], [rad * 0.22, -len / 2 - 0.15], [rad * 0.55, -len / 4], [rad, len / 8], [rad * 0.95, len / 3], [rad * 0.6, len / 2], [0, len / 2 + 0.04]];
    body.add(mesh(lathe(`fus-${kind}`, profile).clone().rotateZ(-Math.PI / 2), hull));
    const half = big ? 2.7 : 1.65, chord = big ? 0.85 : 0.72;
    for (const s of [-1, 1]) {
      // крыло с сужением и элероном
      body.add(mesh(slab([[0.55, 0], [0.22, s * half], [-0.08, s * half], [0.55 - chord - 0.1, 0]], 0.07), hull, 0, -0.04, 0));
      body.add(mesh(box(0.1, 0.085, half * 0.4), camo, -0.14, -0.04, s * half * 0.66));
      // хвостовое оперение
      body.add(mesh(slab([[-len / 2 + 0.28, 0], [-len / 2 - 0.02, s * (big ? 1.05 : 0.72)], [-len / 2 - 0.22, s * (big ? 1.05 : 0.72)], [-len / 2 - 0.2, 0]], 0.05), hull, 0, 0.05, 0));
      // опознавательные круги на крыльях
      body.add(mesh(cyl(0.19, 0.19, 0.015), METAL, 0.17, 0.02, s * half * 0.72), mesh(cyl(0.13, 0.13, 0.025), TEAM[side], 0.17, 0.025, s * half * 0.72));
      body.add(mesh(box(0.1, 0.09, 0.14), TEAM[side], 0.08, -0.04, s * half));
    }
    const fin = (z: number, h: number) => body.add(mesh(side3d([[-len / 2 + 0.35, 0], [-len / 2 - 0.05, h], [-len / 2 - 0.25, h], [-len / 2 - 0.22, 0]], 0.05, 0.012), camo, 0, 0.06, z));
    // полосы цвета стороны на хвосте
    body.add(rod(rad * 0.62, rad * 0.55, 0.14, TEAM[side], -len / 3, 0, 0));
    if (big) {
      for (const s of [-1, 1]) {
        fin(s * 1.05, 0.55);
        for (const [z, x] of [[0.85, 0.55], [1.75, 0.45]]) {
          body.add(rod(0.17, 0.13, 0.75, camo, x, -0.09, s * z), rod(0.175, 0.175, 0.08, DARK, x + 0.4, -0.09, s * z), rod(0.02, 0.06, 0.14, METAL, x + 0.5, -0.09, s * z));
          body.add(rod(0.03, 0.03, 0.18, DARK, x - 0.3, 0.02, s * z + 0.13));
          props.push(propeller(0.36, x + 0.48, -0.09, s * z));
        }
      }
      // остеклённый нос, кабина, турели и бомболюк
      body.add(mesh(ball(0.27), GLASS, len / 2 - 0.02, 0, 0), rod(0.275, 0.275, 0.04, DARK, len / 2 - 0.03, 0, 0));
      body.add(mesh(box(0.55, 0.16, 0.34), GLASS, 1.05, 0.33, 0), mesh(box(0.05, 0.19, 0.36), DARK, 1.05, 0.33, 0));
      for (const [x, y] of [[0.1, 0.38], [-len / 2 - 0.2, 0.03]]) {
        body.add(mesh(ball(0.15), GLASS, x, y, 0));
        for (const s of [-1, 1]) body.add(rod(0.022, 0.022, 0.4, DARK, x - 0.2, y + 0.06, s * 0.06));
      }
      body.add(mesh(box(1.1, 0.04, 0.34), DARK, 0, -0.34, 0), mesh(box(1.1, 0.05, 0.02), METAL, 0, -0.35, 0));
    } else {
      fin(0, 0.66);
      // кок винта, фонарь кабины с переплётом, выхлопные патрубки и пушки
      body.add(rod(0, 0.13, 0.3, TEAM[side], len / 2 + 0.17, 0, 0), rod(rad * 0.68, rad * 0.68, 0.06, DARK, len / 2 - 0.02, 0, 0));
      props.push(propeller(0.55, len / 2 + 0.1, 0, 0));
      const canopy = mesh(ball(0.19), GLASS, 0.22, 0.2, 0);
      canopy.scale.set(1.9, 0.85, 0.85);
      body.add(canopy, mesh(box(0.04, 0.2, 0.3), DARK, 0.22, 0.25, 0), mesh(box(0.55, 0.05, 0.02), DARK, 0.2, 0.37, 0));
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) body.add(mesh(box(0.08, 0.05, 0.06), DARK, 0.85 - i * 0.12, 0.07, s * rad * 0.92));
        body.add(rod(0.028, 0.028, 0.45, DARK, 0.55, -0.05, s * 0.62), rod(0.028, 0.028, 0.35, DARK, 0.5, -0.05, s * 0.85));
        // подвесные ракеты
        for (const z of [1.0, 1.2]) body.add(rod(0.04, 0.04, 0.42, METAL, 0.2, -0.13, s * z), rod(0, 0.04, 0.1, TEAM[side], 0.46, -0.13, s * z));
      }
    }
    body.add(rod(0.008, 0.008, 0.5, DARK, -0.35, rad + 0.04, 0));
    const g = bake(body);
    // винты крутятся — их не склеиваем
    g.add(...props);
    return g;
  });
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
  const paint = std(side ? '#8a3f34' : '#4d6f52', 0.6, 0.3);
  const dark = std(side ? '#63291f' : '#354f3a', 0.7, 0.3);
  const hull = cached(`hull-${side}`, () => {
    const g = new THREE.Group();
    // корпус со скошенным лбом и кормой
    g.add(mesh(side3d([[-1.02, 0.34], [0.82, 0.3], [1.1, 0.46], [0.66, 0.68], [-0.92, 0.68], [-1.08, 0.56]], 0.9), paint));
    for (const s of [-1, 1]) {
      // гусеница, катки, ведущее колесо и траки
      g.add(mesh(side3d([[-0.95, 0.04], [0.95, 0.04], [1.16, 0.24], [1.0, 0.44], [-1.0, 0.44], [-1.16, 0.24]], 0.26, 0.02), RUBBER, 0, 0, s * 0.64));
      for (let i = 0; i < 5; i++) {
        const x = -0.72 + i * 0.36;
        g.add(rod(0.15, 0.15, 0.32, dark, x, 0.19, s * 0.65, 'z'), rod(0.06, 0.06, 0.36, METAL, x, 0.19, s * 0.66, 'z'));
      }
      for (const x of [-1.0, 1.0]) g.add(rod(0.13, 0.13, 0.33, DARK, x, 0.26, s * 0.65, 'z'), rod(0.05, 0.05, 0.37, METAL, x, 0.26, s * 0.66, 'z'));
      for (let i = 0; i < 13; i++) g.add(mesh(box(0.07, 0.04, 0.34), METAL, -0.96 + i * 0.16, 0.025, s * 0.64), mesh(box(0.07, 0.035, 0.34), DARK, -0.96 + i * 0.16, 0.475, s * 0.64));
      // крыло, бортовые экраны, ящики и цветная полоса
      g.add(mesh(box(2.16, 0.05, 0.38), paint, 0, 0.53, s * 0.66), mesh(box(1.5, 0.06, 0.04), TEAM[side], -0.05, 0.53, s * 0.86));
      for (let i = 0; i < 4; i++) g.add(mesh(box(0.43, 0.2, 0.035), dark, -0.68 + i * 0.46, 0.42, s * 0.85));
      g.add(mesh(box(0.42, 0.13, 0.2), dark, -0.55, 0.62, s * 0.66), mesh(box(0.05, 0.14, 0.21), METAL, -0.55, 0.62, s * 0.66));
      // фары и выхлоп
      g.add(rod(0.06, 0.06, 0.08, DARK, 1.0, 0.6, s * 0.34), mesh(ball(0.04), GLASS, 1.05, 0.6, s * 0.34));
      g.add(rod(0.07, 0.07, 0.22, DARK, -1.14, 0.56, s * 0.26), rod(0.045, 0.045, 0.06, RUBBER, -1.27, 0.56, s * 0.26));
    }
    // решётка двигателя, люк водителя, запасные траки
    for (let i = 0; i < 5; i++) g.add(mesh(box(0.05, 0.02, 0.6), RUBBER, -0.86 + i * 0.09, 0.725, 0));
    g.add(mesh(cyl(0.13, 0.13, 0.04), dark, 0.5, 0.73, -0.2), mesh(box(0.04, 0.04, 0.12), GLASS, 0.64, 0.73, -0.2));
    for (let i = 0; i < 4; i++) {
      const link = mesh(box(0.08, 0.04, 0.16), DARK, 0.9, 0.59, -0.27 + i * 0.18);
      link.rotation.z = -0.46;
      g.add(link);
    }
    return bake(g);
  });
  const turret = cached(`turret-${side}`, () => {
    const g = new THREE.Group();
    // гранёная башня
    g.add(mesh(cyl(0.44, 0.47, 0.07), DARK, 0, 0.74, 0));
    g.add(mesh(slab([[0.52, -0.22], [0.52, 0.22], [0.22, 0.47], [-0.38, 0.43], [-0.6, 0.24], [-0.6, -0.24], [-0.38, -0.43], [0.22, -0.47]], 0.3), paint, 0, 0.92, 0));
    // маска орудия, ствол с эжектором и дульным тормозом
    g.add(mesh(box(0.18, 0.25, 0.36), dark, 0.58, 0.92, 0), rod(0.1, 0.1, 0.24, METAL, 0.76, 0.92, 0), rod(0.065, 0.075, 1.3, METAL, 1.4, 0.92, 0));
    g.add(rod(0.095, 0.095, 0.24, dark, 1.45, 0.92, 0), rod(0.11, 0.11, 0.2, DARK, 2.08, 0.92, 0), rod(0.05, 0.05, 0.02, RUBBER, 2.19, 0.92, 0));
    // командирская башенка со смотровыми щелями и пулемётом
    g.add(mesh(cyl(0.19, 0.21, 0.13), dark, -0.14, 1.13, -0.14), mesh(cyl(0.14, 0.14, 0.04), paint, -0.14, 1.21, -0.14));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.add(mesh(box(0.05, 0.035, 0.05), GLASS, -0.14 + Math.cos(a) * 0.19, 1.14, -0.14 + Math.sin(a) * 0.19));
    }
    g.add(mesh(box(0.04, 0.16, 0.04), DARK, 0.08, 1.17, -0.14), mesh(box(0.22, 0.07, 0.07), DARK, 0.1, 1.27, -0.14), rod(0.018, 0.018, 0.34, DARK, 0.36, 1.28, -0.14));
    // люк заряжающего, антенна, корзина и дымовые мортирки
    g.add(mesh(box(0.22, 0.03, 0.2), dark, -0.08, 1.09, 0.2), mesh(cyl(0.008, 0.012, 0.8), DARK, -0.48, 1.45, 0.24));
    g.add(mesh(box(0.2, 0.17, 0.62), dark, -0.68, 0.94, 0), mesh(box(0.22, 0.03, 0.64), METAL, -0.68, 1.03, 0));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) g.add(rod(0.03, 0.03, 0.13, DARK, 0.26 - i * 0.09, 1.02, s * 0.48));
      g.add(mesh(box(0.3, 0.14, 0.02), TEAM[side], -0.14, 0.93, s * 0.46));
    }
    return bake(g);
  });
  const group = new THREE.Group();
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

/** зенитка: мешки, тумба, поворотная установка с ракетами (name: head) и локатор (name: dish) */
export function aaModel(side: Side): THREE.Group {
  const g = new THREE.Group();
  const paint = std(side ? '#8a3f34' : '#4d6f52', 0.6, 0.3), bags = std('#a8966a', 0.95, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bag = mesh(box(0.36, 0.2, 0.2), bags, Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.55);
    bag.rotation.y = -a + Math.PI / 2;
    g.add(bag);
  }
  g.add(mesh(cyl(0.3, 0.42, 0.45), paint, 0, 0.22, 0));
  const head = new THREE.Group(), rack = new THREE.Group();
  head.name = 'head';
  head.position.y = 0.6;
  head.add(mesh(box(0.45, 0.3, 0.55), paint, 0, 0, 0), mesh(box(0.1, 0.12, 0.6), TEAM[side], -0.2, 0.17, 0));
  for (const z of [-0.36, 0.36])
    for (const y of [-0.06, 0.16]) {
      const tube = mesh(cyl(0.09, 0.09, 1), DARK, 0.2, y, z);
      tube.rotation.z = -Math.PI / 2;
      rack.add(tube, mesh(ball(0.085), std('#e8e8e8', 0.4, 0.3), 0.7, y, z));
    }
  rack.rotation.z = 0.7;
  head.add(rack);
  const dish = new THREE.Group();
  dish.name = 'dish';
  dish.position.set(-0.45, 0.6, 0.35);
  const plate = mesh(cyl(0.3, 0.08, 0.1), METAL, 0, 0.55, 0);
  plate.rotation.z = -1.1;
  dish.add(mesh(cyl(0.03, 0.03, 0.55), METAL, 0, 0.28, 0), plate);
  g.add(head, dish);
  return g;
}

export function grenadeModel(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(ball(0.2), std('#3f5a2a', 0.6, 0.4)), mesh(box(0.08, 0.14, 0.08), METAL, 0, 0.22, 0));
  return g;
}

/** летящая ракета, нос вдоль +X */
export function rocketModel(): THREE.Group {
  const g = new THREE.Group(), red = std('#c0392b', 0.4, 0.4);
  const body = mesh(cyl(0.11, 0.11, 0.6), std('#d8dde3', 0.4, 0.5));
  body.rotation.z = Math.PI / 2;
  const nose = mesh(new THREE.ConeGeometry(0.11, 0.28, 12), red, 0.44, 0, 0);
  nose.rotation.z = -Math.PI / 2;
  g.add(body, nose, mesh(box(0.18, 0.4, 0.03), red, -0.25, 0, 0), mesh(box(0.18, 0.03, 0.4), red, -0.25, 0, 0));
  return g;
}
