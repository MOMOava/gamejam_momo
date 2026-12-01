// Design tool: take a hand-drawn room, print all four orientations, and report
// the minimum turn count plus the shape of the solution (turn groups / steps).
// Run: node probe.mjs            (runs the built-in candidate list)
//      node probe.mjs <file.json> (probe levels from a JSON array)

import { solve, parseLevel, shape, openRatio } from './sim.mjs';
import fs from 'node:fs';

const W = 11, H = 11, ROT = [1, 1, 9, 9];

export function makeGrid(walls, player, goal = [10, 5]) {
  const g = Array.from({ length: H }, () => new Array(W).fill('.'));
  for (let x = 0; x < W; x++) { g[0][x] = '#'; g[H - 1][x] = '#'; }
  for (let y = 0; y < H; y++) { g[y][0] = '#'; g[y][W - 1] = '#'; }
  for (const [x, y] of walls) g[y][x] = '#';
  g[goal[1]][goal[0]] = 'G';
  g[player[1]][player[0]] = 'P';
  return g.map(r => r.join(''));
}

// Rotate a single grid clockwise about the block, and move a point with it.
export function rotGrid(g) {
  const out = Array.from({ length: H }, () => new Array(W).fill('.'));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[x][W - 1 - y] = g[y][x];
  return out.map(r => r.join(''));
}
export function rotPoint([x, y]) { return [W - 1 - y, x]; }

export function probe(name, walls, player, goal = [10, 5]) {
  const grid = makeGrid(walls, player, goal);
  const level = { grid, rot: ROT };
  const { orients, player: p0, goal: gpos } = parseLevel(level);

  console.log(`\n########## ${name} ##########`);
  let p = p0;
  for (let o = 0; o < 4; o++) {
    const rows = orients[o].map(r => r.split(''));
    rows[p[1]][p[0]] = 'P';
    rows[gpos[1]][gpos[0]] = 'G';
    console.log(`  -- orientation ${o} --   player=${p}`);
    for (const r of rows) console.log('   ' + r.join(''));
    p = rotPoint(p);
  }

  let res = null, err = null;
  try { res = solve(level); } catch (e) { err = e.message; }
  if (err) { console.log('  >>> ERROR', err); return null; }
  if (!res) { console.log('  >>> UNSOLVABLE'); return null; }
  const s = shape(res.path);
  console.log(`  >>> min turns = ${res.turns}, turn groups = ${s.groups}, steps = ${s.steps}, open = ${openRatio(level).toFixed(2)}`);
  console.log('  >>> solution:', res.path.join(' '));
  return { turns: res.turns, ...s };
}

const CANDIDATES = [
  ['A: single ring blocker at (9,5)', [[9, 5]], [5, 5]],
  ['B: ring blockers (9,5)+(5,9)', [[9, 5], [5, 9]], [5, 5]],
  ['C: ring (9,5)+(5,9)+(1,5)', [[9, 5], [5, 9], [1, 5]], [5, 5]],
  ['D: wall column x=8', [[8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 6], [8, 7], [8, 8], [8, 9]], [5, 5]],
];

if (process.argv[2]) {
  const levels = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  for (const lv of levels) {
    const rows = lv.grid;
    let p = null, gl = null;
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      if (rows[y][x] === 'P') p = [x, y];
      if (rows[y][x] === 'G') gl = [x, y];
    }
    const walls = [];
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      if (rows[y][x] === '#') walls.push([x, y]);
    }
    probe(lv.name ?? 'level', walls, p, gl);
  }
} else {
  for (const [name, walls, player] of CANDIDATES) probe(name, walls, player);
}
