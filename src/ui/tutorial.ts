/**
 * Обучение-полигон: настоящий матч на случайной карте с камнями, но без бота.
 * Карточка сверху не закрывает поле: задания проверяются по действиям игрока,
 * поэтому обучение проходится руками, а не чтением текста.
 */
import type { World, GameEvent } from '../sim/world';

interface TrainStats {
  /** первая фигура игрока — чтобы увидеть реинкарнацию */
  first: number | null;
  moves: number;
  shots: number;
  abilities: Set<string>;
}

const stats: TrainStats = { first: null, moves: 0, shots: 0, abilities: new Set() };

type Check = (w: World, s: TrainStats) => boolean;
interface Step { title: string; text: string[]; check?: Check; task?: string }

const STEPS: Step[] = [
  {
    title: 'Добро пожаловать на полигон!',
    text: [
      'Это настоящий бой на карте с камнями, только без бота: никто не мешает. Выполняйте задания — все действия как в матче.',
      'Карточка сверху не закрывает поле: двигайте и стреляйте прямо сейчас.',
    ],
  },
  {
    title: 'Выберите фигуру',
    text: [
      'Нажмите на свою фигуру (с синим кольцом) или клавиша <b>1</b>, затем WASD или стрелки и <b>пробел</b> или <b>Enter</b>.',
      'Выбор бесплатный. Короля выбрать нельзя.',
    ],
    check: (w) => !!w.control[0],
    task: 'Возьмите любую фигуру',
  },
  {
    title: 'Ходите',
    text: [
      'Клик по зелёной клетке или <b>WASD</b>. Пешка ходит только вперёд на клетку; ладья, слон и ферзь бегут, пока держите клавишу.',
      'Камень или край поля закрывают путь — тогда выберите другую фигуру (клавиша 1). Белая дуга под фигурой — перезарядка.',
    ],
    check: (_w, s) => s.moves >= 3,
    task: 'Сделайте 3 хода',
  },
  {
    title: 'Оружие',
    text: [
      'Нажмите <b>🔫 Оружие</b> (или клавишу <b>8</b>) и выберите ружьё. Оружие выдаётся управляемой фигуре.',
      'Фигура с ружьём или огнемётом может стрелять сама, как бот.',
    ],
    check: (w) => !!w.control[0]?.weapon,
    task: 'Возьмите любое оружие',
  },
  {
    title: 'Огонь',
    text: [
      'Стреляйте <b>пробелом</b> или правым джойстиком — по ближайшему врагу. Левая кнопка мыши — в точку.',
      'Патроны пополняются из жёлтых ящиков на поле.',
    ],
    check: (_w, s) => s.shots >= 3,
    task: 'Сделайте 3 выстрела',
  },
  {
    title: 'Приказ: мина',
    text: [
      'Купите <b>мину (2)</b>: нажмите кнопку и затем клетку на своей половине. Взрывается и по своим тоже.',
      'Очки в обучении пополняются, поэтому покупки всегда доступны.',
    ],
    check: (_w, s) => s.abilities.has('mine'),
    task: 'Поставьте мину (2)',
  },
  {
    title: 'Реинкарнация (клавиша 1)',
    text: [
      'Пересаживает вас на другую фигуру, даже вражескую. Вражеская на 10 секунд становится вашей — это скрытое нападение.',
      'Нажмите <b>1</b> и выберите другую фигуру.',
    ],
    check: (w, s) => s.first !== null && !!w.control[0] && w.control[0].id !== s.first,
    task: 'Пересядьте на другую фигуру',
  },
  {
    title: 'Постройки',
    text: [
      '<b>Палатка (5)</b> выпускает солдат, которые стреляют из ружей. <b>ПВО (6)</b> сбивает самолёты вокруг себя.',
      'Постройки ставятся на своей половине поля.',
    ],
    check: (_w, s) => s.abilities.has('tent') || s.abilities.has('aa'),
    task: 'Постройте палатку (5) или ПВО (6)',
  },
  {
    title: 'Вызовы по рации (7)',
    text: [
      'Рация вызывает истребитель, танк и бомбардировщики. Нажмите <b>7</b>, затем выберите вызов.',
      '<b>Бомбардировка</b>: выберите точку на поле. Камера покажет всё поле сверху и не будет двигаться, пока вы целитесь.',
    ],
    check: (_w, s) => s.abilities.has('fighter') || s.abilities.has('tank') || s.abilities.has('bomb') || s.abilities.has('carpet'),
    task: 'Вызовите истребитель, танк или бомбардировку',
  },
  {
    title: 'Захват точек и гибель',
    text: [
      'Оставьте фигуры в области, чтобы захватить её: каждая ваша точка приносит очки. Нужно 400.',
      'Павшая фигура возвращается в тыл через несколько секунд. Резерв (клавиша 3) возвращает самую ценную сразу.',
    ],
  },
  {
    title: 'Камера',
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
    title: 'Готово!',
    text: [
      'Вы прошли полигон. Вернуться сюда можно из меню, пункт «🎓 Обучение».',
      'Удачи, командир!',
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
  /** запустить полигон (фигуры, камни, без бота) */
  begin(): void;
  /** вернуться в меню */
  exit(): void;
}

let active = false;
let step = 0;
let done: boolean[] = [];
let hooks: TrainingHooks | null = null;
let lastOk: boolean | null = null;

export const tutorialActive = () => active;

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

function paint() {
  const s = STEPS[step];
  const root = el('tutorial');
  el('tut-step').textContent = `Шаг ${step + 1} из ${STEPS.length}`;
  el('tut-title').textContent = s.title;
  el('tut-body').innerHTML = s.text.map((t) => `<p>${t}</p>`).join('');
  el('tut-dots').innerHTML = STEPS.map((_, i) => `<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('');
  (el('tut-prev') as HTMLButtonElement).disabled = step === 0;
  const next = el('tut-next') as HTMLButtonElement;
  next.textContent = step === STEPS.length - 1 ? 'Готово' : step === 0 ? 'Начать →' : 'Дальше →';
  lastOk = null;
  el('tut-task').textContent = s.task ? s.task : '';
  root.querySelector<HTMLElement>('.tut-card')!.scrollTop = 0;
}

function setMin(on: boolean) {
  el('tutorial').querySelector<HTMLElement>('.tut-card')!.classList.toggle('min', on);
  el('tut-min').textContent = on ? '▴' : '▾';
}

function gate(ok: boolean) {
  if (ok === lastOk) return;
  lastOk = ok;
  const s = STEPS[step];
  const next = el('tut-next') as HTMLButtonElement;
  next.disabled = !ok;
  el('tut-task').textContent = s.task ? (ok ? `✓ ${s.task}` : s.task) : '';
  el('tut-task').classList.toggle('ok', ok);
}

/** каждый кадр полигона: проверка текущего задания */
export function tickTutorial(w: World) {
  if (!active) return;
  if (stats.first === null && w.control[0]) stats.first = w.control[0].id;
  const s = STEPS[step];
  if (done[step] === undefined) done[step] = !s.check;
  if (!done[step] && s.check?.(w, stats)) done[step] = true;
  gate(!!done[step]);
}

function finish() {
  markSeen();
  active = false;
  el('tutorial').classList.remove('open', 'train');
  hooks?.exit();
}

/** закрыть карточку без возврата в меню (например, при выходе в меню из игры) */
export function closeTutorial() {
  active = false;
  el('tutorial').classList.remove('open', 'train');
}

/** открыть обучение: сразу запускает полигон и показывает карточку сбоку */
export function openTutorial(h: TrainingHooks) {
  hooks = h;
  active = true;
  step = 0;
  done = [];
  lastOk = null;
  stats.first = null; stats.moves = 0; stats.shots = 0; stats.abilities.clear();
  const root = el('tutorial');
  root.classList.add('train');
  markSeen();
  el('tut-prev').onclick = () => { step = Math.max(0, step - 1); paint(); };
  el('tut-next').onclick = () => (step === STEPS.length - 1 ? finish() : (step++, paint()));
  el('tut-skip').onclick = finish;
  // на узком экране карточка свёрнута, чтобы не закрывать поле
  const narrow = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  setMin(narrow);
  el('tut-min').onclick = () => setMin(!el('tutorial').querySelector('.tut-card')!.classList.contains('min'));
  paint();
  root.classList.add('open');
  h.begin();
  (document.activeElement as HTMLElement | null)?.blur();
}
