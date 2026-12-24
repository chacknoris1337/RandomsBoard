import * as THREE from 'three';

function dot() {
  const el = document.createElement('canvas');
  el.width = el.height = 64;
  const c = el.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, '#ffffffcc');
  g.addColorStop(1, '#ffffff00');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(el);
}

interface P { s: THREE.Sprite; v: THREE.Vector3; life: number; max: number; from: number; to: number; gravity: number; alpha: number }

export interface Spawn { pos: THREE.Vector3; vel?: THREE.Vector3; life: number; size: number; end?: number; color: string; glow?: boolean; gravity?: number; alpha?: number }

export class Particles {
  private free: P[] = [];
  private live: P[] = [];
  /** настройка «эффекты»: доля создаваемых частиц и потолок живых */
  density = 1;
  limit = Infinity;

  constructor(scene: THREE.Scene, count = 900) {
    const map = dot();
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      s.visible = false;
      scene.add(s);
      this.free.push({ s, v: new THREE.Vector3(), life: 0, max: 1, from: 1, to: 1, gravity: 0, alpha: 1 });
    }
  }

  spawn(o: Spawn) {
    if (this.live.length >= this.limit || Math.random() > this.density) return;
    const p = this.free.pop();
    if (!p) return;
    p.s.position.copy(o.pos);
    p.v.copy(o.vel ?? new THREE.Vector3());
    p.life = p.max = o.life;
    p.from = o.size;
    p.to = o.end ?? o.size;
    p.gravity = o.gravity ?? 0;
    p.alpha = o.alpha ?? 1;
    p.s.material.color.set(o.color);
    p.s.material.blending = o.glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.s.visible = true;
    this.live.push(p);
  }

  update(dt: number) {
    this.live = this.live.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) {
        p.s.visible = false;
        this.free.push(p);
        return false;
      }
      const k = p.life / p.max;
      p.v.y -= p.gravity * dt;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.to + (p.from - p.to) * k);
      p.s.material.opacity = Math.min(1, k * 1.6) * p.alpha;
      return true;
    });
  }

  clear() {
    for (const p of this.live) { p.s.visible = false; this.free.push(p); }
    this.live = [];
  }
}
