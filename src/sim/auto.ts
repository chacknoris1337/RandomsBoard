/** Самостоятельное движение фигур: бить, идти на врага, не подставляться, беречь короля. */
import { PAWN_ROW, PIECES, Side, SIZE, SOLDIER } from './config';
import { attacked, idx, Move, movesOf } from './moves';
import type { Piece, World } from './world';

const dist = (c1: number, r1: number, c2: number, r2: number) => {
  const a = Math.abs(c1 - c2), b = Math.abs(r1 - r2);
  return Math.max(a, b) + 0.4 * Math.min(a, b);
};

export function chooseAutoMove(world: World, p: Piece): Move | null {
  const moves = movesOf(world.grid, p).filter((m) => !world.at(m.c, m.r)?.shield);
  if (!moves.length) return null;
  const foe: Side = p.side === 0 ? 1 : 0;
  const enemies = world.army(foe);
  const ownMines = world.mines.filter((m) => m.side === p.side);
  const threatened = attacked(world.grid, p.c, p.r, foe);
  const value = PIECES[p.type].value;

  // чем дольше идёт партия, тем настойчивее все идут на короля
  const kingLust = 2 + world.time / 8;
  // одни короли: терять нечего, идут в атаку
  const duel = p.type === 'k' && world.army(p.side).length === 1;
  // расстояния до врагов в обход камней; король — приоритетнее
  const field = world.enemyField(p.side, kingLust);
  const here = field[idx(p.c, p.r)];
  // захват точек: три четверти фигур расписаны по зонам, остальные охотятся
  const post = world.zones.length && p.type !== 'k' && p.id % 4 < 3 ? p.id % 4 : -1;
  const zone = post >= 0 ? world.zones[post] : null;
  const march = p.type === 'p' && !zone ? world.pawnPath(p.side) : null;
  const holding = !!zone && world.inZone(zone, p.c, p.r);
  // на точке стоим, пока некого бить и ничего не грозит
  if (holding && !threatened && !moves.some((m) => m.capture) && world.random() < 0.85) return null;
  const toZone = zone ? world.zoneField(post) : null;
  // солдату незачем лезть вплотную, если враг уже на мушке
  if (p.type === 's' && !holding && !threatened && !moves.some((m) => m.capture) && world.random() < 0.7 && world.inSight(p, SOLDIER.range - 1)) return null;
  let target = enemies[0], best = Infinity;
  for (const e of enemies) {
    const d = dist(p.c, p.r, e.c, e.r);
    if (d < best) { best = d; target = e; }
  }
  const king = world.king(p.side);
  const lonely = world.army(p.side).length <= 4;

  let choice: Move | null = null, top = -Infinity;
  /** ходы, годные для «прогулки наугад» */
  const quiet: Move[] = [];
  let capturing = false;
  for (const m of moves) {
    if (ownMines.some((q) => q.c === m.c && q.r === m.r)) continue;
    const victim = world.at(m.c, m.r);
    let score = world.random() * 14;
    const risk = pathRisk(world, p, m);
    score -= risk * (p.type === 'k' ? 1000 : 25 + value * 0.6);
    if (victim) capturing = true;
    if (victim) score += 100 + PIECES[victim.type].value * (victim.type === 'k' ? 10 : 2);
    const danger = !duel && !(victim?.type === 'k') && attacked(world.grid, m.c, m.r, foe, p);
    // в эндшпиле фигуры смелее, иначе партия зависает
    if (danger) score -= p.type === 'k' ? 1000 : value * (world.pieces.length <= 8 ? 0.05 : 0.5);
    else if (!risk && !victim) quiet.push(m);
    if (zone && toZone) {
      if (threatened && !danger) score += value * 0.3;
      score += (toZone[idx(p.c, p.r)] - toZone[idx(m.c, m.r)]) * 6;
      if (holding && !world.inZone(zone, m.c, m.r)) score -= 40;
    } else if (p.type === 'k' && !lonely) {
      // король без нужды не ходит; убегает, если под боем
      if (threatened && !danger) score += 60;
      else if (!victim) score -= 6 + dist(m.c, m.r, p.c, p.side === 0 ? PAWN_ROW - 1 : SIZE - PAWN_ROW);
    } else {
      if (threatened && !danger) score += value * 0.4;
      if (enemies.length) score += (here - field[idx(m.c, m.r)]) * (march ? 2 : 5);
      if (march) score += 6 + (march[idx(p.c, p.r)] - march[idx(m.c, m.r)]) * 5;
      // защитники возвращаются, когда враг подошёл к своему королю
      if (king && target && dist(target.c, target.r, king.c, king.r) < 6) score += 8;
    }
    if (score > top) { top = score; choice = m; }
  }
  // король в безопасности предпочитает стоять на месте
  if (p.type === 'k' && !lonely && !threatened && choice && !choice.capture) return null;
  // живость: время от времени фигура идёт куда вздумается
  if (p.type !== 'k' && !capturing && !threatened && !holding && quiet.length && world.random() < 0.3) return quiet[Math.floor(world.random() * quiet.length)];
  return choice;
}

/** вероятность подорваться по дороге (режим «Сапёр») */
export function pathRisk(world: World, p: Piece, m: Move) {
  if (!world.minefield) return 0;
  let safe = 1 - world.risk(m.c, m.r);
  if (p.type !== 'n') {
    const dc = Math.sign(m.c - p.c), dr = Math.sign(m.r - p.r);
    for (let x = p.c + dc, y = p.r + dr; x !== m.c || y !== m.r; x += dc, y += dr) safe *= 1 - world.risk(x, y);
  }
  return 1 - safe;
}
