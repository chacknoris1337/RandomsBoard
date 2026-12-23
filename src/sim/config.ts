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
  total: { name: 'Тотальная война', size: 64, pawnRow: 9, regiments: 3, rocks: 28, points: 4, cooldown: 0.1, timeLimit: 900, kingHp: 2 },
};

/** захват точек: очки для победы, секунд на захват одной фигурой */
export const DOMINATION = { goal: 400, capture: 4, half: 2.5, kingRespawn: 10 };
/** сапёр: доля мин в средней полосе и доля заранее открытых клеток */
export const SAPPER = { density: 0.11, open: 0.22, damage: 170, radius: 1.5 };
/** дальность скользящих фигур — как на обычной доске */
export const SLIDE = 7;

export type Side = 0 | 1; // 0 — игрок, 1 — бот
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export const PIECES: Record<PieceType, { name: string; hp: number; value: number; cooldown: number }> = {
  p: { name: 'Пешка', hp: 50, value: 10, cooldown: 1.8 },
  n: { name: 'Конь', hp: 90, value: 30, cooldown: 2 },
  b: { name: 'Слон', hp: 90, value: 30, cooldown: 2.7 },
  r: { name: 'Ладья', hp: 130, value: 50, cooldown: 3 },
  q: { name: 'Ферзь', hp: 160, value: 90, cooldown: 3.8 },
  k: { name: 'Король', hp: 4200, value: 200, cooldown: 2.6 },
};

/** обычный шахматный удар не убивает короля сразу, а отнимает столько HP */
export const KING_HIT = 350;
/** после шахматного удара король на время неуязвим для фигур */
export const KING_SHIELD = 1.2;
/** оружие и взрывы наносят королю только часть урона */
export const KING_ARMOR = 0.6;

export const POINTS = { rate: 0.7, start: 40, max: 1000, move: 1, check: 15, kingHit: 50 };

export type AbilityId = 'control' | 'gun' | 'flame' | 'mine' | 'fighter' | 'bomb' | 'carpet' | 'reserve' | 'tank' | 'drone';
export interface AbilityDef { id: AbilityId; name: string; icon: string; cost: number; cooldown: number; desc: string }

export const ABILITIES: AbilityDef[] = [
  { id: 'control', name: 'Самоуправление', icon: '🎮', cost: 50, cooldown: 0, desc: '25 с вы сами ходите любой своей фигурой' },
  { id: 'gun', name: 'Автомат', icon: '🔫', cost: 130, cooldown: 0, desc: 'Управление + дальнобойный автомат на 20 с' },
  { id: 'flame', name: 'Огнемёт', icon: '🔥', cost: 110, cooldown: 0, desc: 'Управление + огнемёт ближнего боя на 20 с' },
  { id: 'mine', name: 'Мина', icon: '💣', cost: 60, cooldown: 3, desc: 'На своей половине. Взрывает и своих' },
  { id: 'fighter', name: 'Обстрел', icon: '✈️', cost: 300, cooldown: 25, desc: 'Истребитель 18 с расстреливает врагов' },
  { id: 'bomb', name: 'Бомба', icon: '☄️', cost: 240, cooldown: 15, desc: 'Одна большая бомба в выбранную точку' },
  { id: 'carpet', name: 'Ковровая', icon: '🧨', cost: 360, cooldown: 25, desc: 'Полоса мелких бомб через выбранную точку' },
  { id: 'reserve', name: 'Резерв', icon: '🚑', cost: 120, cooldown: 12, desc: 'Возвращает в строй самую ценную из павших фигур' },
  { id: 'tank', name: 'Танк', icon: '🛡️', cost: 280, cooldown: 25, desc: '30 с едет на врагов и бьёт из пушки. Его можно уничтожить' },
  { id: 'drone', name: 'Дрон', icon: '🛸', cost: 150, cooldown: 12, desc: 'Летит над камнями по вашей команде и взрывается среди врагов' },
];
export const ability = (id: AbilityId) => ABILITIES.find((a) => a.id === id)!;

export const CONTROL_TIME = { control: 25, gun: 20, flame: 20 } as const;
export const MANUAL_COOLDOWN = 0.55;
export const MOVE_TIME = 0.32;

export const GUN = { rate: 0.12, speed: 34, range: 15, damage: 9, spread: 0.025 };
export const FLAME = { range: 5.5, angle: 0.4, dps: 70 };
export const MINE = { damage: 170, radius: 1.5, max: 6 };
export const FIGHTER = { life: 20, speed: 17, turn: 3.4, height: 4.5, fireRange: 12, damage: 8, burst: 6, hp: 120, airDamage: 7, roam: 12, bounty: 60 };
export const DRONE = { life: 20, speed: 9, hp: 40, radius: 2.6, damage: 170, height: 2.6 };
/** каменные массивы: blobs пар, расположенных симметрично для обеих сторон */
export const ROCKS = { blobs: 8, min: 4, max: 9 };
/** щит только что возрождённой фигуры, секунды */
export const REVIVE_SHIELD = 3;
/** павшие возвращаются сами, по одной и в порядке гибели; секунды на каждую */
export const RESPAWN: Record<PieceType, number> = { p: 2, n: 3, b: 3, r: 4, q: 6, k: Infinity };
export const TANK = { hp: 420, life: 30, speed: 2.2, turn: 2, keep: 6, range: 11, reload: 2.2, shellSpeed: 20, radius: 1.8, damage: 110, bounty: 60, meleeRange: 1.6, meleeDps: 18 };
export const BOMB = { radius: 5.5, damage: 240 };
export const CARPET = { count: 14, length: 20, radius: 2, damage: 95 };
