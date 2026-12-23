import { pick, rand, shuffle } from './random';
import type { Side } from './board';

export const UNO_COLORS = ['#d8392f', '#2f9e4f', '#2866c9', '#e0a812'];
export const UNO_NAMES = ['красный', 'зелёный', 'синий', 'жёлтый'];
export type UnoValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '⊘' | '⇄' | '+2' | '★' | '+4';
export interface UnoCard { id: number; color: number; v: UnoValue } // color 4 = дикая

export class Uno {
  hands: UnoCard[][] = [[], []];
  top: UnoCard;
  color: number;
  private nextId = 1;
  private deck: UnoCard[] = [];

  constructor(handSize = 7) {
    this.top = this.fresh();
    while (this.top.color === 4 || !/\d/.test(this.top.v)) this.top = this.fresh();
    this.color = this.top.color;
    this.draw(0, handSize);
    this.draw(1, handSize);
  }

  private fresh(): UnoCard {
    if (!this.deck.length) {
      const cards: Omit<UnoCard, 'id'>[] = [];
      for (let color = 0; color < 4; color++)
        for (const v of ['0', '1', '1', '2', '2', '3', '3', '4', '4', '5', '5', '6', '6', '7', '7', '8', '8', '9', '9', '⊘', '⇄', '+2'] as UnoValue[])
          cards.push({ color, v });
      for (let i = 0; i < 3; i++) cards.push({ color: 4, v: '★' }, { color: 4, v: '+4' });
      this.deck = shuffle(cards).map((c) => ({ ...c, id: this.nextId++ }));
    }
    return this.deck.pop()!;
  }

  draw(side: Side, n = 1): UnoCard {
    let c!: UnoCard;
    for (let i = 0; i < n; i++) this.hands[side].push((c = this.fresh()));
    return c;
  }

  playable(c: UnoCard) { return c.color === 4 || c.color === this.color || c.v === this.top.v; }

  play(side: Side, c: UnoCard, chosenColor?: number) {
    this.hands[side] = this.hands[side].filter((x) => x.id !== c.id);
    this.top = c;
    this.color = c.color === 4 ? (chosenColor ?? this.favourite(side)) : c.color;
  }

  favourite(side: Side): number {
    const n = [0, 0, 0, 0];
    for (const c of this.hands[side]) if (c.color < 4) n[c.color]++;
    return n.some(Boolean) ? n.indexOf(Math.max(...n)) : rand(4);
  }

  /** Бот: сначала цветные спец-карты, дикие — напоследок. */
  botChoice(side: Side): UnoCard | undefined {
    const ok = this.hands[side].filter((c) => this.playable(c));
    const special = ok.filter((c) => c.color < 4 && !/\d/.test(c.v));
    const plain = ok.filter((c) => c.color < 4);
    return special.length ? pick(special) : plain.length ? pick(plain) : ok[0];
  }
}
