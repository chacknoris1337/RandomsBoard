/** Камера-оператор для боя ботов: сама летает, кружит и меняет ракурсы. */
import * as THREE from 'three';
import { SIZE } from '../sim/config';
import type { World } from '../sim/world';

type Kind = 'orbit' | 'close' | 'low' | 'top' | 'wide' | 'chase';
/** radius — отъезд по горизонтали, height — высота, spin — поворот в радианах за секунду, zoom — наезд за секунду */
const SHOTS: Record<Kind, { radius: number; height: number; spin: number; zoom: number; time: number }> = {
  orbit: { radius: 15, height: 11, spin: 0.35, zoom: 0, time: 7 },
  close: { radius: 7.5, height: 4.5, spin: 0.55, zoom: -0.25, time: 5 },
  low: { radius: 13, height: 2.8, spin: 0.16, zoom: -0.6, time: 5 },
  top: { radius: 4, height: 30, spin: 0.28, zoom: 0, time: 5 },
  wide: { radius: 30, height: 26, spin: 0.14, zoom: -0.8, time: 7 },
  chase: { radius: 9, height: 4, spin: 0.3, zoom: 0, time: 6 },
};

const toX = (c: number) => c - (SIZE - 1) / 2;
const toZ = (r: number) => (SIZE - 1) / 2 - r;
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export class Cinema {
  private kind: Kind = 'wide';
  private left = 0;
  private age = 0;
  private spin = 1;
  private follow: (() => THREE.Vector3 | null) | null = null;
  private booms: THREE.Vector3[] = [];
  private look = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private angle = 0;
  private radius = 30;
  private height = 26;
  private aim = 0;
  private started = false;

  /** взрывы — самое интересное: следующий план снимаем там */
  boom(x: number, y: number) {
    this.booms.push(new THREE.Vector3(toX(x), 0, toZ(y)));
    if (this.booms.length > 6) this.booms.shift();
  }

  /** новая партия — сразу выбираем новый план */
  cut() {
    this.left = 0;
    this.booms = [];
    this.follow = null;
  }

  private next(world: World) {
    const air = world.planes.filter((p) => p.kind === 'fighter');
    const machines = world.tanks.length + air.length;
    const kinds: Kind[] = ['orbit', 'orbit', 'close', 'close', 'low', 'top', 'wide'];
    if (machines) kinds.push('chase', 'chase');
    let kind = pick(kinds);
    if (kind === this.kind) kind = pick(kinds.filter((k) => k !== kind));
    this.kind = kind;
    this.left = SHOTS[kind].time * (0.8 + Math.random() * 0.5);
    this.age = 0;
    this.spin = Math.random() < 0.5 ? -1 : 1;
    this.aim += this.spin * (1 + Math.random() * 1.8);
    this.follow = null;

    if (kind === 'chase') {
      const unit = pick([...world.tanks, ...air]);
      this.follow = () => {
        const u = [...world.tanks, ...world.planes].find((o) => o.id === unit.id);
        return u ? new THREE.Vector3(toX(u.x), 'h' in u ? u.h : 0.8, toZ(u.y)) : null;
      };
      return;
    }
    if (kind === 'wide') {
      this.focus.set(0, 0, 0);
      return;
    }
    // фигуры, ближе всего подошедшие к врагу, — там и идёт бой
    const alive = world.pieces.filter((p) => p.alive);
    const front = alive
      .map((p) => ({ p, d: Math.min(99, ...alive.filter((q) => q.side !== p.side).map((q) => Math.hypot(p.c - q.c, p.r - q.r))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    if (kind !== 'close' && this.booms.length && Math.random() < 0.5) {
      this.focus.copy(this.booms[this.booms.length - 1]);
    } else if (front.length) {
      const { p } = pick(front);
      this.follow = () => {
        if (!p.alive) return null;
        const q = world.pos(p);
        return new THREE.Vector3(toX(q.x), 0.5, toZ(q.y));
      };
    }
  }

  update(camera: THREE.PerspectiveCamera, world: World, dt: number) {
    this.age += dt;
    if ((this.left -= dt) <= 0) this.next(world);
    const target = this.follow?.();
    if (target) this.focus.copy(target);
    // цель погибла — досматриваем это место и скоро переключаемся
    else if (this.follow) { this.follow = null; this.left = Math.min(this.left, 1.5); }

    const shot = SHOTS[this.kind];
    this.aim += this.spin * shot.spin * dt;
    // узкий экран — отъезжаем, чтобы бой помещался по ширине
    const narrow = Math.min(1.7, Math.max(1, 1.1 / camera.aspect));
    const board = this.kind === 'wide' ? SIZE / 32 : 1;
    const zoom = shot.zoom * this.age;
    const radius = (shot.radius + zoom) * narrow * board;
    const height = (shot.height + zoom * 0.5) * narrow * board;

    // плавный перелёт: по кругу вокруг цели, а не напрямик сквозь поле
    const first = !this.started;
    this.started = true;
    const k = first ? 1 : 1 - Math.exp(-dt * 2), kLook = first ? 1 : 1 - Math.exp(-dt * 3.5);
    this.angle += Math.atan2(Math.sin(this.aim - this.angle), Math.cos(this.aim - this.angle)) * k;
    this.radius += (radius - this.radius) * k;
    this.height += (height - this.height) * k;
    this.look.lerp(this.focus, kLook);
    camera.position.set(this.look.x + Math.sin(this.angle) * this.radius, this.look.y + this.height, this.look.z + Math.cos(this.angle) * this.radius);
    camera.lookAt(this.look);
  }
}
