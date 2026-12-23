/** Карточные гибриды: пасьянс × UNO, пасьянс × бункер, UNO × бункер. */
import { Klondike } from '../../logic/klondike';
import { Uno, UnoCard, UNO_NAMES } from '../../logic/uno';
import { makeDossier } from '../../logic/dossier';
import { pick } from '../../logic/random';
import type { Side } from '../../logic/board';
import { Button, Game, Item } from '../core';
import { handItems, klondikeItems, label, personItems, Person, pileItems, unoCard } from '../views';

export class UnoPatience extends Game {
  uno = new Uno(0);
  cols: UnoCard[][][] = [[], []];
  sel: number | null = null;
  private playedThisTurn = 0;

  constructor() {
    super();
    for (const s of [0, 1] as const)
      for (let i = 0; i < 4; i++) {
        this.uno.draw(s, 4);
        this.cols[s].push(this.uno.hands[s].splice(0));
      }
  }

  private count(s: Side) { return this.cols[s].reduce((a, c) => a + c.length, 0); }
  private give(s: Side, n: number) {
    for (let i = 0; i < n; i++) {
      this.uno.draw(s, 1);
      [...this.cols[s]].sort((a, b) => a.length - b.length)[0].push(this.uno.hands[s].pop()!);
    }
  }
  private top(s: Side, i: number) { return this.cols[s][i].at(-1); }
  private canStack(c: UnoCard, onto: UnoCard | undefined) {
    if (!onto) return true;
    return /\d/.test(c.v) && /\d/.test(onto.v) && +onto.v === +c.v + 1 && onto.color !== c.color;
  }

  private play(s: Side, i: number) {
    const c = this.cols[s][i].pop()!;
    this.uno.play(s, c, this.bestColor(s));
    const opp: Side = s ? 0 : 1;
    if (c.v === '+2') this.give(opp, 2);
    if (c.v === '+4') this.give(opp, 4);
    if (c.v === '⊘' || c.v === '⇄') this.skip[opp]++;
    this.say(`${s ? 'Бот' : 'Вы'}: ${c.v}`);
    if (!this.count(s)) this.end(s, `${s ? 'Бот разложил' : 'Вы разложили'} весь пасьянс!`);
  }
  private bestColor(s: Side) {
    const n = [0, 0, 0, 0];
    this.cols[s].forEach((_, i) => { const t = this.top(s, i); if (t && t.color < 4) n[t.color]++; });
    return n.indexOf(Math.max(...n));
  }

  override startTurn(side: Side) { if (!side) this.playedThisTurn = 0; }

  private click(i: number) {
    const c = this.top(0, i);
    if (this.sel !== null && this.sel !== i) {
      const from = this.top(0, this.sel)!;
      if (this.canStack(from, c)) {
        this.cols[0][i].push(this.cols[0][this.sel].pop()!);
        this.sel = null;
        return;
      }
    }
    if (!c) return;
    if (this.uno.playable(c)) { this.sel = null; this.playedThisTurn++; this.play(0, i); }
    else this.sel = this.sel === i ? null : i;
  }

  botTurn() {
    for (let guard = 0; guard < 30 && !this.over; guard++) {
      const i = [0, 1, 2, 3].find((i) => { const t = this.top(1, i); return t && this.uno.playable(t); });
      if (i === undefined) {
        if (!guard) { this.give(1, 1); this.say('Бот берёт карту'); }
        return;
      }
      this.play(1, i);
    }
  }

  private finish() {
    this.sel = null;
    if (!this.playedThisTurn) { this.give(0, 1); this.say('Вы ничего не сыграли и берёте карту'); }
    void this.endTurn();
  }

  view(): Item[] {
    const out: Item[] = [...pileItems(this.uno, 0, 0), label('lb', -4.8, -3.4, 'Колонки бота', 3.5), label('lm', -4.8, 2.4, 'Ваши колонки', 3.5)];
    for (const s of [0, 1] as const)
      this.cols[s].forEach((col, i) => {
        const x = (i - 1.5) * 1.2, z0 = s ? -5 : 1.8;
        const on = s ? undefined : this.act(() => this.click(i));
        out.push({ key: `slot${s}${i}`, kind: 'card', x, z: z0, y: -0.04, w: 0.85, h: 1.25, color: '#33484a', onClick: on });
        col.forEach((c, k) => {
          const last = k === col.length - 1;
          out.push(unoCard(c, `u-${c.id}`, x, z0 + k * Math.min(0.42, 2.6 / col.length), { y: 0.02 + k * 0.025, type: 'stack', onClick: on, mark: !s && last ? (this.sel === i ? 'sel' : this.uno.playable(c) ? 'move' : undefined) : undefined }));
        });
      });
    return out;
  }
  override buttons(): Button[] { return [{ label: 'Закончить ход (без сыгранных карт — +1)', onClick: this.act(() => this.finish()) }]; }
  info() {
    return [`Цвет: ${UNO_NAMES[this.uno.color]}`, `Осталось карт: вы ${this.count(0)} · бот ${this.count(1)}`,
      'За ход можно сыграть все подходящие верхние карты', 'Перекладывать: на число на 1 больше другого цвета или на пустое место'];
  }
}

const team = (s: number): Person[] => [...Array(4).keys()].map((i) => {
  const d = makeDossier();
  const hp = Math.max(1, Math.min(4, 1 + Math.floor(d.score / 4)));
  return { ...d, id: `h${s}${i}`, hp, max: hp };
});
const living = (t: Person[]) => t.filter((p) => p.hp > 0);
const weakest = (t: Person[]) => living(t).sort((a, b) => a.hp - b.hp)[0];

export class PatienceBunker extends Game {
  k = new Klondike();
  bot = new Klondike();
  teams = [team(0), team(1)];
  spent = [0, 0];
  actions = 3;

  private round = 1;
  private points(s: number) { return (s ? this.bot : this.k).total - this.spent[s]; }
  override startTurn(side: Side) {
    if (side) return;
    this.actions = 3;
    if (++this.round <= 40) return;
    // пасьянс может не сойтись ни у кого — тогда считаем оставшиеся ♥
    const [a, b] = this.teams.map((t) => t.reduce((n, p) => n + p.hp, 0));
    this.end(a === b ? null : a > b ? 0 : 1, `Время вышло. Жизней в командах: ${a} : ${b}`);
  }

  private argue(s: Side, p: Person) {
    this.spent[s] += 2;
    p.hp--;
    this.say(`${s ? 'Бот' : 'Вы'}: довод против «${p.name}, ${p.job}»${p.hp ? '' : ' — изгнан!'}`);
    if (!living(this.teams[s ? 0 : 1]).length) this.end(s, s ? 'Вашу команду выгнали из бункера' : 'Соперник изгнан из бункера!');
  }

  botTurn() {
    for (let i = 0; i < 2; i++) this.bot.auto();
    while (this.points(1) >= 2 && !this.over) this.argue(1, weakest(this.teams[0]));
    if (this.bot.complete) this.end(1, 'Бот собрал пасьянс');
  }

  view(): Item[] {
    return [
      ...personItems(this.teams[1], 1, -2.55, -4.4, { on: (p) => this.act(() => {
        if (this.points(0) < 2) return this.say('Нужно 2 очка доводов (карты в «доме»)');
        this.argue(0, p);
      })() }),
      ...klondikeItems(this.k, -2.85, -1.6, (spot) => this.act(() => {
        if (!this.actions) return this.say('Действия кончились — завершите ход');
        const r = this.k.click(spot);
        if (r !== 'none' && r !== 'select') this.actions--;
        if (this.k.complete) this.end(0, 'Пасьянс сошёлся!');
      })()),
      ...personItems(this.teams[0], 0, -2.55, 4.7, {}),
    ];
  }
  override buttons(): Button[] { return [{ label: 'Закончить ход', onClick: this.act(() => void this.endTurn()) }]; }
  info() { return [`Очки доводов: ${this.points(0)} (бот ${this.points(1)})`, `Действий пасьянса: ${this.actions} · раунд ${this.round}/40`, '1 карта в «дом» = 1 очко. Клик по жителю бота: 2 очка = −1 ♥']; }
}

export class UnoBunker extends Game {
  uno = new Uno(7);
  teams = [team(0), team(1)];
  weak: number[][] = [0, 1].map(() => [0, 1, 2, 3].map(() => pick([0, 1, 2, 3])));
  target = 0;

  private argue(s: Side, c: UnoCard, i: number) {
    const opp: Side = s ? 0 : 1;
    const foe = this.teams[opp];
    const victim = foe[i]?.hp > 0 ? foe[i] : weakest(foe);
    this.uno.play(s, c);
    let dmg = 0;
    if (c.color < 4 && this.weak[opp][foe.indexOf(victim)] === c.color) dmg = 1;
    if (c.v === '+2') { dmg += 1; this.uno.draw(opp, 2); }
    if (c.v === '+4') { dmg += 3; this.uno.draw(opp, 4); }
    if (c.v === '★') dmg = 1;
    if (c.v === '⊘') this.skip[opp]++;
    if (c.v === '⇄') { const w = weakest(this.teams[s]); if (w.hp < w.max) w.hp++; dmg += 1; }
    victim.hp = Math.max(0, victim.hp - dmg);
    this.say(`${s ? 'Бот' : 'Вы'}: ${c.v}${dmg ? ` → ${victim.name} −${dmg}♥` : ''}${victim.hp ? '' : ' (изгнан)'}`);
    if (!this.uno.hands[s].length && living(foe).length) {
      const out = victim.hp > 0 ? victim : weakest(foe);
      out.hp = 0;
      this.say(`UNO-аут! ${out.name} изгнан, новая раздача`);
      this.uno.draw(s, 7);
    }
    if (!living(foe).length) this.end(s, s ? 'Вашу команду выгнали из бункера' : 'Соперник изгнан из бункера!');
  }

  botTurn() {
    const c = this.uno.botChoice(1);
    if (!c) { this.uno.draw(1); return this.say('Бот берёт карту'); }
    const t = this.teams[0];
    const match = t.findIndex((p, i) => p.hp > 0 && this.weak[0][i] === c.color);
    this.argue(1, c, match >= 0 ? match : t.indexOf(weakest(t)));
  }

  view(): Item[] {
    if (!(this.teams[1][this.target].hp > 0)) this.target = Math.max(0, this.teams[1].findIndex((p) => p.hp > 0));
    const sub = (s: number) => (p: Person) => `${p.job}\n${'♥'.repeat(p.hp)}\nслаб: ${UNO_NAMES[this.weak[s][this.teams[s].indexOf(p)]]}`;
    return [
      ...personItems(this.teams[1], 1, -2.55, -4.4, { selected: this.teams[1][this.target].id, sub: sub(1), on: (p) => this.act(() => { this.target = this.teams[1].indexOf(p); })() }),
      ...pileItems(this.uno, 0, -0.6),
      ...personItems(this.teams[0], 0, -2.55, 1.5, { sub: sub(0) }),
      ...handItems(this.uno, 0, 0, 5, this.canAct ? (c) => this.act(() => {
        if (!this.uno.playable(c)) return;
        this.argue(0, c, this.target);
        void this.endTurn();
      })() : undefined),
      ...handItems(this.uno, 1, 0, -6.2),
    ];
  }
  override buttons(): Button[] { return [{ label: '🂠 Взять карту (пропуск)', onClick: this.act(() => { this.uno.draw(0); void this.endTurn(); }) }]; }
  info() {
    return [`Цвет: ${UNO_NAMES[this.uno.color]}`, `Карт: вы ${this.uno.hands[0].length} · бот ${this.uno.hands[1].length}`,
      'Выберите жертву кликом. Карта цвета её слабости: −1♥', '+2: −1♥ · +4: −3♥ · ★: −1♥ · ⊘: пропуск · ⇄: −1♥ и лечит своего'];
  }
}
