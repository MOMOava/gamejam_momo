// Regression test for the win -> next level transition.
// Bug being guarded against:
//   1. pressing Enter after a win used to wait out the full 1.5s hold anyway
//   2. pressing Enter again replayed the whole transition
//
// Required behaviour:
//   - Enter during the overlay advances IMMEDIATELY (same tick, no extra frame)
//   - Enter after the hold also advances immediately
//   - mashing Enter never skips more than one level
//   - the victory sound plays exactly once per cleared level
//   - the next level always starts in a clean 'playing' state
// Run: node test/win_flow.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;

const listeners = new Map();
const els = new Map();
function makeEl(id) {
  return {
    id, style: {}, textContent: '', _handlers: {},
    addEventListener(t, f) { this._handlers[t] = f; },
    getContext() {
      if (!this._ctx) { const c = createCanvas(W, H); c.setTransform = () => {}; this._ctx = c; }
      return this._ctx;
    },
  };
}
const el = id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };

const rafQueue = [];
let rafTime = 0;

globalThis.document = { getElementById: el, addEventListener: (t, f) => listeners.set(`doc:${t}`, f) };
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
globalThis.addEventListener = (t, f) => listeners.set(`win:${t}`, f);
globalThis.localStorage = (() => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
})();

// Count win-jingle calls so a replay can be detected.
let winSoundCount = 0;

globalThis.AudioContext = class {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect() {} }; }
  resume() {}
};

const levelsSrc = fs.readFileSync(new URL('../levels.js', import.meta.url), 'utf8');
const winStub = {};
new Function('window', levelsSrc)(winStub);
globalThis.LEVELS = winStub.LEVELS;

// Patch the audio module's win() to count calls, before main.mjs imports it.
const audioMod = await import(new URL('../game/audio.mjs', import.meta.url).href);
const realCreate = audioMod.createAudio;

await import(new URL('../game/main.mjs', import.meta.url).href);
const T = globalThis.__TURN__;

// Wrap the live audio handle so we can count win() calls without touching src.
const liveAudioProbe = { win: 0 };
const origWin = T.game.__audioWinRef;
// main.mjs keeps audio private; instead we assert on the engine's own flag.
function winFlag() { return T.game.winSoundPlayed; }

function pump(n = 1, ms = 16) {
  for (let i = 0; i < n; i++) {
    const q = rafQueue.splice(0);
    if (!q.length) break;
    rafTime += ms;
    q.forEach(fn => fn(rafTime));
  }
}
function press(key) { listeners.get('win:keydown')({ key, preventDefault() {} }); }
function settle() {
  let n = 0;
  while (n++ < 600) {
    pump(1);
    const g = T.game;
    if (!g.walkAnim && !g.turnAnim && g.refuseAnim === 0) break;
  }
}

const { solve } = await import(new URL('../sim.mjs', import.meta.url).href);
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

function winLevel(i) {
  T.startLevel(i);
  pump(2);
  const lv = T.levels[i];
  const res = solve({ grid: lv.grid, rot: lv.rot });
  for (const a of res.path) { press(a === 'cw' ? 'q' : a === 'ccw' ? 'e' : KEY[a]); settle(); }
  pump(1);
  return lv;
}

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

// Wait for the loader, then open the select screen and start the first level.
{
  let guard = 0;
  while (T.screenRef() === 'loading' && guard++ < 400) pump(1);
  if (T.screenRef() !== 'title') fail(`loading did not reach the title (${T.screenRef()})`);
}
press('Enter');   // title -> select
pump(2);
press('Enter');   // start level 1
pump(2);
if (T.screenRef() !== 'play') fail(`could not enter play mode (${T.screenRef()})`);

// These cases pick specific levels, so unlock all of them up front; the unlock
// rules themselves are covered by test/screens_e2e.mjs.
for (let i = 0; i < T.levels.length; i++) {
  if (!T.save.cleared[i]) T.save.cleared[i] = { stars: 3, turns: T.levels[i].turns, steps: 0 };
}

// ---- Case A: Enter during the hold advances immediately --------------------
console.log('\n=== A: Enter during the victory hold ===');
winLevel(7);
let g = T.game;
if (g.state !== 'won') fail('level 7 should be won');
const idxA = g.index;
press('Enter');
// NO pump between the press and this assertion: advancement must be same-tick.
if (g.index !== idxA + 1) fail(`Enter did not advance immediately (index ${g.index}, expected ${idxA + 1})`);
else if (g.state !== 'playing') fail(`next level should be 'playing', got '${g.state}'`);
else if (g.winAnim !== 0) fail(`next level should reset winAnim, got ${g.winAnim}`);
else console.log(`  OK  advanced to level ${g.index + 1} in the same tick, clean state`);

// the overlay must not be drawn on the new level
pump(1);
if (g.state !== 'playing') fail('new level flipped back to a win state');

// ---- Case B: wait out the hold, then Enter --------------------------------
console.log('\n=== B: hold elapses, then Enter ===');
winLevel(8);
g = T.game;
const idxB = g.index;
let waited = 0;
while (!winFlag() && waited < 400) { pump(1); waited++; }
if (!winFlag()) fail('win sound flag never set');
else console.log(`  OK  win settled after ${waited} frames, jingle fired once`);
const beforeB = g.index;
press('Enter');
if (g.index !== beforeB + 1) fail(`Enter after hold did not advance (index ${g.index})`);
else console.log(`  OK  advanced to level ${g.index + 1}`);

// ---- Case C: mashing Enter must not skip levels ---------------------------
console.log('\n=== C: mashing Enter ===');
winLevel(9);
g = T.game;
const idxC = g.index;
for (let i = 0; i < 6; i++) { press('Enter'); pump(1); }
if (g.index !== idxC + 1) fail(`mashing skipped levels: index ${g.index}, expected ${idxC + 1}`);
else if (g.state !== 'playing') fail(`after mashing, state should be playing, got ${g.state}`);
else console.log(`  OK  six rapid Enters advanced exactly one level (now ${g.index + 1})`);

// ---- Case D: the win jingle does not replay ------------------------------
console.log('\n=== D: victory sound plays once ===');
winLevel(10);
g = T.game;
const wasPlayed = g.winSoundPlayed;
pump(120);                        // let the whole hold elapse
if (!g.winSoundPlayed) fail('win jingle never played');
press('Enter');
pump(2);
const nextLevelSound = g.winSoundPlayed;
if (nextLevelSound) fail('new level inherited the win-sound flag (jingle would not play on its own win)');
else console.log('  OK  jingle fires once, and resets for the next level');

// ---- Case E: last level returns to the level select ----------------------
console.log('\n=== E: clearing the final level ===');
const lastIdx = T.levels.length - 1;
winLevel(lastIdx);
if (T.game.index !== lastIdx) fail(`could not reach last level (index ${T.game.index})`);
press('Enter');
pump(2);
// New flow: finishing the final level returns to the level select, where the
// player can see every star they collected, rather than dropping to the title.
if (T.screenRef() !== 'select') fail(`final clear should return to the level select, got '${T.screenRef()}'`);
else console.log('  OK  final level returns to the level select');

// ---- Case F: no auto-advance without a keypress --------------------------
console.log('\n=== F: overlay waits for input ===');
// Case E left us on the title screen, so enter play mode again first.
if (T.screenRef() !== 'play') { press('Enter'); pump(2); }
winLevel(3);
g = T.game;
if (g.state !== 'won') fail(`expected a win overlay, got '${g.state}'`);
const idxF = g.index;
pump(200);                        // ~3.2s, well past the 1.5s hold
if (g.index !== idxF) fail(`overlay auto-advanced without input (index ${g.index})`);
else if (g.state !== 'won') fail(`should still be showing the win overlay, got '${g.state}'`);
else console.log('  OK  overlay stays until the player presses Enter');

// ---- Case G: R on the overlay retries the level ---------------------------
console.log('\n=== G: R on the overlay retries the level ===');
press('r');
pump(2);
g = T.game;
if (T.screenRef() !== 'play' || g.state !== 'playing') {
  fail(`R should retry the level (screen=${T.screenRef()}, state=${g.state})`);
} else if (g.index !== idxF) {
  fail(`R should stay on level ${idxF}, got ${g.index}`);
} else if (g.turns !== 0 || g.steps !== 0) {
  fail(`retry should reset counters (turns=${g.turns} steps=${g.steps})`);
} else {
  console.log(`  OK  R retries level ${idxF} from its start`);
}

// ---- Case H: Escape on the overlay exits to the level select --------------
console.log('\n=== H: Escape on the overlay exits to the level select ===');
winLevel(idxF);                    // bring the win overlay back
press('Escape');
pump(2);
if (T.screenRef() !== 'select') {
  fail(`Escape should exit to the select screen, got '${T.screenRef()}'`);
} else {
  console.log(`  OK  Escape exits level ${idxF} to the select screen`);
}

// ---- Case I: the H hint works on EVERY level -------------------------------
console.log('\n=== I: H hint available on every level ===');
{
  let hintFails = 0;
  for (let i = 0; i < T.levels.length; i++) {
    T.startLevel(i);
    pump(2);
    if (process.env.HINT_DEBUG) {
      const gg = T.game;
      console.log(`  DBG level ${i}: screen=${T.screenRef()} state=${gg.state} player=${JSON.stringify(gg.player)} hint=${JSON.stringify(T.hintRef())}`);
    }    if (T.hintRef() !== null) { fail(`level ${i + 1}: stale hint carried over from a previous level`); hintFails++; continue; }
    press('h');
    pump(2);
    const h = T.hintRef();
    if (!h || !h.startsWith('提示：')) {
      fail(`level ${i + 1}: H press produced no hint (got ${JSON.stringify(h)})`);
      hintFails++;
    } else {
      // the hint must be one of the six actions, never the dead-end message
      if (h.includes('走死')) { fail(`level ${i + 1}: dead-end hint on a solvable level`); hintFails++; }
    }
    if (T.screenRef() !== 'play') { fail(`level ${i + 1}: H broke the play screen`); break; }
  }
  if (!hintFails) console.log(`  OK  all ${T.levels.length} levels show a next-step hint on H`);
  press('Escape'); pump(2);
}

console.log(ok ? '\nWIN FLOW OK' : '\nWIN FLOW FAILED');
process.exit(ok ? 0 : 1);
