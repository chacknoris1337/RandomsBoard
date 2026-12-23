/** Комбинации вокруг сапёрного поля (+ пасьянс / UNO / бункер) и «морской сапёр». */
import { Minefield } from '../../logic/minefield';
import { Sea, around } from '../../logic/sea';
import { Card, RANKS, SUITS, isRed, rankName } from '../../logic/klondike';
import { Uno, UnoCard, UNO_NAMES } from '../../logic/uno';
import { makeDossier } from '../../logic/dossier';
import { pick, shuffle } from '../../logic/random';
import { Button, Game, Item } from '../core';
import { fieldItems, seaItems } from '../fields';
import { handItems, label, personItems, Person, pileItems } from '../views';

export class SeaSweeper extends Game {
  mine = new Sea();
  enemy = new Sea();
  private started = false;

  private shoot(sea: Sea, i: number) {
    const r = sea.fire(i);
    if (r === 'miss' && !sea.adjacent(i)) {
      // как в сапёре: «ноль» раскрывает всю пустоту вокруг
      const stack = [i], seen = new Set([i]);
      while (stack.length) {
        const j = stack.pop()!;
        for (const k of around(j)) {
          if (seen.has(k) || sea.shipAt(k)) continue;
          seen.add(k);
          sea.shots[k] ??= 'miss';
          if (!sea.adjacent(k)) stack.push(k);
        }
      }
    }
    return r;
  }

  private click(i: number) {
    const r = this.shoot(this.enemy, i);
    if (r === 'repeat') return;
    this.started = true;
    this.say(r === 'miss' ? `Мимо. Палуб рядом: ${this.enemy.adjacent(i)}` : r === 'sunk' ? 'Корабль потоплен!' : 'Ранил! Стреляйте ещё');
    if (this.enemy.allSunk) return this.end(0, 'Вражеский флот на дне!');
    if (r === 'miss') void this.endTurn();
  }

  botTurn() {
    for (let k = 0; k < 20 && !this.over; k++) {
      const r = this.shoot(this.mine, this.mine.aim(true));
      this.say(`Бот: ${r === 'miss' ? 'мимо' : r === 'sunk' ? 'потопил ваш корабль' : 'попал'}`);
      if (this.mine.allSunk) return this.end(1, 'Ваш флот уничтожен');
      if (r === 'miss') break;
    }
  }

  view() {
    return [
      ...seaItems(this.enemy, 'e', -8.5, 'Море бота', { numbers: true, reveal: !!this.over, on: (i) => this.act(() => this.click(i))() }),
      ...seaItems(this.mine, 'm', 1.5, 'Ваш флот', { own: true, numbers: true }),
    ];
  }
  override buttons(): Button[] {
    return this.started ? [] : [{ label: '🔀 Переставить корабли', onClick: this.act(() => this.mine.place()) }];
  }
  info() { return [`Кораблей: ваших ${this.mine.alive} · бота ${this.enemy.alive}`, 'Цифра на промахе — сколько палуб в соседних клетках']; }
}

export class PatienceSweeper extends Game {
  field = new Minefield(8, 11);
  cards = new Map<number, Card>();
  found = [0, 0, 0, 0];
  reserve: Card[] = [];
  score = [0, 0];
  flagging = false;

  constructor() {
    super();
    const deck: Card[] = [];
    for (let suit = 0; suit < 4; suit++) for (let rank = 1; rank <= RANKS; rank++) deck.push({ id: suit * 10 + rank, suit, rank });
    const safe = shuffle([...this.field.mine.keys()].filter((i) => !this.field.mine[i]));
    shuffle(deck).forEach((c, k) => this.cards.set(safe[k], c));
  }

  private cascade(side: 0 | 1) {
    for (;;) {
      const i = this.reserve.findIndex((c) => this.found[c.suit] === c.rank - 1);
      if (i < 0) break;
      const [c] = this.reserve.splice(i, 1);
      this.found[c.suit]++;
      this.score[side]++;
      this.say(`${side ? 'Бот' : 'Вы'}: ${rankName(c.rank)}${SUITS[c.suit]} в дом (+1)`);
    }
  }

  private open(side: 0 | 1, i: number) {
    const r = this.field.reveal(i);
    if (r.boom) {
      this.score[side] = Math.max(0, this.score[side] - 2);
      this.say(`💥 ${side ? 'Бот' : 'Вы'} на мине: −2 очка`);
    }
    for (const j of r.opened) {
      const c = this.cards.get(j);
      if (c) this.reserve.push(c);
      this.cards.delete(j);
    }
    this.cascade(side);
    this.check();
  }

  private check() {
    const total = this.found.reduce((a, b) => a + b, 0);
    if (this.score[0] >= 15) return this.end(0, 'Вы собрали большую часть колоды!');
    if (this.score[1] >= 15) return this.end(1, 'Бот собрал большую часть колоды');
    if (this.field.left && total < 28) return;
    const [a, b] = this.score;
    this.end(a === b ? null : a > b ? 0 : 1, `Итог: ${a} : ${b}`);
  }

  private click(i: number) {
    if (!this.field.closed(i)) return;
    if (this.flagging) {
      this.flagging = false;
      if (this.field.mine[i]) {
        this.field.flag[i] = true;
        this.score[0]++;
        this.say('⚑ Верный флаг: +1 очко');
        this.check();
      } else this.say('Здесь нет мины — ход потерян');
    } else this.open(0, i);
    void this.endTurn();
  }

  botTurn() {
    const s = this.field.solve();
    if (s.i < 0) return this.check();
    if (s.mine) {
      this.field.flag[s.i] = true;
      this.score[1]++;
      this.say('Бот ставит верный флаг: +1');
      this.check();
    } else this.open(1, s.i);
  }

  view(): Item[] {
    const card = (c: Card, x: number, z: number): Item => ({ key: `c${c.id}`, kind: 'card', x, z, w: 0.85, h: 1.15, text: rankName(c.rank) + SUITS[c.suit], color: '#f7f3e8', ink: isRed(c.suit) ? '#c62828' : '#1c1c28' });
    return [
      ...fieldItems(this.field, (i) => this.act(() => this.click(i))(), undefined, !!this.over),
      label('l1', 7.2, -3.7, 'Дом (общий)', 4),
      ...this.found.map((r, s) => (r ? card({ id: s * 10 + r, suit: s, rank: r }, 5.7 + s, -2.6) : ({ key: `slot${s}`, kind: 'card', x: 5.7 + s, z: -2.6, w: 0.85, h: 1.15, text: SUITS[s], color: '#3d5a52', ink: '#cfe' }) as Item)),
      label('l2', 7.2, -1.1, 'Резерв: ждёт своей очереди', 4.6),
      ...this.reserve.map((c, k) => card(c, 5.7 + (k % 4), Math.floor(k / 4) * 1.25)),
    ];
  }
  override buttons(): Button[] {
    return [{ label: '⚑ Поставить флаг', active: this.flagging, onClick: this.act(() => { this.flagging = !this.flagging; }) }];
  }
  info() { return [`Очки: вы ${this.score[0]} · бот ${this.score[1]} (нужно 15)`, `Безопасных клеток: ${this.field.left}`]; }
}

export class UnoSweeper extends Game {
  field = new Minefield(9, 14);
  uno = new Uno(7);
  pending: 'open' | 'scan' | null = null;

  private effects(side: 0 | 1, c: UnoCard) {
    this.uno.play(side, c);
    const opp = side ? 0 : 1;
    this.say(`${side ? 'Бот' : 'Вы'}: карта ${c.v}`);
    if (c.v === '⊘' || c.v === '⇄') this.skip[opp]++;
    if (c.v === '+2') this.uno.draw(opp, 2);
    if (c.v === '+4') this.uno.draw(opp, 4);
    return c.color === 4 ? ('scan' as const) : ('open' as const);
  }

  private resolve(side: 0 | 1, i: number, mode: 'open' | 'scan') {
    if (mode === 'scan' && this.field.mine[i]) {
      this.field.flag[i] = true;
      this.say('📡 Сканер нашёл мину');
    } else if (this.field.reveal(i).boom) {
      this.uno.draw(side, 3);
      this.say(`💥 ${side ? 'Бот' : 'Вы'} взрываетесь: +3 карты`);
    }
    const n = this.uno.hands.map((h) => h.length);
    if (!n[side]) return this.end(side, `${side ? 'Бот сбросил' : 'Вы сбросили'} все карты!`);
    if (!this.field.left) return this.end(n[0] === n[1] ? null : n[0] < n[1] ? 0 : 1, `Поле разминировано. Карт: ${n[0]} : ${n[1]}`);
  }

  botTurn() {
    const c = this.uno.botChoice(1);
    if (!c) { this.uno.draw(1); return this.say('Бот берёт карту'); }
    const mode = this.effects(1, c);
    let s = this.field.solve();
    while (s.mine) {
      this.field.flag[s.i] = true;
      s = this.field.solve();
    }
    this.resolve(1, s.i, mode);
  }

  view(): Item[] {
    return [
      ...fieldItems(this.field, (i) => this.act(() => {
        if (!this.pending) return this.say('Сначала сыграйте карту UNO');
        if (!this.field.closed(i)) return;
        const mode = this.pending;
        this.pending = null;
        this.resolve(0, i, mode);
        void this.endTurn();
      })(), undefined, !!this.over),
      ...handItems(this.uno, 0, 0, 5.9, !this.pending && this.canAct ? (c) => this.act(() => {
        if (!this.pending && this.uno.playable(c)) this.pending = this.effects(0, c);
      })() : undefined),
      ...handItems(this.uno, 1, 0, -5.9),
      ...pileItems(this.uno, -6, 0),
    ];
  }
  override buttons(): Button[] {
    return [{ label: '🂠 Взять карту (пропуск)', disabled: !!this.pending, onClick: this.act(() => { this.uno.draw(0); void this.endTurn(); }) }];
  }
  info() {
    return [`Цвет: ${UNO_NAMES[this.uno.color]}`, `Карт: вы ${this.uno.hands[0].length} · бот ${this.uno.hands[1].length}`,
      this.pending === 'scan' ? '📡 Сканируйте клетку (без взрыва)' : this.pending ? 'Откройте клетку поля' : 'Сыграйте карту'];
  }
}

export class BunkerSweeper extends Game {
  field = new Minefield(9, 12);
  teams: Person[][];
  supplies = [0, 0];
  scout: string | null = null;
  sapperUsed = new Set<string>();

  constructor() {
    super();
    this.teams = [0, 1].map((s) => [...Array(4).keys()].map((i) => ({ ...makeDossier(), id: `h${s}${i}`, hp: 1, max: 1 })));
    for (const t of this.teams) pick(t).job = 'Сапёр';
  }

  private alive(s: number) { return this.teams[s].filter((p) => p.hp > 0); }

  private open(side: 0 | 1, i: number, who: Person) {
    const r = this.field.reveal(i);
    if (r.boom) {
      if (who.job === 'Сапёр' && !this.sapperUsed.has(who.id)) {
        this.sapperUsed.add(who.id);
        this.say(`🧰 ${who.name} обезвреживает мину`);
      } else {
        who.hp = 0;
        this.say(`💥 ${who.name} подорвался`);
      }
    } else this.supplies[side] += Math.min(3, r.opened.length);
    this.check();
  }

  private expel(side: 0 | 1, p: Person) {
    this.supplies[side] -= 6;
    p.hp = 0;
    this.say(`🚪 ${side ? 'Бот изгоняет' : 'Вы изгоняете'}: ${p.name} (${p.job})`);
    this.check();
  }

  private check() {
    if (!this.alive(1).length) return this.end(0, 'В бункере не осталось чужих!');
    if (!this.alive(0).length) return this.end(1, 'Вашу команду выгнали');
    if (!this.field.left) {
      const a = this.alive(0).length, b = this.alive(1).length;
      this.end(a === b ? null : a > b ? 0 : 1, `Поле разминировано. Выжило ${a} : ${b}`);
    }
  }

  botTurn() {
    if (this.supplies[1] >= 6) this.expel(1, this.alive(0).find((p) => p.job === 'Сапёр') ?? pick(this.alive(0)));
    if (this.over) return;
    let s = this.field.solve();
    while (s.mine) {
      this.field.flag[s.i] = true;
      s = this.field.solve();
    }
    if (s.i >= 0) this.open(1, s.i, pick(this.alive(1)));
  }

  view(): Item[] {
    const scout = this.teams[0].find((p) => p.id === this.scout && p.hp > 0) ?? this.alive(0)[0];
    return [
      ...fieldItems(this.field, (i) => this.act(() => {
        if (!this.field.closed(i) || !scout) return;
        this.open(0, i, scout);
        void this.endTurn();
      })(), undefined, !!this.over),
      ...personItems(this.teams[1], 1, -2.55, -7.4, { hidden: true, on: (p) => this.act(() => {
        if (this.supplies[0] < 6) return this.say('Нужно 6 припасов, чтобы изгнать');
        this.expel(0, p);
      })() }),
      ...personItems(this.teams[0], 0, -2.55, 5.3, { selected: scout?.id, on: (p) => this.act(() => { this.scout = p.id; })() }),
    ];
  }
  info() { return [`Припасы: вы ${this.supplies[0]} · бот ${this.supplies[1]} (6 = изгнание)`, 'Разведчик выбирается кликом по вашему жителю']; }
}
