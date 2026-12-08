// Verify the SINGLE-FILE build (TURN.html) contains and runs the new screens:
// loading -> title -> select, lock rules, star recording, and save round-trip.
// Bundle ordering is a real risk (const module state does not hoist), so this
// exercises the packed code specifically.
// Run: node test/bundle_screens.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;
const html = fs.readFileSync(new URL('../TURN.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const bundle = scripts[scripts.length - 1];

const store = new Map();
const listeners = new Map();
const els = new Map();
const canvasHandlers = new Map();
const rafQueue = [];
let rafTime = 0;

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

const levelsSrc = fs.readFileSync(new URL('../levels.js', import.meta.url), 'utf8');
const winStub = {};
new Function('window', levelsSrc)(winStub);

globalThis.document = { getElementById: el, addEventListener: (t, f) => listeners.set(`doc:${t}`, f) };
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
globalThis.addEventListener = (t, f) => listeners.set(`win:${t}`, f);
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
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

new Function(bundle)();
const T = globalThis.__TURN__;
if (!T) throw new Error('bundle did not expose __TURN__');

function pump(n = 1, ms = 16) {
  for (let i = 0; i < n; i++) {
    const q = rafQueue.splice(0);
    if (!q.length) break;
    rafTime += ms;
    q.forEach(fn => fn(rafTime));
  }
}
const press = k => listeners.get('win:keydown')({ key: k, preventDefault() {} });

let ok = true;
const fail = m => { console.log('  FAIL ' + m); ok = false; };

console.log(`bundle: ${T.levels.length} levels, screen=${T.screenRef()}`);
if (T.screenRef() !== 'loading') fail('bundle should boot on the loading screen');
else console.log('  OK  bundle boots into the loading screen');

if (typeof T.openSelect !== 'function') fail('openSelect missing from bundle');
if (!T.save || typeof T.save.cleared !== 'object') fail('save object missing from bundle');
else console.log('  OK  screens + save layer are present in the bundle');

// finish loading
{
  let g = 0;
  while (T.screenRef() === 'loading' && g++ < 400) pump(1);
  if (T.screenRef() !== 'title') fail(`loading did not reach title (${T.screenRef()})`);
  else console.log(`  OK  loading finished (${g} frames)`);
}

// title -> select
press('Enter');
pump(2);
if (T.screenRef() !== 'select') fail(`select did not open (${T.screenRef()})`);
else console.log('  OK  level select opens');

const { index, layout } = T.selectRef();
if (layout.cards.length !== T.levels.length) fail(`wrong card count ${layout.cards.length}`);
else console.log(`  OK  grid has ${layout.cards.length} cards (${layout.cols} x ${layout.rows})`);

// locked levels reject Enter
T.selectRef().index;
press('ArrowRight');
pump(1);
press('Enter');
pump(2);
if (T.screenRef() === 'play') fail('Enter on a locked card started a level');
else console.log('  OK  locked card refuses to start');

// go back and start level 1
press('ArrowLeft');
pump(1);
press('Enter');
pump(2);
if (T.screenRef() !== 'play' || T.game.index !== 0) fail(`level 1 did not start (${T.screenRef()}, ${T.game.index})`);
else console.log('  OK  level 1 starts from the select screen');

// the H hint must work INSIDE the bundle — sim.mjs must actually be bundled
press('h');
pump(2);
const hint = T.hintRef();
if (!hint || !hint.startsWith('提示：')) fail(`bundle H hint broken: ${JSON.stringify(hint)}`);
else console.log(`  OK  H hint works in the bundle (${hint})`);

// clear it with the real solution
const { solve } = await import(new URL('../sim.mjs', import.meta.url).href);
const lv = T.levels[0];
const res = solve({ grid: lv.grid, rot: lv.rot });
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
for (const a of res.path) {
  press(a === 'cw' ? 'q' : a === 'ccw' ? 'e' : KEY[a]);
  let guard = 0;
  while ((T.game.walkAnim || T.game.turnAnim) && guard++ < 200) pump(1);
}
pump(2);

if (T.game.state !== 'won') fail('level 1 not cleared in the bundle');
else if (!T.save.cleared[0]) fail('result not recorded in the bundle save');
else if (T.save.cleared[0].stars !== 3) fail(`expected 3 stars, got ${T.save.cleared[0].stars}`);
else console.log(`  OK  win recorded in bundle (stars=${T.save.cleared[0].stars})`);

// the save must be written to storage, in the new format
const raw = globalThis.localStorage.getItem('turn_save_v2');
if (!raw) fail('bundle did not persist the save');
else {
  const parsed = JSON.parse(raw);
  if (parsed.v !== 2) fail(`wrong save version ${parsed.v}`);
  else if (!parsed.cleared['0']) fail('cleared map missing level 0');
  else console.log('  OK  save persisted in v2 format');
}

console.log(ok ? '\nBUNDLE SCREENS OK' : '\nBUNDLE SCREENS FAILED');
process.exit(ok ? 0 : 1);
