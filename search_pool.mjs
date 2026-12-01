// Collect MULTIPLE distinct quality levels per turn-count instead of only the
// single best one, so the game can ship a longer difficulty ramp.
// Run: node search_pool.mjs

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

function addPen(g, rand, a, b) {
  const w = a + Math.floor(rand() * (b - a + 1));
  const h = a + Math.floor(rand() * (b - a + 1));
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

function addBars(g, rand, n, maxLen) {
  for (let i = 0; i < n; i++) {
    const horizontal = rand() < 0.5;
    const len = 2 + Math.floor(rand() * maxLen);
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

const pool = new Map();  // turns -> array
const want = [3, 4, 5, 6];
for (const t of want) pool.set(t, []);
const seen = new Set();

const seeds = [0x11AA33, 0x22BB44, 0x33CC55, 0x44DD66];
for (const seed of seeds) {
  const rand = rng(seed);
  for (let attempt = 0; attempt < 550000; attempt++) {
    const g = blank();
    addPen(g, rand, 3, 5);
    if (rand() < 0.7) addPen(g, rand, 3, 4);
    if (rand() < 0.35) addPen(g, rand, 3, 4);
    addBars(g, rand, 1 + Math.floor(rand() * 4), 4);
    const grid = finish(g, rand);
    if (!grid) continue;

    const level = { grid, rot: ROT };
    let res;
    try { res = solve(level); } catch { continue; }
    if (!res || !pool.has(res.turns)) continue;
    if (pool.get(res.turns).length >= 6) continue;

    const ratio = openRatio(level);
    if (ratio < 0.45 || ratio > 0.62) continue;
    const s = shape(res.path);
    if (s.groups !== res.turns) continue;
    if (s.steps < res.turns * 3 || s.steps > 44) continue;

    const key = grid.join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    pool.get(res.turns).push({ turns: res.turns, steps: s.steps, groups: s.groups, open: +ratio.toFixed(2), grid });
  }
}

const out = [];
for (const t of want) {
  const list = pool.get(t);
  list.sort((a, b) => b.steps - a.steps);
  console.log(`\n### ${t} turns: ${list.length} candidates`);
  for (const c of list) console.log(`  steps=${c.steps} open=${c.open}`);
  out.push(...list);
}
fs.writeFileSync(new URL('./pool_candidates.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(`\nwrote pool_candidates.json (${out.length} levels)`);

// print the top grid of each
for (const t of want) {
  const list = pool.get(t);
  if (!list.length) continue;
  const c = list[0];
  console.log(`\n--- best ${t}-turn (steps=${c.steps}) ---`);
  console.log(c.grid.join('\n'));
}
