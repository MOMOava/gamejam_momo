// Render level previews to PNG using only Node built-ins (zlib) — no deps.
// Produces preview_levels.png: all four orientations of every level.
// Run: node render_preview.mjs

import fs from 'node:fs';
import zlib from 'node:zlib';
import { allOrientations, parseLevel } from './sim.mjs';

const LEVELS = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

// --- tiny PNG writer ------------------------------------------------------
function writePNG(path, width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const chunks = [];
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
    let crc = 0xffffffff;
    for (const b of td) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
    const cb = Buffer.alloc(4); cb.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, td, cb]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunks.push(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  chunks.push(chunk('IHDR', ihdr));
  chunks.push(chunk('IDAT', zlib.deflateSync(raw, { level: 9 })));
  chunks.push(chunk('IEND', Buffer.alloc(0)));
  fs.writeFileSync(path, Buffer.concat(chunks));
}

function makeCanvas(w, h, bg) {
  const px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { px[i * 3] = bg[0]; px[i * 3 + 1] = bg[1]; px[i * 3 + 2] = bg[2]; }
  return {
    w, h, px,
    put(x, y, c) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const i = (y * this.w + x) * 3;
      this.px[i] = c[0]; this.px[i + 1] = c[1]; this.px[i + 2] = c[2];
    },
    rect(x, y, ww, hh, c) {
      for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) this.put(xx, yy, c);
    },
    frame(x, y, ww, hh, c, t = 2) {
      this.rect(x, y, ww, t, c); this.rect(x, y + hh - t, ww, t, c);
      this.rect(x, y, t, hh, c); this.rect(x + ww - t, y, t, hh, c);
    },
    disc(cx, cy, r, c) {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r) this.put(cx + x, cy + y, c);
    },
  };
}

const CELL = 34;
const PAD = 20;
const GAPX = 18;
const GAPY = 34;

const GH = LEVELS[0].grid.length, GW = LEVELS[0].grid[0].length;
const panelW = GW * CELL, panelH = GH * CELL;
const W = PAD * 2 + panelW * 4 + GAPX * 3;
const H = PAD * 2 + (panelH + GAPY) * LEVELS.length;

const cv = makeCanvas(W, H, [15, 19, 28]);

LEVELS.forEach((lv, li) => {
  const { orients, player, goal } = parseLevel({ grid: lv.grid, rot: lv.rot });
  let p = player;
  for (let o = 0; o < 4; o++) {
    const px0 = PAD + o * (panelW + GAPX);
    const py0 = PAD + li * (panelH + GAPY);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const c = orients[o][y][x];
      const col = c === '#' ? [61, 74, 94] : c === 'G' ? [247, 205, 56] : [35, 43, 59];
      cv.rect(px0 + x * CELL + 1, py0 + y * CELL + 1, CELL - 2, CELL - 2, col);
    }
    cv.frame(px0, py0, panelW, panelH, [88, 196, 255], 2);
    // The goal sits outside the rotating block, so it never moves.
    cv.disc(px0 + goal[0] * CELL + CELL / 2, py0 + goal[1] * CELL + CELL / 2, Math.floor(CELL * 0.18), [20, 20, 20]);
    // The player does NOT rotate: same screen cell in every orientation.
    const pcx = px0 + player[0] * CELL + CELL / 2;
    const pcy = py0 + player[1] * CELL + CELL / 2;
    cv.disc(pcx, pcy, Math.floor(CELL * 0.32), [255, 90, 110]);
    for (let t = 1; t <= Math.floor(CELL * 0.26); t++) cv.put(pcx, pcy - t, [16, 20, 29]);
  }
});

writePNG(new URL('./preview_levels.png', import.meta.url), W, H, cv.px);
console.log(`wrote preview_levels.png (${W}x${H}) — ${LEVELS.length} levels x 4 orientations`);
