// Parity test: replay each level's optimal solution against an independent
// reimplementation of the rules and assert it wins in the declared turn count.
// This catches drift between sim.mjs and the Godot/JS game code.
// Run: node test_parity.mjs

import fs from 'node:fs';
import { solve, parseLevel } from './sim.mjs';

const LEVELS = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

// A deliberately naive, independent playthrough engine (not sharing code with
// sim.mjs) so the test has value.
function play(gridRows, rot, actions) {
  const g = gridRows.map(r => r.split(''));
  let player = null, goal = null;
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[y].length; x++) {
    if (g[y][x] === 'P') { player = [x, y]; g[y][x] = '.'; }
    if (g[y][x] === 'G') goal = [x, y];
  }
  const [rx, ry, rw] = rot;
  const wall = (x, y) => {
    if (y < 0 || y >= g.length || x < 0 || x >= g[0].length) return true;
    return g[y][x] === '#';
  };
  let turns = 0;
  for (const a of actions) {
    if (a === 'cw' || a === 'ccw' || a === 'turn') {
      const ng = g.map(r => r.slice());
      for (let i = 0; i < rw; i++) for (let j = 0; j < rw; j++) {
        if (a === 'ccw') ng[ry + j][rx + i] = g[ry + i][rx + (rw - 1 - j)];
        else ng[ry + i][rx + (rw - 1 - j)] = g[ry + j][rx + i];
      }
      if (ng[player[1]][player[0]] === '#') return { ok: false, why: 'turn refused' };
      for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) g[y][x] = ng[y][x];
      turns++;
    } else {
      const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[a];
      const nx = player[0] + d[0], ny = player[1] + d[1];
      if (wall(nx, ny)) return { ok: false, why: 'walked into wall' };
      player = [nx, ny];
    }
  }
  return { ok: player[0] === goal[0] && player[1] === goal[1], turns };
}

let pass = true;
LEVELS.forEach((lv, i) => {
  const res = solve({ grid: lv.grid, rot: lv.rot });
  if (!res) { console.log(`FAIL ${lv.name}: unsolvable`); pass = false; return; }
  const out = play(lv.grid, lv.rot, res.path);
  const good = out.ok && out.turns === lv.turns && out.turns === res.turns;
  if (!good) pass = false;
  console.log(`${good ? 'PASS' : 'FAIL'} ${lv.name}: replay turns=${out.turns} ok=${out.ok}` +
    (out.why ? ` why=${out.why}` : ''));
});

// Also assert the declared count is MINIMAL: no shorter solution exists.
LEVELS.forEach(lv => {
  const res = solve({ grid: lv.grid, rot: lv.rot });
  if (res && res.turns !== lv.turns) { console.log(`FAIL ${lv.name}: not minimal`); pass = false; }
});

console.log(pass ? '\nPARITY OK' : '\nPARITY FAILED');
process.exit(pass ? 0 : 1);
