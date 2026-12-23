import './style.css';
import { Overlay, View } from './render/view';
import { ABILITIES, ability, AbilityId, DOMINATION, ModeId, MODES, PIECES, Side, SIZE } from './sim/config';
import { Bot, Difficulty } from './sim/bot';
import { ControlKind, GameEvent, World } from './sim/world';
import { play, sound, unlockSound } from './ui/sound';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const view = new View($('stage'));
const canvas = view.renderer.domElement;

let world = new World();
let bot = new Bot(world);
let level: Difficulty = 'normal';
let mode: ModeId = 'classic';
let running = false;
let paused = false;
/** способность, для которой ждём клик по доске */
let pending: AbilityId | null = null;
let pointer = { x: 0, y: 0 };
let firing = { mouse: false, key: false };
const keys = new Set<string>();
const log: string[] = [];

const isControl = (id: AbilityId): id is ControlKind => id === 'control' || id === 'gun' || id === 'flame';
const armed = () => !!world.control[0] && world.control[0].kind !== 'control';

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

// ───────────── кнопки способностей ─────────────

const buttons = ABILITIES.map((a, i) => {
  const b = document.createElement('button');
  b.className = 'ability';
  b.innerHTML = `<span>${a.icon}</span><b>${(i + 1) % 10}. <s>${a.id === 'control' ? 'Само\u00adуправление' : a.name}</s></b><em>${a.cost}</em><small>${a.desc}</small><u></u>`;
  b.title = a.desc;
  b.onclick = () => choose(a.id);
  $('abilities').append(b);
  return b;
});

function choose(id: AbilityId) {
  if (!running || paused || world.over) return;
  if (pending === id) return void (pending = null);
  // повторное нажатие на дрон — взрыв
  if (id === 'drone' && world.drone(0)) return void world.detonateDrone(0);
  if (!world.canUse(0, id)) return say(world.points[0] < ability(id).cost ? `Нужно ${ability(id).cost} очков` : id === 'reserve' && !world.nextRevive(0) ? 'Пока некого возрождать' : 'Пока недоступно');
  // этим способностям не нужна цель на доске
  if (id === 'fighter' || id === 'tank' || id === 'reserve' || id === 'drone') {
    pending = null;
    if (id === 'fighter') world.callFighter(0);
    else if (id === 'tank') world.callTank(0);
    else if (id === 'drone') world.callDrone(0);
    else world.revive(0);
  } else pending = id;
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

function tryMove(x: number, y: number) {
  const moves = world.manualMoves(0);
  // клик по фигуре-цели засчитываем как клик по её клетке
  const target = world.piece(view.pieceAt(x, y) ?? -1);
  const cell = target && moves.some((m) => m.c === target.c && m.r === target.r) ? target : cellAt(x, y);
  return !!cell && world.manualMove(0, cell.c, cell.r);
}

function click(x: number, y: number) {
  if (pending) {
    if (isControl(pending)) {
      const p = ownPieceAt(x, y);
      if (!p) return say('Кликните по своей фигуре');
      if (world.takeControl(0, pending, p.id)) {
        say(`Вы управляете: ${PIECES[p.type].name.toLowerCase()}`);
        pending = null;
      }
      return;
    }
    const cell = cellAt(x, y);
    if (!cell) return;
    if (pending === 'mine') {
      if (!world.placeMine(0, cell.c, cell.r)) return say('Мину можно ставить на пустую клетку своей половины');
    } else if (!world.callBomber(0, pending as 'bomb' | 'carpet', cell.c, cell.r)) return;
    pending = null;
    return;
  }
  if (!armed() && tryMove(x, y)) return;
  if (!armed()) sendDrone(x, y);
}

function sendDrone(x: number, y: number) {
  const p = view.point(x, y);
  if (p) world.sendDrone(0, p.c, p.r);
}

let down: { x: number; y: number; button: number } | null = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  unlockSound();
  pointer = { x: e.clientX, y: e.clientY };
  down = { ...pointer, button: e.button };
  if (running && !paused && !pending && armed() && e.button === 0) {
    // на сенсорном экране тап по подсвеченной клетке — ход, иначе огонь
    if (e.pointerType === 'touch' && tryMove(e.clientX, e.clientY)) return void (down = null);
    if (e.shiftKey) tryMove(e.clientX, e.clientY);
    else firing.mouse = true;
  }
});
addEventListener('pointerup', (e) => {
  const shot = firing.mouse;
  if (e.button === 0) firing.mouse = false;
  if (!down || !running || paused || world.over || e.target !== canvas) return;
  const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7;
  if (still && down.button === 0 && !shot) click(e.clientX, e.clientY);
  if (down.button === 2 && still) {
    if (pending) pending = null;
    else if (!tryMove(e.clientX, e.clientY)) sendDrone(e.clientX, e.clientY);
  }
  down = null;
});
addEventListener('pointercancel', () => (firing.mouse = false));
addEventListener('blur', () => { firing = { mouse: false, key: false }; keys.clear(); });
canvas.addEventListener('pointermove', (e) => (pointer = { x: e.clientX, y: e.clientY }));

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || view.demo) return;
  keys.add(e.code);
  const n = e.key === '0' ? 10 : Number(e.key);
  if (n >= 1 && n <= ABILITIES.length && !e.repeat) choose(ABILITIES[n - 1].id);
  if (e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (running && !paused && world.drone(0)) { if (!e.repeat) world.detonateDrone(0); }
    else if (e.code === 'Space') firing.key = true;
  }
  if (e.code === 'Escape') pending ? (pending = null) : togglePause();
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyF') toggleFollow();
  if (e.code === 'KeyR') view.resetCamera();
  if (e.code === 'KeyX' && world.control[0]) world.release(0);
});
addEventListener('keyup', (e) => {
  keys.delete(e.code);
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
  running = false;
  pending = null;
  $('modal').classList.remove('open');
  $('banner').classList.remove('show');
  document.body.classList.add('menu');
  page('main');
  $('demo-tag').textContent = `⏩ ×4 · ${MODES[mode].name.toLowerCase()}`;
  view.resize();
  view.setDemo(true);
  newDemo();
}

function start(chosen: Difficulty) {
  unlockSound();
  level = chosen;
  document.body.classList.remove('menu');
  view.setDemo(false);
  view.resize();
  world = new World(Math.random, true, mode);
  bot = new Bot(world, 1, level);
  view.reset();
  pending = null;
  paused = false;
  running = true;
  acc = 0;
  log.length = 0;
  bannerTimer = 0;
  $('banner').classList.remove('show');
  $('pause').classList.remove('active');
  $('modal').classList.remove('open');
  say('Война началась');
  banner(MODES[mode].name);
}

document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => (b.onclick = () => page(b.dataset.go!)));
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => {
  mode = b.dataset.mode as ModeId;
  page('play');
  // справа сразу показываем выбранный режим
  view.resize();
  newDemo();
  $('demo-tag').textContent = `⏩ ×4 · ${MODES[mode].name.toLowerCase()}`;
}));
document.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => (b.onclick = () => start(b.dataset.level as Difficulty)));
function toggleSound() {
  sound.muted = !sound.muted;
  $('mute').textContent = sound.muted ? '🔇' : '🔊';
  $('home-sound').textContent = sound.muted ? '🔇 Звук: выкл' : '🔊 Звук: вкл';
}
$('mute').onclick = toggleSound;
$('home-sound').onclick = toggleSound;
$('menu').onclick = showMenu;
$('restart').onclick = () => start(level);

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
    $('again').onclick = () => start(level);
    $('tomenu').onclick = showMenu;
  }, 1400);
}

// ───────────── события симуляции ─────────────

function onEvent(e: GameEvent) {
  view.handle(e, world);
  switch (e.type) {
    case 'shot': play('shot'); break;
    case 'flame': play('flame'); break;
    case 'explosion': play('boom'); break;
    case 'capture': play('capture'); break;
    case 'cannon': play('boom'); break;
    case 'revive':
      // в журнал — только заметные возвращения, чтобы пешки не забивали его
      if (!e.auto || e.piece.type !== 'p') say(`${e.piece.side ? 'У бота вернулась' : 'К вам вернулась'} фигура: ${PIECES[e.piece.type].name.toLowerCase()}`);
      break;
    case 'planedown': play('boom'); say(e.plane.side ? '✈️ Истребитель бота сбит!' : '✈️ Ваш истребитель сбит'); banner(e.plane.side ? 'Самолёт бота сбит!' : 'Ваш самолёт сбит!'); break;
    case 'dronedown': play('boom'); say(`${e.side ? 'Дрон бота' : 'Ваш дрон'} сбит`); break;
    case 'zone': play(e.side ? 'check' : 'buy'); say(`${e.side ? 'Бот захватил' : 'Вы захватили'} точку`); break;
    case 'wreck': play('boom'); say(`${e.tank.side ? 'Танк бота' : 'Ваш танк'} уничтожен`); break;
    case 'check': play('check'); banner(e.by === 0 ? 'Шах боту!' : 'Вам шах!'); break;
    case 'death':
      if (e.piece.type !== 'p') say(`${e.piece.side ? 'Бот теряет' : 'Вы теряете'}: ${PIECES[e.piece.type].name.toLowerCase()}`);
      break;
    case 'ability': {
      const a = ability(e.id);
      play('buy');
      say(`${e.side ? 'Бот' : 'Вы'}: ${a.icon} ${a.name}`);
      // мины бота — секрет, об остальном предупреждаем
      if (e.side && e.id !== 'mine' && e.id !== 'control') banner(`Бот: ${a.name}!`);
      break;
    }
    case 'over': finish(e.winner); break;
  }
}

// ───────────── интерфейс ─────────────

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
let statusHtml = '';

function hud() {
  $('points').textContent = String(Math.floor(world.points[0]));
  $('botpoints').textContent = String(Math.floor(world.points[1]));
  $('kings').innerHTML = mode === 'domination' ? ([0, 1] as Side[]).map((s) =>
    `<div class="king"><span>${s ? 'Бот' : 'Вы'}</span><div><i style="width:${Math.min(100, (100 * world.score[s]) / DOMINATION.goal)}%;background:${s ? '#ff5340' : '#3fa9ff'}"></i></div><span>🚩${Math.floor(world.score[s])}</span></div>`).join('')
    + `<div class="zones">Точки: ${world.zones.map((z) => `<b style="color:${z.owner === null ? '#888' : z.owner ? '#ff5340' : '#3fa9ff'}">⬤</b>`).join(' ')} · до ${DOMINATION.goal}</div>`
    : ([0, 1] as Side[]).map((s) => {
    const k = world.king(s);
    return `<div class="king"><span>${s ? 'Бот' : 'Вы'}</span><div><i style="width:${k ? (100 * k.hp) / k.maxHp : 0}%;background:${s ? '#ff5340' : '#3fa9ff'}"></i></div><span>♚${k ? Math.ceil(k.hp) : 0}</span></div>`;
  }).join('');
  ABILITIES.forEach((a, i) => {
    const cd = world.cooldowns[0][a.id] ?? 0;
    buttons[i].classList.toggle('poor', !world.canUse(0, a.id));
    buttons[i].classList.toggle('active', pending === a.id);
    buttons[i].querySelector('em')!.textContent = cd ? `⏳${Math.ceil(cd)}` : String(a.cost);
    if (a.id === 'drone') {
      const flying = !!world.drone(0);
      buttons[i].querySelector('s')!.textContent = flying ? 'Взорвать!' : a.name;
      if (flying) buttons[i].classList.remove('poor');
    }
    if (a.id === 'reserve') {
      const next = world.nextRevive(0);
      buttons[i].querySelector('s')!.textContent = next ? `${a.name}: ${PIECES[next.type].name.toLowerCase()}` : a.name;
    }
    buttons[i].querySelector('u')!.style.width = `${Math.min(100, (100 * world.points[0]) / a.cost)}%`;
  });
  const ctl = world.control[0], p = world.controlled(0), drone = world.drone(0);
  let text: string;
  if (drone && !pending) {
    text = `🛸 Дрон: ещё ${Math.ceil(drone.left)} с<br>WASD/стрелки или клик — лететь<br><button id="boom">💥 Взорвать (пробел)</button>`;
  } else if (pending) {
    text = isControl(pending) ? 'Выберите свою фигуру (Esc — отмена)' : pending === 'mine' ? 'Клик по пустой клетке своей половины' : 'Выберите точку удара';
  } else if (ctl && p) {
    const how = ctl.kind === 'control' ? 'Клик по зелёной клетке — ход' : 'ЛКМ/пробел — огонь, ПКМ или Shift+клик — ход';
    text = `${ability(ctl.kind).icon} ${PIECES[p.type].name}: ещё ${Math.ceil(ctl.left)} с<br>${how}<br><button id="release">Отпустить (X)</button>`;
  } else text = `⏱ ${clock(world.time)} из ${clock(world.rules.timeLimit)}<br>Фигуры: вы ${world.army(0).length} · бот ${world.army(1).length}`;
  const next = world.respawn(0);
  if (next && !pending) text += `<br>🔄 ${PIECES[next.type].name} вернётся через ${Math.ceil(next.left)} с`;
  if (text !== statusHtml) {
    $('status').innerHTML = statusHtml = text;
    const release = document.getElementById('release');
    if (release) release.onclick = () => world.release(0);
    const boom = document.getElementById('boom');
    if (boom) boom.onclick = () => world.detonateDrone(0);
  }
}

function overlay(): Overlay {
  const o: Overlay = { moves: world.manualMoves(0), selected: world.control[0]?.id, pickOwn: !!pending && isControl(pending) };
  if (pending && !isControl(pending)) {
    const cell = cellAt(pointer.x, pointer.y);
    if (cell && cell.c >= 0 && cell.r >= 0 && cell.c < SIZE && cell.r < SIZE)
      o.cursor = { ...cell, kind: pending === 'mine' ? 'cell' : (pending as 'bomb' | 'carpet'), ok: pending !== 'mine' || world.canPlaceMine(0, cell.c, cell.r) };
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
    view.update(world, { moves: [], pickOwn: false }, dt * 2);
    return;
  }
  const right = +(keys.has('KeyD') || keys.has('ArrowRight')) - +(keys.has('KeyA') || keys.has('ArrowLeft'));
  const ahead = +(keys.has('KeyW') || keys.has('ArrowUp')) - +(keys.has('KeyS') || keys.has('ArrowDown'));
  // пока в воздухе дрон, те же клавиши ведут его, а не камеру
  if (world.drone(0)) {
    const d = view.screenToBoard(right, ahead);
    world.steerDrone(0, d.x, d.y);
  } else view.pan(right * move, ahead * move);
  view.rotate((+keys.has('KeyE') - +keys.has('KeyQ')) * dt * 1.8);
  view.setArmed(armed());

  const ctl = world.control[0];
  if (ctl) {
    ctl.trigger = !pending && (firing.mouse || firing.key);
    const aim = view.aim(pointer.x, pointer.y);
    if (aim) { ctl.aimC = aim.c; ctl.aimR = aim.r; }
  }
  // после конца партии или на паузе мир стоит
  if (running && !paused) {
    acc += dt;
    for (; acc >= STEP; acc -= STEP) {
      bot.update(STEP);
      world.update(STEP);
      for (const e of world.events.splice(0)) onEvent(e);
    }
    if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) $('banner').classList.remove('show');
  }
  hud();
  view.update(world, overlay(), paused ? 0 : dt);
});

showMenu();
// для отладки и автотестов в браузере
Object.assign(window, { game: { get world() { return world; }, view } });
