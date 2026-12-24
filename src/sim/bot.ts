/** Бот пользуется ровно теми же методами World и платит те же очки, что и игрок. */
import { ability, AbilityId, BOMB, CARPET, DRONE, FLAME, GRENADE, GUN, PAWN_ROW, PIECES, RIFLE, ROCKET, Side, SIZE, TANK, WeaponId } from './config';
import { attacked, idx, inside } from './moves';
import { distField } from './path';
import { pathRisk } from './auto';
import type { Piece, World } from './world';

/** по возрастанию — в этом порядке стоят на ползунке; «подстраивающаяся» — последней */
export const DIFFICULTIES = ['innocent', 'easy', 'normal', 'hard', 'impossible', 'adaptive'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** think — пауза между приказами, step — между ходами, fire — доля времени под огнём, income — множитель очков */
interface Level { think: number; step: number; aimError: number; save: number; fire: number; income: number }
const LEVEL: Level[] = [
  { think: 8, step: 4, aimError: 6, save: 0, fire: 0.15, income: 0.25 },
  { think: 1.6, step: 1, aimError: 1.6, save: 0.7, fire: 1, income: 1 },
  { think: 0.7, step: 0.6, aimError: 0.6, save: 0.95, fire: 1, income: 1.35 },
  { think: 0.4, step: 0.42, aimError: 0.2, save: 1, fire: 1, income: 1.9 },
  { think: 0.2, step: 0.3, aimError: 0, save: 1, fire: 1, income: 3 },
];
/** на телефоне игрок управляется медленнее — бот тоже чуть сбавляет */
const PHONE: Level[] = [
  { think: 12, step: 5, aimError: 7, save: 0, fire: 0.1, income: 0.15 },
  { think: 3, step: 1.6, aimError: 2.8, save: 0.5, fire: 0.7, income: 0.8 },
  { think: 1.4, step: 1, aimError: 1.4, save: 0.8, fire: 0.9, income: 1.15 },
  { think: 0.7, step: 0.6, aimError: 0.5, save: 1, fire: 1, income: 1.6 },
  { think: 0.25, step: 0.35, aimError: 0, save: 1, fire: 1, income: 2.8 },
];

/** мастерство «подстраивающегося» бота: дробный номер уровня от START_SKILL до MAX_SKILL */
export const START_SKILL = 1.5, MIN_SKILL = 0.7, MAX_SKILL = 4;
export const clampSkill = (v: number) => (Number.isFinite(v) ? Math.max(MIN_SKILL, Math.min(MAX_SKILL, v)) : START_SKILL);

function between(table: Level[], skill: number): Level {
  const i = Math.min(table.length - 2, Math.floor(skill)), f = skill - i, a = table[i], b = table[i + 1];
  const mix = (k: keyof Level) => a[k] + (b[k] - a[k]) * f;
  return { think: mix('think'), step: mix('step'), aimError: mix('aimError'), save: mix('save'), fire: mix('fire'), income: mix('income') };
}

export class Bot {
  private timer = 3;
  private stepTimer = 0;
  private wish: AbilityId;
  private droneAim: { c: number; r: number } | null = null;
  private droneThink = 0;
  private weaponWish: WeaponId = 'rifle';
  private cfg!: Level;
  private table: Level[];
  readonly adaptive: boolean;
  /** когда в следующий раз сравнить силы */
  private reviewAt = 20;
  skill = START_SKILL;
  constructor(private world: World, public side: Side = 1, level: Difficulty = 'normal', phone = false, skill = START_SKILL) {
    this.table = phone ? PHONE : LEVEL;
    this.adaptive = level === 'adaptive';
    this.setSkill(this.adaptive ? skill : DIFFICULTIES.indexOf(level));
    this.wish = this.nextWish();
  }

  private setSkill(v: number) {
    this.skill = this.adaptive ? clampSkill(v) : v;
    this.cfg = between(this.table, this.skill);
    this.world.income[this.side] = this.cfg.income;
  }

  /** насколько противник сейчас впереди: по здоровью королей, фигурам и технике */
  lead() {
    const w = this.world;
    const power = (side: Side) => {
      const king = w.king(side);
      const army = w.army(side).reduce((s, p) => s + (p.type === 'k' ? 0 : PIECES[p.type].value), 0);
      const gear = w.tanks.filter((t) => t.side === side).length * 60 + w.tents.filter((t) => t.side === side).length * 30
        + w.planes.filter((p) => p.side === side && p.kind === 'fighter').length * 40;
      return { king: king ? king.hp / king.maxHp : 0, army: army + gear };
    };
    const me = power(this.side), foe = power(this.side === 0 ? 1 : 0);
    return (foe.king - me.king) * 1.5 + (foe.army - me.army) / Math.max(1, foe.army + me.army);
  }

  /** раз в несколько секунд: противник ведёт — играем сильнее, отстаёт — чуть слабее */
  private review() {
    if (this.world.time < this.reviewAt) return;
    this.reviewAt = this.world.time + 10;
    const lead = this.lead();
    if (lead > 0.05) this.setSkill(this.skill + 0.1 + Math.min(0.25, lead * 0.5));
    else if (lead < -0.25) this.setSkill(this.skill - 0.08);
  }

  /** итог партии: победили бота — в следующий раз он заметно сильнее */
  matchEnded(winner: number | null) {
    if (!this.adaptive || winner === null || winner === undefined) return;
    if (winner === this.side) this.setSkill(this.skill - 0.25);
    else if (winner === (this.side === 0 ? 1 : 0)) this.setSkill(this.skill + 0.5);
  }

  private nextWish(): AbilityId {
    let pool: AbilityId[] = ['control', 'control', 'control', 'mine', 'mine', 'bomb', 'bomb', 'fighter', 'carpet', 'reserve', 'tank', 'tank', 'drone', 'drone', 'tent', 'tent', 'aa'];
    // в небе враг — зенитка нужнее
    if (this.world.planes.some((p) => p.side !== this.side)) pool.push('aa', 'aa', 'aa');
    const w = this.world;
    // толковый бот смотрит на поле: есть кого вернуть или танк у ворот — берёт нужное
    if (this.cfg.save >= 0.5) {
      if (w.fallen[this.side].some((f) => f.type === 'q' || f.type === 'r')) pool.push('reserve', 'reserve');
      if (w.tanks.some((t) => t.side !== this.side)) pool.push('tank', 'bomb', 'drone');
      if (w.tents.filter((t) => t.side !== this.side).length > 1) pool.push('fighter', 'carpet');
      pool.push('tank', 'fighter');
    }
    // самые разрушительные удары слабый бот не заказывает
    if (this.cfg.income < 0.5) pool = pool.filter((id) => id !== 'carpet' && id !== 'fighter');
    return pool[Math.floor(this.world.random() * pool.length)];
  }

  update(dt: number) {
    const w = this.world;
    if (w.over) return;
    if (this.adaptive) this.review();
    this.timer -= dt;
    this.stepTimer -= dt;
    this.drive();
    this.fly(dt);
    if (this.timer > 0) return;
    // в тотальной войне очков вчетверо больше — тратить их надо живее
    this.timer = this.cfg.think / w.rules.points;
    const king = w.king(this.side);
    // король в опасности — спасаем его вручную
    if (king && w.isInCheck(this.side) && !w.control[this.side] && w.takeControl(this.side, king.id)) {
      w.arm(this.side, w.canArm(this.side, 'flame') ? 'flame' : 'rifle');
      return;
    }
    this.equip();
    // в небе чужой истребитель — поднимаем свой на перехват
    if (w.planes.some((p) => p.kind === 'fighter' && p.side !== this.side) && !w.planes.some((p) => p.kind === 'fighter' && p.side === this.side) && w.callFighter(this.side)) return;
    if (this.wish === 'control' && w.control[this.side]) this.wish = this.nextWish();
    // копить на то, что сейчас бесполезно (некого возрождать), незачем
    if (this.use(this.wish) || !w.available(this.side, this.wish) || w.random() < 1 - this.cfg.save) this.wish = this.nextWish();
  }

  /** выдаёт управляемой фигуре оружие и бросает бесполезное управление */
  private equip() {
    const w = this.world, ctl = w.control[this.side], p = w.controlled(this.side);
    if (!ctl || !p) return;
    if (ctl.weapon && ctl.ammo > 0) return;
    // без патронов и ящиков поблизости король возвращается под автоматику
    if (p.type === 'k' && !w.isInCheck(this.side)) return w.release(this.side);
    if (ctl.weapon && this.crate(p, 10)) return;
    if (w.arm(this.side, this.weaponWish)) {
      const pool: WeaponId[] = ['rifle', 'rifle', 'gun', 'flame', 'grenade', 'rocket'];
      this.weaponWish = pool[Math.floor(w.random() * pool.length)];
    }
  }

  private crate(p: Piece, range: number) {
    return this.world.crates.map((q) => [q, Math.hypot(q.c - p.c, q.r - p.r)] as const).filter(([, d]) => d < range).sort((a, b) => a[1] - b[1])[0]?.[0];
  }

  private enemies() { return this.world.army(this.side === 0 ? 1 : 0); }

  private use(id: AbilityId): boolean {
    const w = this.world, side = this.side;
    if (!w.canUse(side, id)) return false;
    // технику и постройки бот не копит без меры, чтобы телефон не захлебнулся
    const spread = w.rules.regiments;
    if (id === 'fighter') return w.planes.filter((p) => p.side === side && p.kind === 'fighter').length < 2 * spread && w.callFighter(side);
    if (id === 'reserve') return w.revive(side);
    if (id === 'tank') return w.tanks.filter((t) => t.side === side).length < 3 * spread && w.callTank(side);
    if (id === 'drone') return w.callDrone(side);
    if (id === 'tent' || id === 'aa') {
      if (w.tents.filter((t) => t.side === side && t.kind === id).length >= 2 * spread) return false;
      for (let i = 0; i < 20; i++) {
        const row = w.small ? PAWN_ROW + 1 + Math.floor(w.random() * 2) : PAWN_ROW + 3 + Math.floor(w.random() * Math.max(1, SIZE / 2 - PAWN_ROW - 5));
        const c = w.small ? Math.floor(w.random() * SIZE) : Math.round(SIZE / 2 + (w.random() - 0.5) * 16);
        if (w.placeTent(side, c, side === 0 ? row : SIZE - 1 - row, id)) return true;
      }
      return false;
    }
    if (id === 'bomb' || id === 'carpet') {
      const t = this.cluster(w.blast(id === 'bomb' ? BOMB.radius : CARPET.length / 3));
      return !!t && w.callBomber(side, id, t.c, t.r);
    }
    if (id === 'mine') {
      // на пути вражеской фигуры, которая ближе всех к нашему королю
      const k = w.king(side);
      if (!k) return false;
      const near = [...this.enemies()].sort((a, b) => Math.hypot(a.c - k.c, a.r - k.r) - Math.hypot(b.c - k.c, b.r - k.r))[0];
      if (!near) return false;
      for (let i = 0; i < 20; i++) {
        const f = 0.15 + w.random() * 0.5;
        const c = Math.round(near.c + (k.c - near.c) * f + (w.random() - 0.5) * 3);
        const r = Math.round(near.r + (k.r - near.r) * f + (w.random() - 0.5) * 3);
        if (w.placeMine(side, c, r)) return true;
      }
      return false;
    }
    if (w.control[side]) return false;
    // если есть своя техника, иногда садимся за неё
    const rides = w.vehicles(side);
    if (rides.length && w.random() < 0.5) return w.takeControl(side, rides[0].id);
    // берём фигуру, ближайшую к врагу
    const enemies = this.enemies();
    const gap = (p: Piece) => Math.min(...enemies.map((e) => Math.hypot(e.c - p.c, e.r - p.r))) + (p.type === 'k' ? 12 : 0) + (p.type === 'p' ? 3 : 0) - (p.type === 's' ? 4 : 0);
    const own = w.army(side).sort((a, b) => gap(a) - gap(b));
    if (!own.length || !w.takeControl(side, own[0].id)) return false;
    this.equip();
    return true;
  }

  private fly(dt: number) {
    const w = this.world, d = w.drone(this.side);
    if (!d) return void (this.droneAim = null);
    if ((this.droneThink -= dt) <= 0 || !this.droneAim) {
      this.droneThink = this.cfg.think / 2;
      this.droneAim = this.cluster(w.blast(DRONE.radius));
    }
    const t = this.droneAim;
    if (!t) return;
    if (Math.hypot(t.c - d.x, t.r - d.y) < 0.5) w.detonateDrone(this.side);
    else w.sendDrone(this.side, t.c, t.r);
  }

  private cluster(radius: number) {
    let best: Piece | null = null, top = 0;
    for (const e of this.enemies()) {
      let s = 0;
      for (const o of this.enemies()) if (Math.hypot(o.c - e.c, o.r - e.r) < radius) s += PIECES[o.type].value;
      if (s > top) { top = s; best = e; }
    }
    if (!best) return null;
    const err = () => Math.round((this.world.random() - 0.5) * 2 * this.cfg.aimError);
    const clamp = (v: number) => Math.max(0, Math.min(SIZE - 1, v));
    return { c: clamp(best.c + err()), r: clamp(best.r + err()) };
  }

  /** ведёт танк или истребитель: к ближайшему врагу и огонь */
  private ride() {
    const w = this.world, ctl = w.control[this.side]!, v = w.vehicle(this.side);
    if (!v) return;
    const d = (e: Piece) => Math.hypot(e.c - v.x, e.r - v.y);
    const target = [...this.enemies()].sort((a, b) => d(a) - d(b))[0];
    if (!target) return;
    const err = this.cfg.aimError * 0.5;
    ctl.aimC = target.c + Math.sin(w.time * 5) * err;
    ctl.aimR = target.r + Math.cos(w.time * 7) * err;
    ctl.trigger = w.time % 4 < 4 * this.cfg.fire && d(target) < TANK.range;
    let goal = { x: target.c, y: target.r };
    if (ctl.vehicle === 'tank') {
      // танк объезжает камни и держит дистанцию
      if (d(target) <= TANK.keep && w.sight(v.x, v.y, target.c, target.r)) return w.steer(this.side, 0, 0);
      const field = distField(w.grid.rocks, [{ c: target.c, r: target.r }]);
      const c = Math.round(v.x), r = Math.round(v.y);
      let low = field[idx(c, r)];
      for (let dc = -1; dc <= 1; dc++)
        for (let dr = -1; dr <= 1; dr++)
          if (inside(c + dc, r + dr) && field[idx(c + dc, r + dr)] < low) { low = field[idx(c + dc, r + dr)]; goal = { x: c + dc, y: r + dr }; }
    }
    const len = Math.hypot(goal.x - v.x, goal.y - v.y) || 1;
    w.steer(this.side, (goal.x - v.x) / len, (goal.y - v.y) / len);
  }

  /** когда бот сел за технику: она не исчезает сама, поэтому он из неё вылезает */
  private boarded = 0;

  private drive() {
    const w = this.world;
    if (w.control[this.side]?.vehicle) {
      this.boarded ||= w.time;
      if (w.time - this.boarded < 18) return this.ride();
      this.boarded = 0;
      return w.release(this.side);
    }
    this.boarded = 0;
    const ctl = w.control[this.side], p = w.controlled(this.side);
    if (!ctl || !p) return;
    const foe: Side = this.side === 0 ? 1 : 0;
    const enemies = this.enemies();
    if (!enemies.length) return;
    const loaded = ctl.ammo > 0 ? ctl.weapon : null;
    const range = loaded === 'gun' ? GUN.range - 1 : loaded === 'rifle' ? RIFLE.range - 6 : loaded === 'flame' ? FLAME.range - 0.5 : loaded === 'rocket' ? ROCKET.range - 2 : loaded === 'grenade' ? GRENADE.range - 0.5 : 0;
    // кончились патроны — идём за ящиком
    const crate = ctl.weapon && !loaded ? this.crate(p, 14) : undefined;
    const d = (e: Piece) => Math.hypot(e.c - p.c, e.r - p.r);
    const target = [...enemies].sort((a, b) => d(a) - d(b) - (a.type === 'k' ? 4 : 0) + (b.type === 'k' ? 4 : 0))[0];
    const err = this.cfg.aimError * 0.5;
    // вражеский танк в зоне поражения — сначала он
    const tank = w.tanks.find((t) => t.side === foe && Math.hypot(t.x - p.c, t.y - p.r) <= range);
    // стреляет очередями с передышками
    const firing = w.time % 4 < 4 * this.cfg.fire;
    ctl.trigger = firing && (!!tank || (d(target) <= range && w.sight(p.c, p.r, target.c, target.r)));
    ctl.aimC = (tank ? tank.x : target.c) + Math.sin(w.time * 5) * err;
    ctl.aimR = (tank ? tank.y : target.r) + Math.cos(w.time * 7) * err;
    if (this.stepTimer > 0 || p.wait > 0) return;
    this.stepTimer = this.cfg.step;
    // идём к цели в обход камней
    const field = distField(w.grid.rocks, [crate ?? { c: target.c, r: target.r }]);
    let best = null, top = -Infinity;
    for (const m of w.manualMoves(this.side)) {
      const victim = w.at(m.c, m.r);
      const td = w.sight(m.c, m.r, target.c, target.r) ? Math.hypot(target.c - m.c, target.r - m.r) : field[idx(m.c, m.r)] + range;
      // с оружием держим дистанцию, без него идём на сближение
      let s = crate ? -field[idx(m.c, m.r)] * 6 : range ? -Math.abs(td - range * 0.7) * 4 : -td * 4;
      if (victim) s += PIECES[victim.type].value * 3;
      if (attacked(w.grid, m.c, m.r, foe, p)) s -= PIECES[p.type].value * (p.type === 'k' ? 10 : 0.7);
      if (w.mines.some((q) => q.side === this.side && q.c === m.c && q.r === m.r)) s -= 1000;
      s += w.random() * 3 - pathRisk(w, p, m) * 80;
      if (s > top) { top = s; best = m; }
    }
    // под боем или не на позиции — ходим
    if (best && (!range || d(target) > range * 0.8 || !w.sight(p.c, p.r, target.c, target.r) || attacked(w.grid, p.c, p.r, foe))) w.manualMove(this.side, best.c, best.r);
  }
}
export const abilityName = (id: AbilityId) => ability(id).name;
