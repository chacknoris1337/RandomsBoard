/**
 * Обучение: спокойная тренировка по шагам, затем настоящий матч.
 *
 * На поле идёт обычный бой, но спокойный: вражеская армия убрана (остался король как мишень),
 * свои фигуры стоят, пока ими не управляют, а лимита времени нет. Каждый шаг учит одной механике,
 * подсвечивает нужную кнопку и клетки, куда нажимать, и засчитывается только после действия игрока.
 */
import type { World, GameEvent } from '../sim/world';
import { SIZE } from '../sim/config';

interface Stats {
  first: number | null;
  moves: number;
  shots: number;
  abilities: Set<string>;
  allies: number;
}

const stats: Stats = { first: null, moves: 0, shots: 0, abilities: new Set(), allies: 0 };

type Check = (w: World, s: Stats) => boolean;
type Cells = (w: World) => [number, number][];
interface Step {
  title: string;
  text: string[];
  task?: string;
  check?: Check;
  /** какой элемент интерфейса подсветить (селектор, зависит от состояния) */
  el?: (w: World) => string;
  /** клетки доски, куда нажимать или куда ходить */
  marks?: Cells;
  /** метки на вражеских фигурах (красные) */
  enemy?: boolean;
}

/** клетки в своей половине, куда можно поставить мину (tent=true — палатку или ПВО) */
function placeCells(tent: boolean): Cells {
  return (w) => {
    const near = w.controlled(0) ?? w.king(0);
    const out: [number, number, number][] = [];
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++) {
        const ok = tent ? w.canPlaceTent(0, c, r) : w.canPlaceMine(0, c, r);
        if (!ok) continue;
        const d = near ? Math.max(Math.abs(near.c - c), Math.abs(near.r - r)) : 0;
        out.push([c, r, d]);
      }
    out.sort((a, b) => a[2] - b[2]);
    return out.slice(0, 4).map(([c, r]) => [c, r]);
  };
}

const pickCells: Cells = (w) => w.pickable(0).map((p) => [p.c, p.r]);
const moveCells: Cells = (w) => w.manualMoves(0).map((m) => [m.c, m.r]);
const enemies: Cells = (w) => w.pieces.filter((p) => p.alive && p.side === 1).map((p) => [p.c, p.r]);
const hasAbility = (id: string): Check => (_w, s) => s.abilities.has(id);
const weaponsHidden = () => document.getElementById('weapons')?.hidden !== false;

const STEPS: Step[] = [
  {
    title: 'Спокойная тренировка',
    text: [
      'Противник стоит на месте и не стреляет. Учитесь по шагам: каждый шаг показывает, куда нажимать, и засчитывается, когда вы сделаете действие.',
      'Карточку можно свернуть ▾ — поле остаётся доступным. В конце откроется настоящий матч.',
    ],
  },
  {
    title: 'Выберите фигуру',
    text: [
      'Нажмите на свою фигуру, отмеченную зелёным кольцом. Клавиатурой: клавиша 1, затем WASD и пробел или Enter.',
      'Выбор бесплатный. Короля выбрать нельзя.',
    ],
    task: 'Возьмите любую фигуру',
    check: (w) => !!w.control[0],
    marks: pickCells,
  },
  {
    title: 'Ходы',
    text: [
      'Нажмите зелёную клетку или WASD. Пешка ходит на клетку вперёд; ладья, слон и ферзь бегут, пока держите клавишу.',
      'Белая дуга под фигурой — перезарядка после хода.',
    ],
    task: 'Сделайте 3 хода',
    check: (_w, s) => s.moves >= 3,
    marks: moveCells,
  },
  {
    title: 'Оружие',
    text: [
      'Нажмите кнопку «Оружие» (клавиша 8) и выберите ружьё. Оружие получит управляемая фигура.',
    ],
    task: 'Возьмите любое оружие',
    check: (w) => !!w.control[0]?.weapon,
    el: (w) => (w.control[0]?.weapon ? '' : weaponsHidden() ? '#tab-weapons' : '[data-weapon="rifle"]'),
  },
  {
    title: 'Огонь',
    text: [
      'Пробел или правый джойстик — выстрел по ближайшему врагу. Левая кнопка мыши — выстрел в точку.',
      'Цели отмечены красными кольцами — вражеские фигуры впереди. Если не достаёт, подойдите ближе.',
    ],
    task: 'Сделайте 3 выстрела',
    check: (_w, s) => s.shots >= 3,
    marks: enemies,
    enemy: true,
  },
  {
    title: 'Приказ: мина (2)',
    text: [
      'Нажмите кнопку «2. Мина», затем клетку на своей половине, отмеченную зелёным кольцом. Мина взрывается и по своим.',
    ],
    task: 'Поставьте мину',
    check: hasAbility('mine'),
    el: () => '[data-ability="mine"]',
    marks: placeCells(false),
  },
  {
    title: 'Постройка: палатка (5)',
    text: [
      'Нажмите «5. Палатка», затем клетку на своей половине. Из палатки выходят солдаты с ружьями, их много не бывает.',
    ],
    task: 'Поставьте палатку',
    check: hasAbility('tent'),
    el: () => '[data-ability="tent"]',
    marks: placeCells(true),
  },
  {
    title: 'Постройка: ПВО (6)',
    text: [
      'Нажмите «6. ПВО» и поставьте её на своей половине. ПВО ракетами сбивает истребители и бомбардировщики вокруг себя.',
    ],
    task: 'Поставьте ПВО',
    check: hasAbility('aa'),
    el: () => '[data-ability="aa"]',
    marks: placeCells(true),
  },
  {
    title: 'Вызовы по рации (7)',
    text: [
      'Нажмите кнопку «📻 Рация» и выберите истребитель. Самолёт прилетит сам и начнёт бой.',
      'Бомбардировка и ковровая бомбардировка — тоже из рации, но цель выбирается на поле.',
    ],
    task: 'Вызовите истребитель или танк',
    check: (_w, s) => s.abilities.has('fighter') || s.abilities.has('tank'),
    el: (w) => (document.getElementById('radio')?.hidden === false ? '[data-ability="fighter"]' : '[data-radio]'),
  },
  {
    title: 'Реинкарнация (1)',
    text: [
      'Нажмите «1. Реинкарнация» и выберите другую свою фигуру, отмеченную кольцом. Пересесть можно и на вражескую фигуру, но на 10 секунд.',
    ],
    task: 'Пересядьте на другую фигуру',
    check: (w, s) => s.first !== null && !!w.control[0] && w.control[0].id !== s.first,
    el: () => '[data-ability="control"]',
    marks: pickCells,
  },
  {
    title: 'Выдача оружия союзникам',
    text: [
      'Пока управляете вооружённой фигурой или танком, нажатие оружия выдаёт его союзнику. Иначе включите «Выдать союзнику». Выберите свою фигуру: оружие получит любая ваша фигура, кроме короля и солдат.',
    ],
    task: 'Выдайте оружие союзнику',
    check: (_w, s) => s.allies >= 1,
    el: () => '#ally-arm',
    marks: (w) => w.allyTargets(0).map((p) => [p.c, p.r]),
  },
  {
    title: 'Камера и управление',
    text: [
      'Тяните мышью — вращать, колесо — масштаб, <b>Q</b> и <b>E</b> — поворот, <b>R</b> — общий вид, <b>F</b> — следить за своей фигурой.',
      'На телефоне: левый джойстик — ход, правый — огонь.',
    ],
  },
  {
    title: 'Графика и сложность',
    text: [
      'В <b>настройках</b> выберите стиль фигур и доски, блеск, время суток и туман — справа видно, как это выглядит.',
      'Там же сложность бота, включая «Подстраивающийся».',
    ],
  },
  {
    title: 'Тренировка окончена',
    text: [
      'Вы прошли все механики. Дальше — настоящий матч с ботом: там фигуры двигаются и стреляют сами, а времени на решения меньше.',
      'Вернуться к урокам можно из меню, пункт «🎓 Обучение».',
    ],
  },
];

const KEY = 'chess-front-tutorial';
export const tutorialSeen = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; }
};
const markSeen = () => {
  try { localStorage.setItem(KEY, '1'); } catch { /* приватный режим */ }
};

export interface TrainingHooks {
  /** запустить тренировку (спокойное поле) */
  begin(): void;
  /** вернуться в меню */
  exit(): void;
  /** перейти в настоящий матч с ботом */
  play(): void;
  /** экранные координаты клетки */
  project(c: number, r: number): { x: number; y: number; behind: boolean };
}

let active = false;
let step = 0;
let done: boolean[] = [];
let hooks: TrainingHooks | null = null;
let lastOk: boolean | null = null;
let pulsed: HTMLElement[] = [];
let pulseSel = '';
let cells: [number, number][] = [];
let cellsAt = -1;
let clock = 0;
let marksBox: HTMLElement | null = null;

export const tutorialActive = () => active;

/** действие игрока, которое не видно в событиях мира (например, выдача оружия союзнику) */
export function trainingNote(kind: 'ally') {
  if (kind === 'ally') stats.allies++;
}

/** считаем действия игрока по событиям матча */
export function observe(e: GameEvent, w: World) {
  if (!active) return;
  switch (e.type) {
    case 'move':
      if (e.piece.side === 0 && e.piece.id === w.control[0]?.id) stats.moves++;
      break;
    case 'shot': case 'flame': case 'rocket': case 'throw':
      if (e.side === 0) stats.shots++;
      break;
    case 'ability':
      if (e.side === 0) stats.abilities.add(e.id);
      break;
  }
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function setPulse(sel: string) {
  if (sel === pulseSel) return;
  pulseSel = sel;
  for (const e of pulsed) e.classList.remove('tut-pulse');
  pulsed = [];
  if (!sel) return;
  for (const e of document.querySelectorAll<HTMLElement>(sel))
    if (e.getClientRects().length) { e.classList.add('tut-pulse'); pulsed.push(e); }
}

function paintMarks(w: World, s: Step) {
  if (!marksBox) return;
  const pts = s.marks && hooks ? cells.map(([c, r]) => ({ c, r, p: hooks!.project(c, r) })) : [];
  const pool = marksBox.children;
  let i = 0;
  for (const m of pts) {
    if (m.p.behind) continue;
    let d = pool[i] as HTMLElement | undefined;
    if (!d) { d = document.createElement('div'); d.className = 'tut-mark'; marksBox.appendChild(d); }
    d.classList.toggle('enemy', !!s.enemy);
    d.style.left = `${m.p.x}px`;
    d.style.top = `${m.p.y}px`;
    d.style.display = '';
    i++;
  }
  for (; i < pool.length; i++) (pool[i] as HTMLElement).style.display = 'none';
  void w;
}

function paint() {
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  el('tut-step').textContent = `Шаг ${step + 1} из ${STEPS.length}`;
  el('tut-title').textContent = s.title;
  el('tut-body').innerHTML = s.text.map((t) => `<p>${t}</p>`).join('');
  el('tut-dots').innerHTML = STEPS.map((_, i) => `<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('');
  (el('tut-prev') as HTMLButtonElement).disabled = step === 0;
  (el('tut-skip') as HTMLButtonElement).textContent = last ? 'В меню' : 'Пропустить';
  const next = el('tut-next') as HTMLButtonElement;
  next.textContent = last ? 'В настоящий матч →' : step === 0 ? 'Начать тренировку →' : 'Дальше →';
  // шаг с заданием: «Дальше» откроется, когда задание засчитано
  next.disabled = !!s.check;
  lastOk = null;
  el('tut-task').textContent = s.task ?? '';
  el('tutorial').querySelector<HTMLElement>('.tut-card')!.scrollTop = 0;
  cellsAt = -1;
}

function setMin(on: boolean) {
  el('tutorial').querySelector<HTMLElement>('.tut-card')!.classList.toggle('min', on);
  el('tut-min').textContent = on ? '▴' : '▾';
}

function gate(ok: boolean) {
  if (ok === lastOk) return;
  lastOk = ok;
  const s = STEPS[step];
  (el('tut-next') as HTMLButtonElement).disabled = !ok;
  el('tut-task').textContent = s.task ? (ok ? `✓ ${s.task}` : s.task) : '';
  el('tut-task').classList.toggle('ok', ok);
}

/** каждый кадр тренировки: проверка задания и подсказки */
export function tickTutorial(w: World) {
  if (!active) return;
  if (stats.first === null && w.control[0]) stats.first = w.control[0].id;
  const s = STEPS[step];
  if (done[step] === undefined) done[step] = !s.check;
  if (!done[step] && s.check?.(w, stats)) done[step] = true;
  gate(!!done[step]);

  const sel = s.el?.(w) ?? '';
  setPulse(done[step] ? '' : sel);

  // клетки пересчитываем раз в 0.3 с: они меняются от действий
  clock = performance.now();
  if (s.marks && clock - cellsAt > 300) {
    cells = s.marks(w);
    cellsAt = clock;
  }
  if (!s.marks) cells = [];
  paintMarks(w, s);
}

function finish() {
  markSeen();
  active = false;
  close();
  hooks?.exit();
}

function close() {
  el('tutorial').classList.remove('open', 'train');
  setPulse('');
  if (marksBox) marksBox.replaceChildren();
  cells = [];
}

/** закрыть карточку без возврата в меню (при выходе в меню из игры) */
export function closeTutorial() {
  active = false;
  close();
}

/** открыть обучение: спокойная тренировка с карточкой сверху */
export function openTutorial(h: TrainingHooks) {
  hooks = h;
  active = true;
  step = 0;
  done = [];
  lastOk = null;
  cells = [];
  cellsAt = -1;
  stats.first = null; stats.moves = 0; stats.shots = 0; stats.abilities.clear(); stats.allies = 0;
  if (!marksBox) {
    marksBox = document.createElement('div');
    marksBox.id = 'tut-marks';
    document.body.appendChild(marksBox);
  }
  const root = el('tutorial');
  root.classList.add('train');
  markSeen();
  el('tut-prev').onclick = () => { step = Math.max(0, step - 1); paint(); };
  el('tut-next').onclick = () => {
    if (step === STEPS.length - 1) {
      markSeen();
      active = false;
      close();
      hooks?.play();
      return;
    }
    step++;
    paint();
  };
  el('tut-skip').onclick = finish;
  // на узком экране карточка свёрнута только по кнопке ▾; текст виден сразу
  setMin(false);
  el('tut-min').onclick = () => setMin(!el('tutorial').querySelector('.tut-card')!.classList.contains('min'));
  paint();
  root.classList.add('open');
  h.begin();
  (document.activeElement as HTMLElement | null)?.blur();
}
