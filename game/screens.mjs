// Screens beyond the board: loading, level select, and the shared kawaii chrome.
// Everything is drawn from discs and rounded rects — no image assets.

import { PALETTE, fillRoundRect, drawPuffyStar, drawSkyClouds } from './render.mjs';

export function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

// Shared sky gradient + drifting clouds used by every full-screen menu.
export function menuBackground(ctx, W, H, time = 0, top = PALETTE.bg0, bottom = PALETTE.bg1) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  drawSkyClouds(ctx, W, H, time);
}

// A slowly turning square plate, reused as the app's visual signature.
export function decoSquare(ctx, cx, cy, time, alpha = 0.18, size = 150) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((time / 4200) % (Math.PI * 2));
  ctx.strokeStyle = `rgba(124,196,255,${alpha})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.strokeStyle = `rgba(124,196,255,${alpha * 0.5})`;
  const s2 = size * 1.41;
  ctx.strokeRect(-s2 / 2, -s2 / 2, s2, s2);
  ctx.restore();
}

function star(ctx, cx, cy, r, filled, alpha = 1) {
  drawPuffyStar(ctx, cx, cy, r,
    filled ? PALETTE.star : '#e8ddcc',
    filled ? PALETTE.goalDark : '#d8cbb6', alpha);
}

// --- loading screen --------------------------------------------------------
// The progress bar is honest: it advances only as the caller reports stages.
export function drawLoading(rc, opts) {
  const { ctx, W, H } = rc;
  const { font, time, progress, label } = opts;
  menuBackground(ctx, W, H, time);
  decoSquare(ctx, W / 2, H / 2 - 40, time, 0.16, 170);

  ctx.textAlign = 'center';

  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 76px ${font}`;
  ctx.fillText('TURN', W / 2, H / 2 - 20);

  ctx.fillStyle = PALETTE.accentDeep;
  ctx.font = `700 15px ${font}`;
  ctx.fillText('房间绕着你转 90° — 你不动', W / 2, H / 2 + 22);

  // rounded bar with a little runner dot on the leading edge
  const bw = 340, bh = 12;
  const bx = (W - bw) / 2, by = H / 2 + 70;
  fillRoundRect(ctx, bx, by, bw, bh, bh / 2, 'rgba(255,255,255,0.85)');
  const fillW = Math.max(0, Math.min(1, progress)) * bw;
  if (fillW > 2) fillRoundRect(ctx, bx, by, fillW, bh, bh / 2, PALETTE.accent);
  if (fillW > 2) {
    ctx.fillStyle = '#b9e2ff';
    ctx.beginPath();
    ctx.arc(bx + fillW, by + bh / 2, bh / 2 + 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `600 13px ${font}`;
  ctx.fillText(label ?? '', W / 2, by + 34);

  ctx.fillStyle = 'rgba(165,146,127,0.7)';
  ctx.font = `600 12px ${font}`;
  ctx.fillText(`${Math.round(Math.min(1, progress) * 100)}%`, W / 2, by + 54);

  ctx.textAlign = 'left';
}

// --- level select ----------------------------------------------------------
// Geometrically laid out so hit-testing in main.mjs uses the same numbers.
export function levelSelectLayout(W, H, count, cols = 4) {
  const rows = Math.ceil(count / cols);
  const gap = 16;
  const maxW = 168, maxH = 122;
  // Reserve: header above the grid, hint line below it.
  const TOP = 200;          // title + progress line live above this
  const BOTTOM = 78;        // room for the hint line under the grid
  const availW = W - 120;
  const availH = H - TOP - BOTTOM;
  const cw = Math.min(maxW, Math.floor((availW - gap * (cols - 1)) / cols));
  const ch = Math.min(maxH, Math.floor((availH - gap * (rows - 1)) / rows));
  const gridW = cols * cw + gap * (cols - 1);
  const gridH = rows * ch + gap * (rows - 1);
  const x0 = Math.floor((W - gridW) / 2);
  // centre the grid inside the reserved band
  const y0 = Math.floor(TOP + (availH - gridH) / 2);

  const cards = [];
  for (let i = 0; i < count; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    cards.push({ index: i, x: x0 + c * (cw + gap), y: y0 + r * (ch + gap), w: cw, h: ch });
  }
  return { cards, x0, y0, cw, ch, cols, rows, gridBottom: y0 + gridH };
}

export function drawLevelSelect(rc, opts) {
  const { ctx, W, H } = rc;
  const { font, time, levels, save, selected, layout, totalStarCount } = opts;
  menuBackground(ctx, W, H, time);
  decoSquare(ctx, W / 2, 92, time, 0.12, 78);

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 40px ${font}`;
  ctx.fillText('选择关卡', W / 2, 78);

  const clearedCount = Object.keys(save.cleared).length;
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `700 14px ${font}`;
  ctx.fillText(`${clearedCount} / ${levels.length} 关通关     ★ ${totalStarCount} / ${levels.length * 3}`, W / 2, 112);

  // thin divider between header and grid
  fillRoundRect(ctx, 60, 130, W - 120, 3, 1.5, 'rgba(165,146,127,0.22)');

  for (const card of layout.cards) {
    const lv = levels[card.index];
    const rec = save.cleared[card.index];
    const cleared = !!rec;
    const unlocked = card.index === 0 || !!save.cleared[card.index - 1];
    const isSel = card.index === selected;
    const R = 16;

    // rim: selection wins, then cleared, then locked
    const rim = !unlocked ? 'rgba(190,176,160,0.45)'
      : isSel ? PALETTE.accent
        : cleared ? 'rgba(240,166,58,0.75)'
          : 'rgba(190,176,160,0.6)';
    const body = !unlocked ? '#efe8de'
      : isSel ? '#ffffff'
        : cleared ? '#fff8e8'
          : '#ffffff';

    // soft drop shadow
    fillRoundRect(ctx, card.x + 3, card.y + 5, card.w, card.h, R, 'rgba(210,172,128,0.35)');
    // rim + body
    fillRoundRect(ctx, card.x, card.y, card.w, card.h, R, rim);
    fillRoundRect(ctx, card.x + 2.5, card.y + 2.5, card.w - 5, card.h - 5, R - 2, body);

    const cx = card.x + card.w / 2;

    if (!unlocked) {
      // padlock
      ctx.save();
      ctx.strokeStyle = 'rgba(165,146,127,0.55)';
      ctx.lineWidth = 2.5;
      const lx = cx, ly = card.y + card.h / 2 - 8;
      ctx.strokeRect(lx - 10, ly - 2, 20, 16);
      ctx.beginPath();
      ctx.arc(lx, ly - 2, 8, Math.PI, 0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(165,146,127,0.55)';
      ctx.font = `700 12px ${font}`;
      ctx.fillText('未解锁', cx, card.y + card.h - 16);
      continue;
    }

    // number
    ctx.fillStyle = cleared ? PALETTE.goalDark : PALETTE.text;
    ctx.font = `700 ${Math.round(card.h * 0.34)}px ${font}`;
    ctx.fillText(String(card.index + 1).padStart(2, '0'), cx, card.y + card.h * 0.46);

    // stars
    const sr = 7.5;
    const gap2 = 19;
    const sy = card.y + card.h - 40;
    for (let s = 0; s < 3; s++) {
      star(ctx, cx + (s - 1) * gap2, sy, sr, s < (rec?.stars ?? 0));
    }

    // minimum turns
    ctx.fillStyle = 'rgba(165,146,127,0.75)';
    ctx.font = `700 11px ${font}`;
    ctx.fillText(`最少 ${lv.turns} 转`, cx, card.y + card.h - 14);
  }

  ctx.fillStyle = 'rgba(165,146,127,0.85)';
  ctx.font = `700 13px ${font}`;
  ctx.fillText('方向键选择    Enter 开始    Esc 返回标题', W / 2, H - 44);

  ctx.textAlign = 'left';
}

// Which card is under a pointer, or -1.
export function cardAt(layout, x, y) {
  for (const c of layout.cards) {
    if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c.index;
  }
  return -1;
}
