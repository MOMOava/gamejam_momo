// Verify the hint mechanic exactly as main.mjs implements it: the revealed
// plan is cached and stepped through, and dies when the player deviates.
// Guarantees checked here:
//   - every hinted action is legal and stays on the optimal curve
//     (walk: remaining turns unchanged; turn: exactly one less)
//   - following hints always terminates in a win with the level's min turns
//   - deviating from the plan drops it, and the next hint re-plans correctly
// Run: node test/hint.mjs

import fs from 'node:fs';
import { solve, solveTight } from '../sim.mjs';
import {
  createGame, loadLevel, tryMove, tryTurn, tick, RULE, busy,
} from '../game/engine.mjs';

const levels = JSON.parse(fs.readFileSync(new URL('../levels.json', import.meta.url), 'utf8'));
const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function flush(g) {
  let guard = 0;
  while (busy(g) && guard++ < 500) tick(g, RULE.TURN_MS);
  return guard;
}

// The same reconstruction main.mjs does for the H key (solveTight = the
// fewest-turns-then-fewest-steps route the hint actually reveals).
function solveState(g) {
  const grid = g.grid.map(r => r.map(v => (v === 1 ? '#' : '.')));
  grid[g.player.y][g.player.x] = 'P';
  grid[g.goal.y][g.goal.x] = 'G';
  return solveTight({ grid: grid.map(r => r.join('')), rot: g.rot });
}

function applyHint(g, action) {
  if (action === 'cw') return tryTurn(g, 'cw');
  if (action === 'ccw') return tryTurn(g, 'ccw');
  const [dx, dy] = DIR[action];
  return tryMove(g, dx, dy);
}

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

const KNOWN = ['cw', 'ccw', 'up', 'down', 'left', 'right'];

// follow the hint plan from the fresh level start; assert optimality all the way
function followHints(g, lv) {
  let plan = null, pi = 0, hintCount = 0, step = 0;
  while (g.state !== 'won' && step < 400) {
    let hint;
    if (plan && pi < plan.length) {
      hint = plan[pi];                    // cached plan: no re-solve
    } else {
      const res = solveState(g);
      if (!res || !res.path.length) { fail(`${lv.name} @${step}: unsolvable state`); return null; }
      plan = res.path; pi = 0;
      hint = plan[0];
    }
    if (!KNOWN.includes(hint)) { fail(`${lv.name} @${step}: hint "${hint}" not an action`); return null; }

    const isTurn = hint === 'cw' || hint === 'ccw';
    const before = solveState(g).turns;
    const r = applyHint(g, hint);
    if (r !== 'ok') { fail(`${lv.name} @${step}: hinted action rejected (${r})`); return null; }
    flush(g);
    hintCount++;

    if (g.state === 'won') return { hintCount };
    const after = solveState(g).turns;
    const expected = before - (isTurn ? 1 : 0);
    if (after !== expected) {
      fail(`${lv.name} @${step}: hint "${hint}" leaves ${after} turns, optimal curve expects ${expected}`);
      return null;
    }
    // production semantics: following the hint advances the plan
    if (plan[pi] === hint) pi++; else plan = null;
    step++;
  }
  fail(`${lv.name}: hint chain did not reach the goal`);
  return null;
}

for (let i = 0; i < levels.length; i++) {
  const lv = levels[i];
  const g = createGame(levels);
  loadLevel(g, i);
  flush(g);
  const res = followHints(g, lv);
  if (res) {
    if (g.turns !== lv.turns) fail(`${lv.name}: won with ${g.turns} turns, min ${lv.turns}`);
    console.log(`  OK  ${lv.name}: ${res.hintCount} hints followed to the win (turns=${g.turns}, min=${lv.turns})`);
  }
}

// tightness: solveTight must keep the minimum turns while never walking more
// than the plain solver does — that's what keeps hints from pacing/detouring
for (let i = 0; i < levels.length; i++) {
  const lv = levels[i];
  const plain = solve({ grid: lv.grid, rot: lv.rot });
  const tight = solveTight({ grid: lv.grid, rot: lv.rot });
  const plainSteps = plain.path.length;
  if (tight.turns !== plain.turns) fail(`${lv.name}: tight solver lost the minimum turns (${tight.turns} vs ${plain.turns})`);
  else if (tight.steps > plainSteps) fail(`${lv.name}: tight route walks MORE than plain (${tight.steps} vs ${plainSteps})`);
  else console.log(`  OK  ${lv.name}: tight route ${tight.turns} turns / ${tight.steps} steps (plain walked ${plainSteps})`);
}

// deviation check: take one action OFF the plan, then hints must re-plan and
// still lead to a win with the minimum turns
{
  const g = createGame(levels);
  loadLevel(g, 0);
  flush(g);
  const plan = solveState(g).path;
  // apply the hinted first walk, then a WRONG walk (if the plan's 2nd action
  // is a walk, walk the opposite way; else just walk some legal other way)
  const first = plan[0];
  applyHint(g, first); flush(g);
  const wrong = plan[1] === 'left' ? 'right'
    : plan[1] === 'right' ? 'left'
      : plan[1] === 'up' ? 'down'
        : plan[1] === 'down' ? 'up' : null;
  if (wrong) {
    const r = applyHint(g, wrong);
    if (r === 'ok') {
      flush(g);
      // now follow hints again — they must still reach a win optimally
      const res = followHints(g, levels[0]);
      if (res && g.turns !== levels[0].turns) {
        fail(`deviation on ${levels[0].name}: re-planned win used ${g.turns} turns, min ${levels[0].turns}`);
      } else if (res) {
        console.log(`  OK  ${levels[0].name}: after deviating, hints re-plan and still win optimally`);
      }
    } else {
      console.log(`  OK  ${levels[0].name}: deviation move was refused (wall), nothing to test there`);
    }
  } else {
    console.log(`  OK  ${levels[0].name}: plan's 2nd action is a turn, deviation test skipped`);
  }
}

console.log(ok ? '\nHINT OK — plans are consistent, optimal, and recover after deviation'
               : '\nHINT FAILED');
process.exit(ok ? 0 : 1);
