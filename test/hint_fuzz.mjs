// Fuzz the hint pipeline: wander into arbitrary legal states, then follow
// hints. Every hinted action MUST be accepted by the engine ('ok'), the hint
// chain must stay optimal, and re-asking after refusals must never loop on an
// action the engine refuses. Run: node test/hint_fuzz.mjs [rounds]

import fs from 'node:fs';
import { solveTight } from '../sim.mjs';
import {
  createGame, loadLevel, tryMove, tryTurn, tick, RULE, busy,
} from '../game/engine.mjs';

const levels = JSON.parse(fs.readFileSync(new URL('../levels.json', import.meta.url), 'utf8'));
const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ROUNDS = Number(process.argv[2] || 60);

function flush(g) {
  let guard = 0;
  while (busy(g) && guard++ < 500) tick(g, RULE.TURN_MS);
}

// main.mjs's reconstruction, verbatim (solveTight = what the hint reveals)
function solveState(g) {
  const grid = g.grid.map(r => r.map(v => (v === 1 ? '#' : '.')));
  grid[g.player.y][g.player.x] = 'P';
  grid[g.goal.y][g.goal.x] = 'G';
  return solveTight({ grid: grid.map(r => r.join('')), rot: g.rot });
}

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

// deterministic RNG so failures are reproducible
let seed = 20261208;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

const MOVES = Object.entries(DIR);
let refusedHints = 0;

for (let i = 0; i < levels.length; i++) {
  const lv = levels[i];
  for (let round = 0; round < ROUNDS; round++) {
    const g = createGame(levels);
    loadLevel(g, i);
    flush(g);

    // wander: 6-14 random legal actions (mix of walks and turns)
    const wanderN = 6 + Math.floor(rnd() * 9);
    for (let w = 0; w < wanderN && g.state === 'playing'; w++) {
      if (rnd() < 0.25) tryTurn(g, rnd() < 0.5 ? 'cw' : 'ccw');
      else { const [name, [dx, dy]] = MOVES[Math.floor(rnd() * MOVES.length)]; tryMove(g, dx, dy); }
      flush(g);
    }
    if (g.state !== 'playing') continue; // wandered into a win — fine

    // follow hints strictly: each hinted action must be engine-accepted
    const baselineTurns = g.turns;
    const hintBudget = solveState(g).turns;   // optimal turns from THIS state
    for (let step = 0; step < 120 && g.state === 'playing'; step++) {
      const res = solveState(g);
      if (!res || !res.path.length) { fail(`${lv.name} r${round}: unsolvable from a legal mid-game state`); break; }
      const action = res.path[0];
      const isTurn = action === 'cw' || action === 'ccw';
      const before = res.turns;
      const r = isTurn ? tryTurn(g, action) : tryMove(g, ...DIR[action]);
      if (r !== 'ok') {
        refusedHints++;
        fail(`${lv.name} r${round} step${step}: hinted "${action}" was ${r.toUpperCase()} — player at (${g.player.x},${g.player.y}) turns=${g.turns}`);
        break;
      }
      flush(g);
      if (g.state === 'won') {
        if (g.turns !== baselineTurns + hintBudget) {
          fail(`${lv.name} r${round}: hint-follow spent ${g.turns - baselineTurns} turns, optimal from that state is ${hintBudget}`);
        }
        break;
      }
      const after = solveState(g).turns;
      const expected = before - (isTurn ? 1 : 0);
      if (after !== expected) {
        fail(`${lv.name} r${round} step${step}: hinted "${action}" leaves ${after} turns, optimal curve expects ${expected}`);
        break;
      }
    }
  }
  console.log(`  ${lv.name}: fuzzed x${ROUNDS}`);
}

console.log(`\nrefused hints: ${refusedHints}`);
console.log(ok ? 'HINT FUZZ OK' : 'HINT FUZZ FAILED');
process.exit(ok ? 0 : 1);
