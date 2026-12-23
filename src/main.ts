import './style.css';
import type { Game } from './game/core';
import { combo, Combo, GAMES, GameId } from './game/registry';
import { rand } from './logic/random';
import { Stage } from './render/stage';

const hud = document.querySelector<HTMLElement>('#hud')!;
const stage = new Stage(document.querySelector<HTMLElement>('#stage')!);
let game: Game | null = null;
let session = 0;
let rulesOpen = true;

type Child = Node | string | false | undefined | null;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}
const btn = (label: string, onclick: () => void, extra: Partial<HTMLButtonElement> = {}) => h('button', { textContent: label, onclick, ...extra });
const list = (items: readonly string[], className = '') => h('ul', { className }, ...items.map((t) => h('li', { textContent: t })));

function stop() {
  session++;
  if (game) game.dead = true;
  game = null;
}

function menu() {
  stop();
  stage.showWheels([...GAMES]);
  const manual = h('details', {}, h('summary', { textContent: 'Выбрать пару вручную' }));
  const box = h('div', { className: 'col' });
  GAMES.forEach((a, i) => GAMES.slice(i + 1).forEach((b) => box.append(btn(`${a.icon} ${b.icon}  ${combo(a.id, b.id).title}`, () => preview(a.id, b.id)))));
  manual.append(box);
  hud.replaceChildren(
    h('h1', { textContent: '🎲 RandomsBoard' }),
    h('p', { textContent: 'Рулетка выбирает две классические настольные игры и смешивает их в одну. Ваш соперник — бот.' }),
    btn('Крутить рулетку', roll, { className: 'primary' }),
    manual,
  );
}

async function roll() {
  stop();
  const mine = session;
  const a = rand(GAMES.length);
  const b = (a + 1 + rand(GAMES.length - 1)) % GAMES.length;
  stage.showWheels([...GAMES]);
  hud.replaceChildren(h('h1', { textContent: 'Крутим…' }), btn('← В меню', menu));
  await stage.spin(a, b, GAMES.length);
  if (mine === session) preview(GAMES[a].id, GAMES[b].id, true);
}

function preview(a: GameId, b: GameId, spun = false) {
  stop();
  const c = combo(a, b);
  const name = (id: GameId) => GAMES.find((g) => g.id === id)!;
  if (!spun) stage.showWheels([...GAMES]);
  hud.replaceChildren(
    h('p', { className: 'muted', textContent: `${name(a).icon} ${name(a).name} × ${name(b).icon} ${name(b).name}` }),
    h('h1', { textContent: c.title }),
    h('div', { className: 'goal', textContent: `🏆 ${c.goal}` }),
    h('h2', { textContent: 'Правила' }),
    list(c.rules),
    btn('▶ Играть', () => play(a, b, c), { className: 'primary' }),
    btn('🎲 Крутить ещё раз', roll),
    btn('← В меню', menu),
  );
}

function play(a: GameId, b: GameId, c: Combo) {
  stop();
  stage.hideWheels();
  stage.sync([]);
  const g = (game = c.make());
  g.onChange = () => {
    if (game !== g) return;
    stage.sync(g.view());
    const scroll = hud.scrollTop;
    const status = g.over
      ? h('div', { className: 'turn over', textContent: `${g.over.winner === 0 ? '🎉 Победа!' : g.over.winner === 1 ? '🤖 Победил бот' : '🤝 Ничья'} ${g.over.reason}` })
      : h('div', { className: `turn ${g.turn ? 'bot' : ''}`, textContent: g.turn ? 'Ходит бот…' : 'Ваш ход' });
    const rules = h('details', { open: rulesOpen }, h('summary', { textContent: 'Правила' }), list(c.rules));
    rules.ontoggle = () => (rulesOpen = rules.open);
    hud.replaceChildren(
      h('h1', { textContent: c.title }),
      h('div', { className: 'goal', textContent: `🏆 ${c.goal}` }),
      status,
      list(g.info()),
      h('div', { className: 'col' }, ...(g.canAct ? g.buttons() : []).map((x) => btn(x.label, x.onClick, { disabled: !!x.disabled, className: x.active ? 'active' : '' }))),
      h('h2', { textContent: 'События' }),
      list(g.log, 'log'),
      rules,
      h('div', { className: 'col' }, btn('🎲 Новая рулетка', roll, { className: g.over ? 'primary' : '' }), btn('↻ Переиграть эту пару', () => play(a, b, c)), btn('← В меню', menu)),
      h('p', { className: 'muted', textContent: 'Камера: тяните мышью — вращать, колесо — приблизить.' }),
    );
    hud.scrollTop = scroll;
  };
  g.onChange();
  hud.scrollTop = 0;
}

// прямая ссылка на пару: ?a=chess&b=mines
const query = new URLSearchParams(location.search);
const [qa, qb] = [query.get('a'), query.get('b')] as (GameId | null)[];
const known = (x: GameId | null): x is GameId => GAMES.some((g) => g.id === x);
if (known(qa) && known(qb) && qa !== qb) play(qa, qb, combo(qa, qb));
else menu();
