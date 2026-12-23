/** Морской бой + пасьянс / UNO / бункер. */
import { Sea, block, cross } from '../../logic/sea';
import { Klondike } from '../../logic/klondike';
import { Uno, UnoCard, UNO_NAMES } from '../../logic/uno';
import { Dossier, makeDossier } from '../../logic/dossier';
import { pick } from '../../logic/random';
import { Button, Game, Item } from '../core';
import { seaItems } from '../fields';
import { handItems, klondikeItems, label, pileItems } from '../views';

export abstract class SeaDuel extends Game {
  mine = new Sea();
  enemy = new Sea();
  protected started = false;

  /** залп по набору клеток; true — было попадание */
  protected volley(side: 0 | 1, cells: number[]): boolean {
    const sea = side ? this.mine : this.enemy;
    let hit = false, sunk = 0;
    for (const i of cells) {
      const r = sea.fire(i);
      if (r === 'hit' || r === 'sunk') hit = true;
      if (r === 'sunk') sunk++;
    }
    this.say(`${side ? 'Бот' : 'Вы'}: ${sunk ? 'корабль потоплен!' : hit ? 'попадание!' : 'мимо'}`);
    if (sea.allSunk) this.end(side, side ? 'Ваш флот уничтожен' : 'Вражеский флот на дне!');
    return hit;
  }

  protected abstract target(i: number): void;

  protected seas(): Item[] {
    return [
      ...seaItems(this.enemy, 'e', -8.5, 'Море бота', { reveal: !!this.over, on: (i) => this.act(() => { if (!this.enemy.shots[i]) this.target(i); })() }),
      ...seaItems(this.mine, 'm', 1.5, 'Ваш флот', { own: true }),
    ];
  }
  view() { return this.seas(); }
  override buttons(): Button[] {
    return this.started ? [] : [{ label: '🔀 Переставить корабли', onClick: this.act(() => this.mine.place()) }];
  }
  info() { return [`Кораблей: ваших ${this.mine.alive} · бота ${this.enemy.alive}`]; }
}

export class SeaPatience extends SeaDuel {
  k = new Klondike();
  bot = new Klondike();
  spent = [0, 0];
  actions = 3;
  weapon: 'shot' | 'cross' | 'block' = 'shot';

  private ammo(side: number) { return (side ? this.bot : this.k).total - this.spent[side]; }

  override startTurn(side: 0 | 1) { if (!side) { this.actions = 3; this.weapon = 'shot'; } }

  protected target(i: number) {
    this.started = true;
    const w = this.weapon;
    this.spent[0] += w === 'cross' ? 2 : w === 'block' ? 4 : 0;
    this.weapon = 'shot';
    const hit = this.volley(0, w === 'cross' ? cross(i) : w === 'block' ? block(i) : [i]);
    if (!this.over && !(hit && w === 'shot')) void this.endTurn();
  }

  botTurn() {
    for (let a = 0; a < 2; a++) this.bot.auto();
    if (this.bot.complete) return this.end(1, 'Бот собрал пасьянс');
    for (let n = 0; n < 12 && !this.over; n++) {
      const big = this.ammo(1) >= 4 ? block : this.ammo(1) >= 2 && Math.random() < 0.4 ? cross : null;
      if (big) this.spent[1] += big === block ? 4 : 2;
      const i = this.mine.aim();
      if (!this.volley(1, big ? big(i) : [i]) || big) break;
    }
  }

  override view(): Item[] {
    return [
      ...this.seas(),
      label('sl', 0, 5, `Ваш пасьянс · действий: ${this.actions}`, 5),
      ...klondikeItems(this.k, -2.85, 5.4, (spot) => this.act(() => {
        if (!this.actions) return this.say('Действия пасьянса на этот ход кончились — стреляйте');
        const r = this.k.click(spot);
        if (r !== 'none' && r !== 'select') this.actions--;
        if (this.k.complete) this.end(0, 'Пасьянс сошёлся!');
      })()),
    ];
  }
  override buttons(): Button[] {
    const w = (id: 'shot' | 'cross' | 'block', label: string, cost: number): Button => ({ label, active: this.weapon === id, disabled: this.ammo(0) < cost, onClick: this.act(() => { this.weapon = id; }) });
    return [w('shot', '• Выстрел', 0), w('cross', '✚ Крест (2 карты)', 2), w('block', '▦ Залп 3×3 (4 карты)', 4), ...super.buttons()];
  }
  override info() { return [...super.info(), `Боеприпасы из пасьянса: вы ${this.ammo(0)} · бот ${this.ammo(1)}`, `В «доме»: ${this.k.total}/28 · бот ${this.bot.total}/28`]; }
}

const shotsFor = (v: string) => (v === '⊘' || v === '⇄' || v === '+2' ? 2 : 1);

export class SeaUno extends SeaDuel {
  uno = new Uno(7);
  loaded: { left: number; shape: (i: number) => number[] } | null = null;

  private play(side: 0 | 1, c: UnoCard) {
    this.uno.play(side, c);
    const opp = side ? 0 : 1;
    if (c.v === '+2') this.uno.draw(opp, 2);
    if (c.v === '+4') this.uno.draw(opp, 4);
    this.say(`${side ? 'Бот' : 'Вы'}: карта ${c.v}`);
    if (!this.uno.hands[side].length) this.end(side, `${side ? 'Бот сбросил' : 'Вы сбросили'} все карты!`);
    const shape = c.v === '★' ? cross : c.v === '+4' ? block : (i: number) => [i];
    return { left: shotsFor(c.v), shape };
  }

  protected target(i: number) {
    if (!this.loaded) return this.say('Сначала зарядите пушку картой UNO');
    this.started = true;
    this.volley(0, this.loaded.shape(i));
    if (--this.loaded.left <= 0) {
      this.loaded = null;
      if (!this.over) void this.endTurn();
    }
  }

  botTurn() {
    const c = this.uno.botChoice(1);
    if (!c) { this.uno.draw(1); return this.say('Бот берёт карту'); }
    const gun = this.play(1, c);
    for (let k = 0; k < gun.left && !this.over; k++) this.volley(1, gun.shape(this.mine.aim()));
  }

  override view(): Item[] {
    return [
      ...this.seas(),
      ...handItems(this.uno, 0, 0, 5.6, !this.loaded && this.canAct ? (c) => this.act(() => {
        if (!this.loaded && this.uno.playable(c)) this.loaded = this.play(0, c);
      })() : undefined),
      ...handItems(this.uno, 1, 0, -6.2),
      ...pileItems(this.uno, 0, 0),
    ];
  }
  override buttons(): Button[] {
    return [{ label: '🂠 Взять карту (пропуск)', disabled: !!this.loaded, onClick: this.act(() => { this.uno.draw(0); void this.endTurn(); }) }, ...super.buttons()];
  }
  override info() {
    return [...super.info(), `Цвет: ${UNO_NAMES[this.uno.color]} · карт ${this.uno.hands[0].length} : ${this.uno.hands[1].length}`,
      this.loaded ? `🔫 Выстрелов: ${this.loaded.left}` : '★ — крест, +4 — залп 3×3, ⊘ ⇄ +2 — два выстрела'];
  }
}

const ROLES = [
  { job: 'Капитан', ability: '✚ Залп крестом' },
  { job: 'Снайпер', ability: '🎯 Второй выстрел' },
  { job: 'Радист', ability: '📡 Сонар 3×3' },
  { job: 'Врач', ability: '🩹 Починить палубу' },
  { job: 'Кок', ability: '▦ Супообстрел 3×3' },
];

export class SeaBunker extends SeaDuel {
  crews: Dossier[][] = [0, 1].map(() => ROLES.map((r) => ({ ...makeDossier(), job: r.job })));
  used = [new Set<number>(), new Set<number>()];
  armed: number | null = null;
  shots = 1;

  private ready(side: 0 | 1, k: number) {
    const sea = side ? this.enemy : this.mine;
    return !this.used[side].has(k) && !sea.sunk(sea.ships[k]);
  }
  override startTurn(side: 0 | 1) { if (!side) { this.shots = 1; this.armed = null; } }

  private done(hit: boolean) {
    if (this.over) return;
    if (!hit) this.shots--;
    if (this.shots <= 0) void this.endTurn();
  }

  protected target(i: number) {
    this.started = true;
    const role = this.armed;
    this.armed = null;
    if (role === null) return this.done(this.volley(0, [i]));
    this.used[0].add(role);
    if (ROLES[role].job === 'Радист') {
      const n = block(i).filter((c) => this.enemy.shipAt(c) && !this.enemy.shots[c]).length;
      return this.say(`📡 В квадрате 3×3 целых палуб: ${n}`);
    }
    this.volley(0, ROLES[role].job === 'Капитан' ? cross(i) : block(i));
    this.done(false);
  }

  private heal(sea: Sea): boolean {
    const s = sea.ships.find((s) => s.hits > 0 && !sea.sunk(s));
    if (!s) return false;
    sea.shots[s.cells.find((c) => sea.shots[c] === 'hit')!] = undefined;
    s.hits--;
    return true;
  }

  private use(k: number) {
    const job = ROLES[k].job;
    if (job === 'Снайпер') { this.used[0].add(k); this.shots++; return this.say('🎯 Снайпер даёт второй выстрел'); }
    if (job === 'Врач') {
      if (!this.heal(this.mine)) return this.say('Чинить нечего');
      this.used[0].add(k);
      return this.say('🩹 Палуба восстановлена');
    }
    this.armed = this.armed === k ? null : k;
  }

  botTurn() {
    let shots = 1;
    const ready = ROLES.map((_, k) => k).filter((k) => this.ready(1, k));
    if (ready.length && Math.random() < 0.3) {
      const k = pick(ready);
      const job = ROLES[k].job;
      if (job !== 'Радист' && (job !== 'Врач' || this.heal(this.enemy))) {
        this.used[1].add(k);
        this.say(`Бот: ${this.crews[1][k].name} (${job}) применяет способность`);
        if (job === 'Снайпер') shots++;
        if (job === 'Капитан' || job === 'Кок') { this.volley(1, (job === 'Кок' ? block : cross)(this.mine.aim())); return; }
      }
    }
    while (shots > 0 && !this.over) if (!this.volley(1, [this.mine.aim()])) shots--;
  }

  override view(): Item[] {
    const cards = (side: 0 | 1, x0: number): Item[] => ROLES.map((r, k) => {
      const sea = side ? this.enemy : this.mine;
      const sunk = sea.sunk(sea.ships[k]);
      const d = this.crews[side][k];
      const known = !side || sunk;
      return {
        key: `cr${side}${k}`, kind: 'card', x: x0 + k * 1.6, z: 5.4, w: 1.5, h: 1.7, ink: '#222',
        color: sunk ? '#777777' : this.used[side].has(k) ? '#c9c2ae' : '#f1ead8',
        text: known ? d.name : '???',
        sub: `${known ? d.job : 'экипаж'}\n${sea.ships[k].cells.length} палубы\n${sunk ? 'изгнан' : this.used[side].has(k) ? 'использован' : known ? 'готов' : ''}`,
        mark: !side && this.armed === k ? 'sel' : undefined,
        onClick: !side ? this.act(() => { if (this.ready(0, k)) this.use(k); }) : undefined,
      };
    });
    return [...this.seas(), ...cards(1, -8.2), ...cards(0, 1.8)];
  }
  override buttons(): Button[] {
    return [
      ...ROLES.map((r, k) => ({ label: `${this.crews[0][k].name}: ${r.ability}`, active: this.armed === k, disabled: !this.ready(0, k), onClick: this.act(() => this.use(k)) })),
      ...super.buttons(),
    ];
  }
  override info() { return [...super.info(), `Выстрелов в этом ходу: ${this.shots}`, 'Потопив корабль, вы выгоняете его члена экипажа из бункера']; }
}
