// Core rules + solver for TURN.
// This is the reference implementation: game/engine.mjs mirrors these rules for
// the running game, and every tool here imports from this file.
//
// RULES
//  1. Grid of '#' (wall) and '.' (floor). 'P' = player start, 'G' = goal door.
//  2. `rot` = [x, y, w, h] names the ROTATING BLOCK (must be square).
//     Only cells inside that block turn. Everything outside never moves.
//  3. Turn = rotate the block 90 degrees CLOCKWISE ('cw') or COUNTER-CLOCKWISE
//     ('ccw'). THE PLAYER DOES NOT TURN. The room turns around the player.
//  4. A turn is REFUSED if a wall would land on the player's cell.
//  5. Walking is 4-directional, one cell per step, onto non-wall cells.
//  6. Win = stand on the goal cell.
//
// Cell (x, y) inside the block maps to (rx + rw-1-(y-ry), ry + (x-rx)) on a turn.

export const DIRS = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

export function rotateOnce(grid, rot, dir = 'cw') {
  const [rx, ry, rw, rh] = rot;
  if (rw !== rh) throw new Error('rotating block must be square');
  const g = grid.map(r => r.split(''));
  const out = g.map(r => r.slice());
  if (dir === 'ccw') {
    // counter-clockwise: local (x,y) -> (y, rw-1-x)
    for (let i = 0; i < rw; i++) {
      for (let j = 0; j < rh; j++) {
        out[ry + j][rx + i] = g[ry + i][rx + (rw - 1 - j)];
      }
    }
  } else {
    for (let i = 0; i < rw; i++) {
      for (let j = 0; j < rh; j++) {
        out[ry + i][rx + (rw - 1 - j)] = g[ry + j][rx + i];
      }
    }
  }
  return out.map(r => r.join(''));
}

export function allOrientations(grid, rot) {
  const outs = [grid];
  for (let k = 0; k < 3; k++) outs.push(rotateOnce(outs[k], rot));
  return outs;
}

export function parseLevel(level) {
  let player = null, goal = null;
  for (let y = 0; y < level.grid.length; y++) {
    for (let x = 0; x < level.grid[y].length; x++) {
      if (level.grid[y][x] === 'P') player = [x, y];
      if (level.grid[y][x] === 'G') goal = [x, y];
    }
  }
  if (!player) throw new Error('level has no P');
  if (!goal) throw new Error('level has no G');
  return {
    orients: allOrientations(level.grid, level.rot),
    player, goal,
    walk: c => c !== '#',
  };
}

// 0-1 BFS weighted by turns, with BOTH turn directions available.
// Returns null if unsolvable, else { turns, path } where path is an array of
// 'cw' | 'ccw' | 'up' | 'down' | 'left' | 'right'.
export function solve(level) {
  const { orients, player, goal, walk } = parseLevel(level);
  const H = orients[0].length, W = orients[0][0].length;
  const at = (o, x, y) => orients[o][y][x];

  const dist = Array.from({ length: 4 }, () =>
    Array.from({ length: H }, () => new Array(W).fill(Infinity)));
  const prev = Array.from({ length: 4 }, () =>
    Array.from({ length: H }, () => new Array(W).fill(null)));

  const deque = [];
  dist[0][player[1]][player[0]] = 0;
  deque.push([0, player[0], player[1]]);

  let best = null, bestD = Infinity;
  while (deque.length) {
    const [o, x, y] = deque.shift();
    const d = dist[o][y][x];
    if (d > bestD) continue;
    if (x === goal[0] && y === goal[1]) {
      if (d < bestD) { bestD = d; best = [o, x, y]; }
      continue;
    }
    for (const [name, [dx, dy]] of Object.entries(DIRS)) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      if (!walk(at(o, nx, ny))) continue;
      if (d < dist[o][ny][nx]) {
        dist[o][ny][nx] = d;
        prev[o][ny][nx] = [o, x, y, name];
        deque.unshift([o, nx, ny]);
      }
    }
    // both turn directions cost 1; CCW from orientation o lands on o-1 (= o+3)
    for (const [no, tok] of [[(o + 1) % 4, 'cw'], [(o + 3) % 4, 'ccw']]) {
      if (walk(at(no, x, y)) && d + 1 < dist[no][y][x]) {
        dist[no][y][x] = d + 1;
        prev[no][y][x] = [o, x, y, tok];
        deque.push([no, x, y]);
      }
    }
  }
  if (!best) return null;

  const path = [];
  let cur = best;
  while (cur) {
    const p = prev[cur[0]][cur[2]][cur[1]];
    if (!p) break;
    path.push(p[3]);
    cur = [p[0], p[1], p[2]];
  }
  path.reverse();
  return { turns: bestD, path };
}

// Lexicographic variant: fewest TURNS first, then fewest WALK steps.
//
// solve() treats walks as free, which is right for scoring puzzles but wrong
// for hints: among equally-optimal routes it can pick one that paces back and
// forth or detours through corridors that "feel" pointless. Players following
// hints want the most direct optimal route, so the hint layer uses this
// Dijkstra where cost = turns * 4096 + walks (4096 > any walk count a shortest
// path can have on these boards, so the order is exactly lexicographic).
export function solveTight(level) {
  const { orients, player, goal, walk } = parseLevel(level);
  const H = orients[0].length, W = orients[0][0].length;
  const at = (o, x, y) => orients[o][y][x];
  const WALK_UNIT = 4096;

  const dist = Array.from({ length: 4 }, () =>
    Array.from({ length: H }, () => new Array(W).fill(Infinity)));
  const prev = Array.from({ length: 4 }, () =>
    Array.from({ length: H }, () => new Array(W).fill(null)));

  // tiny binary min-heap of [cost, o, x, y]
  const heap = [];
  const hpush = item => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const hpop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  dist[0][player[1]][player[0]] = 0;
  hpush([0, 0, player[0], player[1]]);

  let best = null, bestCost = Infinity;
  while (heap.length) {
    const [d, o, x, y] = hpop();
    if (d > dist[o][y][x]) continue;           // stale heap entry
    if (x === goal[0] && y === goal[1]) {
      if (d < bestCost) { bestCost = d; best = [o, x, y]; }
      continue;
    }
    for (const [name, [dx, dy]] of Object.entries(DIRS)) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      if (!walk(at(o, nx, ny))) continue;
      const nd = d + 1;
      if (nd < dist[o][ny][nx]) {
        dist[o][ny][nx] = nd;
        prev[o][ny][nx] = [o, x, y, name];
        hpush([nd, o, nx, ny]);
      }
    }
    for (const [no, tok] of [[(o + 1) % 4, 'cw'], [(o + 3) % 4, 'ccw']]) {
      const nd = d + WALK_UNIT;
      if (walk(at(no, x, y)) && nd < dist[no][y][x]) {
        dist[no][y][x] = nd;
        prev[no][y][x] = [o, x, y, tok];
        hpush([nd, no, x, y]);
      }
    }
  }
  if (!best) return null;

  const path = [];
  let cur = best;
  while (cur) {
    const p = prev[cur[0]][cur[2]][cur[1]];
    if (!p) break;
    path.push(p[3]);
    cur = [p[0], p[1], p[2]];
  }
  path.reverse();
  return { turns: Math.floor(bestCost / WALK_UNIT), steps: bestCost % WALK_UNIT, path };
}

// How many separate turning "groups" the solution uses, and how many steps
// are walked. A good puzzle alternates: turn, walk, turn, walk.
export function shape(path) {
  let groups = 0, steps = 0, inTurn = false;
  for (const a of path) {
    if (a === 'cw' || a === 'ccw' || a === 'turn') {
      if (!inTurn) { groups++; inTurn = true; }
    } else { steps++; inTurn = false; }
  }
  return { groups, steps };
}

export function wallCount(level) {
  let n = 0;
  for (const row of level.grid) for (const c of row) if (c === '#') n++;
  return n;
}

export function openRatio(level) {
  let open = 0, total = 0;
  for (const row of level.grid) for (const c of row) {
    total++;
    if (c !== '#') open++;
  }
  return open / total;
}
