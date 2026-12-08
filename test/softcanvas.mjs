// Software canvas that implements the 2D subset used by game/render.mjs, so the
// REAL rendering code can be executed headlessly and written to a PNG.
// Not a full canvas: it covers exactly what render.mjs calls.

import zlib from 'node:zlib';
import fs from 'node:fs';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function parseColor(str) {
  if (!str) return [0, 0, 0, 1];
  if (str[0] === '#') {
    let h = str.slice(1);
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const m = str.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map(s => parseFloat(s.trim()));
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  return [255, 0, 255, 1];
}

export function createCanvas(W, H) {
  const buf = Buffer.alloc(W * H * 3);
  const st = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    globalAlpha: 1, font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
    imageSmoothingEnabled: false,
    m: [1, 0, 0, 1, 0, 0],   // current transform: [a,b,c,d,e,f]
  };
  const stack = [];
  const G = {
    W, H, buf, state: st, currentPath: [],

    // Expose the mutable drawing state through the same names a real
    // CanvasRenderingContext2D uses, so render.mjs can set ctx.fillStyle etc.
    get fillStyle() { return st.fillStyle; },
    set fillStyle(v) { st.fillStyle = v; },
    get strokeStyle() { return st.strokeStyle; },
    set strokeStyle(v) { st.strokeStyle = v; },
    get lineWidth() { return st.lineWidth; },
    set lineWidth(v) { st.lineWidth = v; },
    get globalAlpha() { return st.globalAlpha; },
    set globalAlpha(v) { st.globalAlpha = v; },
    get font() { return st.font; },
    set font(v) { st.font = v; },
    get textAlign() { return st.textAlign; },
    set textAlign(v) { st.textAlign = v; },
    get textBaseline() { return st.textBaseline; },
    set textBaseline(v) { st.textBaseline = v; },
    get imageSmoothingEnabled() { return st.imageSmoothingEnabled; },
    set imageSmoothingEnabled(v) { st.imageSmoothingEnabled = v; },

    save() { stack.push({ ...st, m: st.m.slice(), clip: st.clip ? { ...st.clip } : null }); },
    restore() { const s = stack.pop(); if (s) Object.assign(st, s); },
    clip() {
      // Record the rect-based clip (the only kind render.mjs uses).
      const r = G.currentPath.find(c => c[0] === 'r');
      if (r) st.clip = { x: r[1], y: r[2], w: r[3], h: r[4] };
    },
    setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) { st.m = [a, b, c, d, e, f]; },
    translate(x, y) {
      const m = st.m;
      st.m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y];
    },
    rotate(ang) {
      const m = st.m, cs = Math.cos(ang), sn = Math.sin(ang);
      st.m = [
        m[0] * cs + m[2] * sn, m[1] * cs + m[3] * sn,
        m[0] * -sn + m[2] * cs, m[1] * -sn + m[3] * cs,
        m[4], m[5],
      ];
    },
    scale(sx, sy) {
      const m = st.m;
      st.m = [m[0] * sx, m[1] * sx, m[2] * sy, m[3] * sy, m[4], m[5]];
    },

    beginPath() { G.currentPath = []; },
    closePath() {},
    moveTo(x, y) { G.currentPath.push(['m', x, y, st.transform]); },
    lineTo(x, y) { G.currentPath.push(['l', x, y]); },
    arc(cx, cy, r, a0, a1) { G.currentPath.push(['a', cx, cy, r]); },
    arcTo(x1, y1, x2, y2, r) { G.currentPath.push(['l', x1, y1]); },
    rect(x, y, w, h) { G.currentPath.push(['r', x, y, w, h]); },

    fillRect(x, y, w, h) { G._fillRect(x, y, w, h, st.fillStyle); },
    strokeRect(x, y, w, h) {
      const lw = Math.max(1, st.lineWidth || 1);
      G._fillRect(x, y, w, lw, st.strokeStyle);
      G._fillRect(x, y + h - lw, w, lw, st.strokeStyle);
      G._fillRect(x, y, lw, h, st.strokeStyle);
      G._fillRect(x + w - lw, y, lw, h, st.strokeStyle);
    },
    clearRect(x, y, w, h) { G._fillRect(x, y, w, h, '#000'); },

    // Filled shapes are approximated by their bounding box / disc so the image
    // is representative of layout even without a real rasteriser.
    fill() {
      const col = st.fillStyle;
      for (const cmd of G.currentPath) {
        if (cmd[0] === 'r') G._fillRect(cmd[1], cmd[2], cmd[3], cmd[4], col);
        else if (cmd[0] === 'a') G._disc(cmd[1], cmd[2], cmd[3], col);
      }
    },
    stroke() {
      const col = st.strokeStyle;
      let prev = null;
      for (const cmd of G.currentPath) {
        if (cmd[0] === 'l') {
          if (prev) G._line(prev[1], prev[2], cmd[1], cmd[2], col);
          prev = [cmd[0], cmd[1], cmd[2]];
        } else if (cmd[0] === 'm') prev = cmd;
        else if (cmd[0] === 'a') G._ring(cmd[1], cmd[2], cmd[3], col);
      }
    },

    createLinearGradient(x0, y0, x1, y1) {
      return {
        _stops: [],
        addColorStop(o, c) { this._stops.push([o, c]); },
        _sample(t) {
          if (!this._stops.length) return '#000';
          let a = this._stops[0], b = this._stops[this._stops.length - 1];
          for (let i = 0; i < this._stops.length - 1; i++) {
            if (t >= this._stops[i][0] && t <= this._stops[i + 1][0]) { a = this._stops[i]; b = this._stops[i + 1]; break; }
          }
          const span = (b[0] - a[0]) || 1;
          const k = Math.max(0, Math.min(1, (t - a[0]) / span));
          const ca = parseColor(a[1]), cb = parseColor(b[1]);
          return `rgb(${Math.round(ca[0] + (cb[0] - ca[0]) * k)},${Math.round(ca[1] + (cb[1] - ca[1]) * k)},${Math.round(ca[2] + (cb[2] - ca[2]) * k)})`;
        },
      };
    },

    measureText(s) {
      const size = parseFloat((st.font.match(/(\d+(?:\.\d+)?)px/) || [0, 12])[1]);
      return { width: s.length * size * 0.58 };
    },
    fillText(text, x, y) { G._text(text, x, y, st.fillStyle, st.textAlign); },

    _blend(x, y, c, alpha) {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      if (st.clip) {
        const k = st.clip;
        if (x < k.x || y < k.y || x >= k.x + k.w || y >= k.y + k.h) return;
      }
      const a = Math.max(0, Math.min(1, alpha * (c[3] ?? 1)));
      const i = (y * W + x) * 3;
      buf[i] = Math.round(buf[i] * (1 - a) + c[0] * a);
      buf[i + 1] = Math.round(buf[i + 1] * (1 - a) + c[1] * a);
      buf[i + 2] = Math.round(buf[i + 2] * (1 - a) + c[2] * a);
    },
    _fillRect(x, y, w, h, color) {
      const c = typeof color === 'string' ? parseColor(color) : parseColor(color._sample(0.5));
      // Apply the current transform so translate/rotate/scale affect output.
      const m = st.m;
      const identity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;
      if (identity) {
        const x0 = Math.round(x + m[4]), y0 = Math.round(y + m[5]);
        for (let yy = y0; yy < y0 + Math.round(h); yy++)
          for (let xx = x0; xx < x0 + Math.round(w); xx++) G._blend(xx, yy, c, st.globalAlpha);
        return;
      }
      // transformed: map each destination pixel back into local space
      const det = m[0] * m[3] - m[1] * m[2];
      if (!det) return;
      // bounding box of the transformed rect, to know which pixels to test
      const corners = [
        [x, y], [x + w, y], [x, y + h], [x + w, y + h],
      ].map(([lx, ly]) => [m[0] * lx + m[2] * ly + m[4], m[1] * lx + m[3] * ly + m[5]]);
      const minX = Math.floor(Math.min(...corners.map(p => p[0])));
      const maxX = Math.ceil(Math.max(...corners.map(p => p[0])));
      const minY = Math.floor(Math.min(...corners.map(p => p[1])));
      const maxY = Math.ceil(Math.max(...corners.map(p => p[1])));
      for (let py = minY; py <= maxY; py++) {
        for (let px2 = minX; px2 <= maxX; px2++) {
          const dx = px2 - m[4], dy = py - m[5];
          const lx = (m[3] * dx - m[2] * dy) / det;
          const ly = (-m[1] * dx + m[0] * dy) / det;
          if (lx >= x && lx < x + w && ly >= y && ly < y + h) G._blend(px2, py, c, st.globalAlpha);
        }
      }
    },
    _disc(cx, cy, r, color) {
      const c = parseColor(color);
      // honour the current transform (rotation/scale/translate) so rotated
      // rounded shapes render faithfully in the shots
      const m = st.m;
      const fx = m[0] * cx + m[2] * cy + m[4];
      const fy = m[1] * cx + m[3] * cy + m[5];
      const det = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      const rr = r * det;
      for (let y = -rr; y <= rr; y++)
        for (let x = -rr; x <= rr; x++)
          if (x * x + y * y <= rr * rr) G._blend(Math.round(fx + x), Math.round(fy + y), c, st.globalAlpha);
    },
    _ring(cx, cy, r, color) {
      const c = parseColor(color);
      const m = st.m;
      const fx = m[0] * cx + m[2] * cy + m[4];
      const fy = m[1] * cx + m[3] * cy + m[5];
      const det = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      const rr = r * det;
      const steps = Math.max(24, Math.floor(rr * 8));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = Math.round(fx + Math.cos(a) * rr), y = Math.round(fy + Math.sin(a) * rr);
        for (let t = -1; t <= 1; t++) G._blend(x + t, y, c, st.globalAlpha);
      }
    },
    _line(x0, y0, x1, y1, color) {
      const c = parseColor(color);
      const dx = x1 - x0, dy = y1 - y0;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      const lw = Math.max(1, Math.round(st.lineWidth || 1));
      for (let i = 0; i <= steps; i++) {
        const x = Math.round(x0 + (dx * i) / steps), y = Math.round(y0 + (dy * i) / steps);
        for (let oy = 0; oy < lw; oy++) for (let ox = 0; ox < lw; ox++) G._blend(x + ox, y + oy, c, st.globalAlpha);
      }
    },
    _text(text, x, y, color, align) {
      if (!text) return;
      const c = parseColor(color);
      const size = parseFloat((st.font.match(/(\d+(?:\.\d+)?)px/) || [0, 12])[1]);
      const w = G.measureText(text).width;
      let sx = x;
      if (align === 'center') sx = x - w / 2;
      else if (align === 'right') sx = x - w;
      // Draw text as blocky glyph cells: legible enough to check layout.
      const cw = Math.max(2, Math.round(size * 0.38));
      const chh = Math.max(2, Math.round(size * 0.62));
      for (let i = 0; i < text.length; i++) {
        if (text[i] === ' ') continue;
        const gx = Math.round(sx + i * cw);
        for (let yy = 0; yy < chh; yy += 1) {
          const row = (Math.sin(i * 12.9898 + yy * 78.233) * 43758.5453) % 1;
          if (Math.abs(row) > 0.45) continue;
          G._blend(gx, Math.round(y - chh) + yy, c, st.globalAlpha);
        }
      }
    },
  };
  return G;
}

export function writePNG(canvas, filePath) {
  const { W, H, buf } = canvas;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    buf.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const cb = Buffer.alloc(4); cb.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, cb]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
}
