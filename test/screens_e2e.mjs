// Tests for the loading screen and level select.
// Guards the behaviours a player actually notices:
//   - loading finishes on its own and hands off to the title
//   - the bar only advances over time (never instantly to 100%)
//   - level 1 is unlocked, later levels are locked until the previous is cleared
//   - navigating the grid, and Enter only starts unlocked levels
//   - clicking a card starts that level
//   - winning records per-level stars and unlocks the next level
//   - clearing the last level returns to the select screen
//   - the save file survives a reload and migrates the old format
// Run: node test/screens_e2e.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;

const listeners = new Map();
const els = new Map();
const canvasHandlers = new Map();

function makeEl(id) {
  const el = {
    id, style: {}, textContent: '', _handlers: {},
    addEventListener(t, f) { (this._handlers[t] ||= []).push(f); },
    getBoundingClientRect() { return { left: 0, top: 0, width: W, height: H }; },
    getContext() {
      if (!this._ctx) { const c = createCanvas(W, H); c.setTransform = () => {}; this._ctx = c; }
      return this._ctx;
    },
  };
  if (id === 'cv') {
    el.addEventListener = (t, f) => {
      if (!canvasHandlers.has(t)) canvasHandlers.set(t, []);
      canvasHandlers.get(t).push(f);
    };
  }
  return el;
}
const el = id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };

const rafQueue = [];
let rafTime = 0;

const store = new Map();

function installGlobals() {
  listeners.clear();
  rafQueue.length = 0;
  rafTime = 0;

  globalThis.document = { getElementById: el, addEventListener: (t, f) => listeners.set(`doc:${t}`, f) };
  globalThis.devicePixelRatio = 1;
  globalThis.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.addEventListener = (t, f) => listeners.set(`win:${t}`, f);
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
    createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect() {} }; }
    resume() {}
  };
}

function pump(n = 1, ms = 16) {
  for (let i = 0; i < n; i++) {
    const q = rafQueue.splice(0);
    if (!q.length) break;
    rafTime += ms;
    q.forEach(fn => fn(rafTime));
  }
}
function press(key) { listeners.get('win:keydown')({ key, preventDefault() {} }); }
function click(x, y) {
  for (const h of canvasHandlers.get('click') || []) h({ clientX: x, clientY: y });
}

const levelsSrc = fs.readFileSync(new URL('../levels.js', import.meta.url), 'utf8');
const winStub = {};
new Function('window', levelsSrc)(winStub);
globalThis.LEVELS = winStub.LEVELS;

const { solve } = await import(new URL('../sim.mjs', import.meta.url).href);
const { levelSelectLayout } = await import(new URL('../game/screens.mjs', import.meta.url).href);
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

// Boot a fresh instance of the game with the current `store`.
async function boot(tag) {
  installGlobals();
  // fresh module instance each boot by busting the cache with a query string
  await import(`${new URL('../game/main.mjs', import.meta.url).href}?boot=${tag}`);
  return globalThis.__TURN__;
}

function finishLoading(T, maxFrames = 400) {
  let n = 0;
  while (T.screenRef() === 'loading' && n++ < maxFrames) pump(1);
  return n;
}

function playToWin(T, i) {
  T.startLevel(i);
  pump(2);
  const lv = T.levels[i];
  const res = solve({ grid: lv.grid, rot: lv.rot });
  for (const a of res.path) {
    press(a === 'cw' ? 'q' : a === 'ccw' ? 'e' : KEY[a]);
    let guard = 0;
    while ((T.game.walkAnim || T.game.turnAnim) && guard++ < 200) pump(1);
  }
  pump(2);
  return lv;
}

// ---- 1. loading screen ---------------------------------------------------
console.log('\n=== 1. loading screen ===');
store.clear();
let T = await boot('a');
if (T.screenRef() !== 'loading') fail(`should start on loading, got ${T.screenRef()}`);
else console.log('  OK  boots into the loading screen');

pump(1);
const p1 = T.loadProgressRef().progress;
if (T.screenRef() !== 'loading') fail('loading finished after a single frame (too fast to see)');
else if (p1 >= 1) fail('progress jumped straight to 100%');
else console.log(`  OK  bar starts low (${(p1 * 100).toFixed(0)}%) and does not skip`);

const frames = finishLoading(T);
if (T.screenRef() !== 'title') fail(`loading should hand off to title, got ${T.screenRef()}`);
else console.log(`  OK  loading completed after ${frames} frames and handed off to the title`);
if (!(T.loadProgressRef().progress >= 1)) fail('progress never reached 100%');
else console.log('  OK  progress reached 100%');

// ---- 2. level select locking --------------------------------------------
console.log('\n=== 2. level select locking ===');
press('Enter');            // title -> select
pump(1);
if (T.screenRef() !== 'select') fail(`Enter from title should open select, got ${T.screenRef()}`);
else console.log('  OK  title opens the level select');

const { isUnlocked } = await import(new URL('../game/save.mjs', import.meta.url).href);
if (!isUnlocked(T.save, 0)) fail('level 1 must be unlocked');
else console.log('  OK  level 1 is unlocked on a fresh save');
if (isUnlocked(T.save, 1)) fail('level 2 must be locked before level 1 is cleared');
else console.log('  OK  level 2 is locked');

// starting a locked level must be refused
const before = T.game.index;
T.startLevel(5);
pump(1);
if (T.screenRef() === 'play' && T.game.index === 5) fail('locked level 6 was started');
else console.log('  OK  a locked level cannot be started');

// ---- 3. select navigation + starting level 1 ----------------------------
console.log('\n=== 3. select navigation ===');
const { layout } = T.selectRef();
if (layout.cards.length !== T.levels.length) fail(`expected ${T.levels.length} cards, got ${layout.cards.length}`);
else console.log(`  OK  layout has a card per level (${layout.cards.length}), ${layout.cols} per row`);

press('ArrowRight');
pump(1);
if (T.selectRef().index !== 1) fail(`ArrowRight should move to index 1, got ${T.selectRef().index}`);
else console.log('  OK  arrow keys move the selection');

press('ArrowDown');
pump(1);
if (T.selectRef().index !== 1 + layout.cols) fail(`ArrowDown should move by one row, got ${T.selectRef().index}`);
else console.log('  OK  ArrowDown moves by a row');

// press Enter on a locked level: must not start
const lockedIdx = T.selectRef().index;
press('Enter');
pump(1);
if (T.screenRef() === 'play') fail(`Enter on locked level ${lockedIdx + 1} started it anyway`);
else console.log('  OK  Enter on a locked level does nothing');

// jump back to the first card and start it
T.selectRef(); // no-op, keep shape
press('ArrowLeft');
pump(1);
press('ArrowUp');
pump(1);
if (T.selectRef().index !== 0) fail(`could not return to index 0, got ${T.selectRef().index}`);
else console.log('  OK  selection returns to the first card');

press('Enter');
pump(2);
if (T.screenRef() !== 'play' || T.game.index !== 0) fail(`could not start level 1 (screen=${T.screenRef()} idx=${T.game.index})`);
else console.log('  OK  Enter starts level 1');

// ---- 4. winning unlocks the next level and records stars ----------------
console.log('\n=== 4. win records stars and unlocks ===');
const lv0 = playToWin(T, 0);
pump(2);
const rec0 = T.save.cleared[0];
if (!rec0) fail('level 1 win was not recorded');
else if (rec0.stars !== 3) fail(`optimal win should be 3 stars, got ${rec0.stars}`);
else console.log(`  OK  level 1 recorded: stars=${rec0.stars} turns=${rec0.turns} steps=${rec0.steps}`);

if (!isUnlocked(T.save, 1)) fail('clearing level 1 should unlock level 2');
else console.log('  OK  level 2 is now unlocked');

if (!isUnlocked(T.save, 0) || isUnlocked(T.save, 2)) fail('unlock boundary is wrong (level 3 should still be locked)');
else console.log('  OK  unlock stops at the next level (3 still locked)');

// ---- 5. Esc returns to select; progress persists across reboot ----------
console.log('\n=== 5. persistence across reload ===');
const starsBefore = T.save.cleared[0].stars;
T = await boot('b');
finishLoading(T);
if (!T.save.cleared[0]) fail('save did not survive a reload');
else if (T.save.cleared[0].stars !== starsBefore) fail('stars changed across reload');
else console.log('  OK  save survived reload with stars intact');
if (!isUnlocked(T.save, 1)) fail('unlocked state did not persist');
else console.log('  OK  unlocked state persisted');

// ---- 6. old save format migrates ---------------------------------------
console.log('\n=== 6. legacy save migration ===');
store.clear();
store.set('turn_v2_cleared', JSON.stringify([0, 1, 2]));
store.set('turn_v2_last', '2');
T = await boot('c');
finishLoading(T);
if (!T.save.cleared[0] || !T.save.cleared[2]) fail('legacy cleared list was not migrated');
else console.log('  OK  old save migrated (levels 1-3 carried over)');
if (T.save.cleared[0].stars !== 1) fail('migrated entries should default to 1 star');
else console.log('  OK  migrated entries default to 1 star');
if (!isUnlocked(T.save, 3)) fail('migration should keep level 4 unlocked');
else console.log('  OK  unlock chain preserved after migration');

// ---- 7. clicking a card starts that level ------------------------------
console.log('\n=== 7. clicking a level card ===');
T.openSelect();
pump(1);
const lay = T.selectRef().layout;
const card1 = lay.cards[1];
click(card1.x + card1.w / 2, card1.y + card1.h / 2);
pump(2);
if (T.screenRef() !== 'play' || T.game.index !== 1) {
  fail(`clicking card 2 should start level 2 (screen=${T.screenRef()} idx=${T.game.index})`);
} else console.log('  OK  clicking a card starts that level');

// clicking a locked card must not start it
store.clear();
T = await boot('d');
finishLoading(T);
T.openSelect();
pump(1);
const lay2 = T.selectRef().layout;
const lockedCard = lay2.cards[7];
click(lockedCard.x + lockedCard.w / 2, lockedCard.y + lockedCard.h / 2);
pump(2);
if (T.screenRef() === 'play') fail('clicking a locked card started a level');
else console.log('  OK  clicking a locked card does nothing');

// ---- 8. clearing the final level returns to select ---------------------
console.log('\n=== 8. final level returns to select ===');
for (let i = 0; i < T.levels.length; i++) {
  playToWin(T, i);
  if (T.game.state === 'won') press('Enter');
  pump(2);
}
if (T.screenRef() !== 'select') fail(`after the final level the select screen should show, got ${T.screenRef()}`);
else console.log('  OK  finishing every level returns to the level select');
const clearedCount = Object.keys(T.save.cleared).length;
if (clearedCount !== T.levels.length) fail(`expected ${T.levels.length} cleared, got ${clearedCount}`);
else console.log(`  OK  all ${clearedCount} levels recorded`);

console.log(ok ? '\nSCREENS OK' : '\nSCREENS FAILED');
process.exit(ok ? 0 : 1);
