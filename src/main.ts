import './style.css';
import { StylePreview } from './render/preview';
import { openTutorial, tutorialSeen, observe, tickTutorial, closeTutorial, trainingNote } from './ui/tutorial';
import { Overlay, TOUCH, View } from './render/view';
import { MapId, mapAllowed, MAPS } from './sim/maps';
import { Graphics, loadGraphics, PRESETS, saveGraphics } from './ui/settings';
import { ABILITIES, ability, AbilityDef, AbilityId, DOMINATION, FIGHTER, FLAME, GRENADE, GUN, HIDDEN, ModeId, MODES, PIECES, RIFLE, ROCKET, Side, SIZE, TANK, WeaponId, WEAPONS } from './sim/config';
import { Bot, DIFFICULTIES, Difficulty } from './sim/bot';
import { loadSkill, saveSkill, skillName } from './ui/skill';
import { GameEvent, World } from './sim/world';
import { play, sound, unlockSound } from './ui/sound';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const view = new View($('stage'));
const canvas = view.renderer.domElement;

let world = new World();
let bot = new Bot(world);
let map: MapId = 'random';
let mode: ModeId = 'classic';
let running = false;
let paused = false;
/** начало раунда: мир ждёт, пока игрок выберет фигуру */
let startHold = false;
/** вкладки приказов и оружия: по умолчанию спрятаны */
let ordersOpen = true, weaponsOpen = false;
/** полигон обучения: матч без бота, очки пополняются */
let training = false;
/** выдать оружие союзнику вместо своей фигуры; и само оружие, которое ждёт фигуру */
let allyArm = false;
let armWish: WeaponId | null = null;
/** способность, для которой ждём клик по доске */
let pending: AbilityId | null = null;
let pointer = { x: 0, y: 0 };
let firing = { mouse: false, key: false };
const keys = new Set<string>();
const log: string[] = [];

/** есть из чего стрелять: оружие у фигуры или техника */
const armed = () => !!(world.control[0]?.weapon || world.control[0]?.vehicle);
const RIDE_NAMES = { tank: '🛡️ Танк', fighter: '✈️ Истребитель' };
function takeRide(id: number) {
  if (!world.takeControl(0, id)) return;
  say(`Вы управляете: ${RIDE_NAMES[world.control[0]!.vehicle!]}`);
  pending = null;
}
/** открыта ли рация */
let radioOpen = false;
/** короткий выстрел по тапу на сенсорном экране */
let tapFire = 0;
let stick = { x: 0, y: 0 };
/** правый джойстик: отклонение от центра, пока палец на нём */
let aimStick: { x: number; y: number } | null = null;
/** сенсорный интерфейс: по устройству или после первого касания */
let touchUI = TOUCH;

function say(text: string) {
  log.unshift(text);
  log.length = Math.min(log.length, 5);
  $('log').replaceChildren(...log.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
}

let bannerTimer = 0;
function banner(text: string) {
  $('banner').textContent = text;
  $('banner').classList.add('show');
  bannerTimer = 1.6;
}

// ───────────── кнопки способностей, рация и оружие ─────────────

/** метка для подсказок обучения: data-ability / data-weapon */
function tagged(b: HTMLButtonElement, key: 'ability' | 'weapon', id: string) {
  b.dataset[key] = id;
  return b;
}

function makeButton(parent: string, icon: string, key: string, name: string, cost: string, title: string, onclick: () => void) {
  const b = document.createElement('button');
  b.className = 'ability';
  b.innerHTML = `<span>${icon}</span><b><i>${key}. </i><s>${name}</s></b><em>${cost}</em><u></u>`;
  b.title = title;
  b.onclick = onclick;
  $(parent).append(b);
  return b;
}

const main = ABILITIES.filter((a) => !a.radio);
const calls = ABILITIES.filter((a) => a.radio);
const buttons = new Map<AbilityId, HTMLButtonElement>();
for (const [i, a] of main.entries())
  buttons.set(a.id, tagged(makeButton('abilities', a.icon, String(i + 1), a.name, String(a.cost), a.desc, () => choose(a.id)), 'ability', a.id));
const radioButton = makeButton('abilities', '📻', String(main.length + 1), 'Рация', 'вызов', 'Вызвать самолёт или танк', toggleRadio);
radioButton.dataset.radio = '1';
for (const [i, a] of calls.entries()) buttons.set(a.id, tagged(makeButton('radio-items', a.icon, String(i + 1), a.name, String(a.cost), a.desc, () => choose(a.id)), 'ability', a.id));

const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
const WEAPON_KEYS = ['8', '9', '0', '-', '='];
const weaponButtons = WEAPON_IDS.map((id, i) => {
  const w = WEAPONS[id];
  return tagged(makeButton('weapon-items', w.icon, WEAPON_KEYS[i], w.name, String(w.cost), w.desc, () => arm(id)), 'weapon', id);
});

$('tab-orders').onclick = () => { ordersOpen = !ordersOpen; if (!ordersOpen) radioOpen = false; };
$('tab-weapons').onclick = () => { weaponsOpen = !weaponsOpen; };
$('ally-arm').onclick = () => { allyArm = !allyArm; };

function toggleRadio() {
  if (!running || paused || world.over) return;
  radioOpen = !radioOpen;
  if (pending && ability(pending).radio) pending = null;
  if (radioOpen) play('radio');
}

/** выдать оружие союзнику: сначала выберите фигуру, потом оно появится на ней */
function armAlly(id: WeaponId) {
  if (world.points[0] < WEAPONS[id].cost) return say(`Нужно ${WEAPONS[id].cost} очков`);
  armWish = id;
  pending = 'control';
  radioOpen = false;
  firstPick();
}

function arm(id: WeaponId) {
  if (!running || paused || world.over || startHold) return;
  // без своей фигуры, за технику или за вооружённую фигуру оружие уходит союзнику
  const ctl = world.control[0];
  if (allyArm || !ctl || ctl.vehicle || ctl.weapon) return armAlly(id);
  if (!world.arm(0, id)) return say(`Нужно ${WEAPONS[id].cost} очков`);
  // недоигранный выстрел не должен сразу бросить новую гранату
  tapFire = 0;
  play('buy');
  say(`Выдано: ${WEAPONS[id].icon} ${WEAPONS[id].name}`);
}

const isBuilding = (id: AbilityId | null) => id === 'tent' || id === 'aa';
const needsCell = (id: AbilityId) => id === 'mine' || isBuilding(id) || id === 'bomb' || id === 'carpet';

function why(a: AbilityDef) {
  if (a.id === 'control' && world.pickLocked) return 'Ждите, пока вашу фигуру вернут в строй';
  if (a.id !== 'control' && world.points[0] < a.cost) return `Нужно ${a.cost} очков`;
  if (a.id === 'reserve' && !world.nextRevive(0)) return 'Пока некого возрождать';
  return 'Пока недоступно';
}

function choose(id: AbilityId) {
  if (!running || paused || world.over) return;
  // в начале раунда выбор фигуры обязателен
  if (startHold && id === 'control') return;
  if (pending === id) return void (pending = null);
  // повторное нажатие на дрон — взрыв
  if (id === 'drone' && world.drone(0)) return void world.detonateDrone(0);
  if (id === 'control' ? !world.canPick(0) : !world.canUse(0, id)) return say(why(ability(id)));
  if (needsCell(id) || id === 'control') {
    pending = id;
    if (id === 'control') firstPick();
    // на телефоне панель рации закрывает поле
    radioOpen = false;
    return;
  }
  pending = null;
  radioOpen = false;
  if (id === 'fighter') world.callFighter(0);
  else if (id === 'tank') world.callTank(0);
  else if (id === 'drone') world.callDrone(0);
  else world.revive(0);
}

// ───────────── мышь и клавиатура ─────────────

const cellAt = (x: number, y: number) => {
  const p = view.point(x, y);
  return p && { c: Math.round(p.c), r: Math.round(p.r) };
};

/** своя фигура под курсором; если промахнулись мимо модели — ближайшая рядом */
function ownPieceAt(x: number, y: number) {
  const direct = world.piece(view.pieceAt(x, y) ?? -1);
  if (direct?.side === 0) return direct;
  const p = view.point(x, y);
  if (!p) return;
  return world.army(0).map((q) => [q, Math.hypot(q.c - p.c, q.r - p.r)] as const).filter(([, d]) => d < 1.2).sort((a, b) => a[1] - b[1])[0]?.[0];
}

/** фигура, на которую нажали при выборе: своя или вражеская (для реинкарнации) */
function pickAt(x: number, y: number) {
  const list = armWish ? world.allyTargets(0) : world.pickable(0);
  const direct = world.piece(view.pieceAt(x, y) ?? -1);
  if (direct && list.includes(direct)) return direct;
  const p = view.point(x, y);
  if (!p) return;
  return list.map((q) => [q, Math.hypot(q.c - p.c, q.r - p.r)] as const).filter(([, d]) => d < 1.2).sort((a, b) => a[1] - b[1])[0]?.[0];
}

/** сесть на фигуру; вражескую — скрытое нападение */
function pickPiece(id: number) {
  const p = world.piece(id);
  if (!p) return;
  if (armWish) {
    const w = armWish;
    armWish = null;
    pending = null;
    if (!world.armPiece(0, id, w)) return say('Не удалось выдать оружие');
    if (training) trainingNote('ally');
    play('buy');
    return say(`Выдано: ${WEAPONS[w].icon} ${WEAPONS[w].name} — ${PIECES[p.type].name.toLowerCase()}`);
  }
  const name = PIECES[p.type].name.toLowerCase(), foreign = p.side === 1;
  if (!world.takeControl(0, id)) return say(world.pickLocked ? 'Ждите, пока вашу фигуру вернут в строй' : `Реинкарнация стоит ${ability('control').cost} очков`);
  pending = null;
  if (foreign) {
    banner('Скрытое нападение!');
    say(`🎭 Вы в облике: ${name} бота, ${HIDDEN.life} с`);
  } else say(`Вы управляете: ${name}`);
}

function tryMove(x: number, y: number) {
  const moves = world.manualMoves(0);
  // клик по фигуре-цели засчитываем как клик по её клетке
  const target = world.piece(view.pieceAt(x, y) ?? -1);
  const cell = target && moves.some((m) => m.c === target.c && m.r === target.r) ? target : cellAt(x, y);
  return !!cell && world.manualMove(0, cell.c, cell.r);
}

function click(x: number, y: number, touch = false) {
  if (pending) {
    if (pending === 'control') {
      const ride = view.vehicleAt(world, x, y);
      if (ride !== undefined) return takeRide(ride);
      const p = pickAt(x, y);
      if (!p) return say('Кликните по фигуре или технике, на которую хотите сесть');
      return pickPiece(p.id);
    }
    const cell = cellAt(x, y);
    if (!cell) return;
    if (pending === 'mine') {
      if (!world.placeMine(0, cell.c, cell.r)) return say('Мину можно ставить на пустую клетку своей половины');
    } else if (isBuilding(pending)) {
      if (!world.placeTent(0, cell.c, cell.r, pending as 'tent' | 'aa')) return say('Постройку можно ставить на пустую клетку своей половины');
    } else if (!world.callBomber(0, pending as 'bomb' | 'carpet', cell.c, cell.r)) return;
    pending = null;
    return;
  }
  if (tryMove(x, y)) return;
  if (!armed()) sendDrone(x, y);
  else if (touch) {
    // тап мимо клеток для хода — выстрел в эту точку
    const aim = view.aim(x, y), ctl = world.control[0]!;
    if (aim) { ctl.aimC = aim.c; ctl.aimR = aim.r; tapFire = 0.3; }
  }
}

function sendDrone(x: number, y: number) {
  const p = view.point(x, y);
  if (p) world.sendDrone(0, p.c, p.r);
}

let down: { x: number; y: number; button: number; id: number } | null = null;
const touches = new Set<number>();
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  unlockSound();
  if (e.pointerType === 'touch') {
    touches.add(e.pointerId);
    // два пальца — это камера, а не тап
    if (touches.size > 1) return void (down = null);
  }
  pointer = { x: e.clientX, y: e.clientY };
  down = { ...pointer, button: e.button, id: e.pointerId };
  if (running && !paused && !pending && armed() && e.button === 0 && e.pointerType !== 'touch') {
    if (e.shiftKey) tryMove(e.clientX, e.clientY);
    else firing.mouse = true;
  }
});
addEventListener('pointerup', (e) => {
  touches.delete(e.pointerId);
  const shot = firing.mouse;
  if (e.button === 0 && e.pointerType !== 'touch') firing.mouse = false;
  if (!down || down.id !== e.pointerId || !running || paused || world.over || e.target !== canvas) return;
  const touch = e.pointerType === 'touch';
  const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < (touch ? 14 : 7);
  if (still && down.button === 0 && !shot) click(e.clientX, e.clientY, touch);
  if (down.button === 2 && still) {
    if (pending) pending = null;
    else if (!tryMove(e.clientX, e.clientY)) sendDrone(e.clientX, e.clientY);
  }
  down = null;
});
addEventListener('pointercancel', (e) => { touches.delete(e.pointerId); firing.mouse = false; });

// ───────────── джойстик и кнопка огня ─────────────

/** джойстик: отклонение в пределах круга, onEnd получает последнее положение (null — палец «сорвался») */
function joystick(id: string, onStart: () => void, onMove: (v: { x: number; y: number }) => void, onEnd: (v: { x: number; y: number } | null) => void) {
  const el = $(id), knob = el.querySelector('i')!;
  let pointerId: number | null = null, last = { x: 0, y: 0 };
  const move = (e: PointerEvent) => {
    const box = el.getBoundingClientRect();
    let x = (e.clientX - box.left) / box.width * 2 - 1, y = (e.clientY - box.top) / box.height * 2 - 1;
    const k = Math.max(1, Math.hypot(x, y));
    x /= k;
    y /= k;
    last = { x, y };
    knob.style.transform = `translate(${x * box.width * 0.32}px, ${y * box.height * 0.32}px)`;
    onMove(last);
  };
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    knob.style.transform = '';
    onEnd(cancelled ? null : last);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockSound();
    if (pointerId !== null) return;
    pointerId = e.pointerId;
    el.setPointerCapture(e.pointerId);
    onStart();
    move(e);
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) move(e); });
  el.addEventListener('pointerup', (e) => end(e, false));
  el.addEventListener('pointercancel', (e) => end(e, true));
  el.addEventListener('lostpointercapture', (e) => end(e, true));
}

const dropStick = () => (stick = { x: 0, y: 0 });
joystick('stick', () => {}, (v) => (stick = v), dropStick);

const AIM_DEAD = 0.3;
joystick('aim', () => {
  if (world.drone(0)) return void world.detonateDrone(0);
  if (!armed()) say('Сначала «Реинкарнация» (клавиша 1) → фигура с оружием, танк или самолёт');
  else aimStick = { x: 0, y: 0 };
}, (v) => { if (aimStick) aimStick = v; }, (v) => {
  // граната летит, когда отпустили; короткое нажатие — выстрел по ближайшему
  if (aimStick && v) {
    if (Math.hypot(v.x, v.y) < AIM_DEAD) autoAim();
    else aimAlong(v);
    tapFire = world.control[0]?.weapon === 'grenade' ? 0.1 : 0.25;
  }
  aimStick = null;
});
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touchUI = true; }, true);

/** прицел по направлению джойстика; у гранаты от отклонения зависит дальность */
function aimAlong(v: { x: number; y: number }) {
  const ctl = world.control[0], ride = world.vehicle(0), piece = world.controlled(0);
  const p = ride ? { c: ride.x, r: ride.y } : piece;
  if (!ctl || !p) return;
  const dir = view.screenToBoard(v.x, -v.y), len = Math.hypot(dir.x, dir.y), pull = Math.hypot(v.x, v.y);
  if (!len) return;
  const reach = ctl.weapon === 'grenade' ? GRENADE.range * Math.min(1, (pull - AIM_DEAD) / (1 - AIM_DEAD) + 0.2)
    : ctl.weapon === 'flame' ? FLAME.range : ctl.weapon === 'rocket' ? ROCKET.range : ctl.weapon === 'gun' ? GUN.range : ctl.vehicle ? TANK.range : RIFLE.range;
  ctl.aimC = p.c + (dir.x / len) * reach;
  ctl.aimR = p.r + (dir.y / len) * reach;
}

/** джойстик или клавиши всё ещё держат с прошлого шага */
let striding = false;

/** джойстик и WASD ведут фигуру: из доступных ходов выбираем самый короткий в нужную сторону */
function stickMove(right: number, ahead: number, min = 0.8) {
  const p = world.controlled(0);
  if (!p || Math.hypot(right, ahead) < 0.45) return void (striding = false);
  const dir = view.screenToBoard(right, ahead);
  const len = Math.hypot(dir.x, dir.y);
  let best: { c: number; r: number } | null = null, top = min;
  for (const m of world.manualMoves(0)) {
    const dx = m.c - p.c, dy = m.r - p.r, d = Math.hypot(dx, dy);
    const score = (dx * dir.x + dy * dir.y) / (d * len) - d * 0.01;
    if (score > top) { top = score; best = m; }
  }
  if (best && world.manualMove(0, best.c, best.r, striding ? 'run' : 'first')) striding = true;
}

/** кнопка огня сама наводится на ближайшего врага */
function autoAim() {
  const ride = world.vehicle(0);
  if (ride) {
    const d = (e: { c: number; r: number }) => Math.hypot(e.c - ride.x, e.r - ride.y);
    const t = [
      ...world.army(1),
      ...world.tanks.filter((q) => q.side === 1).map((q) => ({ c: q.x, r: q.y })),
      ...world.tents.filter((q) => q.side === 1),
    ].sort((a, b) => d(a) - d(b))[0];
    if (t) { world.control[0]!.aimC = t.c; world.control[0]!.aimR = t.r; }
    return;
  }
  const ctl = world.control[0], p = world.controlled(0);
  if (!ctl || !p) return;
  const range = ctl.weapon === 'grenade' ? GRENADE.range + 1 : ctl.weapon === 'rocket' ? ROCKET.range : RIFLE.range;
  const t = world.inSight(p, range);
  if (t) { ctl.aimC = t.x; ctl.aimR = t.y; }
}

// ───────────── клавиши как джойстики телефона: WASD — левый, стрелки и пробел — правый ─────────────

/** целимся мышью, только пока ею пользуются; клавиши стрельбы отбирают прицел */
let mouseAim = false;
/** фигура, отмеченная клавишами при выборе фигуры */
let pick = 0;
/** ход по нажатию чуть ждёт вторую клавишу, чтобы диагональ не начиналась с прямого шага */
const CHORD = 70;
let chordFrom = 0, chordTried = false;

/** с какого момента держат стрелки */
let arrowsFrom = 0;

const axis = (minus: string, plus: string) => +keys.has(plus) - +keys.has(minus);
const wasd = () => ({ x: axis('KeyA', 'KeyD'), y: axis('KeyS', 'KeyW') });
const arrows = () => ({ x: axis('ArrowLeft', 'ArrowRight'), y: axis('ArrowDown', 'ArrowUp') });
const nonzero = (v: { x: number; y: number }) => !!(v.x || v.y);

/** у коня восемь ходов не по прямым: клавиша, нажатая первой, — длинная часть буквы «Г» */
function moveVector() {
  const v = wasd();
  if (!v.x || !v.y || world.controlled(0)?.type !== 'n') return v;
  const first = [...keys].find((k) => k === 'KeyW' || k === 'KeyS' || k === 'KeyA' || k === 'KeyD');
  return first === 'KeyW' || first === 'KeyS' ? { x: v.x, y: v.y * 2 } : { x: v.x * 2, y: v.y };
}

/** ход по удерживаемым клавишам */
function moveByKeys() {
  const v = moveVector();
  chordTried = true;
  // занята нужная «Г» — конь идёт соседней в ту же сторону
  stickMove(v.x, v.y, world.controlled(0)?.type === 'n' ? 0.75 : 0.8);
}

function keyMove(now: number) {
  if (nonzero(wasd())) {
    chordFrom ||= now;
    if (striding || now - chordFrom >= CHORD) moveByKeys();
  } else {
    chordFrom = 0;
    chordTried = false;
    stickMove(stick.x, -stick.y);
  }
}

/** стрелки — правый джойстик: целимся в их сторону и стреляем; граната летит дальше, чем дольше держать */
function arrowStick(now: number): { x: number; y: number } | null {
  const v = arrows();
  if (!nonzero(v) || pending || !armed()) return null;
  const pull = world.control[0]!.weapon === 'grenade' ? AIM_DEAD + (1 - AIM_DEAD) * Math.min(1, (now - arrowsFrom) / 1200) : 1;
  const len = Math.hypot(v.x, v.y);
  return { x: (v.x / len) * pull, y: (-v.y / len) * pull };
}

/** всё, что можно взять под управление */
const pickable = () => armWish ? world.allyTargets(0).map((p) => ({ id: p.id, c: p.c, r: p.r })) : [
  ...world.pickable(0).map((p) => ({ id: p.id, c: p.c, r: p.r })),
  // технику берут только за плату
  ...(world.canUse(0, 'control') ? world.vehicles(0) : []).map((v) => ({ id: v.id, c: v.x, r: v.y })),
];

/** сначала отмечаем ту, что ближе всех к врагу */
function firstPick() {
  const foes = world.army(1);
  const gap = (p: { c: number; r: number }) => Math.min(...foes.map((e) => Math.hypot(e.c - p.c, e.r - p.r)));
  pick = pickable().sort((a, b) => gap(a) - gap(b))[0]?.id ?? 0;
}

/** перескочить на соседнюю свою фигуру в сторону нажатой клавиши */
function movePick(right: number, ahead: number) {
  const all = pickable(), from = all.find((p) => p.id === pick);
  if (!from) return firstPick();
  const dir = view.screenToBoard(right, ahead), len = Math.hypot(dir.x, dir.y);
  let top = Infinity;
  for (const p of all) {
    const dx = p.c - from.c, dy = p.r - from.r;
    const along = (dx * dir.x + dy * dir.y) / len, aside = Math.abs(dx * dir.y - dy * dir.x) / len;
    const cost = along + aside * 2;
    if (along > 0.3 && cost < top) { top = cost; pick = p.id; }
  }
}

function takePick() {
  if (!pickable().some((p) => p.id === pick)) return firstPick();
  if (world.vehicles(0).some((v) => v.id === pick)) return takeRide(pick);
  pickPiece(pick);
}

const KEY_DIRS: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

addEventListener('blur', () => { firing = { mouse: false, key: false }; keys.clear(); touches.clear(); aimStick = null; dropStick(); });
canvas.addEventListener('pointermove', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (e.pointerType !== 'touch') mouseAim = true;
});
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') mouseAim = true; });

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey) return;
  if (settingsOpen()) return void (e.code === 'Escape' && toggleSettings());
  if ($('maps').classList.contains('open')) return void (e.code === 'Escape' && closeMaps());
  if (view.demo) return;
  const dir = KEY_DIRS[e.code];
  // пока выбираем фигуру, клавиши двигают отметку, а не фигуру и не камеру
  if (pending === 'control' && running && !paused && (dir || e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    if (dir) movePick(...dir);
    else if (!e.repeat) takePick();
    return;
  }
  if (e.code.startsWith('Arrow') || e.code === 'Space') {
    mouseAim = false;
    if (e.code !== 'Space' && !e.repeat) {
      if (!nonzero(arrows())) arrowsFrom = performance.now();
      const ctl = world.control[0];
      if (running && !paused && ctl && !armed() && !world.drone(0)) say('Чтобы стрелять, дайте фигуре оружие: клавиши 8, 9, 0, -, =');
    }
  }
  keys.add(e.code);
  if (!e.repeat) {
    const n = Number(e.key);
    const w = WEAPON_KEYS.indexOf(e.key);
    // с открытой рацией цифры 1–4 — это вызовы
    if (radioOpen && n >= 1 && n <= calls.length) choose(calls[n - 1].id);
    else if (n >= 1 && n <= main.length) choose(main[n - 1].id);
    else if (n === main.length + 1) toggleRadio();
    else if (w >= 0) arm(WEAPON_IDS[w]);
  }
  if (e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (running && !paused && world.drone(0)) { if (!e.repeat) world.detonateDrone(0); }
    else if (e.code === 'Space') firing.key = true;
  }
  if (e.code === 'Escape') pending || radioOpen ? ((pending = null), (radioOpen = false)) : togglePause();
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyF') toggleFollow();
  if (e.code === 'KeyR') view.resetCamera();
  if (e.code === 'KeyX' && world.control[0]) world.release(0);
});
addEventListener('keyup', (e) => {
  // отпустили стрелки — бросаем гранату туда, куда целились
  const aimed = e.code.startsWith('Arrow') && world.control[0]?.weapon === 'grenade' && !pending && nonzero(arrows());
  // совсем короткое нажатие тоже должно сделать ход
  if (e.code.startsWith('Key') && KEY_DIRS[e.code] && keys.has(e.code) && !chordTried && running && !paused && !pending && world.controlled(0) && !world.drone(0)) moveByKeys();
  keys.delete(e.code);
  if (!nonzero(wasd())) chordTried = false;
  if (aimed && !nonzero(arrows())) tapFire = 0.1;
  if (e.code === 'Space') firing.key = false;
});

function togglePause() {
  if (!running || world.over) return;
  paused = !paused;
  $('pause').classList.toggle('active', paused);
  banner(paused ? 'Пауза' : 'Поехали!');
}
function toggleFollow() {
  view.follow = !view.follow;
  $('follow').classList.toggle('active', view.follow);
}
$('pause').onclick = togglePause;
$('follow').onclick = toggleFollow;
$('follow').classList.add('active');
// чтобы пробел не «нажимал» кнопку, на которой остался фокус
addEventListener('click', (e) => (e.target as HTMLElement).closest('button')?.blur());

// ───────────── настройки и полный экран ─────────────

const graphics = loadGraphics(TOUCH);
const LEVEL_NAMES: Record<Difficulty, string> = { innocent: 'невинный', easy: 'лёгкий', normal: 'средний', hard: 'сложный', impossible: 'невозможный', adaptive: 'подстраивающийся' };
/** стояла ли партия на паузе до открытия настроек */
let pausedBefore = false;
const settingsOpen = () => $('settings').classList.contains('open');

/** окошко предпросмотра: создаём при первом открытии вкладки графики */
let preview: StylePreview | null = null;
function paintPreview() {
  if ($('settings-body').dataset.tab !== 'graphics' || !$('settings').classList.contains('open')) return;
  const canvas = $<HTMLCanvasElement>('preview');
  const size = canvas.clientWidth || 260;
  preview ??= new StylePreview(canvas);
  preview.set(graphics, size, size);
}

function paintSettings() {
  view.setGraphics(graphics);
  paintPreview();
  // в сохранённых настройках мог остаться незнакомый уровень
  if (!DIFFICULTIES.includes(graphics.level)) graphics.level = 'normal';
  const name = LEVEL_NAMES[graphics.level];
  $('level-name').textContent = name;
  $('level-value').textContent = name[0].toUpperCase() + name.slice(1);
  $('level-skill').hidden = graphics.level !== 'adaptive';
  $('level-skill').textContent = `Растёт, когда вы побеждаете. Сейчас он играет примерно как ${skillName(loadSkill())}.`;
  $<HTMLInputElement>('level').value = String(DIFFICULTIES.indexOf(graphics.level));
  const preset = Object.entries(PRESETS).find(([, p]) => p.resolution === graphics.resolution && p.shadows === graphics.shadows && p.effects === graphics.effects)?.[0];
  document.querySelectorAll<HTMLElement>('[data-setting]').forEach((row) => {
    const key = row.dataset.setting!;
    const value = key === 'preset' ? preset : graphics[key as keyof Graphics];
    row.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.value === value));
  });
}

document.querySelectorAll<HTMLButtonElement>('[data-setting] button').forEach((b) => (b.onclick = () => {
  const key = b.parentElement!.dataset.setting!, value = b.dataset.value!;
  Object.assign(graphics, key === 'preset' ? PRESETS[value as keyof typeof PRESETS] : { [key]: value });
  saveGraphics(graphics);
  paintSettings();
}));

$<HTMLInputElement>('level').oninput = (e) => {
  const level = DIFFICULTIES[+(e.target as HTMLInputElement).value];
  if (running && level !== graphics.level) $('level-later').hidden = false;
  graphics.level = level;
  saveGraphics(graphics);
  paintSettings();
};

function toggleSettings() {
  const open = !settingsOpen();
  $('settings').classList.toggle('open', open);
  if (open) {
    pausedBefore = paused;
    paused = true;
    keys.clear();
    firing = { mouse: false, key: false };
    paintFullscreen();
    $('level-later').hidden = true;
  } else paused = pausedBefore;
}
$('settings-open').onclick = toggleSettings;
$('home-settings').onclick = toggleSettings;
$('settings-close').onclick = toggleSettings;
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((tab) => (tab.onclick = () => {
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((n) => n.classList.toggle('active', n === tab));
  document.querySelectorAll<HTMLElement>('[data-pane]').forEach((n) => n.classList.toggle('active', n.dataset.pane === tab.dataset.tab));
  $('settings-body').dataset.tab = tab.dataset.tab;
  paintPreview();
}));

// Safari знает только префиксные имена, а на iPhone полного экрана для страниц нет вовсе
const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
const inFullscreen = () => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);

function paintFullscreen() {
  $('fullscreen').textContent = inFullscreen() ? '⛶ Выйти из полного экрана' : '⛶ Полный экран';
}

async function toggleFullscreen() {
  const note = $('fullscreen-note');
  note.hidden = true;
  try {
    if (inFullscreen()) await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.());
    else if (root.requestFullscreen) await root.requestFullscreen();
    else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
    else throw new Error('нет полного экрана');
  } catch {
    note.textContent = 'Этот браузер не даёт развернуть страницу. На iPhone: «Поделиться» → «На экран „Домой“» — и открывайте игру с ярлыка.';
    note.hidden = false;
  }
  paintFullscreen();
}
$('fullscreen').onclick = toggleFullscreen;
// Android-приложение (WebView) и так на весь экран, а разворачивать оттуда нечего
if (navigator.userAgent.includes('; wv)')) $('fullscreen').hidden = true;
addEventListener('fullscreenchange', paintFullscreen);
addEventListener('webkitfullscreenchange', paintFullscreen);

// ───────────── меню ─────────────

/** во сколько раз ускорена партия ботов в меню */
const DEMO_SPEED = 4;
let demoBots: Bot[] = [];
let demoOverFor = 0;

function modal(html: string) {
  $('modal').innerHTML = `<div class="card">${html}</div>`;
  $('modal').classList.add('open');
}

function page(name: string) {
  document.querySelectorAll<HTMLElement>('[data-page]').forEach((n) => n.classList.toggle('open', n.dataset.page === name));
}

/** подпись на демо; по тапу бой разворачивается на весь экран и обратно */
function paintDemoTag() {
  const watching = document.body.classList.contains('watch');
  $('demo-tag').textContent = `⏩ ×4 · ${MODES[mode].name.toLowerCase()} · ${watching ? 'нажмите, чтобы вернуть меню' : 'нажмите, чтобы смотреть'}`;
}
function setWatching(on: boolean) {
  document.body.classList.toggle('watch', on);
  paintDemoTag();
  view.resize();
}
$('stage').addEventListener('click', () => {
  if (document.body.classList.contains('menu')) go(() => setWatching(!document.body.classList.contains('watch')));
});
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && document.body.classList.contains('watch') && !$('settings').classList.contains('open')) go(() => setWatching(false));
});

/** смена экрана за занавесом: закрыли, переставили, открыли */
let changing = false;
function go(change: () => void) {
  if (changing) return;
  changing = true;
  $('curtain').classList.add('on');
  setTimeout(() => {
    change();
    // даём новому экрану нарисоваться, пока он ещё закрыт
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $('curtain').classList.remove('on');
      changing = false;
    }));
  }, 260);
}
const enterGame = () => { unlockSound(); go(start); };
const enterMenu = () => go(showMenu);

function newDemo() {
  world = new World(Math.random, true, mode);
  demoBots = [new Bot(world, 0, 'hard'), new Bot(world, 1, 'hard')];
  demoOverFor = 0;
  view.reset();
  // проматываем вступление, чтобы в кадре сразу шёл бой
  for (let i = 0; i < 8 / STEP; i++) stepDemo();
  world.events.length = 0;
}

function stepDemo() {
  for (const b of demoBots) b.update(STEP);
  world.update(STEP);
}

function showMenu() {
  training = false;
  closeTutorial();
  running = false;
  startHold = false;
  pending = null;
  $('modal').classList.remove('open');
  $('banner').classList.remove('show');
  document.body.classList.add('menu');
  view.dock = 0;
  page('main');
  paintDemoTag();
  view.resize();
  view.setDemo(true);
  newDemo();
}

function start() {
  unlockSound();
  $('maps').classList.remove('open');
  document.body.classList.remove('menu', 'watch');
  view.setDemo(false);
  view.resize();
  world = training ? new World(Math.random, true, 'classic', 'random') : new World(Math.random, true, mode, map);
  if (training) world.drill();
  bot = new Bot(world, 1, graphics.level, TOUCH, loadSkill());
  view.reset();
  pending = null;
  radioOpen = false;
  tapFire = 0;
  paused = false;
  running = true;
  // раунд ждёт, пока игрок выберет фигуру
  startHold = true;
  world.openPick(0);
  pending = 'control';
  firstPick();
  acc = 0;
  log.length = 0;
  bannerTimer = 0;
  $('banner').classList.remove('show');
  $('pause').classList.remove('active');
  $('modal').classList.remove('open');
  say('Война началась');
  banner(training ? 'Полигон' : MODES[mode].name);
}

/** полигон обучения: тот же матч, но без бота */
function startTraining() {
  training = true;
  start();
}

document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => (b.onclick = () => page(b.dataset.go!)));
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => {
  mode = b.dataset.mode as ModeId;
  map = 'random';
  // справа сразу показываем выбранный режим
  newDemo();
  paintDemoTag();
  openMaps();
}));

// ───────────── выбор карты ─────────────

/** миниатюра карты: клетки и камни, как они встанут в выбранном режиме */
function mapPreview(id: MapId) {
  const def = MAPS[id], rules = MODES[mode], size = def.size ?? rules.size, px = 192 / size;
  const el = document.createElement('canvas');
  el.width = el.height = 192;
  const c = el.getContext('2d')!;
  const gray = mode === 'sapper' || mode === 'domination';
  for (let r = 0; r < size; r++)
    for (let col = 0; col < size; col++) {
      c.fillStyle = (r + col) % 2 ? (gray ? '#b4b8bd' : '#d9c8a0') : gray ? '#8b9097' : '#87603f';
      c.fillRect(col * px, r * px, px + 0.5, px + 0.5);
    }
  if (!def.rocks) {
    c.fillStyle = '#000a';
    c.fillRect(0, 0, 192, 192);
    c.fillStyle = '#ffd24a';
    c.font = 'bold 110px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('?', 96, 102);
    return el;
  }
  c.fillStyle = '#3d3c42';
  for (const [col, r] of def.rocks(size, rules.pawnRow)) {
    c.fillRect(col * px, (size - 1 - r) * px, px + 0.5, px + 0.5);
    c.fillRect((size - 1 - col) * px, r * px, px + 0.5, px + 0.5);
  }
  // где стоят армии
  const start = (size - 8) / 2;
  for (const shift of rules.regiments > 1 ? [-16, 0, 16] : [0])
    for (const side of [0, 1]) {
      c.fillStyle = side ? '#ff5340' : '#3fa9ff';
      const top = side ? rules.pawnRow - 1 : size - 1 - rules.pawnRow;
      // на маленькой доске видно отдельные фигуры, на большой — только строй
      if (size > 8) c.fillRect((start + shift) * px, top * px, 8 * px, 2 * px);
      else for (let i = 0; i < 16; i++) {
        c.beginPath();
        c.arc((i % 8 + 0.5) * px, (top + Math.floor(i / 8) + 0.5) * px, px * 0.33, 0, Math.PI * 2);
        c.fill();
      }
    }
  return el;
}

function openMaps() {
  $('maps-mode').textContent = `Режим: ${MODES[mode].name} · бот: ${LEVEL_NAMES[graphics.level]}`;
  $('map-list').replaceChildren(...(Object.keys(MAPS) as MapId[]).map((id) => {
    const b = document.createElement('button'), allowed = mapAllowed(id, mode);
    b.className = `map${id === 'random' ? ' default' : ''}`;
    b.dataset.map = id;
    b.disabled = !allowed;
    const name = document.createElement('b'), desc = document.createElement('small');
    name.textContent = MAPS[id].name;
    desc.textContent = !allowed ? 'три полка сюда не помещаются' : id === 'random' ? `по умолчанию · ${mode === 'sapper' ? 'без камней' : MAPS[id].desc}` : MAPS[id].desc;
    b.append(mapPreview(id), name, desc);
    b.onclick = () => { map = id; enterGame(); };
    return b;
  }));
  $('maps').classList.add('open');
  $('map-list').querySelector<HTMLButtonElement>('.default')!.focus();
}
const closeMaps = () => $('maps').classList.remove('open');
$('maps-close').onclick = closeMaps;
$('maps').onclick = (e) => { if (e.target === $('maps')) closeMaps(); };

function toggleSound() {
  sound.muted = !sound.muted;
  $('mute').textContent = sound.muted ? '🔇' : '🔊';
  $('home-sound').textContent = sound.muted ? '🔇 Звук: выкл' : '🔊 Звук: вкл';
}
$('mute').onclick = toggleSound;
$('home-sound').onclick = toggleSound;
$('menu').onclick = enterMenu;
$('restart').onclick = enterGame;

function finish(winner: Side | null) {
  const title = winner === 0 ? '🎉 Победа!' : winner === 1 ? '🤖 Бот победил' : '🤝 Ничья';
  const timeout = world.time >= world.rules.timeLimit;
  const why = mode === 'domination'
    ? `Счёт ${Math.floor(world.score[0])} : ${Math.floor(world.score[1])}.`
    : timeout ? 'Время вышло: сравнили здоровье королей.' : 'Король пал.';
  const session = world;
  setTimeout(() => {
    if (world !== session || !running) return;
    running = false;
    modal(`<h2>${title}</h2><p>${why} Партия длилась ${clock(world.time)}.</p><div class="row"><button class="primary" id="again">Ещё раз</button><button id="tomenu">В меню</button></div>`);
    $('again').onclick = enterGame;
    $('tomenu').onclick = enterMenu;
  }, 1400);
}

// ───────────── события симуляции ─────────────

function onEvent(e: GameEvent) {
  if (training) observe(e, world);
  view.handle(e, world);
  switch (e.type) {
    case 'shot': play('shot'); break;
    case 'throw': play('capture'); break;
    case 'ram': play('capture'); break;
    case 'rocket': play('flame'); break;
    case 'ammo': if (e.side === 0) { play('buy'); say('📦 Патроны пополнены'); } break;
    case 'tentdown': play('boom'); say(`${e.tent.kind === 'aa' ? (e.tent.side ? 'ПВО бота' : 'Ваше ПВО') + ' уничтожено' : (e.tent.side ? 'Палатка бота' : 'Ваша палатка') + ' уничтожена'}`); break;
    case 'flame': play('flame'); break;
    case 'explosion': play('boom'); break;
    case 'capture': play('capture'); break;
    case 'cannon': play('boom'); break;
    case 'revive':
      // в журнал — только заметные возвращения, чтобы пешки не забивали его
      if (!e.auto || e.piece.type !== 'p') say(`${e.piece.side ? 'У бота вернулась' : 'К вам вернулась'} фигура: ${PIECES[e.piece.type].name.toLowerCase()}`);
      break;
    case 'planedown': {
      const craft = e.plane.kind === 'bomber' ? 'бомбардировщик' : 'истребитель';
      play('boom');
      say(e.plane.side ? `✈️ Сбит ${craft} бота!` : `✈️ Ваш ${craft} сбит`);
      banner(e.plane.side ? 'Самолёт бота сбит!' : 'Ваш самолёт сбит!');
      break;
    }
    case 'dronedown': play('boom'); say(`${e.side ? 'Дрон бота' : 'Ваш дрон'} сбит`); break;
    case 'zone': play(e.side ? 'check' : 'buy'); say(`${e.side ? 'Бот захватил' : 'Вы захватили'} точку`); break;
    case 'wreck': play('boom'); say(`${e.tank.side ? 'Танк бота' : 'Ваш танк'} уничтожен`); break;
    case 'check': play('check'); banner(e.by === 0 ? 'Шах боту!' : 'Вам шах!'); break;
    case 'death':
      if (e.piece.type !== 'p') say(`${e.piece.side ? 'Бот теряет' : 'Вы теряете'}: ${PIECES[e.piece.type].name.toLowerCase()}`);
      break;
    case 'ability': {
      const a = ability(e.id);
      play(a.radio ? 'radio' : 'buy');
      say(`${e.side ? 'Бот' : 'Вы'}: ${a.radio ? '📻 ' : ''}${a.icon} ${a.name}`);
      if (!e.side && a.radio) banner(`📻 Приём! ${a.name} — выполняю`);
      // мины бота — секрет, об остальном предупреждаем
      if (e.side && e.id !== 'mine' && e.id !== 'control') banner(`Бот: ${a.name}!`);
      if (e.side && e.id === 'control') banner('Бот пересаживается!');
      break;
    }
    case 'pickopen':
      // своя фигура вернулась в строй или погибла скрытая — выбираем заново
      if (e.side === 0 && !world.control[0]) {
        pending = 'control';
        firstPick();
        radioOpen = false;
        banner('Выберите фигуру');
        say('Фигура готова: выберите, за кого играть');
      }
      break;
    case 'over':
      if (!training) {
        bot.matchEnded(e.winner);
        if (bot.adaptive) saveSkill(bot.skill);
      }
      finish(e.winner);
      break;
  }
}

// ───────────── интерфейс ─────────────

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
let statusHtml = '';

function hud() {
  // уже сидим на фигуре — меню выбора не нужно
  // выбор союзника для оружия идёт поверх управления — его не сбрасываем
  // реинкарнация за очки идёт поверх управления; сбрасываем только бесплатный выбор или недоступную реинкарнацию
  if (pending === 'control' && world.control[0] && !armWish && (world.freePick[0] || !world.canUse(0, 'control'))) pending = null;
  if (!pending) armWish = null;
  $('points').textContent = String(Math.floor(world.points[0]));
  $('botpoints').textContent = String(Math.floor(world.points[1]));
  $('kings').innerHTML = mode === 'domination' ? ([0, 1] as Side[]).map((s) =>
    `<div class="king"><span>${s ? 'Бот' : 'Вы'}</span><div><i style="width:${Math.min(100, (100 * world.score[s]) / DOMINATION.goal)}%;background:${s ? '#ff5340' : '#3fa9ff'}"></i></div><span>🚩${Math.floor(world.score[s])}</span></div>`).join('')
    + `<div class="zones">Точки: ${world.zones.map((z) => `<b style="color:${z.owner === null ? '#888' : z.owner ? '#ff5340' : '#3fa9ff'}">⬤</b>`).join(' ')} · до ${DOMINATION.goal}</div>`
    : ([0, 1] as Side[]).map((s) => {
    const k = world.king(s);
    return `<div class="king"><span>${s ? 'Бот' : 'Вы'}</span><div><i style="width:${k ? (100 * k.hp) / k.maxHp : 0}%;background:${s ? '#ff5340' : '#3fa9ff'}"></i></div><span>♚${k ? Math.ceil(k.hp) : 0}</span></div>`;
  }).join('');
  const paint = (b: HTMLButtonElement, cost: number, ok: boolean, on: boolean) => {
    b.classList.toggle('poor', !ok);
    b.classList.toggle('active', on);
    b.querySelector('u')!.style.width = `${Math.min(100, (100 * world.points[0]) / cost)}%`;
  };
  for (const a of ABILITIES) {
    const b = buttons.get(a.id)!, cd = world.cooldowns[0][a.id] ?? 0;
    const free = a.id === 'control' && world.freePick[0];
    paint(b, a.cost, a.id === 'control' ? world.canPick(0) : world.canUse(0, a.id), pending === a.id);
    b.querySelector('em')!.textContent = cd ? `⏳${Math.ceil(cd)}` : free ? 'бесплатно' : String(a.cost);
    if (a.id === 'drone') {
      const flying = !!world.drone(0);
      b.querySelector('s')!.textContent = flying ? 'Взорвать!' : a.name;
      if (flying) b.classList.remove('poor');
    }
    if (a.id === 'reserve') {
      const next = world.nextRevive(0);
      b.querySelector('s')!.textContent = next ? `${a.name}: ${PIECES[next.type].name.toLowerCase()}` : a.name;
    }
  }
  radioButton.classList.toggle('active', radioOpen);
  $('radio').hidden = !radioOpen;
  const ctl = world.control[0], p = world.controlled(0), drone = world.drone(0);
  $('abilities').hidden = !ordersOpen;
  $('radio').hidden = !radioOpen || !ordersOpen;
  $('weapons').hidden = !weaponsOpen;
  $('tab-orders').classList.toggle('active', ordersOpen);
  $('tab-weapons').classList.toggle('active', weaponsOpen);
  $('ally-arm').classList.toggle('active', allyArm);
  $('ally-arm').textContent = `👥 Выдать союзнику: ${allyArm ? 'вкл' : 'выкл'}`;
  const own = !!ctl && !ctl.vehicle && !allyArm;
  WEAPON_IDS.forEach((id, i) => paint(weaponButtons[i], WEAPONS[id].cost, own ? world.canArm(0, id) : world.points[0] >= WEAPONS[id].cost, own && ctl?.weapon === id));
  const w = ctl?.weapon;
  $('weapons-head').textContent = armWish ? `Выберите фигуру союзника: ${WEAPONS[armWish].icon} ${WEAPONS[armWish].name}`
    : !own ? 'Нажмите оружие, затем союзную фигуру'
    : !w ? 'Выдайте фигуре оружие'
    : w === 'flame' ? `${WEAPONS[w].icon} топливо: ${ctl!.ammo.toFixed(1)} с` : `${WEAPONS[w].icon} патроны: ${ctl!.ammo} / ${WEAPONS[w].ammo}`;
  document.body.classList.toggle('touch', touchUI);
  const playing = running && !paused && !world.over;
  document.body.classList.toggle('riding', !!ctl?.vehicle);
  $('stick').hidden = !playing;
  $('aim').hidden = !playing;
  if (!playing) { aimStick = null; dropStick(); }
  $('aim').classList.toggle('off', !(drone || armed()));
  $('aim').querySelector('i')!.textContent = drone ? '💥' : '🔥';
  $('aim').querySelector('small')!.textContent = drone ? 'взрыв' : 'огонь';

  const weapon = ctl?.weapon;
  $('ammo').hidden = !playing || !weapon;
  if (ctl && weapon) {
    const full = WEAPONS[weapon].ammo, box = $('ammo');
    const left = weapon === 'flame' ? `${ctl.ammo.toFixed(1)} с` : `${ctl.ammo} / ${full}`;
    box.querySelector('b')!.textContent = `${WEAPONS[weapon].icon} ${left}`;
    box.querySelector('span')!.textContent = ctl.ammo <= 0 ? 'ищите жёлтый ящик' : weapon === 'flame' ? 'топливо' : 'патроны';
    box.querySelector('u')!.style.width = `${Math.max(0, Math.min(100, (100 * ctl.ammo) / full))}%`;
    box.classList.toggle('empty', ctl.ammo <= 0);
  }
  const phone = matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 600px)').matches;
  view.dock = phone ? $('orders').offsetHeight : 0;
  document.documentElement.style.setProperty('--dock', `${phone ? view.dock + 14 : 16}px`);

  let text: string;
  if (drone && !pending) {
    text = `🛸 Дрон: ещё ${Math.ceil(drone.left)} с<br>${touchUI ? 'джойстик или тап — лететь' : 'WASD/стрелки или клик — лететь'}<br><button id="boom">💥 Взорвать</button>`;
  } else if (pending) {
    const free = world.freePick[0];
    const how = touchUI ? 'нажмите на фигуру' : 'WASD/стрелки — выбрать, пробел или Enter — взять (или клик)';
    text = pending === 'control'
      ? (free ? `Выберите фигуру — она будет вашей. ${how}` : `Реинкарнация: своя фигура или вражеская (та станет вашей на ${HIDDEN.life} с). ${how}`)
      : pending === 'mine' || isBuilding(pending) ? 'Выберите пустую клетку своей половины' : 'Выберите точку удара';
    // истребитель трудно поймать пальцем — есть и кнопки
    const rides = pending === 'control' && world.canUse(0, 'control') ? world.vehicles(0) : [];
    text += '<br>' + rides.map((r) => `<button data-ride="${r.id}">${RIDE_NAMES[r.kind]}</button> `).join('') + (startHold ? '' : '<button id="cancel">Отмена</button>');
  } else if (ctl?.vehicle && world.vehicle(0)) {
    const ride = world.vehicle(0)!;
    const hp = Math.max(0, Math.ceil((ride.hp / ('kind' in ride ? FIGHTER.hp : TANK.hp)) * 100));
    const how = ctl.vehicle === 'tank'
      ? (touchUI ? 'Левый джойстик — ехать, правый — башня и огонь' : 'WASD — ехать, стрелки — башня и огонь, пробел — по ближайшему (или мышь)')
      : (touchUI ? 'Левый джойстик — курс, правый — огонь' : 'WASD — курс, стрелки или пробел — огонь');
    text = `<b>${RIDE_NAMES[ctl.vehicle]} · ❤ ${hp}%</b><em class="how"><br>${how}</em><br><button id="release">Отпустить${touchUI ? '' : ' (X)'}</button>`;
  } else if (ctl && p) {
    const how = touchUI
      ? (ctl.weapon ? 'Левый джойстик — ход, правый — огонь' : 'Джойстик или тап — ход')
      : (ctl.weapon ? 'WASD — ход, стрелки — огонь, пробел — по ближайшему (или мышь)' : 'WASD или клик по зелёной клетке — ход');
    const empty = ctl.weapon && ctl.ammo <= 0 ? '<br><b>Нет патронов — ищите жёлтый ящик!</b>' : '';
    const masked = p.masked ? `<br>🎭 Скрытое нападение: ещё ${Math.ceil(p.masked.left)} с` : '';
    const armed = ctl.weapon ? `<br>${WEAPONS[ctl.weapon].icon} ${WEAPONS[ctl.weapon].name}` : '';
    text = `<b>🎮 ${PIECES[p.type].name}</b>${masked}${armed}<em class="how"><br>${how}</em>${empty}<br><button id="release">Отпустить${touchUI ? '' : ' (X)'}</button>`;
  } else text = `⏱ ${clock(world.time)} из ${clock(world.rules.timeLimit)}<br>Фигуры: вы ${world.army(0).length} · бот ${world.army(1).length}`;
  const next = world.respawn(0);
  if (next && !pending) text += `<br>🔄 ${PIECES[next.type].name} вернётся через ${Math.ceil(next.left)} с`;
  if (!ctl && !pending && world.pickLocked) text += '<br>⏳ Ваша фигура погибла — ждите, пока её вернут в строй';
  else if (!ctl && !pending && world.freePick[0]) text += '<br>🎯 Выберите фигуру (клавиша 1)';
  if (text !== statusHtml) {
    $('status').innerHTML = statusHtml = text;
    const release = document.getElementById('release');
    if (release) release.onclick = () => world.release(0);
    $('status').querySelectorAll<HTMLElement>('[data-ride]').forEach((b) => (b.onclick = () => takeRide(Number(b.dataset.ride))));
    const cancel = document.getElementById('cancel');
    if (cancel) cancel.onclick = () => (pending = null);
    const boom = document.getElementById('boom');
    if (boom) boom.onclick = () => world.detonateDrone(0);
  }
}

function overlay(): Overlay {
  const o: Overlay = { moves: world.manualMoves(0), selected: world.control[0]?.id, picks: pending === 'control' ? pickable().map((q) => ({ side: world.piece(q.id)?.side ?? 0, c: q.c, r: q.r })) : [], overview: pending === 'bomb' || pending === 'carpet' };
  const ctl = world.control[0];
  const ride = world.vehicle(0);
  if (ride) o.ride = ride;
  const shooter = ride ? { c: ride.x, r: ride.y } : world.controlled(0);
  if (ctl && shooter && (aimStick ? Math.hypot(aimStick.x, aimStick.y) >= AIM_DEAD : nonzero(arrows()) && armed())) o.aim = { x0: shooter.c, y0: shooter.r, x: ctl.aimC, y: ctl.aimR };
  if (!pending && ctl?.weapon === 'grenade') o.cursor = { c: ctl.aimC, r: ctl.aimR, kind: 'grenade', ok: true };
  if (pending === 'control' && !touchUI) {
    // жёлтое кольцо на отмеченной фигуре или технике
    const v = world.vehicles(0).find((q) => q.id === pick);
    o.selected = pick;
    o.ride = v;
  }
  if (pending && needsCell(pending)) {
    const cell = cellAt(pointer.x, pointer.y);
    if (cell && cell.c >= 0 && cell.r >= 0 && cell.c < SIZE && cell.r < SIZE)
      o.cursor = { ...cell, kind: pending === 'aa' ? 'aa' : pending === 'mine' || pending === 'tent' ? 'cell' : (pending as 'bomb' | 'carpet'), ok: pending === 'mine' ? world.canPlaceMine(0, cell.c, cell.r) : !isBuilding(pending) || world.canPlaceTent(0, cell.c, cell.r) };
  }
  return o;
}

// ───────────── цикл ─────────────

const STEP = 1 / 60;
let previous = performance.now(), acc = 0;

view.renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - previous) / 1000));
  previous = now;
  const move = 22 * dt;
  if (view.demo) {
    for (acc += dt * DEMO_SPEED; acc >= STEP; acc -= STEP) {
      stepDemo();
      // партия кончилась — показываем финал и начинаем новую
      for (const e of world.events.splice(0)) view.handle(e, world);
    }
    if (world.over && (demoOverFor += dt) > 3) newDemo();
    view.update(world, { moves: [], picks: [] }, dt * 2);
    return;
  }
  const a = wasd(), b = arrows();
  // стрелки заняты стрельбой, только когда есть кем стрелять
  const gunner = !!world.control[0] && !world.drone(0);
  const right = a.x || (gunner ? 0 : b.x), ahead = a.y || (gunner ? 0 : b.y);
  // пока в воздухе дрон, те же клавиши ведут его, а не камеру
  if (world.drone(0)) {
    const d = view.screenToBoard(right || stick.x, ahead || -stick.y);
    world.steerDrone(0, d.x, d.y);
  } else if (world.control[0]?.vehicle) {
    const d = view.screenToBoard(right || stick.x, ahead || -stick.y);
    world.steer(0, d.x, d.y);
  } else if (world.control[0]) {
    // своя фигура: джойстик и WASD ведут её, камера едет следом
    if (running && !paused) keyMove(now);
  } else {
    view.pan(right * move, ahead * move);
    if (running && !paused) view.pan(stick.x * move, -stick.y * move);
  }
  view.rotate((+keys.has('KeyE') - +keys.has('KeyQ')) * dt * 1.8);
  view.setArmed(armed() && !touchUI);

  const ctl = world.control[0];
  if (ctl) {
    // гранату с джойстика бросаем только отпусканием
    const rightStick = aimStick ?? arrowStick(now);
    const holding = !!rightStick && ctl.weapon !== 'grenade';
    ctl.trigger = !pending && (firing.mouse || firing.key || holding || tapFire > 0);
    tapFire -= dt;
    if (rightStick) {
      if (Math.hypot(rightStick.x, rightStick.y) >= AIM_DEAD) aimAlong(rightStick);
      else autoAim();
    } else if (firing.key) {
      // пробел — как тап по правому джойстику: по ближайшему врагу
      autoAim();
    } else if ((touchUI || !mouseAim) && ctl.vehicle === 'tank' && tapFire <= 0) {
      // пока ведёте танк одним пальцем, башня сама следит за врагом
      autoAim();
    } else if (!touchUI && mouseAim) {
      const aim = view.aim(pointer.x, pointer.y);
      if (aim) { ctl.aimC = aim.c; ctl.aimR = aim.r; }
    }
  }
  // после конца партии или на паузе мир стоит
  if (startHold && world.control[0]) startHold = false;
  if (running && !paused && !startHold) {
    acc += dt;
    for (; acc >= STEP; acc -= STEP) {
      if (training) {
        world.points[0] = Math.max(world.points[0], 600);
      } else {
        bot.update(STEP);
        if (bot.adaptive) saveSkill(bot.skill);
      }
      world.update(STEP);
      for (const e of world.events.splice(0)) onEvent(e);
    }
    if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) $('banner').classList.remove('show');
  }
  if (training && running) tickTutorial(world);
  hud();
  view.update(world, overlay(), paused ? 0 : dt);
});

// для проверок в режиме разработки: доступ к миру и виду (в сборке не попадает)
if (import.meta.env.DEV) (window as unknown as { game: unknown }).game = { get world() { return world; }, view };
paintSettings();
showMenu();
// первый запуск: предлагаем обучение; потом его можно открыть из меню
const TRAINING_HOOKS = {
  begin: startTraining,
  exit: showMenu,
  play: () => { training = false; closeTutorial(); start(); },
  project: (c: number, r: number) => view.project(c, r),
};
document.querySelectorAll<HTMLButtonElement>('[data-tutorial]').forEach((b) => (b.onclick = () => openTutorial(TRAINING_HOOKS)));
if (!tutorialSeen()) openTutorial(TRAINING_HOOKS);
// для отладки и автотестов в браузере
Object.assign(window, { game: { get world() { return world; }, view } });
