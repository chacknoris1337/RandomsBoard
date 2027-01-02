/** Вся игра в реальном времени без графики: update(dt) двигает мир и складывает события. */
import {
  ability, AbilityId, ARM, HIDDEN, BOMB, CARPET, CRATES, GRENADE, RIFLE, ROCKET, SOLDIER, TENT, WeaponId, WEAPONS, FIGHTER, FLAME, GUN, KING_HIT, MANUAL_COOLDOWN,
  KING_SHIELD, MINE, MOVE_TIME, AA, BOMBER_HP, DRONE, ROCKS, RESPAWN, REVIVE_SHIELD, TANK, PIECES, RAM, RUN, DOMINATION, MODES, ModeId, PAWN_ROW, SAPPER, setBoard, START_COL, PieceType, POINTS, Side, SIZE,
} from './config';
import { MapId, mapAllowed, MAPS } from './maps';
import { attacked, forward, Grid, idx, inside, isRock, Move, movesOf, Unit } from './moves';
import { distField, pawnField } from './path';
import { chooseAutoMove } from './auto';

export interface Piece extends Unit {
  hp: number;
  maxHp: number;
  /** секунд до следующего автоматического (или ручного) хода */
  wait: number;
  /** длительность текущей перезарядки после хода */
  rest: number;
  /** солдат: секунд до следующего выстрела */
  shoot: number;
  fromC: number;
  /** время на текущий ход, если фигура бежит по клеткам (иначе MOVE_TIME) */
  glide?: number;
  /** сколько ещё ждать до следующего удара о короля при шахе */
  ramWait?: number;
  /** из какой палатки вышел солдат */
  home?: number;
  fromR: number;
  /** прогресс анимации хода 0..1 */
  t: number;
  alive: boolean;
  /** секунды щита: у короля после удара и у возрождённой фигуры */
  shield: number;
  /** кем и где фигура начинала — такой она вернётся из резерва */
  born: Fallen;
  /** скрытое нападение: чей была фигура и сколько секунд ещё её держат */
  masked?: { owner: Side; left: number };
  /** оружие, с которым фигура появилась: стреляет сама, пока ею никто не управляет */
  arm?: { weapon: WeaponId; ammo: number; reload: number };
}
export interface Fallen { type: PieceType; c: number; r: number }
export interface Tank {
  id: number; side: Side; x: number; y: number; heading: number; turret: number; hp: number; reload: number;
  /** что танк делает прямо сейчас, куда едет и сколько ещё будет это делать */
  plan: 'charge' | 'flank' | 'wander' | 'hold' | 'back'; spot: { x: number; y: number }; mood: number;
  /** в кого целится башня — независимо от того, куда едет корпус */
  prey: number; watch: number;
}
export interface Drone { id: number; side: Side; x: number; y: number; dx: number; dy: number; goal: { x: number; y: number } | null; hp: number; left: number }
export interface Shell { id: number; side: Side; x: number; y: number; tx: number; ty: number; left: number; rocket?: boolean }
export type VehicleKind = 'tank' | 'fighter';
/** vehicle — управляется техника, а не фигура; dx, dy — куда её ведут */
export interface Control { id: number; weapon: WeaponId | null; ammo: number; trigger: boolean; aimC: number; aimR: number; reload: number; vehicle?: VehicleKind; dx: number; dy: number }
export interface Grenade { id: number; side: Side; x0: number; y0: number; tx: number; ty: number; t: number }
/** постройка: палатка или ПВО; timer — до следующего солдата или ракеты, aim — куда смотрит зенитка */
export interface Tent { id: number; side: Side; kind: 'tent' | 'aa'; c: number; r: number; hp: number; timer: number; aim: number }
export interface Missile { id: number; side: Side; x: number; y: number; h: number; prey: number; left: number; heading: number; pitch: number }
export interface Crate { id: number; c: number; r: number }
export interface Mine { id: number; side: Side; c: number; r: number }
export interface Bullet { id: number; side: Side; x: number; y: number; h: number; vx: number; vy: number; vh: number; left: number; damage: number; air: boolean; prey?: number }
export interface Plane {
  id: number; side: Side; kind: 'fighter' | 'bomber'; x: number; y: number; heading: number; age: number;
  goal: { x: number; y: number } | null; burst: number; reload: number;
  /** где и когда бомбардировщику сбрасывать бомбы (расстояние вдоль маршрута) */
  drops: number[]; flown: number; targetC: number; targetR: number; small: boolean;
  /** высота, прочность и время до смены манёвра (для истребителя) */
  h: number; hp: number; maneuver: number; chase: boolean;
  /** заход истребителя: выходит на цель, пикирует, уходит за поле */
  phase: 'approach' | 'dive' | 'egress'; prey: number;
}
export interface Bomb { id: number; side: Side; x: number; y: number; h: number; vx: number; vy: number; vh: number; radius: number; damage: number }

export type GameEvent =
  | { type: 'move'; piece: Piece }
  | { type: 'capture'; side: Side; c: number; r: number }
  | { type: 'death'; piece: Piece }
  | { type: 'hit'; piece: Piece; amount: number }
  | { type: 'check'; by: Side }
  | { type: 'ram'; piece: Piece; king: Piece }
  | { type: 'explosion'; x: number; y: number; radius: number }
  | { type: 'shot'; side: Side; x: number; y: number; dir: number }
  | { type: 'throw'; side: Side }
  | { type: 'spawn'; piece: Piece }
  | { type: 'ammo'; side: Side; c: number; r: number }
  | { type: 'tentdown'; tent: Tent }
  | { type: 'flame'; side: Side; x: number; y: number; dir: number }
  | { type: 'ability'; side: Side; id: AbilityId }
  | { type: 'promote'; piece: Piece }
  | { type: 'revive'; piece: Piece; auto: boolean }
  | { type: 'cannon'; x: number; y: number; dir: number }
  | { type: 'wreck'; tank: Tank }
  | { type: 'rocket'; side: Side; x: number; y: number; dir: number }
  | { type: 'planedown'; plane: Plane }
  | { type: 'dronedown'; x: number; y: number; side: Side }
  | { type: 'zone'; zone: Zone; side: Side }
  | { type: 'chip'; x: number; y: number }
  | { type: 'pickopen'; side: Side }
  | { type: 'over'; winner: Side | null };

/** на маленькой доске 8×8 большие взрывы слабее расходятся, а королям нужен запас */
const SMALL = { blast: 0.55, kingHp: 2.6, crates: 2 };
/** вооружённая фигура стреляет очередями с передышками, как бот: доля времени огня и разброс прицела */
const AUTO_FIRE = 0.85, AUTO_AIM = 0.5;
const BACK: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
/** область захвата: центр, владелец и прогресс (+1 — игрок, −1 — бот) */
export interface Zone { x: number; y: number; half: number; owner: Side | null; progress: number }

export class World {
  pieces: Piece[] = [];
  grid!: Grid<Piece>;
  drones: Drone[] = [];
  grenades: Grenade[] = [];
  tents: Tent[] = [];
  crates: Crate[] = [];
  private crateTimer = CRATES.every;
  points = [0, 0];
  zones: Zone[] = [];
  /** очки победы в захвате точек */
  score = [0, 0];
  /** сапёр: скрытые мины, открытые клетки и счётчик изменений для отрисовки */
  minefield: Uint8Array | null = null;
  open = new Uint8Array(0);
  hints = 0;
  private armedCells: { c: number; r: number; side: Side; delay: number }[] = [];
  private fields = new Map<string, { at: number; field: Float32Array }>();
  control: (Control | null)[] = [null, null];
  /** свободный выбор фигуры: в начале раунда и после возрождения, без оплаты */
  freePick: [boolean, boolean] = [false, false];
  /** своя фигура погибла под управлением: ждём, пока её вернут в строй */
  private pickLock: Fallen | null = null;
  cooldowns: Partial<Record<AbilityId, number>>[] = [{}, {}];
  mines: Mine[] = [];
  bullets: Bullet[] = [];
  planes: Plane[] = [];
  bombs: Bomb[] = [];
  tanks: Tank[] = [];
  shells: Shell[] = [];
  missiles: Missile[] = [];
  fallen: Fallen[][] = [[], []];
  /** сколько секунд уже «лечится» первая в очереди */
  private healing = [0, 0];
  events: GameEvent[] = [];
  time = 0;
  over: { winner: Side | null } | null = null;
  private inCheck = [false, false];
  private nextId = 1;
  private triggered: { mine: Mine; delay: number }[] = [];

  get rules() { return MODES[this.mode]; }
  get small() { return SIZE < 16; }
  /** радиус взрыва с учётом размера доски */
  blast(radius: number) { return this.small && radius > 1.6 ? radius * SMALL.blast : radius; }

  /** спокойная тренировка: без автодвижения и стрельбы фигур, без лимита времени */
  calm = false;

  constructor(public random: () => number = Math.random, setup = true, public mode: ModeId = 'classic', public map: MapId = 'random') {
    const rules = MODES[mode];
    if (!mapAllowed(map, mode)) this.map = 'random';
    setBoard(MAPS[this.map].size ?? rules.size, rules.pawnRow);
    this.grid = Object.assign(new Array<Piece | null>(SIZE * SIZE).fill(null), { rocks: new Uint8Array(SIZE * SIZE) });
    this.points = [POINTS.start * rules.points, POINTS.start * rules.points];
    const spread = this.small ? 2.5 : 10, half = this.small ? 1.2 : DOMINATION.half;
    if (mode === 'domination') this.zones = [-spread, 0, spread].map((dx) => ({ x: (SIZE - 1) / 2 + dx, y: (SIZE - 1) / 2, half, owner: null, progress: 0 }));
    if (!setup) return;
    const layout = MAPS[this.map].rocks;
    if (layout) this.placeRocks(layout(SIZE, PAWN_ROW));
    else this.buildRocks();
    if (mode === 'sapper') this.buildMinefield();
    // дополнительные полки (в тотальной войне) стоят по бокам и идут без короля
    for (let n = 0; n < rules.regiments; n++) {
      const col = START_COL + (n === 0 ? 0 : n === 1 ? -16 : 16);
      for (let i = 0; i < 8; i++) {
        const type = n && BACK[i] === 'k' ? 'q' : BACK[i];
        this.add(type, 0, col + i, PAWN_ROW - 1);
        this.add('p', 0, col + i, PAWN_ROW);
        this.add('p', 1, col + i, SIZE - 1 - PAWN_ROW);
        this.add(type, 1, col + i, SIZE - PAWN_ROW);
      }
    }
    for (const p of this.pieces) this.rollArm(p);
    for (let i = 0; i < (this.small ? SMALL.crates : CRATES.count) * rules.regiments; i++) this.spawnCrate();
  }

  /** спокойная тренировка: убрать вражескую армию (короля оставить как цель), а свои фигуры стоят, пока ими не управляют */
  drill() {
    this.calm = true;
    // на своей половине камней нет, чтобы первые ходы и выстрелы не упирались в завалы
    for (let r = 0; r < SIZE / 2; r++) for (let c = 0; c < SIZE; c++) this.grid.rocks[idx(c, r)] = 0;
    for (const p of this.pieces) {
      if (!p.alive || p.side !== 1 || p.type === 'k') continue;
      p.alive = false;
      if (this.grid[idx(p.c, p.r)] === p) this.grid[idx(p.c, p.r)] = null;
    }
    this.pieces = this.pieces.filter((p) => p.alive);
    // мишени для первых выстрелов: неподвижные вражеские пешки в досягаемости от стартовой линии
    // колонки левее и правее стартовой линии, чтобы не перекрывать прямые ходы своих пешек
    for (const c of [4, 9, 22, 27]) if (!this.at(c, 6)) this.add('p', 1, c, 6);
  }

  // ───────────── сапёр ─────────────

  private buildMinefield() {
    const field = (this.minefield = new Uint8Array(SIZE * SIZE));
    this.open = new Uint8Array(SIZE * SIZE);
    const from = PAWN_ROW + (this.small ? 1 : 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const r = Math.floor(i / SIZE);
      if (r < from || r >= SIZE - from) this.open[i] = 1;
    }
    // симметрично, чтобы стороны были в равных условиях
    for (let r = from; r < SIZE / 2; r++)
      for (let c = 0; c < SIZE; c++) {
        const i = idx(c, r), j = idx(SIZE - 1 - c, SIZE - 1 - r), roll = this.random();
        if (roll < SAPPER.density) field[i] = field[j] = 1;
        else if (roll < SAPPER.density + SAPPER.open) this.open[i] = this.open[j] = 1;
      }
  }

  private around(c: number, r: number) {
    const out: [number, number][] = [];
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++)
        if ((dc || dr) && inside(c + dc, r + dr)) out.push([c + dc, r + dr]);
    return out;
  }

  /** сколько мин рядом с клеткой */
  minesNear(c: number, r: number) {
    return this.around(c, r).reduce((n, [x, y]) => n + (this.minefield?.[idx(x, y)] ?? 0), 0);
  }

  /** открыть клетку; пустые («нули») раскрываются волной */
  reveal(c: number, r: number) {
    if (!this.minefield) return;
    const queue: [number, number][] = [[c, r]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      const i = idx(x, y);
      if (this.open[i] || this.minefield[i]) continue;
      this.open[i] = 1;
      this.hints++;
      if (!this.minesNear(x, y)) queue.push(...this.around(x, y));
    }
  }

  /** оценка риска только по открытым цифрам — так же, как рассуждал бы игрок */
  risk(c: number, r: number) {
    if (!this.minefield || this.open[idx(c, r)]) return 0;
    let worst = -1;
    for (const [x, y] of this.around(c, r)) {
      if (!this.open[idx(x, y)]) continue;
      const near = this.minesNear(x, y);
      if (!near) return 0;
      const hidden = this.around(x, y).filter(([a, b]) => !this.open[idx(a, b)]).length;
      worst = Math.max(worst, Math.min(1, near / Math.max(1, hidden)));
    }
    return worst < 0 ? SAPPER.density : worst;
  }

  private trip(c: number, r: number, side: Side) {
    if (!this.minefield?.[idx(c, r)]) return;
    this.minefield[idx(c, r)] = 0;
    this.armedCells.push({ c, r, side, delay: MOVE_TIME });
  }

  private updateMinefield(dt: number) {
    for (const m of this.armedCells) {
      if ((m.delay -= dt) > 0) continue;
      this.hints++;
      this.reveal(m.c, m.r);
      this.explode(m.c, m.r, SAPPER.radius, SAPPER.damage, m.side, false, false);
    }
    this.armedCells = this.armedCells.filter((m) => m.delay > 0);
  }

  // ───────────── захват точек ─────────────

  inZone(z: Zone, c: number, r: number) { return Math.abs(c - z.x) <= z.half && Math.abs(r - z.y) <= z.half; }

  private updateZones(dt: number) {
    for (const z of this.zones) {
      let a = 0, b = 0;
      for (const p of this.pieces) if (p.alive && this.inZone(z, p.c, p.r)) p.side ? b++ : a++;
      // обе стороны внутри — спор, прогресс стоит
      if (!!a !== !!b) {
        const step = (dt * Math.min(3, a || b)) / DOMINATION.capture;
        const before = z.progress;
        z.progress = clamp(z.progress + (a ? step : -step), -1, 1);
        if (z.owner !== null && before * z.progress <= 0) z.owner = null;
        const side: Side = z.progress > 0 ? 0 : 1;
        if (Math.abs(z.progress) === 1 && z.owner !== side) {
          z.owner = side;
          this.emit({ type: 'zone', zone: z, side });
        }
      }
      if (z.owner !== null) this.score[z.owner] += dt;
    }
    const done = this.score.map((s) => s >= DOMINATION.goal);
    if (done[0] || done[1]) this.over = { winner: this.score[0] === this.score[1] ? null : this.score[0] > this.score[1] ? 0 : 1 };
  }

  // ───────────── поля путей (кэш) ─────────────

  private cached(key: string, ttl: number, make: () => Float32Array) {
    let f = this.fields.get(key);
    if (!f || this.time - f.at >= ttl) this.fields.set(key, (f = { at: this.time, field: make() }));
    return f.field;
  }

  /** расстояния до врагов стороны side */
  enemyField(side: Side, kingLust: number) {
    return this.cached('e' + side, 0.25, () => distField(this.grid.rocks, this.army(side === 0 ? 1 : 0).map((e) => ({ c: e.c, r: e.r, bonus: e.type === 'k' ? kingLust : 0 }))));
  }

  pawnPath(side: Side) { return this.cached('p' + side, Infinity, () => pawnField(this.grid.rocks, side)); }

  zoneField(n: number) {
    return this.cached('z' + n, Infinity, () => {
      const cells: { c: number; r: number }[] = [];
      for (let c = 0; c < SIZE; c++) for (let r = 0; r < SIZE; r++) if (this.inZone(this.zones[n], c, r) && !this.grid.rocks[idx(c, r)]) cells.push({ c, r });
      return distField(this.grid.rocks, cells);
    });
  }

  add(type: PieceType, side: Side, c: number, r: number): Piece {
    const p: Piece = {
      id: this.nextId++, type, side, c, r, fromC: c, fromR: r, t: 1, alive: true, shield: 0, born: { type, c, r },
      hp: PIECES[type].hp, maxHp: PIECES[type].hp, wait: 1 + this.random() * PIECES[type].cooldown, rest: 0, shoot: 1 + this.random() * 2,
    };
    if (type === 'k') p.hp = p.maxHp = p.hp * this.rules.kingHp * (this.small ? SMALL.kingHp : 1);
    this.pieces.push(p);
    this.grid[idx(c, r)] = p;
    return p;
  }

  /** симметричные каменные гряды в средней части доски; все пустые клетки остаются связаны */
  private buildRocks() {
    const rocks = this.grid.rocks;
    const int = (n: number) => Math.floor(this.random() * n);
    for (let attempt = 0; attempt < 20; attempt++) {
      rocks.fill(0);
      for (let k = 0; k < this.rules.rocks; k++) {
        // часть гряд — обязательно на пути армий, по центру
        const low = PAWN_ROW + 5;
        let c = k < 3 ? SIZE / 2 - 7 + int(14) : int(SIZE), r = low + int(SIZE / 2 - low);
        for (let n = ROCKS.min + int(ROCKS.max - ROCKS.min + 1); n > 0; n--) {
          rocks[idx(c, r)] = rocks[idx(SIZE - 1 - c, SIZE - 1 - r)] = 1;
          if (this.random() < 0.6) c = clamp(c + (this.random() < 0.5 ? 1 : -1), 0, SIZE - 1);
          else r = clamp(r + (this.random() < 0.5 ? 1 : -1), low, SIZE - 1 - low);
        }
      }
      for (const z of this.zones)
        for (let i = 0; i < rocks.length; i++) if (this.inZone(z, i % SIZE, Math.floor(i / SIZE))) rocks[i] = 0;
      const field = distField(rocks, [{ c: 0, r: 0 }]);
      if (field.every((d, i) => rocks[i] || d < 1e4)) return;
    }
    rocks.fill(0);
  }

  /** камни готовой карты: половина игрока и её отражение */
  private placeRocks(cells: [number, number][]) {
    for (const [c, r] of cells) this.grid.rocks[idx(c, r)] = this.grid.rocks[idx(SIZE - 1 - c, SIZE - 1 - r)] = 1;
    for (const z of this.zones)
      for (let i = 0; i < this.grid.rocks.length; i++) if (this.inZone(z, i % SIZE, Math.floor(i / SIZE))) this.grid.rocks[i] = 0;
  }

  /** нет ли камня на прямой между точками */
  sight(x1: number, y1: number, x2: number, y2: number) {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.3);
    for (let i = 1; i < n; i++)
      if (isRock(this.grid, Math.round(x1 + ((x2 - x1) * i) / n), Math.round(y1 + ((y2 - y1) * i) / n))) return false;
    return true;
  }

  piece(id: number) { return this.pieces.find((p) => p.id === id && p.alive); }
  at(c: number, r: number) { return inside(c, r) ? this.grid[idx(c, r)] : null; }
  king(side: Side) { return this.pieces.find((p) => p.alive && p.type === 'k' && p.side === side); }
  army(side: Side) { return this.pieces.filter((p) => p.alive && p.side === side); }
  controlled(side: Side) { const c = this.control[side]; return c && !c.vehicle ? this.piece(c.id) : undefined; }

  /** танк или истребитель под управлением */
  vehicle(side: Side): Tank | Plane | undefined {
    const c = this.control[side];
    if (!c?.vehicle) return undefined;
    return c.vehicle === 'tank' ? this.tanks.find((t) => t.id === c.id) : this.planes.find((p) => p.id === c.id);
  }

  /** своя техника, которую можно взять под управление */
  vehicles(side: Side): { id: number; kind: VehicleKind; x: number; y: number }[] {
    return [
      ...this.tanks.filter((t) => t.side === side).map((t) => ({ id: t.id, kind: 'tank' as const, x: t.x, y: t.y })),
      ...this.planes.filter((p) => p.side === side && p.kind === 'fighter').map((p) => ({ id: p.id, kind: 'fighter' as const, x: p.x, y: p.y })),
    ];
  }

  /** направление движения техники; нулевое — стоять (самолёт летит прямо) */
  steer(side: Side, dx: number, dy: number) {
    const c = this.control[side];
    if (c?.vehicle) Object.assign(c, { dx, dy });
  }
  /** положение с учётом анимации хода */
  pos(p: Piece) {
    // бегущая фигура не притормаживает на каждой клетке
    const k = p.glide ? p.t : p.t * p.t * (3 - 2 * p.t);
    return { x: p.fromC + (p.c - p.fromC) * k, y: p.fromR + (p.r - p.fromR) * k };
  }

  /** множитель очков стороны: фора игроку против бота */
  income: [number, number] = [1, 1];

  private award(side: Side, n: number) { this.points[side] = Math.min(POINTS.max * this.rules.points, this.points[side] + n * POINTS.rate * this.rules.points * this.income[side]); }
  private emit(e: GameEvent) { this.events.push(e); }

  // ───────────── ходы ─────────────

  movePiece(p: Piece, m: Move, scores = true): boolean {
    if (this.over || !p.alive) return false;
    let { c, r, capture } = m;
    const startC = p.c, startR = p.r;
    // скользящая фигура «наступает» на первую мину по пути и останавливается на ней
    if (p.type !== 'n') {
      const dc = Math.sign(c - p.c), dr = Math.sign(r - p.r);
      for (let x = p.c + dc, y = p.r + dr; x !== c || y !== r; x += dc, y += dr)
        if (this.mines.some((q) => q.c === x && q.r === y) || this.minefield?.[idx(x, y)]) { c = x; r = y; capture = false; break; }
    }
    const victim = this.at(c, r);
    if (victim && (victim.side === p.side || victim.shield > 0)) return false;
    // после каждого хода фигуре нужна передышка
    p.wait = p.rest = PIECES[p.type].cooldown * (0.7 + this.random() * 0.7);
    if (victim) {
      this.award(p.side, victim.type === 'k' ? POINTS.kingHit : PIECES[victim.type].value);
      this.emit({ type: 'capture', side: p.side, c, r });
      if (victim.type === 'k') {
        this.damage(victim, KING_HIT);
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
    p.glide = undefined;
    this.grid[idx(c, r)] = p;
    if (!capture && scores) this.award(p.side, POINTS.move);
    if (p.type === 'p' && r === (forward(p.side) > 0 ? SIZE - 1 : 0)) {
      p.type = 'q';
      p.hp = p.maxHp = PIECES.q.hp;
      this.emit({ type: 'promote', piece: p });
    }
    this.emit({ type: 'move', piece: p });
    this.pickCrates(p, startC, startR);
    if (this.minefield) {
      // пройденные клетки открываются
      if (p.type !== 'n') {
        const dc = Math.sign(c - startC), dr = Math.sign(r - startR);
        for (let x = startC + dc, y = startR + dr; x !== c || y !== r; x += dc, y += dr) this.reveal(x, y);
      }
      this.trip(c, r, p.side);
      this.reveal(c, r);
    }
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

  /** все, кто даёт шах, бьются о короля — одинаково за обе стороны */
  private updateRams(dt: number) {
    for (const p of this.pieces) if (p.ramWait) p.ramWait = Math.max(0, p.ramWait - dt);
    for (const side of [0, 1] as Side[]) {
      const king = this.king(side), foe: Side = side === 0 ? 1 : 0;
      // щит после удара или возрождения защищает и от этого
      if (!king || king.shield > 0 || king.t < 1 || !attacked(this.grid, king.c, king.r, foe)) continue;
      for (const p of this.pieces) {
        if (this.over || !king.alive) return;
        if (!p.alive || p.side !== foe || p.ramWait || p.t < 1) continue;
        if (!movesOf(this.grid, p).some((m) => m.c === king.c && m.r === king.r)) continue;
        p.ramWait = RAM.every;
        this.emit({ type: 'ram', piece: p, king });
        this.damage(king, RAM.damage, p.side);
      }
    }
  }

  // ───────────── урон ─────────────

  private kill(p: Piece) {
    if (!p.alive) return;
    // скрытая фигура погибает в войске хозяина: павшей становится у него
    const masked = !!p.masked;
    if (p.masked) { p.side = p.masked.owner; p.masked = undefined; }
    p.alive = false;
    p.hp = 0;
    if (this.grid[idx(p.c, p.r)] === p) this.grid[idx(p.c, p.r)] = null;
    let ours = false;
    for (const s of [0, 1] as Side[]) if (this.control[s]?.id === p.id) { this.control[s] = null; ours ||= s === 0 && !masked; }
    this.emit({ type: 'death', piece: p });
    if (p.type !== 's' && (p.type !== 'k' || this.mode === 'domination')) this.fallen[p.side].push(p.born);
    // свою фигуру под управлением ждём: выбрать другую можно, когда её вернут
    if (ours && p.side === 0 && p.type !== 's' && p.type !== 'k') this.pickLock = p.born;
    // скрытая фигура погибла — игрок выбирает свою бесплатно
    if (masked) this.openPick(0);
    // в захвате точек король возрождается: побеждают очки
    if (p.type === 'k' && this.mode !== 'domination' && !this.over) {
      // если оба короля гибнут одним взрывом — ничья
      this.over = { winner: p.side === 0 ? 1 : 0 };
    }
  }

  /** by — кому начислить очки за убийство оружием */
  damage(p: Piece, amount: number, by?: Side) {
    if (!p.alive) return;
    p.hp -= amount;
    this.emit({ type: 'hit', piece: p, amount });
    if (p.hp > 0) return;
    if (by !== undefined && by !== p.side) this.award(by, PIECES[p.type].value);
    this.kill(p);
  }

  /** enemiesOf — если задан, свои не страдают (авиация); мины бьют всех */
  explode(x: number, y: number, radius: number, damage: number, by: Side, enemiesOnly: boolean, clears = true) {
    radius = this.blast(radius);
    this.emit({ type: 'explosion', x, y, radius });
    if (clears && this.minefield)
      for (let c = Math.ceil(x - radius); c <= x + radius; c++)
        for (let r = Math.ceil(y - radius); r <= y + radius; r++)
          if (inside(c, r) && Math.hypot(c - x, r - y) <= radius && !this.open[idx(c, r)]) {
            this.minefield[idx(c, r)] = 0;
            this.hints++;
            this.reveal(c, r);
          }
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
    for (const t of [...this.tents])
      if (!(enemiesOnly && t.side === by) && Math.hypot(t.c - x, t.r - y) <= radius + 0.5) this.damageTent(t, damage, by);
    for (const q of [...this.drones])
      if (!(enemiesOnly && q.side === by) && Math.hypot(q.x - x, q.y - y) <= radius) this.damageDrone(q, damage);
  }

  // ───────────── способности ─────────────

  canUse(side: Side, id: AbilityId): boolean {
    return !this.over && this.points[side] >= ability(id).cost && !this.cooldowns[side][id] && this.available(side, id);
  }

  /** есть ли смысл в способности прямо сейчас (не считая цены и перезарядки) */
  available(side: Side, id: AbilityId): boolean {
    if (id === 'mine') return this.mines.filter((m) => m.side === side).length < MINE.max * this.rules.points;
    if (id === 'reserve') return !!this.nextRevive(side);
    if (id === 'drone') return !this.drone(side);
    return true;
  }

  /** самая ценная из павших */
  nextRevive(side: Side): Fallen | undefined {
    return this.fallen[side].filter((f) => f.type !== 'k').sort((a, b) => PIECES[b.type].value - PIECES[a.type].value)[0];
  }

  /** случайная клетка на случайном ряду своей половины, по возможности не под боем */
  private spawnSpot(side: Side) {
    const foe: Side = side === 0 ? 1 : 0;
    let fallback: { c: number; r: number } | null = null;
    for (let i = 0; i < 300; i++) {
      const row = Math.floor(this.random() * (SIZE / 2)), c = Math.floor(this.random() * SIZE);
      const r = side === 0 ? row : SIZE - 1 - row;
      if (this.at(c, r) || isRock(this.grid, c, r) || this.minefield?.[idx(c, r)] || this.mines.some((m) => m.c === c && m.r === r)) continue;
      if (!attacked(this.grid, c, r, foe)) return { c, r };
      fallback = { c, r };
    }
    return fallback;
  }

  private respawnTime(type: PieceType) {
    // в тотальной войне армия втрое больше — и подкрепления идут чаще
    return type === 'k' ? DOMINATION.kingRespawn : RESPAWN[type] / this.rules.regiments;
  }

  revive(side: Side): boolean {
    if (!this.canUse(side, 'reserve')) return false;
    const f = this.nextRevive(side)!, spot = this.spawnSpot(side);
    if (!spot) return false;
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
    this.rollArm(p);
    p.shield = REVIVE_SHIELD;
    this.reveal(spot.c, spot.r);
    this.emit({ type: 'revive', piece: p, auto });
    this.afterMove(side);
  }

  /** кто вернётся следующим и через сколько секунд */
  respawn(side: Side): { type: PieceType; left: number } | null {
    const f = this.fallen[side][0];
    return f ? { type: f.type, left: Math.max(0, this.respawnTime(f.type) - this.healing[side]) } : null;
  }

  private updateRespawn(dt: number) {
    // своя фигура вернулась в строй — можно выбирать заново
    if (this.pickLock && this.pieces.some((p) => p.alive && p.born === this.pickLock)) {
      this.pickLock = null;
      this.openPick(0);
    }
    for (const side of [0, 1] as Side[]) {
      const f = this.fallen[side][0];
      if (!f || (this.healing[side] += dt) < this.respawnTime(f.type)) continue;
      // некуда — ждём свободной клетки
      const spot = this.spawnSpot(side);
      if (spot) this.bringBack(side, f, spot, true);
    }
  }

  callTank(side: Side): boolean {
    if (!this.canUse(side, 'tank')) return false;
    this.pay(side, 'tank');
    // выезжает из тыла сбоку от своих
    const x = clamp((this.random() < 0.5 ? START_COL - 3 : START_COL + 10) + Math.floor(this.random() * 3) - 1, 0, SIZE - 1);
    const heading = (Math.PI / 2) * forward(side);
    const y = side === 0 ? PAWN_ROW - 0.5 : SIZE - 0.5 - PAWN_ROW;
    this.tanks.push({ id: this.nextId++, side, x, y, heading, turret: heading, hp: TANK.hp, reload: 1, plan: 'charge', spot: { x, y }, mood: 2, prey: 0, watch: 0 });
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

  /** всё наземное вражеское: фигуры, танки и постройки */
  private groundTargets(foe: Side) {
    return [
      ...this.army(foe).map((p) => ({ id: p.id, ...this.pos(p) })),
      ...this.tanks.filter((t) => t.side === foe).map((t) => ({ id: t.id, x: t.x, y: t.y })),
      ...this.tents.filter((t) => t.side === foe).map((t) => ({ id: t.id, x: t.c, y: t.r })),
    ];
  }

  private updateTanks(dt: number) {
    for (const t of [...this.tanks]) {
      t.reload -= dt;
      const foe: Side = t.side === 0 ? 1 : 0;
      const ctl = this.control[t.side];
      if (ctl?.id === t.id) this.driveTank(t, ctl, dt);
      else {
        const targets = this.groundTargets(foe);
        this.roamTank(t, targets, dt);
        this.aimTank(t, targets, dt);
      }
      // танки не въезжают друг в друга
      for (const o of this.tanks) {
        const dx = t.x - o.x, dy = t.y - o.y, d = Math.hypot(dx, dy);
        if (o === t || d >= 2) continue;
        const a = d > 0.01 ? Math.atan2(dy, dx) : t.id;
        this.shiftTank(t, t.x + Math.cos(a) * dt * 2, t.y + Math.sin(a) * dt * 2);
      }
      this.trip(Math.round(t.x), Math.round(t.y), foe);
      // вражеские фигуры, подобравшиеся вплотную, ломают танк
      const near = this.army(foe).filter((p) => Math.hypot(p.c - t.x, p.r - t.y) <= TANK.meleeRange).length;
      if (near) this.damageTank(t, near * TANK.meleeDps * dt, foe);
      const mine = this.mines.find((m) => Math.hypot(m.c - t.x, m.r - t.y) < 0.8);
      if (mine) {
        this.mines.splice(this.mines.indexOf(mine), 1);
        this.explode(mine.c, mine.r, MINE.radius, MINE.damage, mine.side, false, false);
      }
    }
  }

  /** корпус ведёт себя непредсказуемо: то прёт вперёд, то заходит сбоку, мечется, встаёт или пятится */
  private roamTank(t: Tank, targets: { x: number; y: number }[], dt: number) {
    if (!targets.length) return;
    if ((t.mood -= dt) <= 0) {
      const roll = this.random();
      t.plan = roll < 0.4 ? 'charge' : roll < 0.68 ? 'flank' : roll < 0.83 ? 'wander' : roll < 0.91 ? 'hold' : 'back';
      t.mood = t.plan === 'hold' || t.plan === 'back' ? 0.6 + this.random() : 1.2 + this.random() * 2.6;
      const around = t.plan === 'flank' ? targets[Math.floor(this.random() * targets.length)] : t;
      const reach = t.plan === 'flank' ? 8 : 10, jitter = () => (this.random() - 0.5) * 2 * reach;
      t.spot = { x: clamp(around.x + jitter(), 0, SIZE - 1), y: clamp(around.y + jitter(), 0, SIZE - 1) };
    }
    if (t.plan === 'hold') return;
    if (t.plan === 'back') {
      t.heading += Math.sin(this.time * 3 + t.id) * dt;
      this.rollTank(t, -TANK.speed * 0.7 * dt);
      return;
    }
    let near = targets[0], best = Infinity;
    for (const q of targets) {
      const d = Math.hypot(q.x - t.x, q.y - t.y);
      if (d < best) { best = d; near = q; }
    }
    let way: { x: number; y: number };
    if (t.plan === 'charge') {
      const clear = this.sight(t.x, t.y, near.x, near.y);
      if (clear && best <= TANK.keep) return void (t.mood = Math.min(t.mood, 0.5));
      way = clear ? near : this.detour(t, this.cached('t' + t.side, 0.4, () => distField(this.grid.rocks, targets.map((q) => ({ c: clamp(Math.round(q.x), 0, SIZE - 1), r: clamp(Math.round(q.y), 0, SIZE - 1) })))));
    } else {
      // точку за камнем не штурмуем — придумываем новое дело
      if (Math.hypot(t.spot.x - t.x, t.spot.y - t.y) < 0.8 || !this.sight(t.x, t.y, t.spot.x, t.spot.y)) return void (t.mood = 0);
      way = t.spot;
    }
    // виляет на ходу
    const turn = angleDiff(Math.atan2(way.y - t.y, way.x - t.x) + Math.sin(this.time * 2.2 + t.id * 1.7) * 0.35, t.heading);
    t.heading += Math.sign(turn) * Math.min(Math.abs(turn), TANK.turn * dt);
    if (Math.abs(turn) < 0.9) this.rollTank(t, TANK.speed * dt);
  }

  /** башня сама выбирает жертву среди ближайших и крутится отдельно от корпуса */
  private aimTank(t: Tank, targets: { id: number; x: number; y: number }[], dt: number) {
    let prey = targets.find((q) => q.id === t.prey);
    if ((t.watch -= dt) <= 0 || !prey) {
      const seen = targets
        .map((q) => [q, Math.hypot(q.x - t.x, q.y - t.y)] as const)
        .filter(([q, d]) => d <= TANK.range && this.sight(t.x, t.y, q.x, q.y))
        .sort((a, b) => a[1] - b[1])
        .slice(0, 3);
      prey = seen[Math.floor(this.random() * seen.length)]?.[0];
      t.prey = prey?.id ?? 0;
      t.watch = 1.2 + this.random() * 2;
    }
    if (!prey) {
      // никого не видно — башня озирается
      t.turret += Math.sin(this.time * 0.9 + t.id) * TANK.turn * dt;
      return;
    }
    const aim = angleDiff(Math.atan2(prey.y - t.y, prey.x - t.x), t.turret);
    t.turret += Math.sign(aim) * Math.min(Math.abs(aim), TANK.turn * 2.5 * dt);
    const d = Math.hypot(prey.x - t.x, prey.y - t.y);
    if (t.reload > 0 || Math.abs(aim) > 0.15 || d > TANK.range || !this.sight(t.x, t.y, prey.x, prey.y)) return;
    t.reload = TANK.reload * (0.85 + this.random() * 0.3);
    const tx = prey.x + (this.random() - 0.5) * 0.8, ty = prey.y + (this.random() - 0.5) * 0.8;
    this.shells.push({ id: this.nextId++, side: t.side, x: t.x, y: t.y, tx, ty, left: Math.max(0.02, d / TANK.shellSpeed) });
    this.emit({ type: 'cannon', x: t.x, y: t.y, dir: t.turret });
  }

  private shiftTank(t: Tank, nx: number, ny: number) {
    const x = clamp(nx, 0, SIZE - 1), y = clamp(ny, 0, SIZE - 1);
    // в камень не въезжаем: скользим вдоль него
    if (!isRock(this.grid, Math.round(x), Math.round(y))) { t.x = x; t.y = y; }
    else if (!isRock(this.grid, Math.round(x), Math.round(t.y))) t.x = x;
    else if (!isRock(this.grid, Math.round(t.x), Math.round(y))) t.y = y;
    else t.mood = 0;
  }

  private rollTank(t: Tank, step: number) {
    this.shiftTank(t, t.x + Math.cos(t.heading) * step, t.y + Math.sin(t.heading) * step);
  }

  /** танк под управлением: едет куда ведут, бьёт в точку прицела */
  private driveTank(t: Tank, ctl: Control, dt: number) {
    if (Math.hypot(ctl.dx, ctl.dy) > 0.2) {
      const turn = angleDiff(Math.atan2(ctl.dy, ctl.dx), t.heading);
      t.heading += Math.sign(turn) * Math.min(Math.abs(turn), TANK.turn * 1.6 * dt);
      // водитель разгоняет танк чуть сильнее автопилота
      if (Math.abs(turn) < 1) this.rollTank(t, TANK.speed * 1.3 * dt);
    }
    const aim = angleDiff(Math.atan2(ctl.aimR - t.y, ctl.aimC - t.x), t.turret);
    t.turret += Math.sign(aim) * Math.min(Math.abs(aim), TANK.turn * 3 * dt);
    if (!ctl.trigger || t.reload > 0 || Math.abs(aim) > 0.2) return;
    t.reload = TANK.reload;
    // снаряд летит до точки прицела, но не дальше дальности и не сквозь камень
    const far = Math.min(TANK.range, Math.hypot(ctl.aimC - t.x, ctl.aimR - t.y));
    let d = 0, x = t.x, y = t.y;
    while (d < far) {
      d = Math.min(far, d + 0.5);
      x = t.x + Math.cos(t.turret) * d;
      y = t.y + Math.sin(t.turret) * d;
      if (isRock(this.grid, Math.round(x), Math.round(y))) break;
    }
    this.shells.push({ id: this.nextId++, side: t.side, x: t.x, y: t.y, tx: x, ty: y, left: d / TANK.shellSpeed });
    this.emit({ type: 'cannon', x: t.x, y: t.y, dir: t.turret });
  }

  /** следующая клетка пути в обход камней */
  private detour(t: Tank, field: Float32Array) {
    const c = Math.round(t.x), r = Math.round(t.y);
    let best = { x: c, y: r }, low = field[idx(c, r)];
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++) {
        const x = c + dc, y = r + dr;
        // по диагонали нельзя срезать угол камня
        if (!inside(x, y) || isRock(this.grid, x, r) || isRock(this.grid, c, y)) continue;
        if (field[idx(x, y)] < low) { low = field[idx(x, y)]; best = { x, y }; }
      }
    return best;
  }

  // ───────────── дрон ─────────────

  drone(side: Side) { return this.drones.find((d) => d.side === side); }

  callDrone(side: Side): boolean {
    if (!this.canUse(side, 'drone')) return false;
    this.pay(side, 'drone');
    const k = this.king(side);
    this.drones.push({ id: this.nextId++, side, x: k?.c ?? SIZE / 2, y: k?.r ?? (side === 0 ? 0 : SIZE - 1), dx: 0, dy: 0, goal: null, hp: DRONE.hp, left: DRONE.life });
    return true;
  }

  /** направление полёта; (0, 0) — продолжать к точке или висеть */
  steerDrone(side: Side, dx: number, dy: number) {
    const d = this.drone(side);
    if (!d) return;
    const k = Math.max(1, Math.hypot(dx, dy));
    d.dx = dx / k;
    d.dy = dy / k;
    if (dx || dy) d.goal = null;
  }

  sendDrone(side: Side, x: number, y: number) {
    const d = this.drone(side);
    if (d) d.goal = { x: clamp(x, -1, SIZE), y: clamp(y, -1, SIZE) };
  }

  detonateDrone(side: Side): boolean {
    const d = this.drone(side);
    if (!d || this.over) return false;
    this.drones.splice(this.drones.indexOf(d), 1);
    this.explode(d.x, d.y, DRONE.radius, DRONE.damage, side, true);
    return true;
  }

  damageDrone(d: Drone, amount: number) {
    if (d.hp <= 0) return;
    d.hp -= amount;
    if (d.hp > 0) return;
    this.drones.splice(this.drones.indexOf(d), 1);
    this.emit({ type: 'dronedown', x: d.x, y: d.y, side: d.side });
  }

  private updateDrones(dt: number) {
    for (const d of [...this.drones]) {
      let { dx, dy } = d;
      let step = DRONE.speed * dt;
      if (!dx && !dy && d.goal) {
        const gx = d.goal.x - d.x, gy = d.goal.y - d.y, dist = Math.hypot(gx, gy);
        if (dist <= step) { d.x = d.goal.x; d.y = d.goal.y; d.goal = null; step = 0; }
        else { dx = gx / dist; dy = gy / dist; }
      }
      d.x = clamp(d.x + dx * step, -1, SIZE);
      d.y = clamp(d.y + dy * step, -1, SIZE);
      if ((d.left -= dt) <= 0) this.detonateDrone(d.side);
    }
  }

  /** снаряды танков и ракеты: взрываются о первого встречного врага, о камень или в конце пути */
  private updateShells(dt: number) {
    for (const s of this.shells) {
      const speed = s.rocket ? ROCKET.speed : TANK.shellSpeed;
      // мелкими шагами, чтобы не проскочить сквозь фигуру
      const steps = Math.ceil((speed * dt) / 0.3) || 1;
      const h = dt / steps;
      for (let i = 0; i < steps && s.left > 0; i++) {
        const k = Math.min(1, h / s.left);
        s.x += (s.tx - s.x) * k;
        s.y += (s.ty - s.y) * k;
        s.left -= h;
        if (s.left > 1e-4 && !isRock(this.grid, Math.round(s.x), Math.round(s.y)) && !this.touches(s)) continue;
        s.left = 0;
        const { radius, damage } = s.rocket ? ROCKET : TANK;
        this.explode(s.x, s.y, radius, damage, s.side, true);
      }
    }
    this.shells = this.shells.filter((s) => s.left > 0);
  }

  /** задел ли снаряд кого-то из врагов */
  private touches(s: Shell) {
    const near = (x: number, y: number, reach: number) => Math.hypot(x - s.x, y - s.y) < reach;
    return this.pieces.some((p) => { if (!p.alive || p.side === s.side) return false; const q = this.pos(p); return near(q.x, q.y, 0.6); })
      || this.tanks.some((t) => t.side !== s.side && near(t.x, t.y, 1))
      || this.tents.some((t) => t.side !== s.side && near(t.c, t.r, 0.8))
      || this.drones.some((d) => d.side !== s.side && near(d.x, d.y, 0.8));
  }

  private pay(side: Side, id: AbilityId) {
    const a = ability(id);
    this.points[side] -= a.cost;
    if (a.cooldown) this.cooldowns[side][id] = a.cooldown * this.rules.cooldown;
    this.emit({ type: 'ability', side, id });
  }

  /** можно ли сейчас выбрать фигуру: свободный выбор или очки на реинкарнацию; во время ожидания возрождения — нельзя */
  canPick(side: Side) {
    if (this.over || (side === 0 && this.pickLock)) return false;
    return this.freePick[side] || this.canUse(side, 'control');
  }

  get pickLocked() { return !!this.pickLock; }

  /** на какие фигуры можно сесть: при свободном выборе — свои, кроме короля и солдат; при реинкарнации — любые, кроме короля */
  pickable(side: Side): Piece[] {
    if (!this.canPick(side)) return [];
    const free = this.freePick[side], paid = this.canUse(side, 'control');
    return this.pieces.filter((p) => p.alive && p.type !== 'k' && this.control[side]?.id !== p.id
      && (p.side === side ? (free && p.type !== 's') || paid : side === 0 && paid));
  }

  /** открыть свободный выбор: начало раунда, возрождение, гибель скрытой фигуры */
  openPick(side: Side) {
    if (this.over || (side === 0 && this.pickLock) || this.control[side]) return;
    this.freePick[side] = true;
    this.emit({ type: 'pickopen', side });
  }

  /** скрытое нападение: вражеская фигура становится вашей на HIDDEN.life секунд */
  private updateMasks(dt: number) {
    for (const p of [...this.pieces]) {
      if (!p.alive || !p.masked || (p.masked.left -= dt) > 0) continue;
      this.kill(p);
    }
  }

  takeControl(side: Side, pieceId: number): boolean {
    const v = this.vehicles(side).find((v) => v.id === pieceId);
    if (v) {
      if (this.control[side]?.id === v.id || !this.canUse(side, 'control') || (side === 0 && this.pickLock)) return false;
      this.release(side);
      this.pay(side, 'control');
      this.freePick[side] = false;
      this.control[side] = { id: v.id, vehicle: v.kind, weapon: null, ammo: 0, trigger: false, aimC: v.x, aimR: v.y + forward(side) * 5, reload: 0, dx: 0, dy: 0 };
      return true;
    }
    const p = this.piece(pieceId);
    if (!p || this.control[side]?.id === p.id || !this.canPick(side)) return false;
    const foreign = p.side !== side;
    // свободный выбор — только свои фигуры, кроме солдат; остальное — за реинкарнацию. Вражеские — игроку, не короля
    const free = this.freePick[side] && !foreign && p.type !== 's';
    if (!free && !this.canUse(side, 'control')) return false;
    if (foreign && (side !== 0 || p.type === 'k')) return false;
    this.release(side);
    if (!free) this.pay(side, 'control');
    this.freePick[side] = false;
    if (foreign) {
      if (this.control[p.side]?.id === p.id) this.release(p.side);
      p.masked = { owner: p.side, left: HIDDEN.life };
      p.side = side;
    }
    // солдат приходит со своим ружьём; остальным иногда везёт с оружием
    const arm = p.arm;
    const weapon = p.type === 's' ? 'rifle' : arm?.weapon ?? null;
    this.control[side] = { id: p.id, weapon, ammo: p.type === 's' ? WEAPONS.rifle.ammo : arm?.ammo ?? 0, trigger: false, aimC: p.c, aimR: p.r + forward(side), reload: arm?.reload ?? 0, dx: 0, dy: 0 };
    p.arm = undefined;
    p.wait = 0;
    return true;
  }

  /** союзные фигуры, которым можно выдать оружие: все, кроме короля и солдат */
  allyTargets(side: Side): Piece[] {
    return this.army(side).filter((p) => p.type !== 'k' && p.type !== 's');
  }

  /** выдать оружие любой своей фигуре; управляемой — сразу, остальным — до первого выстрела */
  armPiece(side: Side, id: number, weapon: WeaponId): boolean {
    const p = this.piece(id);
    if (this.over || !p || p.side !== side || !this.allyTargets(side).includes(p) || this.points[side] < WEAPONS[weapon].cost) return false;
    this.points[side] -= WEAPONS[weapon].cost;
    const ammo = WEAPONS[weapon].ammo;
    if (this.control[side]?.id === id) Object.assign(this.control[side]!, { weapon, ammo, reload: 0.2, trigger: false });
    else p.arm = { weapon, ammo, reload: 0 };
    return true;
  }

  canArm(side: Side, id: WeaponId) { return !this.over && !!this.controlled(side) && this.points[side] >= WEAPONS[id].cost; }

  /** выдать управляемой фигуре оружие с полным боезапасом */
  arm(side: Side, id: WeaponId): boolean {
    if (!this.canArm(side, id)) return false;
    this.points[side] -= WEAPONS[id].cost;
    Object.assign(this.control[side]!, { weapon: id, ammo: WEAPONS[id].ammo, reload: 0.2, trigger: false });
    return true;
  }

  release(side: Side) {
    const p = this.controlled(side), c = this.control[side];
    if (p) p.wait = PIECES[p.type].cooldown;
    // недорасстрелянное оружие остаётся у фигуры
    if (p && c && !c.vehicle && c.weapon && c.ammo > 0 && p.type !== 's') p.arm = { weapon: c.weapon, ammo: c.ammo, reload: c.reload };
    this.control[side] = null;
  }

  manualMoves(side: Side): Move[] {
    const p = this.controlled(side);
    return p ? movesOf(this.grid, p) : [];
  }

  /**
   * held — ход сделан джойстиком или клавишей: 'first' — первый шаг, 'run' — их всё ещё держат.
   * Дальнобойные фигуры тогда бегут по клеткам; после взятия — обычная передышка.
   */
  manualMove(side: Side, c: number, r: number, held?: 'first' | 'run'): boolean {
    const p = this.controlled(side);
    if (!p || p.wait > 0) return false;
    const m = this.manualMoves(side).find((m) => m.c === c && m.r === r);
    if (!m) return false;
    const runner = !!held && 'brq'.includes(p.type);
    const enemy = !!this.at(c, r);
    // очки за ходы на бегу не копятся
    if (!this.movePiece(p, m, !(runner && held === 'run'))) return false;
    if (runner) p.glide = RUN.step;
    p.wait = p.rest = runner && !enemy ? (held === 'run' ? RUN.step : RUN.delay) : MANUAL_COOLDOWN * (p.type === 'p' ? 1.3 : 1);
    return true;
  }

  canPlaceMine(side: Side, c: number, r: number) {
    if (isRock(this.grid, c, r)) return false;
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
    const p: Plane = { id: this.nextId++, side, kind, x, y, heading: Math.PI / 2 * forward(side), age: 0, goal: null, burst: 0, reload: 0, drops: [], flown: 0, targetC: 0, targetR: 0, small: false, h: kind === 'fighter' ? FIGHTER.height : BOMBER_HEIGHT + 0.4, hp: kind === 'fighter' ? FIGHTER.hp : BOMBER_HP, maneuver: 0, chase: false, phase: 'approach', prey: 0 };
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
      if (p.t < 1) p.t = Math.min(1, p.t + dt / (p.glide ?? MOVE_TIME));
      p.shield = Math.max(0, p.shield - dt);
    }
    this.updateControl(dt);
    this.updatePieces(dt);
    this.updateTriggered(dt);
    this.updateRams(dt);
    this.updatePlanes(dt);
    this.updateMissiles(dt);
    this.updateBombs(dt);
    this.updateBullets(dt);
    this.updateTanks(dt);
    this.updateShells(dt);
    this.updateDrones(dt);
    this.updateGrenades(dt);
    this.updateTents(dt);
    this.updateSoldiers(dt);
    this.updateCrates(dt);
    this.updateMinefield(dt);
    if (!this.over) this.updateZones(dt);
    this.updateMasks(dt);
    this.updateArmed(dt);
    if (!this.over) this.updateRespawn(dt);
    if (!this.calm && !this.over && this.time >= this.rules.timeLimit) {
      const [a, b] = this.mode === 'domination' ? this.score : [this.king(0)?.hp ?? 0, this.king(1)?.hp ?? 0];
      this.over = { winner: a === b ? null : a > b ? 0 : 1 };
    }
    this.pieces = this.pieces.filter((p) => p.alive);
    const over = this.over as World['over'];
    if (over) {
      if (this.mode !== 'domination' && !this.king(0) && !this.king(1)) over.winner = null;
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
      if (this.calm) continue;
      const m = chooseAutoMove(this, p);
      // передышку назначает сам ход; если ходить некуда — заглянем позже
      if (!m || !this.movePiece(p, m)) p.wait = 0.6 + this.random() * 0.8;
    }
  }

  /** оружие при появлении: редко, и не у королей и солдат */
  private rollArm(p: Piece) {
    if (p.type === 'k' || p.type === 's' || this.random() >= ARM.chance) return;
    const weapon = ARM.weapons[Math.floor(this.random() * ARM.weapons.length)];
    p.arm = { weapon, ammo: WEAPONS[weapon].ammo, reload: 0 };
  }

  /** дальность, с которой вооружённая фигура открывает огонь (как у бота) */
  private armRange(w: WeaponId) {
    return w === 'gun' ? GUN.range - 1 : w === 'rifle' ? RIFLE.range - 6 : w === 'flame' ? FLAME.range - 0.5 : GRENADE.range - 0.5;
  }

  /** вооружённые фигуры без управления стреляют сами: по ближайшей вражеской цели в дальности, сначала по танкам и королям */
  private updateArmed(dt: number) {
    for (const p of [...this.pieces]) {
      const arm = p.arm;
      if (!p.alive || !arm || this.over || this.calm || this.control[p.side]?.id === p.id) continue;
      const foe: Side = p.side === 0 ? 1 : 0;
      const from = this.pos(p);
      const range = this.armRange(arm.weapon);
      const d = (x: number, y: number) => Math.hypot(x - from.x, y - from.y);
      const tank = this.tanks.find((t) => t.side === foe && d(t.x, t.y) <= range && this.sight(from.x, from.y, t.x, t.y));
      const foeman = tank ? undefined : this.army(foe)
        .map((e) => ({ e, at: this.pos(e) }))
        .filter(({ at }) => d(at.x, at.y) <= range && this.sight(from.x, from.y, at.x, at.y))
        .sort((a, b) => d(a.at.x, a.at.y) - d(b.at.x, b.at.y) - (a.e.type === 'k' ? 4 : 0) + (b.e.type === 'k' ? 4 : 0))[0];
      const aim = tank ? { x: tank.x, y: tank.y } : foeman?.at ?? { x: from.x, y: from.y };
      const target = !!tank || !!foeman;
      const ctl: Control = { id: p.id, weapon: arm.weapon, ammo: arm.ammo, trigger: false, aimC: aim.x, aimR: aim.y, reload: arm.reload, dx: 0, dy: 0 };
      ctl.reload -= dt;
      if (target && this.time % 4 < 4 * AUTO_FIRE) {
        ctl.trigger = true;
        // разброс прицела, как у бота на среднем уровне
        ctl.aimC += Math.sin(this.time * 5 + p.id) * AUTO_AIM;
        ctl.aimR += Math.cos(this.time * 7 + p.id) * AUTO_AIM;
        this.shoot(p.side, p, ctl, dt);
      }
      arm.ammo = ctl.ammo;
      arm.reload = ctl.reload;
      // гранату бросили — оружия больше нет
      if (!ctl.weapon || ctl.ammo <= 0) p.arm = undefined;
    }
  }

  private updateControl(dt: number) {
    for (const side of [0, 1] as Side[]) {
      const ctl = this.control[side];
      if (!ctl) continue;
      // технику двигают updateTanks и updateFighter; здесь только снимаем управление с погибшей
      if (ctl.vehicle) {
        const v = this.vehicle(side);
        if (!v) this.control[side] = null;
        continue;
      }
      const p = this.piece(ctl.id);
      ctl.reload -= dt;
      if (!p) { this.release(side); continue; }
      if (!ctl.trigger || !ctl.weapon || ctl.ammo <= 0) continue;
      this.shoot(side, p, ctl, dt);
    }
  }

  /** выстрел или бросок из оружия фигуры: управляемой или вооружённой без управления */
  private shoot(side: Side, p: Piece, ctl: Control, dt: number) {
    const from = this.pos(p);
    const dir = Math.atan2(ctl.aimR - from.y, ctl.aimC - from.x);
    if (ctl.weapon === 'gun' || ctl.weapon === 'rifle') {
      if (ctl.reload > 0) return;
      const gun = ctl.weapon === 'gun' ? GUN : RIFLE;
      ctl.reload = gun.rate;
      ctl.ammo--;
      const spread = ctl.weapon === 'gun' ? (this.random() - 0.5) * GUN.spread * 2 : 0;
      this.fire(side, from.x, from.y, dir + spread, gun.speed, gun.range, gun.damage);
    } else if (ctl.weapon === 'rocket') {
      if (ctl.reload > 0) return;
      ctl.reload = ROCKET.rate;
      ctl.ammo--;
      this.shells.push({ id: this.nextId++, side, x: from.x, y: from.y, tx: from.x + Math.cos(dir) * ROCKET.range, ty: from.y + Math.sin(dir) * ROCKET.range, left: ROCKET.range / ROCKET.speed, rocket: true });
      this.emit({ type: 'rocket', side, x: from.x, y: from.y, dir });
    } else if (ctl.weapon === 'grenade') {
      if (ctl.reload > 0) return;
      const d = Math.min(GRENADE.range, Math.hypot(ctl.aimC - from.x, ctl.aimR - from.y));
      this.grenades.push({ id: this.nextId++, side, x0: from.x, y0: from.y, tx: from.x + Math.cos(dir) * d, ty: from.y + Math.sin(dir) * d, t: 0 });
      this.emit({ type: 'throw', side });
      // граната одноразовая
      Object.assign(ctl, { weapon: null, ammo: 0, trigger: false });
    } else {
      ctl.ammo = Math.max(0, ctl.ammo - dt);
      this.burn(side, from, dir, dt);
    }

  }

  private fire(side: Side, x: number, y: number, dir: number, speed: number, range: number, damage: number) {
    this.bullets.push({ id: this.nextId++, side, x, y, h: 0.6, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, vh: 0, left: range / speed, damage, air: false });
    this.emit({ type: 'shot', side, x, y, dir });
  }

  private burn(side: Side, from: { x: number; y: number }, dir: number, dt: number) {
    this.emit({ type: 'flame', side, x: from.x, y: from.y, dir });
    const hit = (x: number, y: number) => {
      const d = Math.hypot(x - from.x, y - from.y);
      const off = Math.abs(angleDiff(Math.atan2(y - from.y, x - from.x), dir));
      return d <= FLAME.range && (off <= FLAME.angle || (d < 1.5 && off < 1.2)) && this.sight(from.x, from.y, x, y);
    };
    for (const q of [...this.pieces]) {
      if (!q.alive || q.side === side) continue;
      const to = this.pos(q);
      if (hit(to.x, to.y)) this.damage(q, FLAME.dps * dt, side);
    }
    for (const q of [...this.tanks]) if (q.side !== side && hit(q.x, q.y)) this.damageTank(q, FLAME.dps * dt, side);
    for (const t of [...this.tents]) if (t.side !== side && hit(t.c, t.r)) this.damageTent(t, FLAME.dps * dt, side);
    for (const q of [...this.drones]) if (q.side !== side && hit(q.x, q.y)) this.damageDrone(q, FLAME.dps * dt);
  }

  // ───────────── гранаты ─────────────

  private updateGrenades(dt: number) {
    for (const g of this.grenades) if ((g.t += dt) >= GRENADE.flight + GRENADE.fuse) this.explode(g.tx, g.ty, GRENADE.radius, GRENADE.damage, g.side, true);
    this.grenades = this.grenades.filter((g) => g.t < GRENADE.flight + GRENADE.fuse);
  }

  // ───────────── ящики с патронами ─────────────

  private spawnCrate() {
    const from = PAWN_ROW + 2;
    for (let i = 0; i < 100; i++) {
      const c = Math.floor(this.random() * SIZE), r = from + Math.floor(this.random() * (SIZE - 2 * from));
      if (this.at(c, r) || isRock(this.grid, c, r) || this.minefield?.[idx(c, r)] || this.crates.some((q) => q.c === c && q.r === r)) continue;
      this.crates.push({ id: this.nextId++, c, r });
      this.reveal(c, r);
      return;
    }
  }

  private updateCrates(dt: number) {
    if ((this.crateTimer -= dt) > 0) return;
    this.crateTimer = CRATES.every / this.rules.regiments;
    if (this.crates.length < CRATES.count * this.rules.regiments) this.spawnCrate();
  }

  /** управляемая фигура с оружием пополняет патроны, проходя по ящику */
  private pickCrates(p: Piece, fromC: number, fromR: number) {
    const ctl = this.control[p.side];
    if (ctl?.id !== p.id || !ctl.weapon || ctl.weapon === 'grenade' || ctl.ammo >= WEAPONS[ctl.weapon].ammo) return;
    const dc = Math.sign(p.c - fromC), dr = Math.sign(p.r - fromR);
    const cells = [[p.c, p.r]];
    if (p.type !== 'n') for (let x = fromC + dc, y = fromR + dr; x !== p.c || y !== p.r; x += dc, y += dr) cells.push([x, y]);
    const crate = this.crates.find((q) => cells.some(([x, y]) => q.c === x && q.r === y));
    if (!crate) return;
    this.crates.splice(this.crates.indexOf(crate), 1);
    ctl.ammo = WEAPONS[ctl.weapon].ammo;
    this.emit({ type: 'ammo', side: p.side, c: crate.c, r: crate.r });
  }

  // ───────────── палатка и солдаты ─────────────

  canPlaceTent(side: Side, c: number, r: number) {
    return this.canPlaceMine(side, c, r) && !this.minefield?.[idx(c, r)] && !this.tents.some((t) => t.c === c && t.r === r);
  }

  placeTent(side: Side, c: number, r: number, kind: Tent['kind'] = 'tent'): boolean {
    if (!this.canUse(side, kind) || !this.canPlaceTent(side, c, r)) return false;
    this.pay(side, kind);
    this.tents.push({ id: this.nextId++, side, kind, c, r, hp: kind === 'aa' ? AA.hp : TENT.hp, timer: kind === 'aa' ? 0.5 : 2, aim: (Math.PI / 2) * forward(side) });
    this.reveal(c, r);
    return true;
  }

  damageTent(t: Tent, amount: number, by?: Side) {
    if (t.hp <= 0) return;
    t.hp -= amount;
    if (t.hp > 0) return;
    if (by !== undefined && by !== t.side) this.award(by, t.kind === 'aa' ? AA.bounty : TENT.bounty);
    this.tents.splice(this.tents.indexOf(t), 1);
    this.emit({ type: 'tentdown', tent: t });
  }

  private updateTents(dt: number) {
    for (const t of [...this.tents]) {
      const foe: Side = t.side === 0 ? 1 : 0;
      const near = this.army(foe).filter((p) => Math.hypot(p.c - t.c, p.r - t.r) <= TENT.meleeRange).length;
      if (near) this.damageTent(t, near * TENT.meleeDps * dt, foe);
      if (t.hp <= 0) continue;
      t.timer -= dt;
      if (t.kind === 'aa') { this.fireAA(t, foe); continue; }
      if (t.timer > 0 || this.army(t.side).filter((p) => p.type === 's' && p.home === t.id).length >= TENT.maxSoldiers) continue;
      // выход — вперёд, к врагу, или в любую соседнюю свободную клетку
      const f = forward(t.side);
      const exit = [[0, f], [1, f], [-1, f], [1, 0], [-1, 0], [0, -f], [1, -f], [-1, -f]]
        .map(([dc, dr]) => ({ c: t.c + dc, r: t.r + dr }))
        .find((q) => inside(q.c, q.r) && !this.at(q.c, q.r) && !isRock(this.grid, q.c, q.r) && !this.minefield?.[idx(q.c, q.r)]);
      if (!exit) continue;
      t.timer = TENT.every;
      const p = this.add('s', t.side, exit.c, exit.r);
      p.home = t.id;
      this.reveal(exit.c, exit.r);
      this.emit({ type: 'spawn', piece: p });
      this.afterMove(t.side);
    }
  }

  /** зенитка пускает самонаводящиеся ракеты по ближайшему вражескому самолёту */
  private fireAA(t: Tent, foe: Side) {
    let prey: Plane | undefined, best = AA.range;
    for (const pl of this.planes) {
      const d = Math.hypot(pl.x - t.c, pl.y - t.r);
      if (pl.side === foe && d < best) { best = d; prey = pl; }
    }
    if (!prey) return;
    t.aim = Math.atan2(prey.y - t.r, prey.x - t.c);
    if (t.timer > 0) return;
    t.timer = AA.reload;
    this.missiles.push({ id: this.nextId++, side: t.side, x: t.c, y: t.r, h: 1, prey: prey.id, left: 2.5, heading: t.aim, pitch: 0.8 });
    this.emit({ type: 'rocket', side: t.side, x: t.c, y: t.r, dir: t.aim });
  }

  private updateMissiles(dt: number) {
    for (const m of this.missiles) {
      m.left -= dt;
      const pl = this.planes.find((o) => o.id === m.prey);
      // цель ушла или уже сбита — ракета гаснет
      if (!pl) { m.left = 0; continue; }
      const dx = pl.x - m.x, dy = pl.y - m.y, dh = pl.h - m.h, d = Math.hypot(dx, dy, dh);
      const step = AA.speed * dt;
      m.heading = Math.atan2(dy, dx);
      m.pitch = Math.atan2(dh, Math.hypot(dx, dy));
      if (d <= step + 0.8) {
        m.left = 0;
        this.damagePlane(pl, AA.damage, m.side);
        continue;
      }
      m.x += (dx / d) * step;
      m.y += (dy / d) * step;
      m.h += (dh / d) * step;
    }
    this.missiles = this.missiles.filter((m) => m.left > 0);
  }

  /** солдаты под автоматикой сами стреляют из ружей */
  private updateSoldiers(dt: number) {
    for (const p of this.pieces) {
      if (p.type !== 's' || !p.alive || this.control[p.side]?.id === p.id || (p.shoot -= dt) > 0) continue;
      const target = this.inSight(p, SOLDIER.range);
      if (!target) { p.shoot = 0.4; continue; }
      p.shoot = SOLDIER.rate * (0.8 + this.random() * 0.4);
      const from = this.pos(p);
      this.fire(p.side, from.x, from.y, Math.atan2(target.y - from.y, target.x - from.x), SOLDIER.speed, SOLDIER.range + 1, SOLDIER.damage);
    }
  }

  /** ближайший враг, которого фигура видит в пределах дальности */
  inSight(p: Piece, range: number) {
    const foe: Side = p.side === 0 ? 1 : 0;
    const from = this.pos(p);
    let best: { x: number; y: number } | null = null, top = range;
    for (const q of [...this.army(foe).map((e) => this.pos(e)), ...this.tanks.filter((t) => t.side === foe), ...this.tents.filter((t) => t.side === foe).map((t) => ({ x: t.c, y: t.r }))]) {
      const d = Math.hypot(q.x - from.x, q.y - from.y);
      if (d < top && this.sight(from.x, from.y, q.x, q.y)) { top = d; best = q; }
    }
    return best;
  }

  private updateTriggered(dt: number) {
    for (const t of this.triggered) t.delay -= dt;
    for (const t of this.triggered.filter((t) => t.delay <= 0)) this.explode(t.mine.c, t.mine.r, MINE.radius, MINE.damage, t.mine.side, false, false);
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
        // отбомбился — уходит змейкой
        if (!pl.drops.length) pl.heading += Math.sin(pl.age * 5) * 3 * dt;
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
    this.planes = this.planes.filter((p) => (p.kind === 'fighter' || p.drops.length || !far(p, 14) && p.age < 12));
  }

  private updateFighter(pl: Plane, dt: number) {
    const foe: Side = pl.side === 0 ? 1 : 0;
    const rival = this.planes.find((o) => o.kind === 'fighter' && o.side === foe && o.hp > 0);
    const ctl = this.control[pl.side];
    const pilot = ctl?.id === pl.id ? ctl : null;
    const bearing = (q: { x: number; y: number }) => angleDiff(Math.atan2(q.y - pl.y, q.x - pl.x), pl.heading);
    const range = (q: { x: number; y: number }) => Math.hypot(q.x - pl.x, q.y - pl.y);
    const turn = (q: { x: number; y: number }, rate: number) => {
      const d = bearing(q);
      pl.heading += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    };
    let height: number = FIGHTER.height;
    let target: { x: number; y: number } | null = null;
    pl.maneuver -= dt;

    if (pilot) {
      // пилот задаёт курс; далеко за доской самолёт сам разворачивается назад
      pl.phase = 'approach';
      const goal = far(pl, 8) ? { x: SIZE / 2, y: SIZE / 2 }
        : Math.hypot(pilot.dx, pilot.dy) > 0.2 ? { x: pl.x + pilot.dx * 10, y: pl.y + pilot.dy * 10 } : null;
      if (goal) turn(goal, FIGHTER.pilotTurn);
      if (pilot.trigger) {
        height = FIGHTER.diveHeight;
        let best = FIGHTER.fireRange;
        for (const q of this.groundTargets(foe)) if (range(q) < best && range(q) > 1.5 && Math.abs(bearing(q)) < 0.4) { best = range(q); target = q; }
        // без цели пилот всё равно может стрелять прямо по курсу
        target ??= { x: pl.x + Math.cos(pl.heading) * 8, y: pl.y + Math.sin(pl.heading) * 8 };
      }
    } else if (pl.phase === 'egress') {
      // уходит прямо, далеко за поле, и только там разворачивается
      if (far(pl, 11)) { pl.phase = 'approach'; pl.prey = 0; }
    } else {
      const foes = this.groundTargets(foe);
      let prey = foes.find((q) => q.id === pl.prey);
      if (!prey) {
        prey = foes[Math.floor(this.random() * foes.length)];
        pl.prey = prey?.id ?? 0;
        pl.phase = 'approach';
        pl.chase = !!rival && this.random() < 0.35;
      }
      const goal = pl.chase && rival ? rival : prey;
      if (goal) {
        // в пике курс почти не поправить
        turn(goal, pl.phase === 'dive' ? FIGHTER.turn * 0.6 : FIGHTER.turn);
        const d = range(goal), off = Math.abs(bearing(goal));
        if (pl.phase === 'dive') {
          height = FIGHTER.diveHeight;
          if (d < FIGHTER.fireRange) target = goal;
          if (pl.burst >= FIGHTER.burst || d < 3 || off > 1) pl.phase = 'egress';
        } else if (!pl.chase && d < FIGHTER.diveFrom && d > 7 && off < 0.25) {
          pl.phase = 'dive';
          pl.burst = 0;
        } else if (d < 7 && off > 0.5) pl.phase = 'egress'; // проскочил — на новый заход
      }
    }
    pl.h += (height - pl.h) * Math.min(1, dt * 2.5);
    pl.x += Math.cos(pl.heading) * FIGHTER.speed * dt;
    pl.y += Math.sin(pl.heading) * FIGHTER.speed * dt;
    if (pl.reload > 0) return;

    // чужой истребитель на прицеле — бьём по нему в любой момент
    const prey = rival && (!pilot || pilot.trigger) && range(rival) < FIGHTER.fireRange + 3 && Math.abs(bearing(rival)) < 0.6 ? rival : undefined;
    if (prey) target = prey;
    if (!target) return;
    pl.burst++;
    pl.reload = pilot && pl.burst % FIGHTER.burst === 0 ? 0.35 : prey && pl.burst % 6 === 0 ? 0.35 : 0.065;
    const dist = range(target);
    const fly = prey ? Math.max(0.05, dist / 45) : Math.max(0.12, dist / 55);
    const lead = prey ? FIGHTER.speed * fly : 0;
    // два пулемёта на крыльях
    for (const wing of [-0.7, 0.7]) {
      const x = pl.x - Math.sin(pl.heading) * wing, y = pl.y + Math.cos(pl.heading) * wing;
      const tx = target.x + (prey ? Math.cos(prey.heading) * lead : 0) - Math.sin(pl.heading) * wing * 0.4 + (this.random() - 0.5) * 1.1;
      const ty = target.y + (prey ? Math.sin(prey.heading) * lead : 0) + Math.cos(pl.heading) * wing * 0.4 + (this.random() - 0.5) * 1.1;
      this.bullets.push({ id: this.nextId++, side: pl.side, x, y, h: pl.h, vx: (tx - x) / fly, vy: (ty - y) / fly, vh: ((prey?.h ?? 0.4) - pl.h) / fly, left: prey ? fly * 1.3 : fly, damage: prey ? FIGHTER.airDamage : FIGHTER.damage, air: true, prey: prey?.id });
    }
    this.emit({ type: 'shot', side: pl.side, x: pl.x, y: pl.y, dir: pl.heading });
  }

  private damagePlane(pl: Plane, amount: number, by: Side) {
    if (pl.hp <= 0) return;
    pl.hp -= amount;
    if (pl.hp > 0) return;
    this.award(by, FIGHTER.bounty);
    this.planes.splice(this.planes.indexOf(pl), 1);
    this.emit({ type: 'planedown', plane: pl });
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
        if (b.prey !== undefined) {
          const pl = this.planes.find((o) => o.id === b.prey);
          if (pl && Math.hypot(pl.x - b.x, pl.y - b.y, pl.h - b.h) < 1.4) {
            this.damagePlane(pl, b.damage, b.side);
            b.left = 0;
          }
          continue;
        }
        if (b.air && b.left > 1e-4) continue;
        if (!b.air && isRock(this.grid, Math.round(b.x), Math.round(b.y))) {
          this.emit({ type: 'chip', x: b.x, y: b.y });
          b.left = 0;
          continue;
        }
        const tent = this.tents.find((t) => t.side !== b.side && Math.hypot(t.c - b.x, t.r - b.y) < 0.8);
        if (tent) {
          this.damageTent(tent, b.damage, b.side);
          b.left = 0;
          continue;
        }
        const drone = this.drones.find((d) => d.side !== b.side && Math.hypot(d.x - b.x, d.y - b.y) < 0.8);
        if (drone) {
          this.damageDrone(drone, b.damage);
          b.left = 0;
          continue;
        }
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
