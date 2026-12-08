// Verify the single-file build (TURN.html) actually runs: extract its inline
// script, boot it in the simulated browser, and win every level with real key
// events. Catches bundling mistakes that a syntax check alone would miss.
// Run: node test/bundle_e2e.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;
const html = fs.readFileSync(new URL('../TURN.html', import.meta.url), 'utf8');

// The bundle is the LAST <script> block (no src, no type=module).
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!scripts.length) throw new Error('TURN.html has no inline script');
const bundle = scripts[scripts.length - 1];
console.log(`bundle size: ${(Buffer.byteLength(bundle) / 1024).toFixed(1)} KB`);

// --- browser stub ---------------------------------------------------------
const listeners = new Map();
const els = new Map();
function makeEl(id) {
  return {
    id, style: {}, textContent: '', _handlers: {},
    addEventListener(t, f) { this._handlers[t] = f; },
    getContext() {
      if (!this._ctx) {
        const c = createCanvas(W, H);
        c.setTransform = () => {};
        this._ctx = c;
      }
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
globalThis.AudioContext = class {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  createBuffer(_, len) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect() {} }; }
  resume() {}
};

// --- run the bundle -------------------------------------------------------
const t0 = Date.now();
new Function(bundle)();
console.log(`bundle executed in ${Date.now() - t0} ms`);

const T = globalThis.__TURN__;
if (!T) throw new Error('bundle did not expose __TURN__ — it did not boot');

function pump(times = 1, ms = 16) {
  for (let i = 0; i < times; i++) {
    const q = rafQueue.splice(0);
    if (!q.length) break;
    rafTime += ms;
    q.forEach(fn => fn(rafTime));
  }
}
function press(key) {
  const h = listeners.get('win:keydown');
  if (!h) throw new Error('bundle registered no keydown handler');
  h({ key, preventDefault() {} });
}
function settle() {
  let n = 0;
  while (n++ < 400) {
    pump(1);
    const g = T.game;
    if (!g.walkAnim && !g.turnAnim && g.refuseAnim === 0) break;
  }
}

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

console.log(`levels in bundle: ${T.levels.length}`);

// The loader ignores input while it works, so wait for the title first.
{
  let guard = 0;
  while (T.screenRef() === 'loading' && guard++ < 400) pump(1);
  if (T.screenRef() !== 'title') fail(`loading never reached the title (${T.screenRef()})`);
  else console.log(`  OK  loading finished (${guard} frames) and reached the title`);
}

// title -> select -> level 1
press('Enter');
pump(2);
if (T.screenRef() !== 'select') fail(`Enter should open select (screen=${T.screenRef()})`);
else console.log('  OK  Enter opens the level select');

press('Enter');
pump(2);
if (T.screenRef() !== 'play') fail(`Enter should start play (screen=${T.screenRef()})`);
else console.log('  OK  Enter starts the game');

const { solve } = await import(new URL('../sim.mjs', import.meta.url).href);
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

// Unlock everything: this test checks the RULES of each level in the bundle,
// not the unlock progression (test/screens_e2e.mjs covers that).
for (let i = 0; i < T.levels.length; i++) {
  if (!T.save.cleared[i]) T.save.cleared[i] = { stars: 3, turns: T.levels[i].turns, steps: 0 };
}

for (let i = 0; i < T.levels.length; i++) {
  T.startLevel(i);
  pump(2);
  const g = T.game;
  const lv = T.levels[i];
  const res = solve({ grid: lv.grid, rot: lv.rot });
  if (!res) { fail(`${lv.name}: unsolvable`); continue; }
  for (const a of res.path) {
    press(a === 'cw' ? 'q' : a === 'ccw' ? 'e' : KEY[a]);
    settle();
  }
  pump(2);
  if (g.state !== 'won') fail(`${lv.name}: not won`);
  else if (g.turns !== lv.turns) fail(`${lv.name}: ${g.turns} turns, expected ${lv.turns}`);
  else console.log(`  OK  ${lv.name}: ${g.turns} turns / ${g.steps} steps`);
}

const saved = globalThis.localStorage.getItem('turn_save_v2');
let savedCount = 0;
try { savedCount = Object.keys(JSON.parse(saved).cleared).length; } catch {}
if (savedCount !== T.levels.length) fail(`progress not fully persisted (${savedCount}/${T.levels.length})`);
else console.log('  OK  progress persisted for all levels');

console.log(ok ? '\nBUNDLE E2E OK — TURN.html runs standalone and all levels are winnable'
              : '\nBUNDLE E2E FAILED');
process.exit(ok ? 0 : 1);
