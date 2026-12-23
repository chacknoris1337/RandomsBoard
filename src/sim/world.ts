/** Вся игра в реальном времени без графики: update(dt) двигает мир и складывает события. */
import {
  ability, AbilityId, BOMB, CARPET, CONTROL_TIME, FIGHTER, FLAME, GUN, KING_HIT, MANUAL_COOLDOWN,
  KING_ARMOR, KING_SHIELD, MINE, MOVE_TIME, RESPAWN, REVIVE_SHIELD, TANK, TIME_LIMIT, PIECES, PieceType, POINTS, Side, SIZE,
} from './config';
import { attacked, forward, Grid, idx, inside, Move, movesOf, Unit } from './moves';
import { chooseAutoMove } from './auto';

export interface Piece extends Unit {
  hp: number;
  maxHp: number;
  /** секунд до следующего автоматического (или ручного) хода */
  wait: number;
  fromC: number;
  fromR: number;
  /** прогресс анимации хода 0..1 */
  t: number;
  alive: boolean;
  /** секунды щита: у короля после удара и у возрождённой фигуры */
  shield: number;
  /** кем и где фигура начинала — такой она вернётся из резерва */
  born: Fallen;
}
export interface Fallen { type: PieceType; c: number; r: number }
export interface Tank { id: number; side: Side; x: number; y: number; heading: number; turret: number; hp: number; left: number; reload: number }
export interface Shell { id: number; side: Side; x: number; y: number; tx: number; ty: number; left: number }
export type ControlKind = 'control' | 'gun' | 'flame';
export interface Control { id: number; kind: ControlKind; left: number; trigger: boolean; aimC: number; aimR: number; reload: number }
export interface Mine { id: number; side: Side; c: number; r: number }
export interface Bullet { id: number; side: Side; x: number; y: number; h: number; vx: number; vy: number; vh: number; left: number; damage: number; air: boolean }
export interface Plane {
  id: number; side: Side; kind: 'fighter' | 'bomber'; x: number; y: number; heading: number; age: number;
  goal: { x: number; y: number } | null; burst: number; reload: number;
  /** где и когда бомбардировщику сбрасывать бомбы (расстояние вдоль маршрута) */
  drops: number[]; flown: number; targetC: number; targetR: number; small: boolean;
}
export interface Bomb { id: number; side: Side; x: number; y: number; h: number; vx: number; vy: number; vh: number; radius: number; damage: number }

export type GameEvent =
  | { type: 'move'; piece: Piece }
  | { type: 'capture'; side: Side; c: number; r: number }
  | { type: 'death'; piece: Piece }
  | { type: 'hit'; piece: Piece; amount: number }
  | { type: 'check'; by: Side }
  | { type: 'explosion'; x: number; y: number; radius: number }
  | { type: 'shot'; side: Side }
  | { type: 'flame'; side: Side; x: number; y: number; dir: number }
  | { type: 'ability'; side: Side; id: AbilityId }
  | { type: 'promote'; piece: Piece }
  | { type: 'revive'; piece: Piece; auto: boolean }
  | { type: 'cannon'; x: number; y: number; dir: number }
  | { type: 'wreck'; tank: Tank }
  | { type: 'over'; winner: Side | null };

const BACK: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
export const START_COL = (SIZE - 8) / 2;

export class World {
  pieces: Piece[] = [];
  grid: Grid<Piece> = Array(SIZE * SIZE).fill(null);
  points = [POINTS.start, POINTS.start];
  control: (Control | null)[] = [null, null];
  cooldowns: Partial<Record<AbilityId, number>>[] = [{}, {}];
  mines: Mine[] = [];
  bullets: Bullet[] = [];
  planes: Plane[] = [];
  bombs: Bomb[] = [];
  tanks: Tank[] = [];
  shells: Shell[] = [];
  fallen: Fallen[][] = [[], []];
  /** сколько секунд уже «лечится» первая в очереди */
  private healing = [0, 0];
  events: GameEvent[] = [];
  time = 0;
  over: { winner: Side | null } | null = null;
  private inCheck = [false, false];
  private nextId = 1;
  private triggered: { mine: Mine; delay: number }[] = [];

  constructor(public random: () => number = Math.random, setup = true) {
    if (!setup) return;
    for (let i = 0; i < 8; i++) {
      const c = START_COL + i;
      this.add(BACK[i], 0, c, 0);
      this.add('p', 0, c, 1);
      this.add('p', 1, c, SIZE - 2);
      this.add(BACK[i], 1, c, SIZE - 1);
    }
  }

  add(type: PieceType, side: Side, c: number, r: number): Piece {
    const p: Piece = {
      id: this.nextId++, type, side, c, r, fromC: c, fromR: r, t: 1, alive: true, shield: 0, born: { type, c, r },
      hp: PIECES[type].hp, maxHp: PIECES[type].hp, wait: 1 + this.random() * PIECES[type].cooldown,
    };
    this.pieces.push(p);
    this.grid[idx(c, r)] = p;
    return p;
  }

  piece(id: number) { return this.pieces.find((p) => p.id === id && p.alive); }
  at(c: number, r: number) { return inside(c, r) ? this.grid[idx(c, r)] : null; }
  king(side: Side) { return this.pieces.find((p) => p.alive && p.type === 'k' && p.side === side); }
  army(side: Side) { return this.pieces.filter((p) => p.alive && p.side === side); }
  controlled(side: Side) { const c = this.control[side]; return c ? this.piece(c.id) : undefined; }
  /** положение с учётом анимации хода */
  pos(p: Piece) {
    const k = p.t * p.t * (3 - 2 * p.t);
    return { x: p.fromC + (p.c - p.fromC) * k, y: p.fromR + (p.r - p.fromR) * k };
  }

  private award(side: Side, n: number) { this.points[side] = Math.min(POINTS.max, this.points[side] + n); }
  private emit(e: GameEvent) { this.events.push(e); }

  // ───────────── ходы ─────────────

  movePiece(p: Piece, m: Move): boolean {
    if (this.over || !p.alive) return false;
    let { c, r, capture } = m;
    // скользящая фигура «наступает» на первую мину по пути и останавливается на ней
    if (p.type !== 'n') {
      const dc = Math.sign(c - p.c), dr = Math.sign(r - p.r);
      for (let x = p.c + dc, y = p.r + dr; x !== c || y !== r; x += dc, y += dr)
        if (this.mines.some((q) => q.c === x && q.r === y)) { c = x; r = y; capture = false; break; }
    }
    const victim = this.at(c, r);
    if (victim) {
      if (victim.side === p.side || victim.shield > 0) return false;
      this.award(p.side, victim.type === 'k' ? POINTS.kingHit : PIECES[victim.type].value);
      this.emit({ type: 'capture', side: p.side, c, r });
      if (victim.type === 'k') {
        this.damage(victim, KING_HIT, undefined, false);
        if (victim.alive) {
          victim.shield = KING_SHIELD;
          // король уцелел: нападающий остаётся на месте
          this.afterMove(p.side);
          return true;
        }
      } else this.kill(victim);
    }
    this.grid[idx(p.c, p.r)] = null;
    p.fromC = p.c;
    p.fromR = p.r;
    p.c = c;
    p.r = r;
    p.t = 0;
    this.grid[idx(c, r)] = p;
    if (!capture) this.award(p.side, POINTS.move);
    if (p.type === 'p' && r === (forward(p.side) > 0 ? SIZE - 1 : 0)) {
      p.type = 'q';
      p.hp = p.maxHp = PIECES.q.hp;
      this.emit({ type: 'promote', piece: p });
    }
    this.emit({ type: 'move', piece: p });
    const mine = this.mines.find((q) => q.c === c && q.r === r);
    if (mine) {
      this.mines.splice(this.mines.indexOf(mine), 1);
      this.triggered.push({ mine, delay: MOVE_TIME });
    }
    this.afterMove(p.side);
    return true;
  }

  private afterMove(by: Side) {
    for (const side of [0, 1] as Side[]) {
      const k = this.king(side);
      if (!k) continue;
      const now = attacked(this.grid, k.c, k.r, side === 0 ? 1 : 0);
      if (now && !this.inCheck[side]) {
        if (side !== by) {
          this.award(by, POINTS.check);
          this.emit({ type: 'check', by });
        }
        // король под боем реагирует быстрее
        k.wait = Math.min(k.wait, 0.7);
      }
      this.inCheck[side] = now;
    }
  }

  isInCheck(side: Side) { return this.inCheck[side]; }

  // ───────────── урон ─────────────

  private kill(p: Piece) {
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    if (this.grid[idx(p.c, p.r)] === p) this.grid[idx(p.c, p.r)] = null;
    for (const s of [0, 1] as Side[]) if (this.control[s]?.id === p.id) this.control[s] = null;
    this.emit({ type: 'death', piece: p });
    if (p.type !== 'k') this.fallen[p.side].push(p.born);
    if (p.type === 'k' && !this.over) {
      // если оба короля гибнут одним взрывом — ничья
      this.over = { winner: p.side === 0 ? 1 : 0 };
    }
  }

  /** by — кому начислить очки за убийство оружием */
  damage(p: Piece, amount: number, by?: Side, weapon = true) {
    if (!p.alive) return;
    if (weapon && p.type === 'k') amount *= KING_ARMOR;
    p.hp -= amount;
    this.emit({ type: 'hit', piece: p, amount });
    if (p.hp > 0) return;
    if (by !== undefined && by !== p.side) this.award(by, PIECES[p.type].value);
    this.kill(p);
  }

  /** enemiesOf — если задан, свои не страдают (авиация); мины бьют всех */
  explode(x: number, y: number, radius: number, damage: number, by: Side, enemiesOnly: boolean) {
    this.emit({ type: 'explosion', x, y, radius });
    for (const p of [...this.pieces]) {
      if (!p.alive || (enemiesOnly && p.side === by)) continue;
      const q = this.pos(p);
      const d = Math.hypot(q.x - x, q.y - y);
      if (d <= radius) this.damage(p, damage * (1 - 0.6 * (d / radius)), by);
    }
    for (const t of [...this.tanks]) {
      if (enemiesOnly && t.side === by) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d <= radius + 0.5) this.damageTank(t, damage * (1 - 0.6 * Math.min(1, d / radius)), by);
    }
  }

  // ───────────── способности ─────────────

  canUse(side: Side, id: AbilityId): boolean {
    return !this.over && this.points[side] >= ability(id).cost && !this.cooldowns[side][id] && this.available(side, id);
  }

  /** есть ли смысл в способности прямо сейчас (не считая цены и перезарядки) */
  available(side: Side, id: AbilityId): boolean {
    if (id === 'mine') return this.mines.filter((m) => m.side === side).length < MINE.max;
    if (id === 'reserve') return !!this.nextRevive(side) && !!this.freeHome(side, this.nextRevive(side)!);
    return true;
  }

  /** самая ценная из павших */
  nextRevive(side: Side): Fallen | undefined {
    return [...this.fallen[side]].sort((a, b) => PIECES[b.type].value - PIECES[a.type].value)[0];
  }

  /** родная клетка или ближайшая свободная в тылу */
  private freeHome(side: Side, f: Fallen) {
    let best: { c: number; r: number } | null = null, top = Infinity;
    for (let row = 0; row < 6; row++) {
      const r = side === 0 ? row : SIZE - 1 - row;
      for (let c = 0; c < SIZE; c++) {
        const d = Math.hypot(c - f.c, r - f.r);
        if (d < top && !this.at(c, r) && !this.mines.some((m) => m.c === c && m.r === r)) { best = { c, r }; top = d; }
      }
    }
    return best;
  }

  revive(side: Side): boolean {
    if (!this.canUse(side, 'reserve')) return false;
    const f = this.nextRevive(side)!, spot = this.freeHome(side, f)!;
    this.pay(side, 'reserve');
    this.bringBack(side, f, spot, false);
    return true;
  }

  private bringBack(side: Side, f: Fallen, spot: { c: number; r: number }, auto: boolean) {
    const i = this.fallen[side].indexOf(f);
    this.fallen[side].splice(i, 1);
    if (i === 0) this.healing[side] = 0;
    const p = this.add(f.type, side, spot.c, spot.r);
    p.born = f;
    p.shield = REVIVE_SHIELD;
    this.emit({ type: 'revive', piece: p, auto });
    this.afterMove(side);
  }

  /** кто вернётся следующим и через сколько секунд */
  respawn(side: Side): { type: PieceType; left: number } | null {
    const f = this.fallen[side][0];
    return f ? { type: f.type, left: Math.max(0, RESPAWN[f.type] - this.healing[side]) } : null;
  }

  private updateRespawn(dt: number) {
    for (const side of [0, 1] as Side[]) {
      const f = this.fallen[side][0];
      if (!f || (this.healing[side] += dt) < RESPAWN[f.type]) continue;
      // тыл забит — ждём свободной клетки
      const spot = this.freeHome(side, f);
      if (spot) this.bringBack(side, f, spot, true);
    }
  }

  callTank(side: Side): boolean {
    if (!this.canUse(side, 'tank')) return false;
    this.pay(side, 'tank');
    // выезжает из тыла сбоку от своих
    const x = this.random() < 0.5 ? START_COL - 3 : START_COL + 10;
    const heading = (Math.PI / 2) * forward(side);
    this.tanks.push({ id: this.nextId++, side, x, y: side === 0 ? 0.5 : SIZE - 1.5, heading, turret: heading, hp: TANK.hp, left: TANK.life, reload: 1 });
    return true;
  }

  damageTank(t: Tank, amount: number, by?: Side) {
    if (t.hp <= 0) return;
    t.hp -= amount;
    if (t.hp > 0) return;
    if (by !== undefined && by !== t.side) this.award(by, TANK.bounty);
    this.tanks.splice(this.tanks.indexOf(t), 1);
    this.emit({ type: 'wreck', tank: t });
  }

  private updateTanks(dt: number) {
    for (const t of [...this.tanks]) {
      t.left -= dt;
      t.reload -= dt;
      if (t.left <= 0) { this.tanks.splice(this.tanks.indexOf(t), 1); continue; }
      const foe: Side = t.side === 0 ? 1 : 0;
      const targets = [...this.army(foe).map((p) => this.pos(p)), ...this.tanks.filter((o) => o.side === foe)];
      let goal: { x: number; y: number } | null = null, best = Infinity;
      for (const q of targets) {
        const d = Math.hypot(q.x - t.x, q.y - t.y);
        if (d < best) { best = d; goal = q; }
      }
      if (goal) {
        const want = Math.atan2(goal.y - t.y, goal.x - t.x);
        const turn = angleDiff(want, t.heading);
        t.heading += Math.sign(turn) * Math.min(Math.abs(turn), TANK.turn * dt);
        const aim = angleDiff(want, t.turret);
        t.turret += Math.sign(aim) * Math.min(Math.abs(aim), TANK.turn * 2 * dt);
        if (best > TANK.keep && Math.abs(turn) < 0.8) {
          t.x = clamp(t.x + Math.cos(t.heading) * TANK.speed * dt, 0, SIZE - 1);
          t.y = clamp(t.y + Math.sin(t.heading) * TANK.speed * dt, 0, SIZE - 1);
        }
        if (t.reload <= 0 && best <= TANK.range && Math.abs(aim) < 0.15) {
          t.reload = TANK.reload;
          this.shells.push({ id: this.nextId++, side: t.side, x: t.x, y: t.y, tx: goal.x, ty: goal.y, left: best / TANK.shellSpeed });
          this.emit({ type: 'cannon', x: t.x, y: t.y, dir: t.turret });
        }
      }
      // вражеские фигуры, подобравшиеся вплотную, ломают танк
      const near = this.army(foe).filter((p) => Math.hypot(p.c - t.x, p.r - t.y) <= TANK.meleeRange).length;
      if (near) this.damageTank(t, near * TANK.meleeDps * dt, foe);
      const mine = this.mines.find((m) => Math.hypot(m.c - t.x, m.r - t.y) < 0.8);
      if (mine) {
        this.mines.splice(this.mines.indexOf(mine), 1);
        this.explode(mine.c, mine.r, MINE.radius, MINE.damage, mine.side, false);
      }
    }
  }

  private updateShells(dt: number) {
    for (const s of this.shells) {
      const k = Math.min(1, dt / s.left);
      s.x += (s.tx - s.x) * k;
      s.y += (s.ty - s.y) * k;
      s.left -= dt;
      if (s.left <= 0) this.explode(s.tx, s.ty, TANK.radius, TANK.damage, s.side, true);
    }
    this.shells = this.shells.filter((s) => s.left > 0);
  }

  private pay(side: Side, id: AbilityId) {
    const a = ability(id);
    this.points[side] -= a.cost;
    if (a.cooldown) this.cooldowns[side][id] = a.cooldown;
    this.emit({ type: 'ability', side, id });
  }

  takeControl(side: Side, kind: ControlKind, pieceId: number): boolean {
    const p = this.piece(pieceId);
    if (!p || p.side !== side || !this.canUse(side, kind)) return false;
    this.pay(side, kind);
    this.control[side] = { id: p.id, kind, left: CONTROL_TIME[kind], trigger: false, aimC: p.c, aimR: p.r + forward(side), reload: 0 };
    p.wait = 0;
    return true;
  }

  release(side: Side) {
    const p = this.controlled(side);
    if (p) p.wait = PIECES[p.type].cooldown;
    this.control[side] = null;
  }

  manualMoves(side: Side): Move[] {
    const p = this.controlled(side);
    return p ? movesOf(this.grid, p) : [];
  }

  manualMove(side: Side, c: number, r: number): boolean {
    const p = this.controlled(side);
    if (!p || p.wait > 0) return false;
    const m = this.manualMoves(side).find((m) => m.c === c && m.r === r);
    if (!m) return false;
    p.wait = MANUAL_COOLDOWN * (p.type === 'p' ? 1.3 : 1);
    return this.movePiece(p, m);
  }

  canPlaceMine(side: Side, c: number, r: number) {
    const ownHalf = side === 0 ? r < SIZE / 2 : r >= SIZE / 2;
    return inside(c, r) && ownHalf && !this.at(c, r) && !this.mines.some((m) => m.c === c && m.r === r);
  }

  placeMine(side: Side, c: number, r: number): boolean {
    if (!this.canUse(side, 'mine') || !this.canPlaceMine(side, c, r)) return false;
    this.pay(side, 'mine');
    this.mines.push({ id: this.nextId++, side, c, r });
    return true;
  }

  private newPlane(side: Side, kind: Plane['kind'], x: number, y: number): Plane {
    const p: Plane = { id: this.nextId++, side, kind, x, y, heading: Math.PI / 2 * forward(side), age: 0, goal: null, burst: 0, reload: 0, drops: [], flown: 0, targetC: 0, targetR: 0, small: false };
    this.planes.push(p);
    return p;
  }

  callFighter(side: Side): boolean {
    if (!this.canUse(side, 'fighter')) return false;
    this.pay(side, 'fighter');
    this.newPlane(side, 'fighter', SIZE / 2 + (this.random() - 0.5) * 16, side === 0 ? -6 : SIZE + 5);
    return true;
  }

  callBomber(side: Side, id: 'bomb' | 'carpet', c: number, r: number): boolean {
    if (!this.canUse(side, id) || !inside(c, r)) return false;
    this.pay(side, id);
    const startY = side === 0 ? -8 : SIZE + 7;
    const startX = c + (this.random() - 0.5) * 14;
    const plane = this.newPlane(side, 'bomber', startX, startY);
    plane.heading = Math.atan2(r - startY, c - startX);
    plane.targetC = c;
    plane.targetR = r;
    plane.small = id === 'carpet';
    const dist = Math.hypot(c - startX, r - startY);
    // бомба летит fall секунд по инерции, поэтому сбрасываем заранее
    const lead = BOMBER_SPEED * FALL;
    plane.drops = id === 'bomb'
      ? [dist - lead]
      : [...Array(CARPET.count).keys()].map((i) => dist - lead - CARPET.length / 2 + (i * CARPET.length) / (CARPET.count - 1));
    return true;
  }

  // ───────────── время ─────────────

  update(dt: number) {
    if (this.over) return;
    this.time += dt;
    for (const side of [0, 1] as Side[])
      for (const key of Object.keys(this.cooldowns[side]) as AbilityId[])
        this.cooldowns[side][key] = Math.max(0, this.cooldowns[side][key]! - dt);

    for (const p of this.pieces) {
      if (p.t < 1) p.t = Math.min(1, p.t + dt / MOVE_TIME);
      p.shield = Math.max(0, p.shield - dt);
    }
    this.updateControl(dt);
    this.updatePieces(dt);
    this.updateTriggered(dt);
    this.updatePlanes(dt);
    this.updateBombs(dt);
    this.updateBullets(dt);
    this.updateTanks(dt);
    this.updateShells(dt);
    if (!this.over) this.updateRespawn(dt);
    if (!this.over && this.time >= TIME_LIMIT) {
      const [a, b] = [this.king(0)?.hp ?? 0, this.king(1)?.hp ?? 0];
      this.over = { winner: a === b ? null : a > b ? 0 : 1 };
    }
    this.pieces = this.pieces.filter((p) => p.alive);
    const over = this.over as World['over'];
    if (over) {
      if (!this.king(0) && !this.king(1)) over.winner = null;
      this.control = [null, null];
      this.emit({ type: 'over', winner: over.winner });
    }
  }

  private updatePieces(dt: number) {
    for (const p of [...this.pieces]) {
      if (this.over) return;
      if (!p.alive) continue;
      p.wait -= dt;
      if (p.wait > 0 || this.control[p.side]?.id === p.id) continue;
      p.wait = PIECES[p.type].cooldown * (0.8 + this.random() * 0.4);
      const m = chooseAutoMove(this, p);
      if (m) this.movePiece(p, m);
    }
  }

  private updateControl(dt: number) {
    for (const side of [0, 1] as Side[]) {
      const ctl = this.control[side];
      if (!ctl) continue;
      const p = this.piece(ctl.id);
      ctl.left -= dt;
      ctl.reload -= dt;
      if (!p || ctl.left <= 0) { this.release(side); continue; }
      if (!ctl.trigger || ctl.kind === 'control') continue;
      const from = this.pos(p);
      const dir = Math.atan2(ctl.aimR - from.y, ctl.aimC - from.x);
      if (ctl.kind === 'gun') {
        if (ctl.reload > 0) continue;
        ctl.reload = GUN.rate;
        const a = dir + (this.random() - 0.5) * GUN.spread * 2;
        this.bullets.push({ id: this.nextId++, side, x: from.x, y: from.y, h: 0.6, vx: Math.cos(a) * GUN.speed, vy: Math.sin(a) * GUN.speed, vh: 0, left: GUN.range / GUN.speed, damage: GUN.damage, air: false });
        this.emit({ type: 'shot', side });
      } else {
        this.emit({ type: 'flame', side, x: from.x, y: from.y, dir });
        for (const q of [...this.pieces]) {
          if (!q.alive || q.side === side) continue;
          const to = this.pos(q);
          const d = Math.hypot(to.x - from.x, to.y - from.y);
          const off = Math.abs(angleDiff(Math.atan2(to.y - from.y, to.x - from.x), dir));
          if (d <= FLAME.range && (off <= FLAME.angle || d < 1.5 && off < 1.2)) this.damage(q, FLAME.dps * dt, side);
        }
        for (const q of [...this.tanks]) {
          const d = Math.hypot(q.x - from.x, q.y - from.y);
          if (q.side !== side && d <= FLAME.range && Math.abs(angleDiff(Math.atan2(q.y - from.y, q.x - from.x), dir)) <= FLAME.angle) this.damageTank(q, FLAME.dps * dt, side);
        }
      }
    }
  }

  private updateTriggered(dt: number) {
    for (const t of this.triggered) t.delay -= dt;
    for (const t of this.triggered.filter((t) => t.delay <= 0)) this.explode(t.mine.c, t.mine.r, MINE.radius, MINE.damage, t.mine.side, false);
    this.triggered = this.triggered.filter((t) => t.delay > 0);
  }

  private updatePlanes(dt: number) {
    for (const pl of this.planes) {
      pl.age += dt;
      pl.reload -= dt;
      if (pl.kind === 'bomber') {
        const step = BOMBER_SPEED * dt;
        pl.x += Math.cos(pl.heading) * step;
        pl.y += Math.sin(pl.heading) * step;
        pl.flown += step;
        while (pl.drops.length && pl.flown >= pl.drops[0]) {
          pl.drops.shift();
          const jitter = pl.small ? (this.random() - 0.5) * 3 : 0;
          this.bombs.push({
            id: this.nextId++, side: pl.side,
            x: pl.x - Math.sin(pl.heading) * jitter, y: pl.y + Math.cos(pl.heading) * jitter, h: BOMBER_HEIGHT,
            vx: Math.cos(pl.heading) * BOMBER_SPEED, vy: Math.sin(pl.heading) * BOMBER_SPEED, vh: 0,
            radius: pl.small ? CARPET.radius : BOMB.radius, damage: pl.small ? CARPET.damage : BOMB.damage,
          });
        }
      } else this.updateFighter(pl, dt);
    }
    this.planes = this.planes.filter((p) => (p.kind === 'bomber' ? p.drops.length || !far(p, 9) : p.age < FIGHTER.life || !far(p, 6)));
  }

  private updateFighter(pl: Plane, dt: number) {
    const leaving = pl.age >= FIGHTER.life;
    if (!pl.goal && !leaving) {
      const enemies = this.army(pl.side === 0 ? 1 : 0);
      if (enemies.length) {
        const e = enemies[Math.floor(this.random() * enemies.length)];
        pl.goal = { x: e.c, y: e.r };
      }
    }
    if (leaving) pl.goal = { x: pl.x, y: pl.side === 0 ? -20 : SIZE + 20 };
    if (pl.goal) {
      const want = Math.atan2(pl.goal.y - pl.y, pl.goal.x - pl.x);
      const d = angleDiff(want, pl.heading);
      pl.heading += Math.sign(d) * Math.min(Math.abs(d), FIGHTER.turn * dt);
      // прошли над целью — летим к краю доски и разворачиваемся
      if (!leaving && Math.hypot(pl.goal.x - pl.x, pl.goal.y - pl.y) < 3) {
        const k = SIZE * 0.75;
        pl.goal = { x: clamp(pl.x + Math.cos(pl.heading) * k, -3, SIZE + 2), y: clamp(pl.y + Math.sin(pl.heading) * k, -3, SIZE + 2) };
        if (Math.hypot(pl.goal.x - pl.x, pl.goal.y - pl.y) < 4) pl.goal = null;
      }
    }
    pl.x += Math.cos(pl.heading) * FIGHTER.speed * dt;
    pl.y += Math.sin(pl.heading) * FIGHTER.speed * dt;
    if (leaving || pl.reload > 0) return;
    let target: { x: number; y: number } | null = null, best = FIGHTER.fireRange;
    const foe: Side = pl.side === 0 ? 1 : 0;
    for (const q of [...this.army(foe).map((e) => this.pos(e)), ...this.tanks.filter((t) => t.side === foe)]) {
      const d = Math.hypot(q.x - pl.x, q.y - pl.y);
      if (d < best && d > 1.5 && Math.abs(angleDiff(Math.atan2(q.y - pl.y, q.x - pl.x), pl.heading)) < 0.5) { best = d; target = q; }
    }
    if (!target) return;
    pl.burst = (pl.burst + 1) % FIGHTER.burst;
    pl.reload = pl.burst ? 0.07 : 0.4;
    const fly = 0.28;
    const tx = target.x + (this.random() - 0.5) * 1.2, ty = target.y + (this.random() - 0.5) * 1.2;
    this.bullets.push({ id: this.nextId++, side: pl.side, x: pl.x, y: pl.y, h: FIGHTER.height, vx: (tx - pl.x) / fly, vy: (ty - pl.y) / fly, vh: -FIGHTER.height / fly, left: fly, damage: FIGHTER.damage, air: true });
    this.emit({ type: 'shot', side: pl.side });
  }

  private updateBombs(dt: number) {
    for (const b of this.bombs) {
      // h = H·(1 − (t/FALL)²)
      b.vh += ((2 * BOMBER_HEIGHT) / (FALL * FALL)) * dt;
      b.h -= b.vh * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.h <= 0) this.explode(b.x, b.y, b.radius, b.damage, b.side, true);
    }
    this.bombs = this.bombs.filter((b) => b.h > 0);
  }

  private updateBullets(dt: number) {
    for (const b of this.bullets) {
      const steps = Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 0.3) || 1;
      const h = Math.min(dt, b.left) / steps;
      for (let i = 0; i < steps && b.left > 0; i++) {
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.h += b.vh * h;
        b.left -= h;
        if (b.air && b.left > 1e-4) continue;
        const reach = b.air ? 0.85 : 0.5;
        const hit = this.pieces.find((p) => {
          if (!p.alive || p.side === b.side) return false;
          const q = this.pos(p);
          return Math.hypot(q.x - b.x, q.y - b.y) < reach;
        });
        if (hit) {
          this.damage(hit, b.damage, b.side);
          b.left = 0;
        } else {
          const tank = this.tanks.find((t) => t.side !== b.side && Math.hypot(t.x - b.x, t.y - b.y) < reach + 0.5);
          if (tank) {
            this.damageTank(tank, b.damage, b.side);
            b.left = 0;
          }
        }
      }
      if (b.left <= 1e-4) b.left = 0;
    }
    this.bullets = this.bullets.filter((b) => b.left > 0);
  }
}

export const BOMBER_SPEED = 13;
export const BOMBER_HEIGHT = 7;
export const FALL = 0.9;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const far = (p: { x: number; y: number }, m: number) => p.x < -m || p.y < -m || p.x > SIZE + m || p.y > SIZE + m;
