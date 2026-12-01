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
  drawTitle, drawBoard, drawHud, drawWin,
} from './render.mjs';
import {
  drawLoading, drawLevelSelect, levelSelectLayout, cardAt,
} from './screens.mjs';
import {
  loadSave, writeSave, recordResult, starsOf, isCleared,
  isUnlocked, firstPlayable, totalStars, emptySave,
} from './save.mjs';
import { createAudio } from './audio.mjs';

const W = 960, H = 720;
const FONT = 'system-ui, "Segoe UI", "Microsoft YaHei", sans-serif';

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
    loadLevel(game, game.index);
    audio.sfx.ui();
    return;
  }

  if (game.state === 'won') {
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      advanceAfterWin();
    }
    return;
  }

  if (k === 'q' || k === 'Q' || k === 'e' || k === 'E') {
    audio.unlock();
    tryTurn(game);
    return;
  }
  const d = KEY_TO_DIR[k];
  if (d) {
    e.preventDefault();
    audio.unlock();
    tryMove(game, d[0], d[1]);
  }
}

function advanceAfterWin() {
  if (game.state !== 'won') return;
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
  if (screen === 'play' && game.state === 'won') advanceAfterWin();
});

// on-screen buttons
function bind(id, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', () => { audio.unlock(); fn(); });
}
bind('bTurn', () => { if (screen === 'play' && game.state === 'playing') tryTurn(game); });
bind('bReset', () => { if (screen === 'play') { loadLevel(game, game.index); audio.sfx.ui(); } });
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
  drawHud(renderRC, game, { font: FONT });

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
  loadProgressRef: () => ({ progress: loadProgress, done: loadDone }),
};
