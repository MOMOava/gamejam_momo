// TURN — game layer (state, rules, animation timing).
// Rules are identical to sim.mjs; this file adds presentation state on top.
// Kept engine-free so it can be driven by a DOM harness in tests.

export const RULE = {
  WALK_MS: 110,     // one step easing
  TURN_MS: 260,     // quarter-turn easing
  REFUSE_MS: 300,   // red flash when a wall would crush you
  WIN_MS: 1500,     // victory hold before advancing
};

// --- level state -----------------------------------------------------------

export function parseGrid(rows) {
  const grid = [];
  let player = null, goal = null;
  for (let y = 0; y < rows.length; y++) {
    const row = [];
    for (let x = 0; x < rows[y].length; x++) {
      const c = rows[y][x];
      if (c === '#') row.push(1);
      else if (c === 'G') { row.push(2); goal = { x, y }; }
      else if (c === 'P') { row.push(0); player = { x, y }; }
      else row.push(0);
    }
    grid.push(row);
  }
  return { grid, player, goal };
}

export function createGame(levels) {
  return {
    levels,
    index: 0,
    grid: [],
    rot: [1, 1, 9, 9],
    player: { x: 0, y: 0 },
    goal: { x: 0, y: 0 },
    turns: 0,
    steps: 0,
    state: 'playing',      // playing | won
    cleared: new Set(),
    // animation
    walkAnim: null,        // {from:{x,y}, to:{x,y}, t:0..1, dir:{x,y}}
    turnAnim: null,        // {t:0..1}
    prevGrid: null,        // grid before the in-flight turn (for animation)
    refuseAnim: 0,         // 0..1 decaying
    winAnim: 0,            // ms elapsed since the win (drives the overlay reveal)
    winHoldDone: false,    // true once the hold finished OR the player skipped it
    winSoundPlayed: false, // guard so the victory jingle fires exactly once
    winSignalSent: false,  // guard so the 'win' event is emitted exactly once
    // rolling counters so the HUD can tick up
    shownTurns: 0,
    shownSteps: 0,
  };
}

export function loadLevel(g, i) {
  const lv = g.levels[i];
  const parsed = parseGrid(lv.grid);
  g.index = i;
  g.grid = parsed.grid;
  g.player = { ...parsed.player };
  g.goal = { ...parsed.goal };
  g.rot = lv.rot.slice();
  g.turns = 0;
  g.steps = 0;
  g.shownTurns = 0;
  g.shownSteps = 0;
  g.state = 'playing';
  g.walkAnim = null;
  g.turnAnim = null;
  g.prevGrid = null;
  g.refuseAnim = 0;
  g.winAnim = 0;
  g.winHoldDone = false;
  g.winSoundPlayed = false;
  g.winSignalSent = false;
}

// --- rules -----------------------------------------------------------------

export function isWall(g, x, y) {
  if (y < 0 || y >= g.grid.length || x < 0 || x >= g.grid[0].length) return true;
  return g.grid[y][x] === 1;
}

// Quarter turn of the rot block. dir='cw' (default) or 'ccw'.
// CW:  cell (x,y) -> (rx+rw-1-(y-ry), ry+(x-rx))
// CCW: cell (x,y) -> (rx+(y-ry), ry+rw-1-(x-rx))
export function rotateGridOnce(grid, rot, dir = 'cw') {
  const [rx, ry, rw] = rot;
  const out = grid.map(r => r.slice());
  if (dir === 'ccw') {
    for (let i = 0; i < rw; i++) {
      for (let j = 0; j < rw; j++) {
        out[ry + j][rx + i] = grid[ry + i][rx + (rw - 1 - j)];
      }
    }
  } else {
    for (let i = 0; i < rw; i++) {
      for (let j = 0; j < rw; j++) {
        out[ry + i][rx + (rw - 1 - j)] = grid[ry + j][rx + i];
      }
    }
  }
  return out;
}

export function rotatePoint(p, rot, dir = 'cw') {
  const [rx, ry, rw] = rot;
  if (p.x < rx || p.x > rx + rw - 1 || p.y < ry || p.y > ry + rw - 1) return { ...p };
  if (dir === 'ccw') return { x: rx + (p.y - ry), y: ry + (rw - 1 - (p.x - rx)) };
  return { x: rx + (rw - 1 - (p.y - ry)), y: ry + (p.x - rx) };
}

export function busy(g) {
  return g.walkAnim !== null || g.turnAnim !== null;
}

export function tryTurn(g, dir = 'cw') {
  if (g.state !== 'playing' || busy(g)) return 'busy';
  const next = rotateGridOnce(g.grid, g.rot, dir);
  if (next[g.player.y][g.player.x] === 1) {
    g.refuseAnim = 1;
    return 'refused';
  }
  // keep the pre-turn grid so the renderer can animate the block rotating
  // from where it was to where the engine just put it
  g.prevGrid = g.grid;
  g.grid = next;
  g.goal = rotatePoint(g.goal, g.rot, dir);
  g.turns++;
  g.turnAnim = { t: 0, dir };
  checkWin(g);
  return 'ok';
}

export function tryMove(g, dx, dy) {
  if (g.state !== 'playing' || busy(g)) return 'busy';
  const nx = g.player.x + dx, ny = g.player.y + dy;
  if (isWall(g, nx, ny)) return 'blocked';
  g.walkAnim = { from: { ...g.player }, to: { x: nx, y: ny }, t: 0, dir: { x: dx, y: dy } };
  g.player = { x: nx, y: ny };
  g.steps++;
  checkWin(g);
  return 'ok';
}

export function checkWin(g) {
  if (g.player.x === g.goal.x && g.player.y === g.goal.y) {
    g.state = 'won';
    g.winAnim = 0;
    g.winHoldDone = false;
    g.winSoundPlayed = false;
    g.winSignalSent = false;
    g.cleared.add(g.index);
  }
}

// Advance animations. Returns a list of events for the audio layer.
//   'step' 'turn' 'refuse' 'win' 'clear'
export function tick(g, dtMs) {
  const events = [];
  // A win is announced the instant it happens, not when the hold expires, so
  // the jingle lands together with the player reaching the goal.
  if (g.state === 'won' && g.winAnim === 0 && !g.winSignalSent) {
    g.winSignalSent = true;
    events.push('win');
  }
  if (g.turnAnim) {
    const dir = g.turnAnim.dir ?? 'cw';
    g.turnAnim.t += dtMs / RULE.TURN_MS;
    if (g.turnAnim.t >= 1) { g.turnAnim = null; events.push(dir === 'ccw' ? 'turnCCW' : 'turn'); }
  }
  if (g.walkAnim) {
    g.walkAnim.t += dtMs / RULE.WALK_MS;
    if (g.walkAnim.t >= 1) { g.walkAnim = null; events.push('step'); }
  }
  if (g.refuseAnim > 0) {
    g.refuseAnim = Math.max(0, g.refuseAnim - dtMs / RULE.REFUSE_MS);
    if (g.refuseAnim === 0) events.push('refuse');
  }
  // HUD counters ease toward the real values
  const ease = (cur, target) => {
    if (cur === target) return cur;
    const d = target - cur;
    return Math.abs(d) < 1 ? target : cur + Math.sign(d) * Math.min(Math.abs(d), dtMs / 60);
  };
  g.shownTurns = ease(g.shownTurns, g.turns);
  g.shownSteps = ease(g.shownSteps, g.steps);

  if (g.state === 'won') {
    // Keep advancing even if the player already skipped the hold, so the
    // overlay's reveal animation never jerks backwards on screen.
    g.winAnim += dtMs;
    if (!g.winHoldDone && g.winAnim >= RULE.WIN_MS) {
      g.winHoldDone = true;
      events.push('clear');       // fires exactly once
    }
  }
  return events;
}

// True once the victory hold elapsed or the player pressed Enter to skip it.
export function winHoldDone(g) {
  return g.state === 'won' && g.winHoldDone === true;
}

// Skip the remaining hold. Idempotent: calling it repeatedly does nothing,
// which is what makes mashing Enter safe.
export function skipWinHold(g) {
  if (g.state !== 'won' || g.winHoldDone) return false;
  g.winHoldDone = true;
  if (!g.winSoundPlayed) {
    g.winSoundPlayed = true;
  }
  return true;
}

export function nextLevel(g) {
  if (g.index + 1 < g.levels.length) { loadLevel(g, g.index + 1); return true; }
  return false;
}

// --- star rating -----------------------------------------------------------
// 3 stars = solved in the proven minimum number of turns.
export function starsFor(g, lv) {
  const min = lv.turns ?? 0;
  if (g.turns <= min) return 3;
  if (g.turns <= min + 2) return 2;
  return 1;
}
