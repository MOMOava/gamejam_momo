// Screens beyond the board: loading, level select, and the shared pixel chrome.
// Everything is drawn from primitives — no image assets.

import { PALETTE } from './render.mjs';

export function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

// Shared vertical gradient used by every full-screen menu.
export function menuBackground(ctx, W, H, top = '#070a10', bottom = '#101a28') {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// A slowly turning square, reused as the app's visual signature.
export function decoSquare(ctx, cx, cy, time, alpha = 0.18, size = 150) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((time / 4200) % (Math.PI * 2));
  ctx.strokeStyle = `rgba(88,196,255,${alpha})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.strokeStyle = `rgba(88,196,255,${alpha * 0.5})`;
  const s2 = size * 1.41;
  ctx.strokeRect(-s2 / 2, -s2 / 2, s2, s2);
  ctx.restore();
}

function star(ctx, cx, cy, r, filled, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (Math.PI / 5) * i;
    const rad = i % 2 === 0 ? r : r * 0.44;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = filled ? PALETTE.star : 'rgba(143,163,192,0.22)';
  ctx.fill();
  ctx.restore();
}

// --- loading screen --------------------------------------------------------
// The progress bar is honest: it advances only as the caller reports stages.
export function drawLoading(rc, opts) {
  const { ctx, W, H } = rc;
  const { font, time, progress, label } = opts;
  menuBackground(ctx, W, H);
  decoSquare(ctx, W / 2, H / 2 - 40, time, 0.14, 170);

  ctx.textAlign = 'center';

  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 76px ${font}`;
  ctx.fillText('TURN', W / 2, H / 2 - 20);

  ctx.fillStyle = PALETTE.accent;
  ctx.font = `15px ${font}`;
  ctx.fillText('房间绕着你转 90° — 你不动', W / 2, H / 2 + 22);

  // bar
  const bw = 340, bh = 6;
  const bx = (W - bw) / 2, by = H / 2 + 74;
  px(ctx, bx, by, bw, bh, 'rgba(143,163,192,0.16)');
  const fillW = Math.max(0, Math.min(1, progress)) * bw;
  px(ctx, bx, by, fillW, bh, PALETTE.accent);
  // a soft leading edge so the bar reads as motion, not a static block
  if (fillW > 2) px(ctx, bx + fillW - 3, by - 2, 3, bh + 4, '#8fd9ff');

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `13px ${font}`;
  ctx.fillText(label ?? '', W / 2, by + 30);

  ctx.fillStyle = 'rgba(143,163,192,0.55)';
  ctx.font = `12px ${font}`;
  ctx.fillText(`${Math.round(Math.min(1, progress) * 100)}%`, W / 2, by + 52);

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
  menuBackground(ctx, W, H);
  // Decoration sits behind the header, well above the card grid.
  decoSquare(ctx, W / 2, 92, time, 0.09, 78);

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 40px ${font}`;
  ctx.fillText('选择关卡', W / 2, 78);

  const clearedCount = Object.keys(save.cleared).length;
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `14px ${font}`;
  ctx.fillText(`${clearedCount} / ${levels.length} 关通关     ★ ${totalStarCount} / ${levels.length * 3}`, W / 2, 112);

  // thin divider between header and grid
  px(ctx, 60, 132, W - 120, 1, 'rgba(143,163,192,0.14)');

  for (const card of layout.cards) {
    const lv = levels[card.index];
    const rec = save.cleared[card.index];
    const cleared = !!rec;
    const unlocked = card.index === 0 || !!save.cleared[card.index - 1];
    const isSel = card.index === selected;

    // card body
    const bg = !unlocked ? 'rgba(15,20,30,0.75)'
      : isSel ? 'rgba(30,48,70,0.98)'
        : 'rgba(18,26,38,0.95)';
    px(ctx, card.x, card.y, card.w, card.h, bg);

    // border: selection wins, then cleared, then locked
    ctx.lineWidth = isSel ? 2.5 : 1.5;
    ctx.strokeStyle = isSel ? PALETTE.accent
      : cleared ? 'rgba(232,185,74,0.55)'
        : unlocked ? 'rgba(143,163,192,0.28)'
          : 'rgba(143,163,192,0.12)';
    ctx.strokeRect(card.x + 1, card.y + 1, card.w - 2, card.h - 2);

    const cx = card.x + card.w / 2;

    if (!unlocked) {
      // padlock
      ctx.save();
      ctx.strokeStyle = 'rgba(143,163,192,0.35)';
      ctx.lineWidth = 2;
      const lx = cx, ly = card.y + card.h / 2 - 6;
      ctx.strokeRect(lx - 9, ly - 2, 18, 15);
      ctx.beginPath();
      ctx.arc(lx, ly - 2, 7, Math.PI, 0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(143,163,192,0.35)';
      ctx.font = `12px ${font}`;
      ctx.fillText('未解锁', cx, card.y + card.h - 16);
      continue;
    }

    // number
    ctx.fillStyle = cleared ? PALETTE.goal : PALETTE.text;
    ctx.font = `700 ${Math.round(card.h * 0.34)}px ${font}`;
    ctx.fillText(String(card.index + 1).padStart(2, '0'), cx, card.y + card.h * 0.46);

    // stars
    const sr = 7;
    const gap2 = 18;
    const sy = card.y + card.h - 40;
    for (let s = 0; s < 3; s++) {
      star(ctx, cx + (s - 1) * gap2, sy, sr, s < (rec?.stars ?? 0));
    }

    // minimum turns
    ctx.fillStyle = 'rgba(143,163,192,0.6)';
    ctx.font = `11px ${font}`;
    ctx.fillText(`最少 ${lv.turns} 转`, cx, card.y + card.h - 14);
  }

  ctx.fillStyle = 'rgba(143,163,192,0.75)';
  ctx.font = `13px ${font}`;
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
