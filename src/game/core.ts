import type { Side } from '../logic/board';

/** Описание объекта на столе. Рендерер сам создаёт, двигает и удаляет меши по key. */
export interface Item {
  key: string;
  kind: 'tile' | 'piece' | 'disc' | 'card' | 'mine' | 'peg' | 'hull' | 'person' | 'label';
  x: number;
  z: number;
  y?: number;
  w?: number;
  h?: number;
  color?: string;
  ink?: string;
  text?: string;
  sub?: string;
  type?: string;
  side?: Side;
  mark?: 'sel' | 'move' | 'capture' | 'aim';
  back?: boolean;
  onClick?: () => void;
}
export interface Button { label: string; onClick: () => void; active?: boolean; disabled?: boolean }

export abstract class Game {
  turn: Side = 0;
  over: { winner: Side | null; reason: string } | null = null;
  log: string[] = [];
  /** сколько ходов пропускает каждая сторона */
  skip = [0, 0];
  delay = 700;
  dead = false;
  onChange: () => void = () => {};

  abstract view(): Item[];
  abstract info(): string[];
  buttons(): Button[] { return []; }
  abstract botTurn(): void;
  startTurn(_side: Side): void {}

  say(text: string) {
    this.log.unshift(text);
    this.log.length = Math.min(this.log.length, 7);
  }
  end(winner: Side | null, reason: string) {
    if (this.over) return;
    this.over = { winner, reason };
    this.say(reason);
  }
  get canAct() { return this.turn === 0 && !this.over; }

  /** Обёртка для всех действий игрока. */
  act = (fn: () => void) => () => {
    if (!this.canAct) return;
    fn();
    this.onChange();
  };

  private sleep() { return new Promise<void>((r) => setTimeout(r, this.delay)); }

  async endTurn(): Promise<void> {
    if (this.over) return this.onChange();
    if (this.skip[1] > 0) {
      this.skip[1]--;
      this.say('Вы ходите ещё раз!');
      this.startTurn(0);
      return this.onChange();
    }
    this.turn = 1;
    this.onChange();
    for (;;) {
      await this.sleep();
      if (this.dead) return;
      this.startTurn(1);
      this.botTurn();
      this.onChange();
      if (this.over) break;
      if (this.skip[0] > 0) {
        this.skip[0]--;
        this.say('Бот ходит ещё раз');
        continue;
      }
      break;
    }
    this.turn = 0;
    if (!this.over) this.startTurn(0);
    this.onChange();
  }
}
