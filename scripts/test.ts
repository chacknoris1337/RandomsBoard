/** Проверки без браузера: правила + случайные партии во всех 21 комбинации. */
import assert from 'node:assert/strict';
import { applyMove, cloneCells, Cells, newPiece, other, Side, sq } from '../src/logic/board';
import { initialChess, legalChess } from '../src/logic/chess';
import { initialCheckers, checkersMoves } from '../src/logic/checkers';
import { combo, GAMES } from '../src/game/registry';

function perft(b: Cells, side: Side, d: number): number {
  if (!d) return 1;
  return legalChess(b, side).reduce((n, m) => {
    const c = cloneCells(b);
    applyMove(c, m);
    return n + perft(c, other(side), d - 1);
  }, 0);
}
assert.equal(perft(initialChess(), 0, 3), 8902, 'шахматы: perft(3)');
assert.equal(checkersMoves(initialCheckers(), 0).length, 7, 'шашки: 7 первых ходов');

const b: Cells = Array(64).fill(null);
b[sq(2, 2)] = newPiece('man', 0);
b[sq(3, 3)] = newPiece('man', 1);
b[sq(5, 5)] = newPiece('man', 1);
assert.equal(checkersMoves(b, 0)[0].captures.length, 2, 'шашки: двойной бой');

const tick = () => new Promise((r) => setTimeout(r, 0));
const runs = Number(process.argv[2] ?? 4);
let pairs = 0;
for (let i = 0; i < GAMES.length; i++)
  for (let j = i + 1; j < GAMES.length; j++) {
    const c = combo(GAMES[i].id, GAMES[j].id);
    assert.ok(c, `${GAMES[i].id}+${GAMES[j].id}`);
    pairs++;
    let finished = 0, steps = 0;
    const t0 = Date.now();
    for (let run = 0; run < runs; run++) {
      const g = c.make();
      g.delay = 0;
      for (let n = 0; n < 700 && !g.over; n++) {
        if (g.turn !== 0) { await tick(); n--; continue; }
        const items = g.view();
        assert.equal(new Set(items.map((x) => x.key)).size, items.length, `${c.title}: повтор key`);
        const clicks = [...items.filter((x) => x.onClick).map((x) => x.onClick!), ...g.buttons().filter((x) => !x.disabled).map((x) => x.onClick)];
        // чаще кликаем по подсвеченным целям, иначе партии на доске почти не двигаются
        const marked = items.filter((x) => x.onClick && x.mark && x.mark !== 'sel').map((x) => x.onClick!);
        const pool = marked.length && Math.random() < 0.8 ? marked : clicks;
        pool[Math.floor(Math.random() * pool.length)]();
        g.info();
        steps++;
      }
      g.dead = true;
      if (g.over) finished++;
    }
    console.log(`${c.title.padEnd(32)} закончено ${finished}/${runs}, кликов ${steps}, ${Date.now() - t0} мс`);
  }
assert.equal(pairs, 21);
console.log('OK');
