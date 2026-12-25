/** Все числа баланса в одном месте. */
export let SIZE = 32;
/** ряд, на котором стоят пешки игрока (задние фигуры — за ним) */
export let PAWN_ROW = 1;
/** левый столбец основного построения */
export let START_COL = 12;
/** размер доски задаёт режим; мир в каждый момент только один */
export function setBoard(size: number, pawnRow: number) {
  SIZE = size;
  PAWN_ROW = pawnRow;
  START_COL = (size - 8) / 2;
}

export type ModeId = 'classic' | 'sapper' | 'domination' | 'total';
export const MODES: Record<ModeId, {
  name: string; size: number; pawnRow: number; regiments: number; rocks: number;
  /** множитель получаемых очков и перезарядки способностей */
  points: number; cooldown: number; timeLimit: number; kingHp: number;
}> = {
  classic: { name: 'Классика', size: 32, pawnRow: 1, regiments: 1, rocks: 8, points: 1, cooldown: 1, timeLimit: 600, kingHp: 1 },
  sapper: { name: 'Сапёр', size: 32, pawnRow: 1, regiments: 1, rocks: 0, points: 1, cooldown: 1, timeLimit: 600, kingHp: 1 },
  domination: { name: 'Захват точек', size: 32, pawnRow: 1, regiments: 1, rocks: 6, points: 1, cooldown: 1, timeLimit: 600, kingHp: 1 },
  total: { name: 'Тотальная война', size: 64, pawnRow: 9, regiments: 3, rocks: 28, points: 4, cooldown: 0.1, timeLimit: 900, kingHp: 5 },
};

/** захват точек: очки для победы, секунд на захват одной фигурой */
export const DOMINATION = { goal: 400, capture: 4, half: 2.5, kingRespawn: 10 };
/** сапёр: доля мин в средней полосе и доля заранее открытых клеток */
export const SAPPER = { density: 0.11, open: 0.22, damage: 170, radius: 1.5 };
/** дальность скользящих фигур — как на обычной доске */
export const SLIDE = 7;

export type Side = 0 | 1; // 0 — игрок, 1 — бот
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k' | 's';

export const PIECES: Record<PieceType, { name: string; hp: number; value: number; cooldown: number }> = {
  p: { name: 'Пешка', hp: 50, value: 10, cooldown: 1.8 },
  n: { name: 'Конь', hp: 90, value: 30, cooldown: 2 },
  b: { name: 'Слон', hp: 90, value: 30, cooldown: 2.7 },
  r: { name: 'Ладья', hp: 130, value: 50, cooldown: 3 },
  q: { name: 'Ферзь', hp: 160, value: 90, cooldown: 3.8 },
  k: { name: 'Король', hp: 4200, value: 200, cooldown: 2.6 },
  s: { name: 'Солдат', hp: 60, value: 15, cooldown: 2.2 },
};

/** обычный шахматный удар не убивает короля сразу, а отнимает столько HP */
export const KING_HIT = 160;
/** после шахматного удара король на время неуязвим для фигур */
export const KING_SHIELD = 1.2;
/** пока фигура держит короля под шахом, она раз в every секунд бьётся об него */
export const RAM = { every: 1.1, damage: 30 };

export const POINTS = { rate: 0.7, start: 40, max: 1000, move: 1, check: 15, kingHit: 50 };

export type AbilityId = 'control' | 'mine' | 'reserve' | 'drone' | 'tent' | 'aa' | 'fighter' | 'bomb' | 'carpet' | 'tank';
/** radio — вызывается по рации */
export interface AbilityDef { id: AbilityId; name: string; icon: string; cost: number; cooldown: number; desc: string; radio?: boolean }

export const ABILITIES: AbilityDef[] = [
  { id: 'control', name: 'Реинкарнация', icon: '🎮', cost: 90, cooldown: 0, desc: 'Пересаживает на любую фигуру, даже вражескую: она на 10 с станет вашей (скрытое нападение). Можно сесть и на свой танк или истребитель' },
  { id: 'mine', name: 'Мина', icon: '💣', cost: 80, cooldown: 3, desc: 'На своей половине. Взрывает и своих' },
  { id: 'reserve', name: 'Резерв', icon: '🚑', cost: 80, cooldown: 12, desc: 'Возвращает в строй самую ценную из павших фигур' },
  { id: 'drone', name: 'Дрон', icon: '🛸', cost: 110, cooldown: 12, desc: 'Летит над камнями по вашей команде и взрывается среди врагов' },
  { id: 'tent', name: 'Палатка', icon: '⛺', cost: 320, cooldown: 25, desc: 'Военная палатка на своей половине: из неё выходят солдаты с ружьями. Стоит, пока не разрушат' },
  { id: 'aa', name: 'ПВО', icon: '📡', cost: 200, cooldown: 10, desc: 'Зенитка на своей половине: ракетами сбивает истребители и бомбардировщики вокруг' },
  { id: 'fighter', name: 'Истребитель', icon: '✈️', cost: 500, cooldown: 25, radio: true, desc: 'Пикирует на врагов и бьёт из двух пулемётов. Летает, пока не собьют' },
  { id: 'bomb', name: 'Бомба', icon: '☄️', cost: 180, cooldown: 15, radio: true, desc: 'Бомбардировщик сбрасывает одну большую бомбу' },
  { id: 'carpet', name: 'Ковровая', icon: '🧨', cost: 280, cooldown: 25, radio: true, desc: 'Полоса мелких бомб через выбранную точку' },
  { id: 'tank', name: 'Танк', icon: '🛡️', cost: 550, cooldown: 12, radio: true, desc: 'Мощный танк с отдельной башней. Воюет, пока не уничтожат' },
];

export type WeaponId = 'rifle' | 'gun' | 'flame' | 'grenade' | 'rocket';
/** ammo: патроны, для огнемёта — секунды огня */
export const WEAPONS: Record<WeaponId, { name: string; icon: string; cost: number; ammo: number; desc: string }> = {
  rifle: { name: 'Ружьё', icon: '🏹', cost: 40, ammo: 12, desc: 'Бьёт далеко и точно' },
  gun: { name: 'Автомат', icon: '🔫', cost: 130, ammo: 90, desc: 'Очереди на средней дистанции' },
  flame: { name: 'Огнемёт', icon: '🔥', cost: 110, ammo: 8, desc: 'Жжёт всё вблизи' },
  grenade: { name: 'Граната', icon: '🧆', cost: 50, ammo: 1, desc: 'Один бросок, взрыв через 2 с' },
  rocket: { name: 'Ракетница', icon: '🚀', cost: 160, ammo: 4, desc: 'Ракета взрывается при ударе и задевает соседей' },
};
/** скрытое нападение: вражеская фигура служит вам столько секунд, потом гибнет */
export const HIDDEN = { life: 10 };
/** шанс, что фигура под управлением получит оружие (ружьё, автомат или гранату) */
export const ARM = { chance: 0.15, weapons: ['rifle', 'grenade', 'flame'] as WeaponId[] };
export const ability = (id: AbilityId) => ABILITIES.find((a) => a.id === id)!;

export const RIFLE = { rate: 0.9, speed: 45, range: 18, damage: 34 };
export const GRENADE = { range: 9, flight: 0.7, fuse: 2, radius: 2.5, damage: 150 };
export const ROCKET = { rate: 1.5, speed: 17, range: 14, radius: 1.8, damage: 130 };
export const SOLDIER = { range: 9, rate: 3, speed: 36, damage: 20 };
/** maxSoldiers — живых солдат на одну палатку */
export const TENT = { hp: 300, every: 14, maxSoldiers: 4, meleeRange: 1.6, meleeDps: 20, bounty: 60 };
/** ящики с патронами: сколько лежит на поле (на полк) и как часто появляются */
export const CRATES = { count: 4, every: 10 };
export const MANUAL_COOLDOWN = 0.55;
export const MOVE_TIME = 0.32;
/** бег ладьи, слона и ферзя при удержании: пауза перед повтором и время на клетку, секунды */
export const RUN = { delay: 0.24, step: 0.12 };

export const GUN = { rate: 0.12, speed: 34, range: 15, damage: 9, spread: 0.025 };
export const FLAME = { range: 5.5, angle: 0.4, dps: 70 };
export const MINE = { damage: 170, radius: 1.5, max: 6 };
/** turn — разворот самолёта бота (широкий), pilotTurn — под управлением; burst — залпов за один заход */
export const FIGHTER = { speed: 25, turn: 1.35, pilotTurn: 2.6, height: 6.5, diveHeight: 2.2, diveFrom: 17, fireRange: 14, damage: 17, burst: 11, hp: 120, airDamage: 6, bounty: 60 };
export const BOMBER_HP = 100;
export const AA = { hp: 350, range: 15, reload: 1.1, speed: 34, damage: 60, bounty: 60 };
export const DRONE = { life: 20, speed: 9, hp: 40, radius: 2.6, damage: 170, height: 2.6 };
/** каменные массивы: blobs пар, расположенных симметрично для обеих сторон */
export const ROCKS = { blobs: 8, min: 4, max: 9 };
/** щит только что возрождённой фигуры, секунды */
export const REVIVE_SHIELD = 3;
/** павшие возвращаются сами, по одной и в порядке гибели; секунды на каждую */
export const RESPAWN: Record<PieceType, number> = { p: 2, n: 3, b: 3, r: 4, q: 6, k: Infinity, s: Infinity };
export const TANK = { hp: 950, speed: 2.4, turn: 2, keep: 5, range: 12, reload: 1.4, shellSpeed: 22, radius: 1.9, damage: 160, bounty: 90, meleeRange: 1.6, meleeDps: 18 };
export const BOMB = { radius: 5.5, damage: 240 };
export const CARPET = { count: 14, length: 20, radius: 2, damage: 95 };
