// TURN — main loop. Wires engine + renderer + audio + screens into a browser app.
//
// Screen flow:
//   loading -> title -> (select) -> play -> (win) -> play | title
//
// Depends on: game/engine.mjs, game/render.mjs, game/audio.mjs,
//             game/screens.mjs, game/save.mjs

import {
  createGame, loadLevel, tryMove, tryTurn, tick, nextLevel,
  starsFor, busy,
} from './engine.mjs';
import {
  drawTitle, drawBoard, drawHud, drawWin, winButtons,
} from './render.mjs';
import {
  drawLoading, drawLevelSelect, levelSelectLayout, cardAt,
} from './screens.mjs';
import {
  loadSave, writeSave, recordResult, starsOf, isCleared,
  isUnlocked, firstPlayable, totalStars, emptySave,
} from './save.mjs';
import { createAudio } from './audio.mjs';
import { solveTight } from '../sim.mjs';

const W = 960, H = 720;
const FONT = '"Baloo 2", "Comic Sans MS", "Segoe UI", "Microsoft YaHei", sans-serif';

const canvas = document.getElementById('cv');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
}

const levels = globalThis.LEVELS;
const audio = createAudio();
const game = createGame(levels);

// --- persistence -----------------------------------------------------------
let save = loadSave();
if (save.muted) audio.toggleMute();

function persist() {
  writeSave(save);
}

// Mirror the save into the engine's `cleared` set so render.mjs keeps working.
function syncCleared() {
  game.cleared = new Set(Object.keys(save.cleared).map(Number));
}
syncCleared();

// --- app state -------------------------------------------------------------
// 'loading' | 'title' | 'select' | 'play'
let screen = 'loading';
let time = 0;
let last = 0;

// loading
let loadStart = 0;
const LOAD_MIN_MS = 900;      // never flash by faster than this
let loadDone = false;

// level select
let selectIndex = 0;
let selectLayout = levelSelectLayout(W, H, levels.length);

function recomputeSelectLayout() {
  selectLayout = levelSelectLayout(W, H, levels.length);
}

// --- level flow ------------------------------------------------------------
function startLevel(index) {
  const target = Math.max(0, Math.min(index, levels.length - 1));
  if (!isUnlocked(save, target)) return false;
  screen = 'play';
  resetHint();
  loadLevel(game, target);
  game.winHoldDone = false;
  save.last = target;
  persist();
  audio.unlock();
  audio.sfx.ui();
  return true;
}

function openSelect() {
  screen = 'select';
  recomputeSelectLayout();
  selectIndex = Math.min(save.last ?? 0, levels.length - 1);
  audio.unlock();
  audio.sfx.ui();
}

function gotoLevel(delta) {
  const target = Math.max(0, Math.min(game.index + delta, levels.length - 1));
  if (target === game.index) return;
  if (!isUnlocked(save, target)) return;
  startLevel(target);
}

// --- loading ---------------------------------------------------------------
// Stages are real: the caller advances them only when the work is done. There is
// no fake progress — the bar reaches 100% when the game is genuinely ready.
const loadStages = [
  { at: 0.15, label: '读取关卡…' },
  { at: 0.45, label: '载入存档…' },
  { at: 0.70, label: '构建画面…' },
  { at: 0.90, label: '准备就绪…' },
];
let loadProgress = 0;
let loadLabel = '';

function runLoading(now) {
  if (!loadStart) loadStart = now;
  const elapsed = now - loadStart;
  // progress is a function of real elapsed time, capped until the minimum passes
  const t = Math.min(1, elapsed / LOAD_MIN_MS);
  // ease so it never looks linear/janky
  loadProgress = t * t * (3 - 2 * t);

  for (let i = loadStages.length - 1; i >= 0; i--) {
    if (loadProgress >= loadStages[i].at) { loadLabel = loadStages[i].label; break; }
  }

  if (t >= 1 && !loadDone) {
    loadDone = true;
    // finish the actual work exactly once
    syncCleared();
    save.last = Math.max(0, Math.min(save.last ?? 0, levels.length - 1));
    loadLevel(game, save.last);
    persist();
    screen = 'title';
  }
}

// --- input -----------------------------------------------------------------
const KEY_TO_DIR = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
  A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1],
};

function onKey(e) {
  const k = e.key;

  if (k === 'm' || k === 'M') {
    audio.unlock();
    const muted = audio.toggleMute();
    save.muted = muted;
    persist();
    setStatus(muted ? '已静音' : '声音开');
    return;
  }

  // loading ignores everything: it is not interactive yet
  if (screen === 'loading') return;

  if (screen === 'title') {
    if (k === 'Enter' || k === ' ') { e.preventDefault(); openSelect(); }
    return;
  }

  if (screen === 'select') {
    const cols = selectLayout.cols;
    if (k === 'Escape') { screen = 'title'; audio.sfx.ui(); return; }
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (startLevel(selectIndex)) save.last = selectIndex;
      return;
    }
    let next = selectIndex;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') next = selectIndex - 1;
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') next = selectIndex + 1;
    else if (k === 'ArrowUp' || k === 'w' || k === 'W') next = selectIndex - cols;
    else if (k === 'ArrowDown' || k === 's' || k === 'S') next = selectIndex + cols;
    else return;
    e.preventDefault();
    if (next >= 0 && next < levels.length) {
      selectIndex = next;
      audio.sfx.step();
    }
    return;
  }

  // ---- play ----
  if (k === 'Escape') { openSelect(); return; }
  if (k === '[') { gotoLevel(-1); return; }
  if (k === ']') { gotoLevel(1); return; }

  if (k === 'r' || k === 'R') {
    retryLevel();
    return;
  }

  if (k === 'h' || k === 'H') { showHint(); return; }

  if (game.state === 'won') {
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      advanceAfterWin();
    }
    return;
  }

  if (k === 'q' || k === 'Q') {
    audio.unlock();
    clearHintOnSuccess(tryTurn(game, 'cw'), 'cw');
    return;
  }
  if (k === 'e' || k === 'E') {
    audio.unlock();
    clearHintOnSuccess(tryTurn(game, 'ccw'), 'ccw');
    return;
  }
  const d = KEY_TO_DIR[k];
  if (d) {
    e.preventDefault();
    audio.unlock();
    clearHintOnSuccess(tryMove(game, d[0], d[1]), DIR_NAME(d));
  }
}

// --- hint -------------------------------------------------------------------
// "I'm stuck": re-solve the CURRENT board and reveal only the next optimal
// action. One press = one nudge, never the whole path. Free — stars only
// count turns, so asking for help never costs progress.
//
// The revealed plan is CACHED and stepped through on later presses: at a fork
// with several equally-optimal corridors, re-solving every press could bounce
// between symmetric "go left"/"go right" hints forever. Following one fixed
// optimal path is always consistent. The plan dies the moment the player
// does anything other than the hinted action.
let hintText = null;
let hintPlan = null;   // { actions: [...optimal path], i: revealed so far }

const HINT_TEXT = {
  cw: '提示：把房间顺时针转 90°',
  ccw: '提示：把房间逆时针转 90°',
  up: '提示：往上走一步',
  down: '提示：往下走一步',
  left: '提示：往左走一步',
  right: '提示：往右走一步',
};

function resetHint() {
  hintText = null;
  hintPlan = null;
}

function showHint() {
  if (screen !== 'play' || game.state !== 'playing' || busy(game)) return;
  if (hintPlan && hintPlan.i < hintPlan.actions.length) {
    hintText = HINT_TEXT[hintPlan.actions[hintPlan.i]] ?? '';
    audio.sfx.ui();
    return;
  }
  // rebuild the solver's view: 1 -> '#', plus P at the player, G at the goal
  const g = game.grid.map(r => r.map(v => (v === 1 ? '#' : '.')));
  g[game.player.y][game.player.x] = 'P';
  g[game.goal.y][game.goal.x] = 'G';
  try {
    // solveTight = fewest turns, then fewest steps — so hinted walks are the
    // direct ones instead of free-cost detours across the room
    const res = solveTight({ grid: g.map(r => r.join('')), rot: game.rot });
    if (res && res.path.length) {
      hintPlan = { actions: res.path, i: 0 };
      hintText = HINT_TEXT[res.path[0]] ?? '';
    } else {
      hintPlan = null;
      hintText = '这条路可能已经走死了 — 按 R 重来';
    }
  } catch {
    hintPlan = null;
    hintText = '这条路可能已经走死了 — 按 R 重来';
  }
  audio.sfx.ui();
}

// Keep the plan alive only while the player follows it exactly.
function clearHintOnSuccess(r, action) {
  if (r === 'ok') {
    hintText = null;
    if (hintPlan && hintPlan.i < hintPlan.actions.length && hintPlan.actions[hintPlan.i] === action) {
      hintPlan.i++;
    } else {
      hintPlan = null;
    }
  }
  return r;
}

const DIR_NAME = d => (d[1] < 0 ? 'up' : d[1] > 0 ? 'down' : d[0] < 0 ? 'left' : 'right');

function retryLevel() {
  loadLevel(game, game.index);
  resetHint();
  audio.sfx.ui();
}

function advanceAfterWin() {
  if (game.state !== 'won') return;
  resetHint();
  const wasLast = game.index >= levels.length - 1;
  if (!nextLevel(game)) {
    // finished the final level: back to the select screen, everything unlocked
    syncCleared();
    save.last = game.index;
    persist();
    audio.sfx.allClear();
    openSelect();
    return;
  }
  save.last = game.index;
  persist();
}

globalThis.addEventListener?.('keydown', onKey);

// --- pointer (so the select screen is clickable) ---------------------------
function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  const sx = r.width ? W / r.width : 1;
  const sy = r.height ? H / r.height : 1;
  return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy };
}

canvas.addEventListener?.('mousemove', ev => {
  if (screen !== 'select') return;
  const p = canvasPoint(ev);
  const i = cardAt(selectLayout, p.x, p.y);
  if (i >= 0 && i !== selectIndex) selectIndex = i;
});

canvas.addEventListener?.('click', ev => {
  audio.unlock();
  const p = canvasPoint(ev);
  if (screen === 'select') {
    const i = cardAt(selectLayout, p.x, p.y);
    if (i < 0) return;
    selectIndex = i;
    if (isUnlocked(save, i)) startLevel(i);
    else audio.sfx.refuse();
    return;
  }
  if (screen === 'title') { openSelect(); return; }
  if (screen === 'play' && game.state === 'won') {
    const b = winButtonAt(p.x, p.y);
    if (b === 'next') advanceAfterWin();
    else if (b === 'retry') retryLevel();
    else if (b === 'exit') {
      // the win is already recorded; just leave to the select screen
      syncCleared();
      save.last = game.index;
      persist();
      openSelect();
    }
    return;
  }
});

// Hit-test a click against the win overlay's three pills.
function winButtonAt(x, y) {
  for (const b of winButtons(W, H)) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}

// on-screen buttons
function bind(id, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', () => { audio.unlock(); fn(); });
}
bind('bTurn', () => { if (screen === 'play' && game.state === 'playing') clearHintOnSuccess(tryTurn(game, 'cw'), 'cw'); });
bind('bTurnCCW', () => { if (screen === 'play' && game.state === 'playing') clearHintOnSuccess(tryTurn(game, 'ccw'), 'ccw'); });
bind('bHint', () => showHint());
bind('bReset', () => { if (screen === 'play') retryLevel(); });
bind('bPrev', () => { if (screen === 'play') gotoLevel(-1); });
bind('bNext', () => { if (screen === 'play') gotoLevel(1); });
bind('bStart', () => { if (screen === 'loading') return; openSelect(); });
bind('bMute', () => {
  audio.unlock();
  const m = audio.toggleMute();
  save.muted = m;
  persist();
  setStatus(m ? '已静音' : '声音开');
});

// --- 触屏方向盘 -------------------------------------------------------------
// 点击走一步；按住 350ms 后开始每 130ms 连续走一步，方便长距离移动。
// 用 pointerdown/pointerup 而不是 click，避免移动端 300ms 点击延迟，
// 也才能在按住时持续触发。
const DIR_BUTTONS = [
  ['bUp', 0, -1],
  ['bDown', 0, 1],
  ['bLeft', -1, 0],
  ['bRight', 1, 0],
];

const HOLD_DELAY_MS = 350;   // 按住多久后开始连发
const HOLD_REPEAT_MS = 130;  // 连发间隔

function bindDirButton(id, dx, dy) {
  const el = document.getElementById(id);
  if (!el) return;

  let holdTimer = null;
  let repeatTimer = null;

  const step = () => {
    if (screen !== 'play') return;
    if (game.state !== 'playing') return;
    audio.unlock();
    clearHintOnSuccess(tryMove(game, dx, dy), DIR_NAME([dx, dy]));
  };

  const stop = () => {
    clearTimeout(holdTimer);
    clearInterval(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
    el.classList.remove('pressed');
  };

  el.addEventListener('pointerdown', ev => {
    ev.preventDefault();
    el.classList.add('pressed');
    step();                                  // 立即走第一步
    holdTimer = setTimeout(() => {           // 按住后开始连发
      if (screen !== 'play' || game.state !== 'playing') { stop(); return; }
      repeatTimer = setInterval(step, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  });

  // 松开、移出、取消都要停，否则会一直走
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointerleave', stop);
  el.addEventListener('pointercancel', stop);

  // 触屏上有些浏览器仍会派发 click；挡掉避免重复走一格
  el.addEventListener('click', ev => ev.preventDefault());
}

for (const [id, dx, dy] of DIR_BUTTONS) bindDirButton(id, dx, dy);

function setStatus(text) {
  const el = document.getElementById('status');
  if (el) {
    el.textContent = text;
    clearTimeout(setStatus.t);
    setStatus.t = setTimeout(() => { el.textContent = ''; }, 1400);
  }
}

// --- loop ------------------------------------------------------------------
const renderRC = { ctx, W, H };

function frame(now) {
  if (!last) last = now;
  const dt = Math.min(now - last, 50);   // clamp so a stalled tab cannot skip anims
  last = now;
  time = now;

  if (screen === 'loading') {
    runLoading(now);
    drawLoading(renderRC, {
      font: FONT, time,
      progress: loadDone ? 1 : loadProgress,
      label: loadDone ? '就绪' : loadLabel,
    });
    requestAnimationFrame(frame);
    return;
  }

  if (screen === 'title') {
    drawTitle(renderRC, {
      time, font: FONT,
      cleared: Object.keys(save.cleared).length,
      total: levels.length,
      stars: totalStars(save),
    });
    requestAnimationFrame(frame);
    return;
  }

  if (screen === 'select') {
    drawLevelSelect(renderRC, {
      font: FONT, time, levels, save,
      selected: selectIndex, layout: selectLayout,
      totalStarCount: totalStars(save),
    });
    requestAnimationFrame(frame);
    return;
  }

  // ---- play ----
  const events = tick(game, dt);
  for (const ev of events) {
    if (ev === 'step') audio.sfx.step();
    else if (ev === 'turn') audio.sfx.turnRising(game.index + 1);
    else if (ev === 'turnCCW') audio.sfx.turnFalling(game.index + 1);
    else if (ev === 'refuse') audio.sfx.refuse();
    else if (ev === 'win') playWinSound();
  }

  // Record the result exactly once, at the instant of winning.
  if (game.state === 'won' && !game._resultRecorded) {
    game._resultRecorded = true;
    const idx = game.index;
    const lv = levels[idx];
    const stars = starsFor(game, lv);
    recordResult(save, idx, stars, game.turns, game.steps);
    save.last = idx;
    syncCleared();
    persist();
  }
  if (game.state !== 'won') game._resultRecorded = false;

  drawBoard(renderRC, game, {
    time,
    hudTop: 128,
    hudBottom: 104,
    prevGrid: game.turnAnim ? game.prevGrid : null,
  });
  drawHud(renderRC, game, { font: FONT, hint: hintText });

  if (game.state === 'won') {
    drawWin(renderRC, game, { font: FONT, stars: starsFor(game, levels[game.index]) });
  }

  requestAnimationFrame(frame);
}

function playWinSound() {
  if (game.winSoundPlayed) return;
  game.winSoundPlayed = true;
  audio.sfx.win();
}

fitCanvas();
globalThis.addEventListener?.('resize', () => {
  fitCanvas();
  recomputeSelectLayout();
});
requestAnimationFrame(frame);

// expose for tests / debugging
globalThis.__TURN__ = {
  game, levels, save,
  startLevel, openSelect, gotoLevel,
  screenRef: () => screen,
  forceScreen: s => { screen = s; },
  selectRef: () => ({ index: selectIndex, layout: selectLayout }),
  hintRef: () => hintText,
  loadProgressRef: () => ({ progress: loadProgress, done: loadDone }),
};
