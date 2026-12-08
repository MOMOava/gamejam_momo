// Search for HARD levels: 9-12 separated turns, proven by the solver.
//
// Strategy: simulated annealing on interior-cell flips (plus player-start
// moves), using the RAW minimum turn count as the climbing gradient. The
// "every turn separated by walking" rule, the openness floor and the step
// budget are only enforced when ACCEPTING a final candidate — during the
// climb, non-separated states are legitimate stepping stones.
//
// Emitted candidates are all PROVEN:
//   - min turns == target (0-1 BFS, sim.mjs)
//   - shape.groups == turns (no double-Q chains)
//   - openness >= OPEN_MIN (hard, but never a dense maze)
//   - steps within [turns*2.5, STEPS_MAX] (real walking between turns)
//
// Run: node search_hard.mjs

import fs from 'node:fs';
import { solve, shape, openRatio } from './sim.mjs';

const W = 11, H = 11, ROT = [1, 1, 9, 9];
const TARGETS = [4, 5, 6, 7, 8, 9, 10, 11, 12];
const PER_TIER = 4;
const OPEN_MIN = 0.36;
const OPEN_PREF = 0.40;
const STEPS_MAX = 44;
const CLIMB_BUDGET = 9000;
const WALL_MS = 200000;      // overall wall-clock cap for the whole search

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const T0_MS = Date.now() + WALL_MS;
const timeLeft = () => Date.now() < T0_MS;

function blank() {
  const g = Array.from({ length: H }, () => new Array(W).fill('.'));
  for (let x = 0; x < W; x++) { g[0][x] = '#'; g[H - 1][x] = '#'; }
  for (let y = 0; y < H; y++) { g[y][0] = '#'; g[y][W - 1] = '#'; }
  return g;
}

// --- structure seeds --------------------------------------------------------

function addPen(g, rand, x0, y0, w, h) {
  if (x0 + w > 9 || y0 + h > 9) return;
  for (let x = x0; x <= x0 + w; x++) { g[y0][x] = '#'; g[y0 + h][x] = '#'; }
  for (let y = y0; y <= y0 + h; y++) { g[y][x0] = '#'; g[y][x0 + w] = '#'; }
  const side = Math.floor(rand() * 4);
  if (side === 0) g[y0][x0 + 1 + Math.floor(rand() * w)] = '.';
  else if (side === 1) g[y0 + h][x0 + 1 + Math.floor(rand() * w)] = '.';
  else if (side === 2) g[y0 + 1 + Math.floor(rand() * h)][x0] = '.';
  else g[y0 + 1 + Math.floor(rand() * h)][x0 + w] = '.';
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

function seedConcentric(g, rand) {
  const cx = 3 + Math.floor(rand() * 3), cy = 3 + Math.floor(rand() * 3);
  let side = Math.floor(rand() * 4);
  for (const half of [3 + Math.floor(rand() * 2), 5 + Math.floor(rand() * 2)]) {
    addPen(g, rand, cx - Math.floor(half / 2), cy - Math.floor(half / 2), half, half);
    side = (side + 1 + Math.floor(rand() * 2)) % 4;
  }
}

function seedRandom(g, rand) {
  const cx = 2 + Math.floor(rand() * 5), cy = 2 + Math.floor(rand() * 5);
  const s1 = 3 + Math.floor(rand() * 3);
  addPen(g, rand, cx, cy, s1, s1);
  if (rand() < 0.8) addPen(g, rand, Math.floor(rand() * 6), Math.floor(rand() * 6), 2 + Math.floor(rand() * 2), 2 + Math.floor(rand() * 2));
  addBars(g, rand, 2 + Math.floor(rand() * 3), 5);
}

function seedSpiral(g, rand) {
  const rings = [
    { x0: 1, y0: 1, w: 8, h: 8 },
    { x0: 2, y0: 2, w: 6, h: 6 },
    { x0: 3, y0: 3, w: 4, h: 4 },
    { x0: 4, y0: 4, w: 2, h: 2 },
  ];
  let side = Math.floor(rand() * 4);
  for (const r of rings) {
    const jx = Math.floor(rand() * 2), jy = Math.floor(rand() * 2);
    const x0 = Math.min(r.x0 + jx, 9 - r.w), y0 = Math.min(r.y0 + jy, 9 - r.h);
    for (let x = x0; x <= x0 + r.w; x++) { g[y0][x] = '#'; g[y0 + r.h][x] = '#'; }
    for (let y = y0; y <= y0 + r.h; y++) { g[y][x0] = '#'; g[y][x0 + r.w] = '#'; }
    const mid = (a, len) => a + 1 + Math.floor(rand() * (len - 1));
    if (side === 0) g[y0][mid(x0, r.w)] = '.';
    else if (side === 1) g[y0 + r.h][mid(x0, r.w)] = '.';
    else if (side === 2) g[mid(y0, r.h)][x0] = '.';
    else g[mid(y0, r.h)][x0 + r.w] = '.';
    side = (side + 1 + Math.floor(rand() * 2)) % 4;
  }
  addBars(g, rand, Math.floor(rand() * 3), 4);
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

const SEEDS = [seedConcentric, seedRandom, seedSpiral];

// --- evaluation -------------------------------------------------------------

function evaluateRaw(grid) {
  const level = { grid, rot: ROT };
  let res;
  try { res = solve(level); } catch { return null; }
  if (!res) return null;
  const s = shape(res.path);
  return { turns: res.turns, groups: s.groups, steps: s.steps, open: openRatio(level) };
}

function finalOk(ev) {
  return ev.groups === ev.turns
    && ev.open >= OPEN_MIN
    && ev.steps <= STEPS_MAX
    && ev.steps >= Math.ceil(ev.turns * 2.5);
}

function cost(ev, target) {
  let c = Math.abs(ev.turns - target) * 10;
  if (ev.turns === target) {
    if (ev.groups !== ev.turns) c += 3;                    // push separation
    if (ev.open < OPEN_MIN) c += (OPEN_MIN - ev.open) * 50;
    if (ev.steps > STEPS_MAX) c += (ev.steps - STEPS_MAX) * 0.5;
    if (ev.steps < Math.ceil(target * 2.5)) c += Math.ceil(target * 2.5) - ev.steps;
  }
  return c;
}

// --- mutations --------------------------------------------------------------

function mutate(rows, rand) {
  const g = rows.map(r => r.split(''));
  const roll = rand();
  if (roll < 0.10) {
    // move the player start to a random free cell
    const cells = [];
    for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
      if (g[y][x] === '.') cells.push([x, y]);
    }
    for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
      if (g[y][x] === 'P') g[y][x] = '.';
    }
    if (cells.length) {
      const [x, y] = cells[Math.floor(rand() * cells.length)];
      g[y][x] = 'P';
    }
  } else {
    const flips = roll < 0.80 ? 1 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 2);
    for (let k = 0; k < flips; k++) {
      const x = 1 + Math.floor(rand() * 9), y = 1 + Math.floor(rand() * 9);
      if (g[y][x] === 'P' || g[y][x] === 'G') continue;
      g[y][x] = g[y][x] === '#' ? '.' : '#';
    }
  }
  return g.map(r => r.join(''));
}

// --- candidate pool ---------------------------------------------------------

const pool = new Map();   // turns -> Map(gridKey -> candidate)
for (const t of TARGETS) pool.set(t, new Map());

function interiorDiff(a, b) {
  let n = 0;
  for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
    if (a[y][x] !== b[y][x]) n++;
  }
  return n;
}

function offer(rows, rand) {
  const ev = evaluateRaw(rows);
  if (!ev || ev.turns !== undefined && !pool.has(ev.turns)) return;
  if (!finalOk(ev)) return;
  const key = rows.join('|');
  const tier = pool.get(ev.turns);
  if (tier.has(key)) return;
  // diversity: reject near-duplicates of an already kept candidate
  for (const c of tier.values()) {
    if (interiorDiff(c.rows, rows) < 8) return;
  }
  const q = ev.open + Math.min(1, ev.steps / (ev.turns * 3)) * 0.1;
  const entry = { ev, quality: q, turns: ev.turns, steps: ev.steps, open: +ev.open.toFixed(2), rows };
  if (tier.size >= PER_TIER) {
    const worst = [...tier.values()].sort((a, b) => a.quality - b.quality)[0];
    if (q <= worst.quality) return;
    tier.delete(rowsKeyOf(tier, worst));
  }
  tier.set(key, entry);
}

function rowsKeyOf(tier, entry) {
  for (const [k, v] of tier) if (v === entry) return k;
  return null;
}

// --- annealing --------------------------------------------------------------

function climb(rows, target, rand, budget) {
  let cur = evaluateRaw(rows);
  if (!cur) return null;
  const T0 = 2.5, T1 = 0.12;
  let found = 0;
  for (let i = 0; i < budget && timeLeft(); i++) {
    if (cur.turns === target && finalOk(cur)) {
      offer(rows, rand);
      if (++found > 30) return rows;
    }
    const cand = mutate(rows, rand);
    const ev = evaluateRaw(cand);
    if (!ev) continue;
    const dc = cost(cur, target), dn = cost(ev, target);
    if (dn <= dc) { rows = cand; cur = ev; continue; }
    const temp = T0 * Math.pow(T1 / T0, i / budget);
    if (rand() < Math.exp(-(dn - dc) / temp)) { rows = cand; cur = ev; }
  }
  return null;
}

function nearestTarget(t) {
  return TARGETS.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a);
}

// --- driver -----------------------------------------------------------------

const seeds = [0x9A11CE, 0xBEEF01, 0xCAFE02, 0xD00D03, 0x5EED04, 0xFACE05];
const chainRand = rng(0xABCDEF);

// Phase A: structure seeds -> anneal toward the nearest target.
for (const seed of seeds) {
  const rand = rng(seed);
  for (let n = 0; n < 90 && timeLeft(); n++) {
    const g = blank();
    SEEDS[Math.floor(rand() * SEEDS.length)](g, rand);
    const grid = finish(g, rand);
    if (!grid) continue;
    const ev0 = evaluateRaw(grid);
    if (!ev0 || ev0.turns < 3) continue;
    const t = nearestTarget(ev0.turns);
    climb(grid, t, rand, CLIMB_BUDGET);
  }
}

// Phase B: chain mode — climb from found candidates toward the next tier.
for (const t of TARGETS) {
  for (const c of [...pool.get(t).values()]) {
    if (!timeLeft()) break;
    const next = t + 1;
    if (pool.has(next)) climb(c.rows, next, chainRand, CLIMB_BUDGET);
    if (pool.has(t + 2)) climb(c.rows, t + 2, chainRand, CLIMB_BUDGET);
  }
}

// Phase C: fresh random restarts until the wall clock runs out.
let restarts = 0;
while (timeLeft()) {
  const rand = rng((restarts + 1) * 0x9E3779B9 >>> 0);
  const g = blank();
  SEEDS[Math.floor(rand() * SEEDS.length)](g, rand);
  const grid = finish(g, rand);
  restarts++;
  if (!grid) continue;
  const ev0 = evaluateRaw(grid);
  if (!ev0 || ev0.turns < 4) continue;
  const t = nearestTarget(ev0.turns);
  climb(grid, t, rand, CLIMB_BUDGET);
  if (restarts % 50 === 0) {
    const sizes = TARGETS.map(t2 => `${t2}:${pool.get(t2).size}`).join(' ');
    console.log(`  [${restarts} restarts] tiers ${sizes}`);
  }
}

// --- report -----------------------------------------------------------------

const out = [];
for (const t of TARGETS) {
  const list = [...pool.get(t).values()].sort((a, b) => b.quality - a.quality);
  console.log(`\n### ${t} turns: ${list.length} candidates (restarts=${restarts})`);
  for (const c of list.slice(0, 8)) console.log(`  steps=${c.steps} open=${c.open}`);
  const top = list[0];
  if (top) {
    console.log(`--- best ${t}-turn (steps=${top.steps} open=${top.open}) ---`);
    console.log(top.rows.join('\n'));
  }
  out.push(...list.slice(0, PER_TIER).map(({ ev, rows, ...rest }) => ({ ...rest, grid: rows })));
}

fs.writeFileSync(new URL('./hard_candidates.json', import.meta.url),
  JSON.stringify(out, null, 2));
console.log(`\nwrote hard_candidates.json (${out.length} levels)`);
