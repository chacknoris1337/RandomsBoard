import { Minefield } from '../logic/minefield';
import { N, Sea } from '../logic/sea';
import type { Item } from './core';
import { label } from './views';

export function fieldItems(f: Minefield, on: (i: number) => void, extra: (i: number) => Partial<Item> | undefined = () => undefined, reveal = false): Item[] {
  return [...Array(f.n * f.n).keys()].map((i) => {
    const x = (i % f.n) - (f.n - 1) / 2, z = Math.floor(i / f.n) - (f.n - 1) / 2;
    const open = f.open[i];
    let item: Item = { key: `f${i}`, kind: 'tile', x, z, y: open ? -0.1 : 0.05, color: open ? '#d9d2bf' : (i % f.n + Math.floor(i / f.n)) % 2 ? '#4d8a57' : '#579a62', onClick: () => on(i) };
    if (open && f.mine[i]) item = { ...item, color: '#e57366', text: '✹', ink: '#300' };
    else if (open && f.num(i)) item = { ...item, text: String(f.num(i)), ink: ['', '#1442c8', '#0a6b24', '#c4161c', '#4b1681'][Math.min(4, f.num(i))] };
    else if (f.flag[i]) item = { ...item, text: '⚑', ink: '#ffdf4d' };
    else if (reveal && f.mine[i]) item = { ...item, text: '✹', ink: '#111' };
    return { ...item, ...extra(i) };
  });
}

export function seaItems(sea: Sea, prefix: string, x0: number, title: string, opts: { own?: boolean; numbers?: boolean; on?: (i: number) => void; reveal?: boolean }): Item[] {
  const out: Item[] = [label(prefix + 'l', x0 + 3.5, -4.55, title, 6)];
  for (let i = 0; i < N * N; i++) {
    const x = x0 + (i % N), z = Math.floor(i / N) - 3.5;
    const shot = sea.shots[i];
    const ship = sea.shipAt(i);
    const on = opts.on && (() => opts.on!(i));
    const n = opts.numbers && shot === 'miss' ? sea.adjacent(i) : 0;
    out.push({ key: `${prefix}${i}`, kind: 'tile', x, z, color: shot === 'miss' ? '#9fc6dc' : (i % N + Math.floor(i / N)) % 2 ? '#1f5f8b' : '#23699a', text: n ? String(n) : undefined, ink: '#0b2540', onClick: on });
    if (ship && (opts.own || opts.reveal || sea.sunk(ship))) out.push({ key: `${prefix}h${i}`, kind: 'hull', x, z, color: sea.sunk(ship) ? '#3a3a3a' : '#8d99a6', onClick: on });
    if (shot === 'hit') out.push({ key: `${prefix}p${i}`, kind: 'peg', x, z, y: ship && (opts.own || sea.sunk(ship)) ? 0.35 : 0, color: '#ff5722' });
    else if (shot === 'miss' && !n) out.push({ key: `${prefix}p${i}`, kind: 'peg', x, z, y: -0.12, color: '#ffffff' });
  }
  return out;
}
