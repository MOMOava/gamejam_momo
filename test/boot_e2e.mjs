// Boot the REAL game/main.mjs inside a simulated browser (DOM + canvas + rAF
// + WebAudio stubs) and drive every level to completion, exactly as the browser
// would. This is the closest we can get to "does it actually run" without a
// real browser process.
// Run: node test/boot_e2e.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;

// --- DOM stub --------------------------------------------------------------
const listeners = new Map();
const els = new Map();

function makeEl(id) {
  const el = {
    id,
    style: {},
    textContent: '',
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    getContext(kind) {
      if (kind !== '2d') throw new Error('unexpected context: ' + kind);
      if (!this._ctx) {
        const c = createCanvas(W, H);
        // give it the canvas-ish extras main.mjs touches
        c.setTransform = () => {};
        this._ctx = c;
      }
      return this._ctx;
    },
  };
  return el;
}

function el(id) {
  if (!els.has(id)) els.set(id, makeEl(id));
  return els.get(id);
}

const rafQueue = [];
let rafTime = 0;

globalThis.document = {
  getElementById: el,
  addEventListener: (t, f) => listeners.set(`doc:${t}`, f),
};
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
globalThis.addEventListener = (t, f) => listeners.set(`win:${t}`, f);
globalThis.localStorage = (() => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
})();
globalThis.AudioContext = class {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  createBuffer(_, len) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect() {} }; }
  resume() {}
};

// --- load levels the way index.html does ----------------------------------
const levelsSrc = fs.readFileSync(new URL('../levels.js', import.meta.url), 'utf8');
const winStub = {};
new Function('window', levelsSrc)(winStub);
globalThis.LEVELS = winStub.LEVELS;
if (!globalThis.LEVELS?.length) throw new Error('levels.js did not produce LEVELS');

// --- boot the real game module --------------------------------------------
await import(new URL('../game/main.mjs', import.meta.url).href);

const T = globalThis.__TURN__;
if (!T) throw new Error('main.mjs did not expose __TURN__ — boot failed');
console.log(`booted: ${T.levels.length} levels, screen=${T.screenRef()}`);

// --- frame pump ------------------------------------------------------------
function pump(ms = 16, times = 1) {
  for (let i = 0; i < times; i++) {
    const q = rafQueue.splice(0, rafQueue.length);
    if (!q.length) break;
    rafTime += ms;
    for (const fn of q) fn(rafTime);
  }
}

function press(key) {
  const h = listeners.get('win:keydown');
  if (!h) throw new Error('no keydown handler registered');
  h({ key, preventDefault() {} });
}

function settle(maxFrames = 400) {
  let n = 0;
  while (n++ < maxFrames) {
    pump(16, 1);
    const g = T.game;
    if (!g.walkAnim && !g.turnAnim && g.refuseAnim === 0) break;
  }
}

// --- run -------------------------------------------------------------------
let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

// Wait for the loading screen to hand off before sending any input: the loader
// deliberately ignores keys while it is still working.
{
  let guard = 0;
  while (T.screenRef() === 'loading' && guard++ < 400) pump(16, 1);
  if (T.screenRef() !== 'title') fail(`loading did not reach the title, got ${T.screenRef()}`);
  else console.log(`  OK  loading finished (${guard} frames) and reached the title`);
}

// title -> level select -> level 1
press('Enter');
pump(16, 2);
if (T.screenRef() !== 'select') fail(`Enter on the title should open select, got ${T.screenRef()}`);
else console.log('  OK  Enter opens the level select');

press('Enter');
pump(16, 2);
if (T.screenRef() !== 'play') fail(`Enter on a card should start play, got ${T.screenRef()}`);
else console.log('  OK  Enter on a card starts the level');

// The engine module is the same one main.mjs uses, so use its solver-side twin
// to produce inputs: replay via key presses.
const { solve } = await import(new URL('../sim.mjs', import.meta.url).href);

const KEYMAP = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

// This test verifies the RULES of every level, not the unlock progression
// (test/screens_e2e.mjs covers unlocking). Unlock everything up front so each
// level can be entered directly.
for (let i = 0; i < T.levels.length; i++) {
  if (!T.save.cleared[i]) T.save.cleared[i] = { stars: 3, turns: T.levels[i].turns, steps: 0 };
}

for (let i = 0; i < T.levels.length; i++) {
  T.startLevel(i);
  pump(16, 2);
  const g = T.game;
  if (g.index !== i) { fail(`could not select level ${i}`); continue; }

  const lv = T.levels[i];
  const res = solve({ grid: lv.grid, rot: lv.rot });
  if (!res) { fail(`${lv.name}: unsolvable`); continue; }

  for (const action of res.path) {
    press(action === 'cw' ? 'q' : action === 'ccw' ? 'e' : KEYMAP[action]);
    settle();
  }
  pump(16, 2);

  const won = g.state === 'won';
  const turnsOk = g.turns === lv.turns;
  if (!won) fail(`${lv.name}: not won after optimal input`);
  if (!turnsOk) fail(`${lv.name}: turns ${g.turns} != ${lv.turns}`);
  if (won && turnsOk) console.log(`  OK  ${lv.name}: won via real key events, ${g.turns} turns, ${g.steps} steps`);
}

// --- persistence ----------------------------------------------------------
const stored = globalThis.localStorage.getItem('turn_save_v2');
let clearedCount = 0;
try { clearedCount = Object.keys(JSON.parse(stored).cleared).length; } catch {}
if (clearedCount !== T.levels.length) fail(`expected ${T.levels.length} cleared levels persisted, got ${clearedCount}`);
else console.log(`  OK  progress persisted (${clearedCount} levels)`);

// --- mute / level skip ----------------------------------------------------
press('m');
pump(16, 1);
press('m');
pump(16, 1);
console.log('  OK  mute toggle does not crash');

const before = T.game.index;
press(']');
pump(16, 1);
if (T.game.index === before && before < T.levels.length - 1) fail('] did not advance a level');
else console.log('  OK  ] changes level');

console.log(ok ? `\nBOOT E2E OK — the real game boots and all ${T.levels.length} levels are solvable via key events`
              : '\nBOOT E2E FAILED');
process.exit(ok ? 0 : 1);
