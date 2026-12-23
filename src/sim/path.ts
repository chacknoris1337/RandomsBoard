/** Поиск пути в обход камней: поле расстояний до ближайшей цели. */
import { forward, inside, idx } from './moves';
import { Side, SIZE } from './config';

const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4], [1, -1, 1.4], [-1, 1, 1.4], [-1, -1, 1.4]];

function spread(rocks: Uint8Array, dist: Float32Array, queue: number[], steps: number[][]) {
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], c = i % SIZE, r = (i - c) / SIZE;
    for (const [dc, dr, cost] of steps) {
      const x = c + dc, y = r + dr;
      if (!inside(x, y)) continue;
      const j = idx(x, y);
      if (rocks[j] || dist[i] + cost >= dist[j] - 1e-3) continue;
      dist[j] = dist[i] + cost;
      queue.push(j);
    }
  }
  return dist;
}

/** bonus делает цель «ближе» — так король притягивает сильнее прочих */
export function distField(rocks: Uint8Array, targets: { c: number; r: number; bonus?: number }[]) {
  const dist = new Float32Array(SIZE * SIZE).fill(1e4);
  const queue: number[] = [];
  for (const t of targets) {
    const i = idx(t.c, t.r);
    dist[i] = Math.min(dist[i], -(t.bonus ?? 0));
    queue.push(i);
  }
  return spread(rocks, dist, queue, STEPS);
}

/** сколько пешке идти до превращения: только вперёд и вбок */
export function pawnField(rocks: Uint8Array, side: Side) {
  const d = forward(side), end = d > 0 ? SIZE - 1 : 0;
  const dist = new Float32Array(SIZE * SIZE).fill(1e4);
  const queue: number[] = [];
  for (let c = 0; c < SIZE; c++)
    if (!rocks[idx(c, end)]) { dist[idx(c, end)] = 0; queue.push(idx(c, end)); }
  // идём от конца назад
  return spread(rocks, dist, queue, [[0, -d, 1], [1, -d, 1.2], [-1, -d, 1.2], [1, 0, 1], [-1, 0, 1]]);
}
