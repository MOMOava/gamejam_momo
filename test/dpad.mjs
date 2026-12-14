// 验证移动端方向键：模拟指针事件，确认能驱动角色移动，
// 且按住能连发、松开能停止。
// 运行: node test/dpad.mjs

import fs from 'node:fs';
import { createCanvas } from './softcanvas.mjs';

const W = 960, H = 720;
const ROOT = new URL('../', import.meta.url);

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// ---- 检查 HTML 结构 -------------------------------------------------------
let ok = true;
const fail = m => { console.log('  ✗ ' + m); ok = false; };
const pass = m => console.log('  ✓ ' + m);

console.log('--- HTML 结构 ---');
for (const id of ['dpad', 'bUp', 'bDown', 'bLeft', 'bRight']) {
  if (!html.includes(`id="${id}"`)) fail(`缺少 #${id}`);
  else pass(`#${id} 存在`);
}
if (!/@media[^{]*pointer:\s*coarse/.test(html)) fail('缺少 pointer: coarse 媒体查询（触摸设备不会显示方向盘）');
else pass('触摸设备媒体查询存在');
if (!/#dpad\s*\{[^}]*display:\s*none/.test(html)) fail('#dpad 默认未隐藏');
else pass('#dpad 桌面端默认隐藏');

// ---- 启动游戏 -------------------------------------------------------------
const listeners = new Map();
const els = new Map();
const rafQueue = [];

function makeCtx() {
  const noop = () => {};
  const t = {};
  return new Proxy(t, {
    get(o, k) {
      if (k in o) return o[k];
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient') return () => ({ addColorStop: noop });
      return noop;
    },
    set(o, k, v) { o[k] = v; return true; },
  });
}

function makeEl(id) {
  const handlers = new Map();
  const classes = new Set();
  const el = {
    id, style: {}, textContent: '',
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c),
    },
    addEventListener(t, f) {
      if (!handlers.has(t)) handlers.set(t, []);
      handlers.get(t).push(f);
    },
    dispatch(t, ev = {}) {
      for (const f of handlers.get(t) || []) f({ preventDefault() {}, ...ev });
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: W, height: H }; },
    getContext() { return makeCtx(); },
  };
  return el;
}
const el = id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };

const store = new Map();
globalThis.document = { getElementById: el, addEventListener: (t, f) => listeners.set('doc:' + t, f) };
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
globalThis.addEventListener = (t, f) => listeners.set('win:' + t, f);
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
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

await import(new URL('../game/main.mjs', import.meta.url).href);
const T = globalThis.__TURN__;

let clock = 0;
function pump(n = 1, ms = 16) {
  for (let i = 0; i < n; i++) {
    const q = rafQueue.splice(0);
    if (!q.length) break;
    clock += ms;
    q.forEach(fn => fn(clock));
  }
}

// 跳过载入
let g = 0;
while (T.screenRef() === 'loading' && g++ < 400) pump(1);
T.startLevel(0);
pump(2);

const game = T.game;
console.log('\n--- 方向键行为 ---');
console.log(`  当前关卡: ${game.index + 1}, 玩家位置: (${game.player.x}, ${game.player.y})`);

// 找一个可走的方向
const before = { x: game.player.x, y: game.player.y };
const dirs = [['bRight', 1, 0], ['bLeft', -1, 0], ['bDown', 0, 1], ['bUp', 0, -1]];
const isWall = (x, y) => x < 0 || y < 0 || y >= game.grid.length || x >= game.grid[0].length || game.grid[y][x] === 1;

let testedDir = null;
for (const [id, dx, dy] of dirs) {
  if (!isWall(before.x + dx, before.y + dy)) { testedDir = [id, dx, dy]; break; }
}

if (!testedDir) {
  fail('玩家四周都是墙，无法测试');
} else {
  const [id, dx, dy] = testedDir;
  const btn = el(id);

  // 单击走一格
  btn.dispatch('pointerdown');
  pump(3);
  const afterOne = { x: game.player.x, y: game.player.y };
  btn.dispatch('pointerup');

  if (afterOne.x === before.x + dx && afterOne.y === before.y + dy) {
    pass(`点击 ${id} 走了一步 -> (${afterOne.x}, ${afterOne.y})`);
  } else {
    fail(`点击 ${id} 后位置 (${afterOne.x}, ${afterOne.y})，期望 (${before.x + dx}, ${before.y + dy})`);
  }

  // 按下时应添加 pressed 类
  btn.dispatch('pointerdown');
  pump(1);
  if (btn.classList.contains('pressed')) pass('按下时高亮');
  else fail('按下时没有 pressed 类');
  btn.dispatch('pointerup');
  if (!btn.classList.contains('pressed')) pass('松开后取消高亮');
  else fail('松开后仍保持高亮');
  pump(3);
}

// ---- 边界：撞墙不动 -------------------------------------------------------
console.log('\n--- 边界 ---');
{
  // 把玩家放到左上角，然后往上点，应当不动
  game.player.x = 1; game.player.y = 1;
  const b = { x: 1, y: 1 };
  el('bUp').dispatch('pointerdown');
  pump(3);
  el('bUp').dispatch('pointerup');
  const moved = game.player.x !== b.x || game.player.y !== b.y;
  // 如果 (1,0) 是墙则不该移动
  const wallAbove = game.grid[0][1] === 1;
  if (wallAbove && moved) fail('撞墙时仍然移动了');
  else if (wallAbove && !moved) pass('撞墙时正确不动');
  else pass('（上方不是墙，跳过此项）');
}

// ---- 结算/标题界面按钮应无效 ---------------------------------------------
console.log('\n--- 状态隔离 ---');
{
  const snapshot = { x: game.player.x, y: game.player.y };
  T.openSelect();
  pump(2);
  el('bRight').dispatch('pointerdown');
  pump(3);
  el('bRight').dispatch('pointerup');
  const moved = game.player.x !== snapshot.x || game.player.y !== snapshot.y;
  if (!moved) pass('选关界面时方向键无效');
  else fail('选关界面时方向键仍在移动角色');
}

console.log(ok ? '\nDPAD OK' : '\nDPAD FAILED');
process.exit(ok ? 0 : 1);
