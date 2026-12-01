// Search for hard levels where EVERY turn is separated by walking
// (turn groups == turn count). A "turn turn" chain is legal but reads as a bug
// to players, so it is excluded here.
// Run: node search_separated.mjs

import fs from 'node:fs';
import { solve, shape, openRatio } from './sim.mjs';

const W = 11, H = 11, ROT = [1, 1, 9, 9];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function blank() {
  const g = Array.from({ length: H }, () => new Array(W).fill('.'));
  for (let x = 0; x < W; x++) { g[0][x] = '#'; g[H - 1][x] = '#'; }
  for (let y = 0; y < H; y++) { g[y][0] = '#'; g[y][W - 1] = '#'; }
  return g;
}

function addPen(g, rand) {
  const w = 3 + Math.floor(rand() * 4);
  const h = 3 + Math.floor(rand() * 4);
  if (w >= 9 || h >= 9) return;
  const x0 = 1 + Math.floor(rand() * (9 - w));
  const y0 = 1 + Math.floor(rand() * (9 - h));
  for (let x = x0; x <= x0 + w; x++) { g[y0][x] = '#'; g[y0 + h][x] = '#'; }
  for (let y = y0; y <= y0 + h; y++) { g[y][x0] = '#'; g[y][x0 + w] = '#'; }
  const side = Math.floor(rand() * 4);
  if (side === 0) g[y0][x0 + 1 + Math.floor(rand() * (w - 1))] = '.';
  else if (side === 1) g[y0 + h][x0 + 1 + Math.floor(rand() * (w - 1))] = '.';
  else if (side === 2) g[y0 + 1 + Math.floor(rand() * (h - 1))][x0] = '.';
  else g[y0 + 1 + Math.floor(rand() * (h - 1))][x0 + w] = '.';
}

function addBars(g, rand, n) {
  for (let i = 0; i < n; i++) {
    const horizontal = rand() < 0.5;
    const len = 2 + Math.floor(rand() * 5);
    if (horizontal) {
      const y = 1 + Math.floor(rand() * 9);
      const x0 = 1 + Math.floor(rand() * (9 - len + 1));
      for (let x = x0; x < x0 + len; x++) g[y][x] = '#';
    } else {
      const x = 1 + Math.floor(rand() * 9);
      const y0 = 1 + Math.floor(rand() * (9 - len + 1));
      for (let y = y0; y < y0 + len; y++) g[y][x] = '#';
    }
  }
}

function finish(g, rand) {
  g[5][9] = '.';
  g[5][10] = 'G';
  g[4][10] = '#'; g[6][10] = '#';
  const cells = [];
  for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
    if (g[y][x] !== '#' && !(x === 9 && y === 5)) cells.push([x, y]);
  }
  if (!cells.length) return null;
  const [px, py] = cells[Math.floor(rand() * cells.length)];
  g[py][px] = 'P';
  return g.map(r => r.join(''));
}

const rand = rng(0xD1FF1C);
const best = new Map();
const want = new Set([3, 4, 5, 6]);

for (let attempt = 0; attempt < 1500000; attempt++) {
  const g = blank();
  addPen(g, rand);
  if (rand() < 0.6) addPen(g, rand);
  addBars(g, rand, 1 + Math.floor(rand() * 4));
  const grid = finish(g, rand);
  if (!grid) continue;

  const level = { grid, rot: ROT };
  let res;
  try { res = solve(level); } catch { continue; }
  if (!res || !want.has(res.turns)) continue;

  const s = shape(res.path);
  if (s.groups !== res.turns) continue;         // every turn separated by walking
  if (s.steps < res.turns * 3) continue;        // real walking between turns
  if (s.steps > 46) continue;                   // not a tedium marathon
  if (openRatio(level) < 0.50) continue;

  const score = res.turns * 12 + s.steps;
  const cur = best.get(res.turns);
  if (!cur || score > cur.score) {
    best.set(res.turns, { score, grid, turns: res.turns, groups: s.groups, steps: s.steps, path: res.path });
  }
}

const out = [];
for (const t of [...best.keys()].sort((a, b) => a - b)) {
  const c = best.get(t);
  console.log(`\n===== ${t} turns, all separated (groups=${c.groups} steps=${c.steps}) =====`);
  console.log(c.grid.join('\n'));
  console.log('path:', c.path.join(' '));
  out.push({ turns: c.turns, steps: c.steps, groups: c.groups, grid: c.grid });
}
if (!out.length) console.log('nothing found');
fs.writeFileSync(new URL('./separated_candidates.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('\nwrote separated_candidates.json');
