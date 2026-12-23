/** Пять «добавок», которые можно наложить на шахматы или шашки. */
import { Move, Side, colOf, inside, newPiece, rowOf, sq } from '../logic/board';
import { inCheck } from '../logic/chess';
import { dark } from '../logic/checkers';
import { Klondike } from '../logic/klondike';
import { Uno, UnoCard, UNO_NAMES } from '../logic/uno';
import { Dossier, describe, makeDossier } from '../logic/dossier';
import { pick, shuffle } from '../logic/random';
import { Addon, BoardMode, summonOrder, xOf, zOf } from './boardMode';
import type { Item } from './core';
import { handItems, klondikeItems, label, pileItems } from './views';

const range = (n: number) => [...Array(n).keys()];

export function minesAddon(): Addon {
  const mines = new Set<number>();
  const known = new Map<number, 'mine' | 'safe'>();
  let scans = 1, turns = 0, scanning = false;
  const around = (s: number) => {
    let n = 0;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && inside(rowOf(s) + dr, colOf(s) + dc) && mines.has(sq(rowOf(s) + dr, colOf(s) + dc))) n++;
    return n;
  };
  return {
    setup(g) {
      const free = range(64).filter((s) => !g.cells[s] && rowOf(s) >= 2 && rowOf(s) <= 5 && (g.kind === 'chess' || dark(rowOf(s), colOf(s))));
      shuffle(free).slice(0, g.kind === 'chess' ? 7 : 3).forEach((s) => mines.add(s));
    },
    startTurn(_g, side) {
      scanning = false;
      if (side === 0 && ++turns % 3 === 0) scans++;
    },
    click(g, s) {
      if (!scanning) return false;
      scanning = false;
      scans--;
      known.set(s, mines.has(s) ? 'mine' : 'safe');
      g.say(mines.has(s) ? '📡 Сканер: там мина!' : `📡 Сканер: чисто, мин рядом: ${around(s)}`);
      return true;
    },
    moved(g, side, m) {
      for (const s of m.path) {
        known.set(s, 'safe');
        if (!mines.delete(s)) continue;
        const p = g.cells[m.to]!;
        if (p.type === 'k') g.say(`${side ? 'Король бота' : 'Ваш король'} разминировал клетку`);
        else {
          g.cells[m.to] = null;
          g.say(`💥 ${side ? 'Фигура бота' : 'Ваша фигура'} подорвалась на мине`);
        }
        break;
      }
    },
    botAvoid: (_g, m) => known.get(m.to) === 'mine',
    tile(_g, s) {
      const k = known.get(s);
      if (!k) return;
      if (k === 'mine' && mines.has(s)) return { text: '✹', ink: '#c00', color: '#ff9c8a' };
      const n = around(s);
      return n ? { text: String(n), ink: ['', '#1442c8', '#0a6b24', '#c4161c', '#4b1681'][Math.min(n, 4)] } : undefined;
    },
    buttons: (g) => [{ label: `📡 Сканер мин (${scans})`, active: scanning, disabled: !scans, onClick: g.act(() => { scanning = !scanning; }) }],
    info: () => [`Мин на поле: ${mines.size}`],
  };
}

export function solitaireAddon(): Addon {
  const mine = new Klondike(), bot = new Klondike();
  const rewards = [0, 0], given = [0, 0], summoned = [0, 0];
  let actions = 2;
  const spawnType = (g: BoardMode, side: Side) => (g.kind === 'checkers' ? 'man' : summonOrder[summoned[side] % summonOrder.length]);
  const zone = (g: BoardMode, side: Side) =>
    range(64).filter((s) => !g.cells[s] && (side ? rowOf(s) >= 6 : rowOf(s) <= 1) && (g.kind === 'chess' || dark(rowOf(s), colOf(s))));
  const credit = (g: BoardMode, side: Side, k: Klondike) => {
    while (k.total >= (given[side] + 1) * 3) {
      given[side]++;
      rewards[side]++;
      g.say(side ? 'Бот получил подкрепление' : '🎺 Подкрепление! Кликните пустую клетку на своих двух рядах');
    }
    if (k.complete) g.end(side, 'Пасьянс сошёлся!');
  };
  const summon = (g: BoardMode, side: Side, s: number) => {
    g.cells[s] = newPiece(spawnType(g, side), side);
    summoned[side]++;
    rewards[side]--;
  };
  return {
    startTurn(_g, side) { if (side === 0) actions = 2; },
    click(g, s) {
      if (!rewards[0] || !zone(g, 0).includes(s)) return false;
      summon(g, 0, s);
      return true;
    },
    botPre(g) {
      credit(g, 1, (bot.auto(), bot));
      const free = zone(g, 1);
      if (rewards[1] && free.length) summon(g, 1, pick(free));
    },
    tile: (g, s) => (rewards[0] && g.turn === 0 && zone(g, 0).includes(s) ? { mark: 'aim' } : undefined),
    items: (g) => [
      label('sol-l', 8.2, -4.4, `Пасьянс · действий: ${actions}`, 5),
      ...klondikeItems(mine, 5.2, -4, (spot) =>
        g.act(() => {
          if (!actions) return g.say('Действия пасьянса на этот ход кончились');
          const r = mine.click(spot);
          if (r !== 'none' && r !== 'select') actions--;
          credit(g, 0, mine);
        })()),
    ],
    info: () => [`В «доме»: вы ${mine.total}/28 · бот ${bot.total}/28`, 'Каждые 3 карты в доме = новая фигура'],
  };
}

export function seaAddon(): Addon {
  let ammo = 1, turns = 0, botTurns = 0, aiming = false;
  const pegs = new Map<number, boolean>();
  const lit = new Set<number>();
  const fire = (g: BoardMode, side: Side, s: number) => {
    const p = g.cells[s];
    const hit = !!p && p.side !== side && p.type !== 'k';
    if (hit) g.cells[s] = null;
    pegs.set(s, hit);
    if (p?.type === 'k' && p.side !== side) g.say('🎯 Там король — он в блиндаже и уцелел');
    else g.say(`${side ? 'Бот' : 'Вы'}: залп — ${hit ? 'ПОПАДАНИЕ!' : 'мимо'}`);
    g.resolve(side);
  };
  return {
    fog: true,
    visible: (g, s) => !!g.over || lit.has(s) || g.near(0, s),
    startTurn(_g, side) {
      aiming = false;
      if (side === 0) {
        lit.clear();
        if (++turns % 3 === 0) ammo++;
      }
    },
    click(g, s) {
      if (!aiming) return false;
      if (g.cells[s]?.side === 0) return true;
      aiming = false;
      ammo--;
      lit.add(s);
      fire(g, 0, s);
      return true;
    },
    botPre(g) {
      if (++botTurns % 4) return;
      const targets = range(64).filter((s) => g.cells[s]?.side === 0 && g.cells[s]!.type !== 'k' && g.near(1, s));
      const misses = range(64).filter((s) => !g.cells[s]);
      fire(g, 1, targets.length && Math.random() < 0.4 ? pick(targets) : pick(misses));
    },
    items: () => [...pegs].map(([s, hit]): Item => ({ key: `peg${s}`, kind: 'peg', x: xOf(s) + 0.33, z: zOf(s) + 0.33, color: hit ? '#e53935' : '#f5f5f5' })),
    buttons: (g) => [{ label: `💣 Залп по клетке (${ammo})`, active: aiming, disabled: !ammo, onClick: g.act(() => { aiming = !aiming; }) }],
    info: () => ['Туман войны: видно на 2 клетки вокруг ваших фигур', 'Мата нет — нужно взять короля'],
  };
}

export function unoAddon(): Addon {
  const uno = new Uno(7);
  let played = false;
  let tele: null | { from: number | null } = null;
  const colorLine = () => `Цвет на столе: ${UNO_NAMES[uno.color]}`;
  /** куда можно телепортировать, не подставив своего короля */
  const teleportOk = (g: BoardMode, side: Side, from: number, to: number) => {
    const p = g.cells[from];
    if (!p || p.side !== side || p.type === 'k' || g.cells[to]) return false;
    if ((p.type === 'man' || p.type === 'dama') && !dark(rowOf(to), colOf(to))) return false;
    if (p.type === 'p' && (rowOf(to) === 0 || rowOf(to) === 7)) return false;
    if (g.kind === 'checkers') return rowOf(to) !== (side ? 0 : 7) || p.type === 'dama';
    const b = g.cells.slice();
    b[to] = p;
    b[from] = null;
    return !inCheck(b, side);
  };
  const play = (g: BoardMode, side: Side, c: UnoCard) => {
    uno.play(side, c);
    const opp: Side = side ? 0 : 1;
    const who = side ? 'Бот' : 'Вы';
    g.say(`${who}: карта ${c.v}`);
    if (!uno.hands[side].length) return g.end(side, `${side ? 'Бот сбросил' : 'Вы сбросили'} все карты UNO!`);
    if (c.v === '⊘' || c.v === '⇄') g.skip[opp]++;
    if (c.v === '+2') uno.draw(opp, 2);
    if (c.v === '+4') uno.draw(opp, 4);
  };
  return {
    startTurn(_g, side) { if (side === 0) { played = false; tele = null; } },
    blocked: () => (played ? null : 'Сначала сыграйте карту UNO или возьмите из колоды'),
    click(g, s) {
      if (!tele) return false;
      if (g.cells[s]?.side === 0) tele.from = s;
      else if (tele.from !== null && teleportOk(g, 0, tele.from, s)) {
        g.cells[s] = g.cells[tele.from];
        g.cells[tele.from] = null;
        tele = null;
        g.say('✨ Телепорт!');
        g.resolve(0);
      }
      return true;
    },
    tile: (g, s) => (tele && tele.from !== null ? (s === tele.from ? { mark: 'sel' } : teleportOk(g, 0, tele.from, s) ? { mark: 'aim' } : undefined) : undefined),
    botPre(g) {
      const c = uno.botChoice(1);
      if (!c) { uno.draw(1); g.say('Бот берёт карту'); return; }
      play(g, 1, c);
      if (g.over || c.color !== 4) return;
      // дикая карта: бот переносит фигуру поближе к центру
      const own = shuffle(range(64).filter((s) => g.cells[s]?.side === 1));
      for (const from of own) {
        const to = [27, 28, 35, 36, 42, 45, 18, 21].find((t) => rowOf(t) >= 4 && teleportOk(g, 1, from, t));
        if (to === undefined || rowOf(from) < 6) continue;
        g.cells[to] = g.cells[from];
        g.cells[from] = null;
        g.say('Бот телепортирует фигуру');
        break;
      }
      g.resolve(1);
    },
    items: (g) => [
      ...handItems(uno, 0, 0, 5.4, !played && g.canAct ? (c) => g.act(() => {
        if (played || !uno.playable(c)) return;
        played = true;
        play(g, 0, c);
        if (c.color === 4) tele = { from: null };
      })() : undefined),
      ...handItems(uno, 1, 0, -5.4),
      ...pileItems(uno, -5.4, 0),
    ],
    buttons: (g) => [
      { label: '🂠 Взять карту UNO', disabled: played, onClick: g.act(() => { uno.draw(0); played = true; }) },
      ...(tele ? [{ label: 'Не телепортировать', onClick: g.act(() => { tele = null; }) }] : []),
    ],
    info: () => [colorLine(), `Карт: вы ${uno.hands[0].length} · бот ${uno.hands[1].length}`, ...(tele ? ['✨ Выберите свою фигуру, затем пустую клетку'] : [])],
  };
}

export function bunkerAddon(): Addon {
  const files = new Map<number, Dossier>();
  const exposed = new Set<number>();
  let turns = 0, vote = false;
  let peek = '';
  const file = (id: number) => files.get(id) ?? files.set(id, makeDossier()).get(id)!;
  const candidates = (g: BoardMode, side: Side) => range(64).filter((s) => g.cells[s]?.side === side && g.cells[s]!.type !== 'k');
  return {
    startTurn(g, side) {
      if (side === 0 && ++turns % 4 === 0 && candidates(g, 1).length && candidates(g, 0).length) {
        vote = true;
        g.say('📢 Собрание бункера! Выдвиньте фигуру бота на изгнание');
      }
    },
    blocked: () => (vote ? 'Идёт собрание: сначала выберите фигуру бота' : null),
    click(g, s) {
      const p = g.cells[s];
      if (p && p.type !== 'k') {
        const d = file(p.id);
        peek = p.side === 0 || exposed.has(p.id) ? describe(d) : `${d.name}: ${d.job}, остальное скрыто`;
      }
      if (!vote) return false;
      if (!p || p.side !== 1 || p.type === 'k') return true;
      vote = false;
      const jobScore = (i: number) => file(g.cells[i]!.id).score + Math.random() * 6;
      const mine = candidates(g, 0).map((i) => [i, jobScore(i)]).sort((a, b) => a[1] - b[1])[0][0];
      const a = g.cells[s]!, b = g.cells[mine]!;
      exposed.add(a.id).add(b.id);
      g.say(`Ваш кандидат — ${describe(file(a.id))}`);
      g.say(`Кандидат бота — ${describe(file(b.id))}`);
      const diff = file(a.id).score - file(b.id).score;
      if (diff === 0) g.say('Голоса разделились — оба остаются');
      else {
        const out = diff < 0 ? s : mine;
        g.say(`🚪 Изгнан(а) ${file(g.cells[out]!.id).name} — ${diff < 0 ? 'фигура бота' : 'ваша фигура'}`);
        g.cells[out] = null;
        g.resolve(0);
      }
      return true;
    },
    tile: (g, s) => (vote && g.cells[s]?.side === 1 && g.cells[s]!.type !== 'k' ? { mark: 'aim' } : undefined),
    info: () => [`До собрания: ${vote ? 'идёт сейчас!' : 4 - (turns % 4)}`, 'Из двух кандидатов уходит тот, чья польза меньше', ...(peek ? [`📋 ${peek}`] : [])],
  };
}
