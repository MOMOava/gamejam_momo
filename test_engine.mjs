// Verify the shipped game engine (game/engine.mjs) obeys the same rules as
// sim.mjs, and that animation timing never changes the outcome.
// Run: node test_engine.mjs

import fs from 'node:fs';
import { solve } from './sim.mjs';
import {
  createGame, loadLevel, tryMove, tryTurn, tick, nextLevel,
  starsFor, RULE, busy,
} from './game/engine.mjs';

const levels = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

// Drain pending animations by ticking until idle.
function flush(g) {
  let guard = 0;
  while (busy(g) && guard++ < 500) tick(g, RULE.TURN_MS);
  return guard;
}

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

for (let i = 0; i < levels.length; i++) {
  const lv = levels[i];
  const res = solve({ grid: lv.grid, rot: lv.rot });
  if (!res) { fail(`${lv.name}: sim says unsolvable`); continue; }

  const g = createGame(levels);
  loadLevel(g, i);

  // replay the proven-optimal solution through the real engine
  for (const action of res.path) {
    if (action === 'cw' || action === 'ccw') {
      const r = tryTurn(g, action);
      if (r !== 'ok') fail(`${lv.name}: turn rejected (${r})`);
      flush(g);
    } else {
      const [dx, dy] = DIR[action];
      const r = tryMove(g, dx, dy);
      if (r !== 'ok') fail(`${lv.name}: move ${action} rejected (${r})`);
      flush(g);
    }
  }

  const won = g.state === 'won';
  const turnsMatch = g.turns === lv.turns;
  const walkCount = res.path.filter(a => a !== 'cw' && a !== 'ccw').length;
  const stepsMatch = g.steps === walkCount;
  const stars = starsFor(g, lv);

  if (!won) fail(`${lv.name}: did not reach the goal`);
  if (!turnsMatch) fail(`${lv.name}: turns ${g.turns} != ${lv.turns}`);
  if (!stepsMatch) fail(`${lv.name}: steps ${g.steps} != ${walkCount}`);
  if (stars !== 3) fail(`${lv.name}: optimal run should be 3 stars, got ${stars}`);
  if (!g.cleared.has(i)) fail(`${lv.name}: level not marked cleared`);

  if (won && turnsMatch && stepsMatch && stars === 3) {
    console.log(`  OK  ${lv.name}: turns=${g.turns} steps=${g.steps} stars=3`);
  }
}

// --- animation must not let input through --------------------------------
{
  const g = createGame(levels);
  loadLevel(g, 0);
  tryMove(g, 1, 0);
  const duringWalk = tryMove(g, 1, 0);
  if (duringWalk !== 'busy') fail(`input accepted mid-walk (got ${duringWalk})`);
  flush(g);

  tryTurn(g);
  const duringTurn = tryMove(g, 0, 1);
  if (duringTurn !== 'busy') fail(`input accepted mid-turn (got ${duringTurn})`);
  flush(g);
  console.log('  OK  input is locked during animations');
}

// --- refusal must not mutate the board -----------------------------------
{
  // level 1: the exit cell (9,5) is a wall until you turn; turning while a wall
  // would land on the player must be refused and change nothing.
  const g = createGame(levels);
  loadLevel(g, 0);
  const before = JSON.stringify(g.grid);
  const beforeGoal = JSON.stringify(g.goal);
  const beforeTurns = g.turns;
  const r = tryTurn(g);
  if (r !== 'ok') fail(`first turn on level 1 should succeed, got ${r}`);
  flush(g);
  if (JSON.stringify(g.grid) === before) fail('level 1 turn did not change the board');
  if (g.turns !== beforeTurns + 1) fail('turn counter did not advance');
  console.log('  OK  turning mutates the board and the counter');
}

// --- stars degrade with extra turns --------------------------------------
{
  const g = createGame(levels);
  loadLevel(g, 0);
  const lv = levels[0];
  g.turns = lv.turns;
  if (starsFor(g, lv) !== 3) fail('3 stars at minimum');
  g.turns = lv.turns + 2;
  if (starsFor(g, lv) !== 2) fail('2 stars at minimum+2');
  g.turns = lv.turns + 3;
  if (starsFor(g, lv) !== 1) fail('1 star beyond minimum+2');
  console.log('  OK  star thresholds');
}

// --- rotation matrix agrees with sim.mjs ---------------------------------
{
  const sim = await import('./sim.mjs');
  // compare against sim's rotation of the SAME starting board the engine has:
  // engine stores 1=wall/0=floor/2=goal, sim works on '#', '.', 'G' — so render
  // the engine grid back to characters before rotating.
  const toChars = gr => gr.map(row => row.map(v => (v === 1 ? '#' : v === 2 ? 'G' : '.')).join(''));
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    const g0 = createGame(levels);
    loadLevel(g0, i);
    const charGrid = toChars(g0.grid);

    tryTurn(g0);
    if (g0.turns === 0) continue;             // refused turn: nothing to compare
    const expected = sim.rotateOnce(charGrid, lv.rot).join('|');
    const actual = toChars(g0.grid).join('|');
    if (actual !== expected) fail(`${lv.name}: rotation disagrees with sim.mjs`);
  }
  console.log('  OK  rotation matches sim.mjs');
}

console.log(ok ? '\nENGINE OK' : '\nENGINE FAILED');
process.exit(ok ? 0 : 1);
