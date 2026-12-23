/** Тесты симуляции без браузера. */
import assert from 'node:assert/strict';
import { World } from '../src/sim/world';
import { Bot, Difficulty } from '../src/sim/bot';
import { ability, KING_HIT, PIECES, SIZE } from '../src/sim/config';
import { movesOf } from '../src/sim/moves';

let seed = 1;
const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const run = (w: World, sec: number, dt = 1 / 60) => { for (let t = 0; t < sec && !w.over; t += dt) w.update(dt); };
/** мир только с нужными фигурами; автоходы отключены большой паузой */
const empty = (respawn = false) => {
  const w = new World(rng, false);
  // в изолированных проверках павшие не должны возвращаться и вмешиваться
  if (!respawn) (w as unknown as { updateRespawn: () => void }).updateRespawn = () => {};
  return w;
};
const put = (w: World, ...a: Parameters<World['add']>) => Object.assign(w.add(...a), { wait: 1e9 });
const kings = (w: World) => [put(w, 'k', 0, 0, 0), put(w, 'k', 1, 31, 31)];

{ // расстановка
  const w = new World(rng);
  assert.equal(SIZE, 32);
  assert.equal(w.pieces.length, 32);
  assert.equal(movesOf(w.grid, w.at(12, 1)!).length, 2, 'пешка: 1 или 2 вперёд');
}
{ // ходы, очки, шах
  const w = empty(); kings(w);
  const r = put(w, 'r', 0, 10, 10);
  w.movePiece(r, { c: 10, r: 14, capture: false });
  assert.equal(w.points[0], 41, 'очко за ход');
  w.movePiece(r, { c: 31, r: 14, capture: false });
  assert.equal(w.points[0], 42 + 0, 'ход без шаха');
}
{ // удар по королю не убивает сразу
  const w = empty(); const [, k] = kings(w);
  const q = put(w, 'q', 0, 31, 28);
  w.movePiece(q, { c: 31, r: 31, capture: true });
  assert.equal(k.hp, PIECES.k.hp - KING_HIT);
  assert.equal(q.r, 28);
  assert.ok(!w.movePiece(q, { c: 31, r: 31, capture: true }), 'щит короля');
  while (k.alive) { k.shield = 0; w.movePiece(q, { c: 31, r: 31, capture: true }); }
  w.update(0.01);
  assert.deepEqual(w.over, { winner: 0 });
}
{ // самоуправление
  const w = empty(); const [k] = kings(w);
  assert.ok(!w.takeControl(0, 'control', k.id), 'не хватает очков');
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, 'control', k.id));
  assert.ok(w.manualMove(0, 1, 1));
  assert.ok(!w.manualMove(0, 2, 2), 'пауза между ручными ходами');
  run(w, 26);
  assert.equal(w.control[0], null, 'управление кончается');
}
for (const kind of ['gun', 'flame'] as const) { // оружие
  const w = empty(); kings(w);
  const me = put(w, 'r', 0, 10, 10), foe = put(w, 'n', 1, 10, 14), friend = put(w, 'p', 0, 10, 12);
  w.points[0] = 1000;
  w.takeControl(0, kind, me.id);
  Object.assign(w.control[0]!, { trigger: true, aimC: 10, aimR: 14 });
  run(w, 2);
  assert.ok(!foe.alive, `${kind} убивает`);
  assert.equal(friend.hp, PIECES.p.hp, `${kind} не ранит своих`);
}
{ // мина бьёт и своих, срабатывает на пролёте
  const w = empty(); kings(w);
  w.points[0] = 1000;
  assert.ok(!w.placeMine(0, 5, 20), 'только своя половина');
  assert.ok(w.placeMine(0, 10, 8));
  const rook = put(w, 'r', 0, 10, 5), pal = put(w, 'p', 0, 11, 8);
  w.movePiece(rook, { c: 10, r: 11, capture: false });
  assert.equal(rook.r, 8, 'остановилась на мине');
  run(w, 1);
  assert.ok(!rook.alive && !pal.alive);
}
for (const id of ['fighter', 'bomb', 'carpet'] as const) { // авиация
  const w = empty(); kings(w);
  const foes = [], own = put(w, 'p', 0, 16, 17);
  for (let c = 14; c <= 18; c++) foes.push(put(w, 'p', 1, c, 18));
  w.points[0] = 1000;
  assert.ok(id === 'fighter' ? w.callFighter(0) : w.callBomber(0, id, 16, 18));
  assert.equal(w.points[0], 1000 - ability(id).cost);
  run(w, 30);
  assert.ok(foes.some((f) => f.hp < f.maxHp), `${id} наносит урон`);
  assert.equal(own.hp, own.maxHp, 'авиация не трогает своих');
  assert.equal(w.planes.length + w.bombs.length + w.bullets.length, 0, `${id}: самолёт улетел`);
}

{ // резерв
  const w = empty(); kings(w);
  w.points[0] = 1000;
  assert.ok(!w.revive(0), 'некого возрождать');
  const q = put(w, 'q', 0, 15, 0), pawn = put(w, 'p', 0, 5, 1);
  w.damage(pawn, 999); w.damage(q, 999); w.update(0.01);
  put(w, 'n', 1, 15, 0);
  assert.ok(w.revive(0));
  const back = w.army(0).find((p) => p.type === 'q')!;
  assert.ok(back && back.r < 6 && !(back.c === 15 && back.r === 0), 'ферзь вернулся рядом с занятой клеткой');
  assert.ok(back.shield > 0);
  assert.equal(w.points[0], 1000 - ability('reserve').cost);
  assert.equal(w.fallen[0].length, 1);
}
{ // танк
  const w = empty(); kings(w);
  w.points[0] = w.points[1] = 1000;
  const foe = put(w, 'r', 1, 14, 16), own = put(w, 'p', 0, 14, 15);
  assert.ok(w.callTank(0));
  run(w, 20);
  assert.ok(!foe.alive, 'танк доехал и уничтожил');
  assert.equal(own.hp, own.maxHp, 'танк не ранит своих');
  run(w, 15);
  assert.equal(w.tanks.length + w.shells.length, 0, 'танк уезжает по таймеру');
  w.cooldowns = [{}, {}];
  w.callTank(0);
  w.points[1] = 0;
  const t = w.tanks[0], before = w.points[1];
  w.explode(t.x, t.y, 3, 5000, 1, true);
  assert.equal(w.tanks.length, 0, 'танк можно уничтожить');
  assert.ok(w.points[1] > before, 'за танк дают очки');
}

{ // павшие возрождаются сами, по очереди
  const w = empty(true); kings(w);
  const a = put(w, 'p', 0, 5, 1), b = put(w, 'q', 0, 8, 0);
  w.damage(a, 999); w.damage(b, 999);
  run(w, 3);
  assert.equal(w.army(0).length, 1);
  run(w, 1.5);
  assert.equal(w.army(0).length, 2, 'первой вернулась пешка');
  run(w, 14);
  assert.equal(w.army(0).length, 2, 'ферзю нужно больше времени');
  run(w, 1.5);
  assert.equal(w.army(0).length, 3);
  assert.equal(w.respawn(0), null);
}

// бот против бота
const used = new Set<string>();
for (const level of ['easy', 'normal', 'hard'] as Difficulty[]) {
  const results: string[] = [];
  for (let game = 0; game < 6; game++) {
    seed = game * 977 + 13;
    const w = new World(rng);
    const bots = [new Bot(w, 0, level), new Bot(w, 1, level)];
    while (!w.over && w.time < 900) {
      for (const b of bots) b.update(1 / 30);
      w.update(1 / 30);
      for (const e of w.events) if (e.type === 'ability') used.add(e.id);
      w.events.length = 0;
      const alive = w.pieces.filter((p) => p.alive);
      assert.equal(new Set(alive.map((p) => `${p.c},${p.r}`)).size, alive.length, 'две фигуры на клетке');
      assert.ok(alive.every((p) => w.at(p.c, p.r) === p), 'сетка разошлась с фигурами');
    }
    results.push(`${w.over ? ['низ', 'верх'][w.over.winner!] ?? 'ничья' : '—'} ${Math.round(w.time)}с`);
  }
  console.log(level.padEnd(7), results.join(' | '));
}
console.log('способности:', [...used].join(', '));
assert.equal(used.size, 9, 'бот пользуется всеми способностями');
console.log('OK');
