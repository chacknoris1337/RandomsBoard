/** Превращает Item из игровой логики в 3D-объект. */
import * as THREE from 'three';
import type { Item } from '../game/core';
import { canvasTexture, fit } from './textures';

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.6, metal = 0.05) {
  const key = color + rough + metal;
  return mats.get(key) ?? mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })).get(key)!;
}
const geos = new Map<string, THREE.BufferGeometry>();
const geo = <T extends THREE.BufferGeometry>(key: string, make: () => T) => (geos.get(key) as T) ?? (geos.set(key, make()).get(key) as T);

function mesh(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  return o;
}
const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const ball = (r: number) => geo(`s${r}`, () => new THREE.SphereGeometry(r, 20, 14));
const cyl = (a: number, b: number, h: number) => geo(`c${a},${b},${h}`, () => new THREE.CylinderGeometry(a, b, h, 32));

const flatMats = new Map<string, THREE.MeshBasicMaterial>();
const flat = (color: string, opacity = 1) =>
  flatMats.get(color + opacity) ?? flatMats.set(color + opacity, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity })).get(color + opacity)!;

const MARKS = { sel: '#ffd83d', move: '#38e07b', capture: '#ff3d3d', aim: '#ff9d1f' };

function frame(w: number, d: number, color: string, y: number, t = 0.08) {
  const g = new THREE.Group();
  const m = flat(color);
  g.add(mesh(box(w, 0.02, t), m, 0, y, -d / 2 + t / 2), mesh(box(w, 0.02, t), m, 0, y, d / 2 - t / 2));
  g.add(mesh(box(t, 0.02, d), m, -w / 2 + t / 2, y, 0), mesh(box(t, 0.02, d), m, w / 2 - t / 2, y, 0));
  return g;
}

function tile(it: Item) {
  const g = new THREE.Group();
  const w = (it.w ?? 1) * 0.96, d = (it.h ?? 1) * 0.96;
  const side = mat(it.color!, 0.8);
  let top: THREE.Material = side;
  if (it.text) {
    const key = `tile|${it.color}|${it.text}|${it.ink}`;
    const map = canvasTexture(key, 128, 128, (c) => {
      c.fillStyle = it.color!;
      c.fillRect(0, 0, 128, 128);
      fit(c, it.text!, 64, 68, 110, 84, it.ink ?? '#222');
    });
    top = mats.get(key) ?? mats.set(key, new THREE.MeshStandardMaterial({ map, roughness: 0.8 })).get(key)!;
  }
  g.add(mesh(box(w, 0.2, d), [side, side, top, side, side, side], 0, -0.1, 0));
  if (it.mark === 'move') g.add(mesh(cyl(0.17, 0.17, 0.02), flat(MARKS.move, 0.85), 0, 0.02, 0));
  else if (it.mark) g.add(frame(w, d, MARKS[it.mark], 0.015));
  return g;
}

function card(it: Item) {
  const g = new THREE.Group();
  const w = it.w ?? 0.85, h = it.h ?? 1.2;
  const px = 180, py = Math.round((180 * h) / w);
  const key = `card|${w}|${h}|${it.color}|${it.ink}|${it.back}|${it.back ? '' : it.text}|${it.sub}|${it.type}`;
  const map = canvasTexture(key, px, py, (c) => {
    c.fillStyle = it.color ?? '#fff';
    c.beginPath();
    c.roundRect(0, 0, px, py, 18);
    c.fill();
    c.strokeStyle = it.back ? '#ffffff88' : '#00000055';
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(9, 9, px - 18, py - 18, 12);
    c.stroke();
    if (it.back) return fit(c, '✦', px / 2, py / 2, px, 90, '#ffffffaa');
    const ink = it.ink ?? '#fff';
    if (it.sub !== undefined) {
      fit(c, it.text ?? '', px / 2, 34, px - 30, 34, ink);
      const lines = it.sub.split('\n');
      lines.forEach((l, i) => fit(c, l, px / 2, 68 + ((py - 80) * (i + 0.5)) / lines.length, px - 26, 27, ink));
    } else if (it.type === 'stack') {
      // карты в стопке: значение видно сверху
      fit(c, it.text ?? '', 52, 36, 84, 50, ink);
      fit(c, it.text ?? '', px / 2, py * 0.62, px - 30, 80, ink);
    } else fit(c, it.text ?? '', px / 2, py / 2, px - 30, 82, ink);
  });
  const matKey = 'face' + key;
  const face = mats.get(matKey) ?? mats.set(matKey, new THREE.MeshStandardMaterial({ map, roughness: 0.7, transparent: true })).get(matKey)!;
  const plane = geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2));
  g.add(mesh(plane, face, 0, 0.05, 0));
  g.add(mesh(box(w - 0.06, 0.025, h - 0.06), mat('#d8d2c4'), 0, 0.033, 0));
  if (it.mark) g.add(mesh(box(w + 0.1, 0.015, h + 0.1), flat(MARKS[it.mark]), 0, 0.012, 0));
  return g;
}

function lathe(key: string, points: [number, number][]) {
  return geo('l' + key, () => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 32));
}

function chessPiece(it: Item) {
  const g = new THREE.Group();
  const m = it.side ? mat('#2a2b33', 0.35, 0.35) : mat('#f4ead0', 0.4, 0.1);
  const base: [number, number][] = [[0, 0], [0.36, 0], [0.36, 0.08], [0.27, 0.14]];
  const body = (name: string, neck: number, h: number, collar: number) =>
    g.add(mesh(lathe(name, [...base, [neck, h - 0.1], [collar, h - 0.06], [collar, h], [neck * 0.8, h + 0.04], [0, h + 0.04]]), m));
  switch (it.type) {
    case 'p': body('p', 0.11, 0.46, 0.2); g.add(mesh(ball(0.17), m, 0, 0.65, 0)); break;
    case 'r': {
      body('r', 0.21, 0.66, 0.3);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        g.add(mesh(box(0.16, 0.16, 0.16), m, Math.cos(a) * 0.2, 0.75, Math.sin(a) * 0.2));
      }
      break;
    }
    case 'b': {
      body('b', 0.12, 0.7, 0.22);
      const head = mesh(ball(0.18), m, 0, 0.93, 0);
      head.scale.y = 1.4;
      g.add(head, mesh(ball(0.055), m, 0, 1.22, 0));
      break;
    }
    case 'q': {
      body('q', 0.13, 0.92, 0.28);
      for (let i = 0; i < 6; i++) g.add(mesh(ball(0.07), m, Math.cos((i * Math.PI) / 3) * 0.23, 1.03, Math.sin((i * Math.PI) / 3) * 0.23));
      g.add(mesh(ball(0.13), m, 0, 1.08, 0));
      break;
    }
    case 'k':
      body('k', 0.15, 1.02, 0.28);
      g.add(mesh(box(0.1, 0.36, 0.1), m, 0, 1.24, 0), mesh(box(0.28, 0.1, 0.1), m, 0, 1.28, 0));
      break;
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
      // профиль коня повёрнут к камере, морды смотрят к центру доски
      h.rotation.y = it.side ? Math.PI + 0.3 : 0.3;
      g.add(h);
      break;
    }
  }
  return g;
}

function disc(it: Item) {
  const g = new THREE.Group();
  const m = it.side ? mat('#2a2b33', 0.35, 0.3) : mat('#f4ead0', 0.4);
  const ring = geo('ring', () => new THREE.TorusGeometry(0.24, 0.03, 8, 32).rotateX(Math.PI / 2));
  const layers = it.type === 'dama' ? 2 : 1;
  for (let i = 0; i < layers; i++) g.add(mesh(cyl(0.38, 0.4, 0.17), m, 0, 0.09 + i * 0.18, 0), mesh(ring, m, 0, 0.175 + i * 0.18, 0));
  if (layers === 2) g.add(mesh(cyl(0.14, 0.14, 0.05), mat('#e5b53b', 0.3, 0.8), 0, 0.38, 0));
  return g;
}

function person(it: Item) {
  const g = new THREE.Group();
  const dead = it.type === 'dead';
  const suit = mat(dead ? '#555555' : it.side ? '#b4453a' : '#3577b8', 0.6);
  g.add(mesh(cyl(0.24, 0.4, 0.75), suit, 0, 0.38, 0), mesh(ball(0.25), mat(dead ? '#777777' : '#e8b98f'), 0, 0.98, 0));
  const hat = mesh(geo('hat', () => new THREE.SphereGeometry(0.29, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), mat(dead ? '#444444' : '#e0b12f', 0.4, 0.3), 0, 1.04, 0);
  g.add(hat);
  if (dead) {
    g.rotation.z = Math.PI / 2;
    g.position.y = 0.3;
  }
  if (it.mark) g.add(frame(1.1, 0.9, MARKS[it.mark], 0.02, 0.1));
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

export function build(it: Item): THREE.Object3D {
  switch (it.kind) {
    case 'tile': return tile(it);
    case 'card': return card(it);
    case 'piece': return chessPiece(it);
    case 'disc': return disc(it);
    case 'person': return person(it);
    case 'mine': return mesh(ball(0.3), mat('#222222'), 0, 0.3, 0);
    case 'hull': {
      const g = new THREE.Group();
      g.add(mesh(box(0.86, 0.26, 0.86), mat(it.color!, 0.4, 0.5), 0, 0.13, 0), mesh(cyl(0.16, 0.2, 0.14), mat('#4a5560'), 0, 0.32, 0));
      return g;
    }
    case 'peg': {
      const g = new THREE.Group();
      g.add(mesh(cyl(0.07, 0.07, 0.3), mat(it.color!), 0, 0.15, 0), mesh(ball(0.14), mat(it.color!, 0.3), 0, 0.34, 0));
      return g;
    }
    case 'label': {
      const w = it.w ?? 4, h = it.h ?? 0.55;
      const key = `label|${w}|${it.text}`;
      const map = canvasTexture(key, Math.round(w * 90), Math.round(h * 90), (c) => fit(c, it.text!, (w * 90) / 2, (h * 90) / 2, w * 90, 36, '#f3f0e4'));
      const m = flatMats.get(key) ?? flatMats.set(key, new THREE.MeshBasicMaterial({ map, transparent: true })).get(key)!;
      return new THREE.Mesh(geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2)), m);
    }
  }
}

export const signature = (it: Item) => [it.kind, it.color, it.ink, it.text, it.sub, it.type, it.side, it.w, it.h, it.back, it.mark].join('|');
