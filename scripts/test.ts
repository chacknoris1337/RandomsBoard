import { MapId, mapAllowed, MAPS } from '../src/sim/maps';
/** Тесты симуляции без браузера. */
import assert from 'node:assert/strict';
import { World } from '../src/sim/world';
import { Bot, Difficulty, MAX_SKILL, MIN_SKILL, START_SKILL } from '../src/sim/bot';
import { ability, ARM, DOMINATION, FIGHTER, TENT, KING_HIT, POINTS, RAM, WEAPONS, PIECES, SIZE } from '../src/sim/config';
import { idx, movesOf } from '../src/sim/moves';
import { distField } from '../src/sim/path';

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
  assert.ok(Math.abs(w.points[0] - 40 - POINTS.rate) < 1e-9, 'очки за ход');
  w.movePiece(r, { c: 31, r: 14, capture: false });
  assert.ok(Math.abs(w.points[0] - 40 - 2 * POINTS.rate) < 1e-9, 'ход без шаха');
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
  w.points[0] = 0;
  assert.ok(!w.takeControl(0, k.id), 'не хватает очков');
  w.points[0] = 1000;
  assert.ok(!w.arm(0, 'rifle'), 'без управления оружия нет');
  assert.ok(w.takeControl(0, k.id));
  assert.ok(w.manualMove(0, 1, 1));
  assert.ok(!w.manualMove(0, 2, 2), 'пауза между ручными ходами');
  run(w, 120);
  assert.ok(w.control[0], 'управление бессрочное');
  w.release(0);
  assert.equal(w.control[0], null);
}
for (const kind of ['gun', 'flame', 'rifle', 'rocket'] as const) { // оружие
  const w = empty(); kings(w);
  const me = put(w, 'r', 0, 10, 10), foe = put(w, 'n', 1, 10, 14), friend = put(w, 'p', 0, 10, 12);
  w.points[0] = 1000;
  w.takeControl(0, me.id);
  assert.ok(w.arm(0, kind));
  Object.assign(w.control[0]!, { trigger: true, aimC: 10, aimR: 14 });
  run(w, 3.5);
  assert.ok(!foe.alive, `${kind} убивает`);
  assert.equal(friend.hp, PIECES.p.hp, `${kind} не ранит своих`);
  run(w, 20);
  assert.equal(w.control[0]!.ammo, 0, `${kind}: патроны кончаются`);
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
  if (id === 'fighter') {
    assert.equal(w.planes.length, 1, 'истребитель не улетает по таймеру');
    w.planes = [];
    run(w, 3);
  }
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
  assert.ok(back && back.r < 16 && !(back.c === 15 && back.r === 0), 'ферзь вернулся на свою половину');
  assert.ok(back.shield > 0);
  assert.equal(w.points[0], 1000 - ability('reserve').cost);
  assert.equal(w.fallen[0].length, 1);
}
{ // танк
  const w = empty(); kings(w)[1].hp = 1e6;
  w.points[0] = w.points[1] = 1000;
  const foe = put(w, 'r', 1, 14, 16), own = put(w, 'p', 0, 14, 15);
  assert.ok(w.callTank(0));
  run(w, 20);
  assert.ok(!foe.alive, 'танк доехал и уничтожил');
  assert.equal(own.hp, own.maxHp, 'танк не ранит своих');
  run(w, 60);
  assert.equal(w.tanks.length, 1, 'танк остаётся на поле');
  w.cooldowns = [{}, {}];
  w.tanks = [];
  w.points[0] = 1000;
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
  run(w, 1.5);
  assert.equal(w.army(0).length, 1);
  run(w, 1);
  assert.equal(w.army(0).length, 2, 'первой вернулась пешка');
  run(w, 5);
  assert.equal(w.army(0).length, 2, 'ферзю нужно больше времени');
  run(w, 1.5);
  assert.equal(w.army(0).length, 3);
  assert.equal(w.respawn(0), null);
}

{ // камни: не пройти, но можно обойти; симметрия и связность
  for (let i = 0; i < 30; i++) {
    seed = i * 331 + 7;
    const w = new World(rng);
    const rocks = w.grid.rocks;
    assert.ok(rocks.some(Boolean), 'камни есть');
    assert.ok(rocks.every((v, j) => v === rocks[rocks.length - 1 - j]), 'симметрия');
    const field = distField(rocks, [{ c: 0, r: 0 }]);
    assert.ok(field.every((d, j) => rocks[j] || d < 1e4), 'нет замкнутых карманов');
    assert.ok(w.pieces.every((p) => !rocks[idx(p.c, p.r)]));
  }
  const w = empty(); kings(w);
  for (let c = 8; c <= 14; c++) w.grid.rocks[idx(c, 12)] = 1;
  const r = put(w, 'r', 0, 10, 10), p = put(w, 'p', 0, 11, 11);
  assert.ok(!movesOf(w.grid, r).some((m) => m.c === 10 && m.r >= 12), 'ладья не проходит сквозь камень');
  assert.ok(movesOf(w.grid, p).some((m) => m.r === 11 && m.c === 10), 'пешка обходит вбок');
  assert.ok(!w.sight(10, 10, 10, 14));
  w.points[0] = 1000;
  assert.ok(!w.placeMine(0, 10, 12), 'на камень мину не поставить');
  // пешка сама находит конец стены
  const foe = put(w, 'n', 1, 11, 16);
  foe.shield = 1e9;
  p.wait = 0;
  run(w, 30);
  assert.ok(p.r > 12 || !p.alive, 'пешка обошла стену');
}
{ // дрон
  const w = empty(); kings(w);
  w.points[0] = 1000;
  const foe = put(w, 'r', 1, 20, 20), own = put(w, 'p', 0, 21, 20);
  assert.ok(w.callDrone(0));
  assert.ok(!w.callDrone(0), 'дрон один');
  w.sendDrone(0, 20, 20);
  run(w, 4);
  assert.ok(Math.hypot(w.drone(0)!.x - 20, w.drone(0)!.y - 20) < 0.01, 'долетел');
  assert.ok(w.detonateDrone(0));
  assert.ok(!foe.alive && own.alive && own.hp === own.maxHp, 'взрывает только врагов');
  w.cooldowns = [{}, {}];
  w.callDrone(0);
  w.steerDrone(0, 1, 0);
  run(w, 25);
  assert.equal(w.drones.length, 0, 'батарея кончается');
}
{ // истребители перестреливаются
  let downed = 0;
  for (let i = 0; i < 6; i++) {
    seed = i * 101 + 5;
    const w = empty(); kings(w);
    w.points[0] = w.points[1] = 1000;
    w.callFighter(0); w.callFighter(1);
    for (let t = 0; t < 22; t += 1 / 60) {
      w.update(1 / 60);
      downed += w.events.filter((e) => e.type === 'planedown').length;
      w.events.length = 0;
    }
  }
  assert.ok(downed > 0, 'кто-то должен быть сбит');
  console.log('воздушные бои: сбито', downed, 'из 12');
}

{ // после хода — перезарядка
  const w = empty(); kings(w);
  const r = put(w, 'r', 0, 10, 10);
  w.movePiece(r, { c: 10, r: 14, capture: false });
  assert.ok(r.rest >= 2 && r.wait === r.rest);
}
{ // сапёр: мины взрываются, цифры верны, клетки открываются
  seed = 5;
  const w = new World(rng, true, 'sapper');
  const mines = w.minefield!;
  assert.ok(mines.some(Boolean));
  assert.ok(mines.every((v, i) => !v || !w.open[i]), 'мины скрыты');
  assert.ok(w.pieces.every((p) => !mines[idx(p.c, p.r)]));
  const e = new World(rng, false, 'sapper'); kings(e);
  e.minefield = new Uint8Array(SIZE * SIZE); e.open = new Uint8Array(SIZE * SIZE);
  e.minefield[idx(10, 12)] = 1;
  assert.equal(e.minesNear(11, 13), 1);
  const r = put(e, 'r', 0, 10, 8);
  e.movePiece(r, { c: 10, r: 14, capture: false });
  assert.equal(r.r, 12, 'остановилась на мине');
  run(e, 1);
  assert.ok(!r.alive);
  assert.ok(e.open[idx(10, 11)] && !e.minefield[idx(10, 12)]);
}
{ // захват точек
  const w = new World(rng, false, 'domination'); const [, k] = kings(w);
  const z = w.zones[1];
  const p = put(w, 'n', 0, 15, 15);
  assert.ok(w.inZone(z, p.c, p.r));
  run(w, 5);
  assert.equal(z.owner, 0);
  run(w, 10);
  assert.ok(w.score[0] > 9);
  w.damage(k, 9999); w.update(0.01);
  assert.equal(w.over, null, 'гибель короля не конец');
  run(w, 11);
  assert.ok(w.king(1), 'король вернулся');
  w.score[0] = DOMINATION.goal - 0.1; run(w, 1);
  assert.deepEqual(w.over, { winner: 0 });
}
{ // тотальная война
  const w = new World(rng, true, 'total');
  assert.equal(SIZE, 64);
  assert.equal(w.pieces.length, 96);
  assert.equal(w.pieces.filter((p) => p.type === 'k').length, 2);
  assert.equal(w.points[0], 160);
  w.points[0] = 4000;
  w.callTank(0);
  assert.ok(w.cooldowns[0].tank! < 3, 'почти без перезарядки');
  new World(rng, false);
  assert.equal(SIZE, 32);
}

{ // ящик с патронами
  const w = empty(); kings(w);
  w.points[0] = 1000;
  const me = put(w, 'r', 0, 10, 10);
  w.crates = [{ id: 999, c: 10, r: 13 }];
  w.takeControl(0, me.id);
  w.arm(0, 'rifle');
  w.control[0]!.ammo = 0;
  run(w, 1);
  assert.ok(w.manualMove(0, 10, 15), 'проходит через ящик');
  assert.equal(w.control[0]!.ammo, WEAPONS.rifle.ammo);
  assert.equal(w.crates.length, 0);
}
{ // граната одноразовая и взрывается с задержкой
  const w = empty(); kings(w);
  w.points[0] = 1000;
  const me = put(w, 'r', 0, 10, 10), foe = put(w, 'n', 1, 10, 16);
  w.takeControl(0, me.id);
  w.arm(0, 'grenade');
  Object.assign(w.control[0]!, { trigger: true, aimC: 10, aimR: 16 });
  run(w, 1.5);
  assert.ok(foe.alive, 'ещё не взорвалась');
  assert.equal(w.control[0]!.weapon, null);
  run(w, 2);
  assert.ok(!foe.alive);
}
{ // снаряд танка под управлением взрывается о фигуру, не долетая до прицела
  const w = empty(); kings(w);
  w.points[0] = 1000;
  assert.ok(w.callTank(0));
  const tank = w.tanks[0];
  Object.assign(tank, { x: 10, y: 10, heading: Math.PI / 2, turret: Math.PI / 2, reload: 0 });
  const near = put(w, 'n', 1, 10, 14);
  assert.ok(w.takeControl(0, tank.id));
  Object.assign(w.control[0]!, { trigger: true, aimC: 10, aimR: 20 });
  run(w, 0.6);
  assert.ok(!near.alive, 'взрыв о фигуру на пути');
  assert.equal(w.shells.length, 0);
}
{ // ладья при удержании бежит по клеткам, взятие останавливает бег
  const w = empty(); kings(w);
  const rook = put(w, 'r', 0, 10, 5);
  put(w, 'p', 1, 10, 12);
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, rook.id));
  let steps = 0;
  for (let i = 0; i < 30 && rook.r < 12; i++) {
    if (w.manualMove(0, 10, rook.r + 1, steps ? 'run' : 'first')) steps++;
    run(w, 0.05);
  }
  assert.equal(rook.r, 12, 'за полторы секунды — семь клеток');
  assert.ok(rook.wait > 0.4, 'после взятия передышка');
}
{ // давший шах бьётся о короля — за обе стороны
  for (const side of [0, 1] as const) {
    const w = empty(); const [mine, theirs] = kings(w);
    const king = side === 0 ? mine : theirs, c = side === 0 ? 0 : 31, dir = side === 0 ? 1 : -1;
    put(w, 'r', side === 0 ? 1 : 0, c, king.r + 5 * dir);
    run(w, 3);
    assert.equal(king.hp, king.maxHp - 3 * RAM.damage, 'три удара за три секунды');
  }
}
{ // палатка выпускает солдат, солдат ходит во все стороны и стреляет
  const w = empty(); kings(w);
  w.points[0] = 1000;
  assert.ok(w.placeTent(0, 10, 8));
  w.cooldowns = [{}, {}];
  assert.ok(w.placeTent(0, 25, 4), 'палаток может быть несколько');
  w.tents.pop();
  run(w, 20);
  const soldiers = w.army(0).filter((p) => p.type === 's');
  assert.ok(soldiers.length >= 2);
  const s = put(w, 's', 0, 20, 10);
  assert.equal(movesOf(w.grid, s).length, 8);
  const foe = put(w, 'n', 1, 20, 15);
  run(w, 8);
  assert.ok(foe.hp < foe.maxHp, 'солдат стреляет');
  w.points[0] = 1000;
  w.takeControl(0, s.id);
  assert.equal(w.control[0]!.weapon, 'rifle');
  run(w, 40);
  assert.equal(w.tents.length, 1, 'палатка не исчезает сама');
  assert.ok(w.army(0).filter((p) => p.type === 's' && p.home === w.tents[0].id).length <= TENT.maxSoldiers);
  w.damage(s, 999);
  assert.ok(!w.fallen[0].some((f) => f.type === 's'), 'солдаты не возрождаются');
}

{ // ПВО сбивает истребитель и бомбардировщик
  for (const id of ['fighter', 'bomb'] as const) {
    seed = 11;
    const w = empty(); kings(w);
    w.points[0] = w.points[1] = 1000;
    for (const c of [10, 16, 22]) { w.cooldowns = [{}, {}]; assert.ok(w.placeTent(0, c, 12, 'aa')); }
    put(w, 'p', 0, 16, 14);
    w.points[1] = 1000;
    assert.ok(id === 'fighter' ? w.callFighter(1) : w.callBomber(1, id, 16, 14));
    let downed = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      w.update(1 / 60);
      downed += w.events.filter((e) => e.type === 'planedown').length;
      w.events.length = 0;
    }
    assert.equal(downed, 1, `ПВО сбивает: ${id}`);
    assert.equal(w.tents.filter((t) => t.kind === 'aa').length + w.tents.filter((t) => t.kind === 'tent').length, w.tents.length);
  }
}
{ // истребитель пикирует, стреляет очередью и уходит за поле
  seed = 3;
  const w = empty(); kings(w).forEach((k) => (k.hp = k.maxHp = 1e6));
  w.points[0] = 1000;
  w.callFighter(0);
  const seen = new Set<string>();
  let low = 99;
  for (let t = 0; t < 40; t += 1 / 60) {
    w.update(1 / 60);
    seen.add(w.planes[0].phase);
    low = Math.min(low, w.planes[0].h);
    w.events.length = 0;
  }
  assert.ok(seen.has('dive') && seen.has('egress') && low < FIGHTER.height - 1, 'пике и уход');
}

{ // подстраивающийся бот: крепчает, когда проигрывает, и слабеет, когда давит
  const play = (botAhead: boolean) => {
    const w = empty(); const kingsNow = kings(w);
    kingsNow[botAhead ? 0 : 1].hp *= 0.3;
    for (let c = 8; c < 16; c++) put(w, 'r', botAhead ? 1 : 0, c, botAhead ? 30 : 1);
    const bot = new Bot(w, 1, 'adaptive');
    for (let t = 0; t < 90; t++) { w.time += 1; bot.update(0.001); }
    return bot;
  };
  const weak = play(false), strong = play(true);
  assert.ok(weak.skill > START_SKILL + 1, 'игрок впереди — бот усиливается');
  assert.ok(strong.skill < START_SKILL && strong.skill >= MIN_SKILL, 'бот впереди — чуть слабеет');
  const before = weak.skill;
  weak.matchEnded(0);
  assert.ok(weak.skill === Math.min(MAX_SKILL, before + 0.5), 'за победу игрока бот растёт');
  const fixed = new Bot(empty(), 1, 'normal');
  fixed.matchEnded(0);
  assert.equal(fixed.skill, 2, 'обычные уровни не меняются');
}

// карты: все клетки связаны, армии не в камнях, а боты доигрывают партии на 8×8
for (const mode of ['classic', 'sapper', 'domination', 'total'] as const) {
  for (const id of Object.keys(MAPS) as MapId[]) {
    seed = 5;
    const w = new World(rng, true, mode, id);
    assert.equal(SIZE, mapAllowed(id, mode) && MAPS[id].size ? 8 : mode === 'total' ? 64 : 32, `${mode}/${id}: размер`);
    const rocks = w.grid.rocks;
    const start = rocks.findIndex((v) => !v);
    const field = distField(rocks, [{ c: start % SIZE, r: Math.floor(start / SIZE) }]);
    assert.ok(field.every((d, i) => rocks[i] || d < 1e4), `${mode}/${id}: есть отрезанные клетки`);
    assert.ok(w.pieces.every((p) => !rocks[p.r * SIZE + p.c]), `${mode}/${id}: фигура в камне`);
    assert.equal(w.pieces.length, mode === 'total' ? 96 : 32, `${mode}/${id}: фигуры`);
    if (MAPS[id].rocks) assert.ok(rocks.every((v, i) => v === rocks[rocks.length - 1 - i]), `${mode}/${id}: несимметрично`);
  }
}
for (const mode of ['classic', 'sapper', 'domination'] as const) {
  const times: number[] = [];
  for (let game = 0; game < 4; game++) {
    seed = game * 331 + 7;
    const w = new World(rng, true, mode, 'chess');
    const bots = [new Bot(w, 0), new Bot(w, 1)];
    while (!w.over && w.time < 900) {
      for (const b of bots) b.update(1 / 30);
      w.update(1 / 30);
      w.events.length = 0;
      const alive = w.pieces.filter((p) => p.alive);
      assert.ok(alive.every((p) => w.at(p.c, p.r) === p), '8×8: сетка разошлась с фигурами');
    }
    assert.ok(w.over, `8×8 ${mode}: партия не закончилась`);
    times.push(Math.round(w.time));
  }
  console.log('8×8', mode.padEnd(10), times.join('с '));
}

// танк и истребитель под самоуправлением
{
  seed = 11;
  const w = new World(rng, true, 'classic', 'field');
  w.points[0] = 2000;
  assert.ok(w.callTank(0) && w.callFighter(0));
  const tank = w.tanks[0], plane = w.planes[0];
  assert.ok(w.takeControl(0, tank.id), 'танк берётся под управление');
  assert.equal(w.control[0]!.vehicle, 'tank');
  assert.ok(!w.canArm(0, 'rifle') && !w.controlled(0), 'технике оружие не выдают');
  const run = (t: number) => { for (let i = 0; i < t * 30; i++) w.update(1 / 30); };
  let from = { x: tank.x, y: tank.y };
  w.steer(0, 1, 0);
  run(2);
  assert.ok(tank.x > from.x + 3 && Math.abs(tank.y - from.y) < 1.5, 'танк едет куда ведут');
  w.steer(0, 0, 0);
  from = { x: tank.x, y: tank.y };
  Object.assign(w.control[0]!, { aimC: tank.x, aimR: tank.y + 8, trigger: true });
  w.events.length = 0;
  run(1.5);
  assert.ok(w.events.some((e) => e.type === 'cannon'), 'танк стреляет по команде');
  assert.ok(Math.hypot(tank.x - from.x, tank.y - from.y) < 0.01, 'без команды танк стоит');
  assert.ok(w.takeControl(0, plane.id), 'истребитель берётся под управление');
  Object.assign(plane, { x: 28, y: 16, heading: 0 });
  w.steer(0, -1, 0);
  run(1.1);
  assert.ok(Math.cos(plane.heading) < -0.9, 'истребитель держит курс');
  w.control[0]!.trigger = true;
  w.events.length = 0;
  run(1);
  assert.ok(w.events.some((e) => e.type === 'shot'), 'истребитель стреляет по команде');
  run(30);
  assert.ok(w.planes.includes(plane), 'истребитель не исчезает по таймеру');
  w.damage; w.planes = [];
  run(0.1);
  assert.equal(w.control[0], null, 'самолёта нет — управление снято');
}

// бот против бота
{ // свободный выбор в начале раунда: своя фигура, не король и не солдат
  const w = empty(true); kings(w);
  const me = put(w, 'n', 0, 10, 10), soldier = put(w, 's', 0, 12, 10), foe = put(w, 'q', 1, 20, 20);
  w.points[0] = 0;
  w.openPick(0);
  assert.ok(w.canPick(0), 'в начале раунда выбор бесплатный');
  const list = w.pickable(0);
  assert.ok(list.includes(me) && !list.includes(soldier) && !list.includes(foe), 'при свободном выборе — только свои не-солдаты');
  assert.ok(!w.takeControl(0, soldier.id), 'солдата бесплатно не берут');
  assert.ok(w.takeControl(0, me.id), 'свою фигуру берут бесплатно');
  assert.equal(w.points[0], 0, 'очки не списаны');
  assert.ok(!w.freePick[0], 'свободный выбор использован');
  w.release(0);
  assert.ok(!w.canPick(0), 'без очков и без свободного выбора не сесть');
}
{ // после гибели своей фигуры ждём её возрождения
  const w = empty(true); kings(w);
  const me = put(w, 'n', 0, 10, 10);
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, me.id));
  w.damage(me, 1e9);
  assert.equal(w.control[0], null, 'управление снято');
  assert.ok(w.pickLocked && !w.canPick(0), 'пока фигура не вернулась, выбрать нельзя');
  assert.ok(!w.freePick[0]);
  run(w, 4.5);
  assert.ok(!w.pickLocked, 'фигуру вернули в строй');
  assert.ok(w.freePick[0], 'после возрождения выбор снова открыт');
}
{ // реинкарнация: вражеская фигура служит 10 секунд и гибнет; потом снова свободный выбор
  const w = empty(true); kings(w);
  const foe = put(w, 'q', 1, 20, 20);
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, foe.id), 'вражескую фигуру берут за очки');
  assert.equal(w.points[0], 1000 - ability('control').cost, 'реинкарнация стоит дороже');
  assert.equal(foe.side, 0, 'фигура стала вашей');
  assert.ok(w.controlled(0) === foe);
  run(w, 9.5);
  assert.ok(foe.alive, 'ещё живёт');
  run(w, 1);
  assert.ok(!foe.alive, 'через 10 секунд погибает');
  assert.ok(w.fallen[1].includes(foe.born), 'павшей стала у хозяина');
  assert.ok(!w.fallen[0].includes(foe.born), 'у вас её не воскрешают');
  assert.ok(!w.pickLocked, 'скрытая гибель не блокирует выбор');
  assert.ok(w.freePick[0], 'выбираете свою фигуру бесплатно');
}
{ // вражескую фигуру, пока служит, бот не может взять назад своим управлением
  const w = empty(true); kings(w);
  const foe = put(w, 'b', 1, 20, 20);
  w.points[1] = 1000;
  assert.ok(w.takeControl(1, foe.id), 'бот берёт свою фигуру');
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, foe.id), 'игрок пересаживается на неё');
  assert.equal(w.control[1], null, 'у бота управление сняли');
}
{ // оружие, с которым фигура появилась, переходит к управляемой, а после снятия остаётся у неё
  const w = empty(true); kings(w);
  const me = put(w, 'n', 0, 10, 10);
  me.arm = { weapon: ARM.weapons[0], ammo: WEAPONS[ARM.weapons[0]].ammo, reload: 0 };
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, me.id));
  assert.equal(w.control[0]!.weapon, ARM.weapons[0], 'оружие у управляемой');
  assert.equal(me.arm, undefined);
  w.release(0);
  assert.equal((me as { arm?: { weapon: string } }).arm?.weapon, ARM.weapons[0], 'недорасстрелянное оружие остаётся у фигуры');
}
{ // вооружённая фигура без управления стреляет сама
  const w = empty(true); kings(w);
  const foe = put(w, 'n', 1, 10, 10), gunner = put(w, 'r', 0, 10, 14);
  gunner.arm = { weapon: 'rifle', ammo: WEAPONS.rifle.ammo, reload: 0 };
  run(w, 4);
  assert.ok(!foe.alive || (gunner.arm?.ammo ?? 0) < WEAPONS.rifle.ammo, 'стреляет без управления');
}
{ // оружие при появлении: у части фигур, не у королей
  const w = new World(rng);
  const armed = w.pieces.filter((p) => p.arm);
  assert.ok(armed.length > 0 && armed.every((p) => p.type !== 'k'), 'оружие у части фигур, не у королей');
  const none = new World(() => 0.99);
  assert.ok(none.pieces.every((p) => !p.arm), 'без удачи по шансу оружия нет');
}
{ // оружие союзнику: любой своей фигуре, кроме короля и солдат; управляемой — сразу
  const w = empty(true); kings(w);
  const pawn = put(w, 'p', 0, 10, 10), soldier = put(w, 's', 0, 12, 10), me = put(w, 'n', 0, 14, 10);
  w.points[0] = 200;
  assert.ok(!w.armPiece(0, soldier.id, 'rifle'), 'солдатам не выдают');
  assert.ok(w.armPiece(0, pawn.id, 'grenade'), 'пешке выдают гранату');
  assert.equal(pawn.arm?.weapon, 'grenade');
  assert.equal(w.points[0], 200 - WEAPONS.grenade.cost, 'оружие оплачено');
  assert.ok(!w.armPiece(0, 999999, 'rifle'), 'несуществующей фигуре нельзя');
  w.points[0] = 1000;
  assert.ok(w.takeControl(0, me.id));
  assert.ok(w.armPiece(0, me.id, 'rifle'), 'управляемой выдают сразу');
  assert.equal(w.control[0]!.weapon, 'rifle');
}
const used = new Set<string>();
const durations: number[] = [];
{ // крайние уровни: «невозможный» обыгрывает «невинного»
  for (let game = 0; game < 3; game++) {
    seed = game * 311 + 7;
    const w = new World(rng);
    const bots = [new Bot(w, 0, 'innocent'), new Bot(w, 1, 'impossible')];
    while (!w.over && w.time < 900) {
      for (const b of bots) b.update(1 / 30);
      w.update(1 / 30);
      w.events.length = 0;
    }
    assert.equal(w.over?.winner, 1, 'невозможный должен побеждать');
    console.log('невозможный против невинного', Math.round(w.time) + 'с');
  }
}
for (const level of ['easy', 'normal', 'hard'] as Difficulty[]) {
  const results: string[] = [];
  for (let game = 0; game < 4; game++) {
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
    durations.push(w.time);
    results.push(`${w.over ? ['низ', 'верх'][w.over.winner!] ?? 'ничья' : '—'} ${Math.round(w.time)}с`);
  }
  console.log(level.padEnd(7), results.join(' | '));
}
for (const mode of ['sapper', 'domination', 'total'] as const) {
  const results: string[] = [];
  for (let game = 0; game < 3; game++) {
    seed = game * 577 + 29;
    const w = new World(rng, true, mode);
    const bots = [new Bot(w, 0), new Bot(w, 1)];
    let booms = 0, taken = 0;
    while (!w.over && w.time < 1000) {
      for (const b of bots) b.update(1 / 30);
      w.update(1 / 30);
      for (const e of w.events) { if (e.type === 'explosion') booms++; if (e.type === 'zone') taken++; }
      w.events.length = 0;
      const alive = w.pieces.filter((p) => p.alive);
      assert.equal(new Set(alive.map((p) => `${p.c},${p.r}`)).size, alive.length, 'две фигуры на клетке');
    }
    assert.ok(w.over, `${mode}: партия должна кончаться`);
    durations.push(w.time);
    results.push(`${['низ', 'верх'][w.over.winner!] ?? 'ничья'} ${Math.round(w.time)}с${mode === 'domination' ? ` (${w.score.map(Math.floor).join(':')}, захватов ${taken})` : ` (взрывов ${booms})`}`);
  }
  console.log(mode.padEnd(10), results.join(' | '));
}
console.log('средняя', Math.round(durations.reduce((a, b) => a + b) / durations.length), 'с');
assert.ok(durations.reduce((a, b) => a + b) / durations.length >= 180, 'партии в среднем не короче трёх минут');
console.log('способности:', [...used].join(', '));
assert.equal(used.size, 10, 'бот пользуется всеми способностями');
console.log('OK');
