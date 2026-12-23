/** Переиспользуемые куски сцены: пасьянс, рука UNO, жители бункера. */
import { Klondike, Spot, SUITS, isRed, rankName } from '../logic/klondike';
import { Uno, UnoCard, UNO_COLORS } from '../logic/uno';
import type { Side } from '../logic/board';
import type { Dossier } from '../logic/dossier';
import type { Item } from './core';

export const label = (key: string, x: number, z: number, text: string, w = 4): Item => ({ key, kind: 'label', x, z, text, w, h: 0.55 });

/** x0,z0 — левый верхний угол; ширина ≈ 5.7 */
export function klondikeItems(k: Klondike, x0: number, z0: number, on: (s: Spot) => void): Item[] {
  const out: Item[] = [];
  const W = 0.86, H = 1.15, STEP = 0.95;
  const x = (i: number) => x0 + 0.45 + i * STEP;
  const face = (suit: number, rank: number) => ({ text: rankName(rank) + SUITS[suit], color: '#f7f3e8', ink: isRed(suit) ? '#c62828' : '#1c1c28' });
  out.push({ key: 'k-stock', kind: 'card', x: x(0), z: z0 + 0.6, w: W, h: H, back: k.stock.length > 0, color: '#2e5a46', text: k.stock.length ? '' : '↻', ink: '#fff', onClick: () => on({ kind: 'stock' }) });
  const w = k.waste.at(-1);
  out.push(w
    ? { key: `k-${w.id}`, kind: 'card', x: x(1), z: z0 + 0.6, y: 0.06, w: W, h: H, ...face(w.suit, w.rank), mark: k.selected === 'waste' ? 'sel' : undefined, onClick: () => on({ kind: 'waste' }) }
    : { key: 'k-wslot', kind: 'card', x: x(1), z: z0 + 0.6, w: W, h: H, color: '#33484a' });
  k.found.forEach((rank, s) => {
    out.push({ key: `k-f${s}`, kind: 'card', x: x(2 + s), z: z0 + 0.6, w: W, h: H, ...(rank ? face(s, rank) : { text: SUITS[s], color: '#3d5a52', ink: '#cfe' }), onClick: () => on({ kind: 'found', suit: s }) });
  });
  const sel = k.selected && k.selected !== 'waste' ? k.selected : null;
  k.cols.forEach((col, ci) => {
    const cx = x(ci) + 0.45, base = z0 + 2;
    out.push({ key: `k-slot${ci}`, kind: 'card', x: cx, z: base, y: -0.03, w: W, h: H, color: '#33484a', onClick: () => on({ kind: 'col', col: ci, index: 0 }) });
    let z = base;
    col.forEach((c, i) => {
      const down = i < k.down[ci];
      out.push({ key: `k-${c.id}`, kind: 'card', x: cx, z, y: 0.02 + i * 0.025, w: W, h: H, back: down, color: '#2e5a46', ...(down ? {} : face(c.suit, c.rank)), type: 'stack', mark: sel && sel.col === ci && i >= sel.index ? 'sel' : undefined, onClick: () => on({ kind: 'col', col: ci, index: i }) });
      z += down ? 0.18 : 0.42;
    });
  });
  return out;
}

export function unoCard(c: UnoCard, key: string, x: number, z: number, extra: Partial<Item> = {}): Item {
  return { key, kind: 'card', x, z, w: 0.85, h: 1.25, text: c.v, color: c.color === 4 ? '#23232b' : UNO_COLORS[c.color], ink: '#fff', ...extra };
}

export function handItems(uno: Uno, side: Side, cx: number, z: number, on?: (c: UnoCard) => void): Item[] {
  const hand = uno.hands[side];
  const step = Math.min(0.92, 8 / Math.max(1, hand.length));
  return hand.map((c, i) => {
    const x = cx + (i - (hand.length - 1) / 2) * step;
    if (side === 1) return { key: `u-${c.id}`, kind: 'card', x, z, y: i * 0.012, w: 0.85, h: 1.25, back: true, color: '#7a2230' } as Item;
    const ok = uno.playable(c);
    return unoCard(c, `u-${c.id}`, x, z, { y: i * 0.012 + (ok && on ? 0.15 : 0), mark: ok && on ? 'move' : undefined, onClick: on && (() => on(c)) });
  });
}

export function pileItems(uno: Uno, x: number, z: number): Item[] {
  return [
    unoCard(uno.top, `u-${uno.top.id}`, x, z, { y: 0.1 }),
    { key: 'u-color', kind: 'tile', x, z, y: -0.05, w: 1.15, h: 1.55, color: UNO_COLORS[uno.color] },
  ];
}

export interface Person extends Dossier { id: string; hp: number; max: number }

export function personItems(list: Person[], side: Side, x0: number, z: number, opts: { on?: (p: Person) => void; selected?: string; hidden?: boolean; step?: number; sub?: (p: Person) => string } = {}): Item[] {
  const step = opts.step ?? 1.7;
  return list.flatMap((p, i) => {
    const x = x0 + i * step, alive = p.hp > 0;
    const on = opts.on && alive ? () => opts.on!(p) : undefined;
    return [
      { key: p.id, kind: 'person', x, z, side, type: alive ? '' : 'dead', mark: opts.selected === p.id ? 'sel' : undefined, onClick: on } as Item,
      { key: p.id + 'c', kind: 'card', x, z: z + 1.3, w: 1.55, h: 1.5, color: alive ? '#f1ead8' : '#6b6b6b', ink: '#222', text: p.name, sub: alive ? (opts.sub?.(p) ?? `${opts.hidden ? '???' : p.job}\n${'♥'.repeat(p.hp)}`) : 'изгнан', onClick: on } as Item,
    ];
  });
}
