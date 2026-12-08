// Kawaii cartoon renderer for TURN. No image assets: every shape is drawn from
// discs and rounded rectangles so it stays crisp AND works in the software
// canvas used by the headless tests (no bezier / roundRect / shadows there).
//
// Visual grammar:
//   - The rot block sits on a white rounded "tray" with a candy-blue rim: the
//     tray is what rotates, and that IS the game's one verb.
//   - The player never rotates and is a pink blob with a sprout that always
//     points up: proof the room moves and you don't.
//   - The goal is a puffy golden star with a tiny face, fixed outside the tray.
//
// TURN ANIMATION CORRECTNESS
// The engine applies a rotation instantly. To animate it we must draw the
// PRE-rotation block, rotated by `eased*90°`, so that at eased=1 it lands exactly
// on the post-rotation block the engine already committed. So the caller passes
// in `prevGrid` (the grid before the turn) and we rotate that one.

export const PALETTE = {
  bg0: '#ddf2ff',          // soft sky
  bg1: '#fff1de',          // warm cream
  floor: '#fffdf6',
  floorAlt: '#ffeed4',
  wall: '#a9d7f7',         // candy blue body
  wallTop: '#dceeff',      // glossy shine
  wallEdge: '#7fb8e8',     // side shade
  wallLine: '#5e9fd4',     // outline
  goal: '#ffd25e',
  goalDark: '#f0a63a',
  goalGlow: '#ffe9a8',
  player: '#ff8fb0',       // pink blob
  playerDark: '#e26a8e',   // outline / features
  playerLight: '#ffc2d4',  // blush / highlight
  accent: '#7cc4ff',
  accentDeep: '#3f97dd',
  text: '#6b5140',         // warm brown ink
  textDim: '#a5927f',
  refused: '#ffab5e',
  star: '#ffd25e',
  leaf: '#8fd98f',
  leafDark: '#5fb35f',
  white: '#ffffff',
};

const TILE = 56;

export function layout(W, H, gridW, gridH, hudTop = 128, hudBottom = 104) {
  const availW = W - 96;
  const availH = H - hudTop - hudBottom;
  const cell = Math.max(20, Math.min(Math.floor(Math.min(availW / gridW, availH / gridH)), TILE));
  const ox = Math.floor((W - gridW * cell) / 2);
  const oy = Math.floor(hudTop + (availH - gridH * cell) / 2);
  return { cell, ox, oy };
}

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function disc(ctx, cx, cy, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

// Rounded rectangle as a path of rects + corner arcs. On a real canvas this is
// a proper rounded rect; in the software test canvas the arcs become discs that
// cover exactly the missing corners, so the union is the same shape.
export function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2 - 0.5, h / 2 - 0.5));
  ctx.beginPath();
  if (r <= 0) { ctx.rect(x, y, w, h); return; }
  ctx.rect(x + r, y, w - 2 * r, h);
  ctx.rect(x, y + r, w, h - 2 * r);
  ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  ctx.arc(x + w - r, y + r, r, Math.PI * 1.5, Math.PI * 2);
  ctx.arc(x + w - r, y + h - r, r, 0, Math.PI * 0.5);
  ctx.arc(x + r, y + h - r, r, Math.PI * 0.5, Math.PI);
}

export function fillRoundRect(ctx, x, y, w, h, r, color) {
  ctx.fillStyle = color;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fill();
}

// Two-fill rim: outer fill in `rim`, inner fill in `body` -> outlined card.
function rimRoundRect(ctx, x, y, w, h, r, rim, body, lw = 2.5) {
  fillRoundRect(ctx, x, y, w, h, r, rim);
  fillRoundRect(ctx, x + lw, y + lw, w - lw * 2, h - lw * 2, Math.max(0, r - lw), body);
}

function drawCloud(ctx, x, y, s, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  disc(ctx, x, y, s, PALETTE.white);
  disc(ctx, x - s * 0.85, y + s * 0.22, s * 0.68, PALETTE.white);
  disc(ctx, x + s * 0.85, y + s * 0.18, s * 0.72, PALETTE.white);
  ctx.restore();
}

// Three soft clouds drifting across the sky; used by board and menus.
export function drawSkyClouds(ctx, W, H, time) {
  const wrap = (v, span) => ((v % span) + span) % span;
  drawCloud(ctx, wrap(time * 0.010, W + 320) - 160, H * 0.16, 34, 0.85);
  drawCloud(ctx, wrap(time * 0.016 + 400, W + 320) - 160, H * 0.34, 24, 0.65);
  drawCloud(ctx, wrap(time * 0.007 + 900, W + 320) - 160, H * 0.70, 42, 0.75);
  drawCloud(ctx, wrap(time * 0.013 + 1400, W + 320) - 160, H * 0.88, 28, 0.55);
}

function drawWall(ctx, x, y, cell) {
  const inset = Math.max(1.5, cell * 0.055);
  const r = cell * 0.24;
  rimRoundRect(ctx, x + inset, y + inset, cell - inset * 2, cell - inset * 2, r,
    PALETTE.wallLine, PALETTE.wall, Math.max(2, cell * 0.055));
  // glossy top shine
  fillRoundRect(ctx, x + cell * 0.18, y + cell * 0.14, cell * 0.64, cell * 0.20,
    cell * 0.10, PALETTE.wallTop);
  // tiny bubble
  disc(ctx, x + cell * 0.76, y + cell * 0.74, Math.max(1.5, cell * 0.05), 'rgba(255,255,255,0.7)');
}

function drawFloor(ctx, x, y, cell, checker) {
  px(ctx, x, y, cell, cell, checker ? PALETTE.floorAlt : PALETTE.floor);
}

// Puffy star: a centre disc + five point discs. Works identically in the real
// canvas and the software test canvas (both only need `arc` fills).
export function drawPuffyStar(ctx, cx, cy, r, color, outline, alpha = 1) {
  const puff = (rr, col) => {
    disc(ctx, cx, cy, rr, col);
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI / 2 + (Math.PI * 2 / 5) * i;
      disc(ctx, cx + Math.cos(ang) * rr * 0.74, cy + Math.sin(ang) * rr * 0.74, rr * 0.46, col);
    }
  };
  ctx.save();
  ctx.globalAlpha = alpha;
  if (outline) puff(r * 1.13, outline);
  puff(r, color);
  ctx.restore();
}

function drawGoal(ctx, cx, cy, cell, t) {
  const r = cell * 0.28;
  const pulse = 0.55 + 0.45 * Math.sin(t / 320);
  ctx.save();
  ctx.globalAlpha = 0.20 + 0.18 * pulse;
  disc(ctx, cx, cy, r * 2.0, PALETTE.goalGlow);
  ctx.restore();

  // orbiting sparkles
  for (let i = 0; i < 3; i++) {
    const a = t / 900 + (Math.PI * 2 / 3) * i;
    const sx = cx + Math.cos(a) * r * 1.7;
    const sy = cy + Math.sin(a) * r * 1.7;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.45 * Math.sin(t / 260 + i * 2.1);
    disc(ctx, sx, sy, Math.max(1.5, cell * 0.045), PALETTE.white);
    ctx.restore();
  }

  drawPuffyStar(ctx, cx, cy, r, PALETTE.goal, PALETTE.goalDark);

  // tiny face on the star
  const er = Math.max(1.2, r * 0.11);
  disc(ctx, cx - r * 0.28, cy - r * 0.10, er, PALETTE.text);
  disc(ctx, cx + r * 0.28, cy - r * 0.10, er, PALETTE.text);
  disc(ctx, cx, cy + r * 0.26, Math.max(1.1, r * 0.10), PALETTE.playerDark);
}

// The blob. `size` is the body radius; everything scales from it.
// opts: { refused, time, hop (0..1), blink (override) }
export function drawPlayerSprite(ctx, cx, cy, size, opts = {}) {
  const r = size;
  const t = opts.time ?? 0;
  const refused = !!opts.refused;
  const hop = opts.hop ?? 0;
  const bodyY = cy - hop * r * 0.55;

  const bodyCol = refused ? PALETTE.refused : PALETTE.player;
  const lineCol = refused ? '#d97e35' : PALETTE.playerDark;

  // grounded shadow (does not hop)
  ctx.save();
  ctx.globalAlpha = 0.16 * (1 - hop * 0.5);
  disc(ctx, cx, cy + r * 0.92, r * (0.92 - hop * 0.18), '#c99a6a');
  ctx.restore();

  // body with outline
  disc(ctx, cx, bodyY, r + Math.max(1.5, r * 0.09), lineCol);
  disc(ctx, cx, bodyY, r, bodyCol);
  // top highlight
  ctx.save();
  ctx.globalAlpha = 0.45;
  disc(ctx, cx - r * 0.34, bodyY - r * 0.42, r * 0.30, PALETTE.white);
  ctx.restore();

  // sprout: always points up, never rotates (the old notch, but cute)
  const stemH = r * 0.42;
  fillRoundRect(ctx, cx - r * 0.07, bodyY - r - stemH * 0.92, r * 0.14, stemH, r * 0.06, PALETTE.leafDark);
  disc(ctx, cx, bodyY - r - stemH * 0.92 - r * 0.10, r * 0.19, PALETTE.leafDark);
  disc(ctx, cx, bodyY - r - stemH * 0.92 - r * 0.14, r * 0.15, PALETTE.leaf);

  // face
  const blinkOverride = opts.blink;
  const blinking = blinkOverride !== undefined ? blinkOverride
    : (t % 3400) < 130 && !refused;
  const ex = r * 0.36, ey = bodyY - r * 0.12, er = Math.max(1.3, r * 0.13);
  if (blinking) {
    fillRoundRect(ctx, cx - ex - er, ey - er * 0.28, er * 2, er * 0.56, er * 0.28, PALETTE.text);
    fillRoundRect(ctx, cx + ex - er, ey - er * 0.28, er * 2, er * 0.56, er * 0.28, PALETTE.text);
  } else {
    disc(ctx, cx - ex, ey, er, PALETTE.text);
    disc(ctx, cx + ex, ey, er, PALETTE.text);
    disc(ctx, cx - ex + er * 0.32, ey - er * 0.34, Math.max(0.9, er * 0.36), PALETTE.white);
    disc(ctx, cx + ex + er * 0.32, ey - er * 0.34, Math.max(0.9, er * 0.36), PALETTE.white);
  }
  // mouth: happy open mouth, grimace when refused
  if (refused) {
    fillRoundRect(ctx, cx - r * 0.22, bodyY + r * 0.30, r * 0.44, r * 0.14, r * 0.06, PALETTE.playerDark);
  } else {
    disc(ctx, cx, bodyY + r * 0.34, Math.max(1.2, r * 0.13), PALETTE.playerDark);
  }
  // blush
  ctx.save();
  ctx.globalAlpha = 0.55;
  disc(ctx, cx - r * 0.66, bodyY + r * 0.20, Math.max(1.4, r * 0.17), PALETTE.playerLight);
  disc(ctx, cx + r * 0.66, bodyY + r * 0.20, Math.max(1.4, r * 0.17), PALETTE.playerLight);
  ctx.restore();
}

// `prevGrid` is the grid BEFORE the current turn started (null when idle).
export function drawBoard(rc, g, opts) {
  const { ctx, W, H } = rc;
  const { time, hudTop, hudBottom, prevGrid } = opts;
  const gh = g.grid.length, gw = g.grid[0].length;
  const { cell, ox, oy } = layout(W, H, gw, gh, hudTop, hudBottom);

  const grd = ctx.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, PALETTE.bg0);
  grd.addColorStop(1, PALETTE.bg1);
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);
  drawSkyClouds(ctx, W, H, time);

  const [rx, ry, rw] = g.rot;
  const t = g.turnAnim ? Math.min(1, g.turnAnim.t) : 0;
  const turnDir = g.turnAnim ? (g.turnAnim.dir ?? 'cw') : 'cw';
  const eased = 1 - Math.pow(1 - t, 3);

  // ---- tray plate under the rotating block (fixed screen space) ----
  const pad = Math.max(5, cell * 0.13);
  const tx0 = ox + rx * cell - pad, ty0 = oy + ry * cell - pad;
  const tw = rw * cell + pad * 2;
  fillRoundRect(ctx, tx0 - 3.5, ty0 - 3.5, tw + 7, tw + 7, pad + 9, 'rgba(63,151,221,0.8)');
  fillRoundRect(ctx, tx0, ty0, tw, tw, pad + 7, 'rgba(255,255,255,0.9)');
  // corner rivets on the tray
  for (const [cx, cy] of [[tx0, ty0], [tx0 + tw, ty0], [tx0, ty0 + tw], [tx0 + tw, ty0 + tw]]) {
    disc(ctx, cx, cy, Math.max(2.5, cell * 0.07), 'rgba(63,151,221,0.85)');
    disc(ctx, cx, cy, Math.max(1.2, cell * 0.035), 'rgba(255,255,255,0.9)');
  }

  // ---- fixed parts (outside the block, never rotate) ----
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const inside = x >= rx && x < rx + rw && y >= ry && y < ry + rw;
      if (inside) continue;
      const tx = ox + x * cell, ty = oy + y * cell;
      drawFloor(ctx, tx, ty, cell, (x + y) % 2 === 0);
      if (g.grid[y][x] === 1) drawWall(ctx, tx, ty, cell);
    }
  }

  // ---- the rotating block ----
  const blockCx = ox + (rx + rw / 2) * cell;
  const blockCy = oy + (ry + rw / 2) * cell;
  const srcGrid = (t > 0 && prevGrid) ? prevGrid : g.grid;

  ctx.save();
  // Clip to the block's square footprint so a rotating corner never spills onto
  // the fixed outer walls. Without this the block visually "overlaps" the frame.
  ctx.beginPath();
  ctx.rect(ox + rx * cell, oy + ry * cell, rw * cell, rw * cell);
  ctx.clip();

  ctx.translate(blockCx, blockCy);
  const spin = (Math.PI / 2) * (turnDir === 'ccw' ? -1 : 1);
  ctx.rotate(spin * (t > 0 ? eased : 0));
  ctx.translate(-blockCx, -blockCy);

  for (let y = ry; y < ry + rw; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const tx = ox + x * cell, ty = oy + y * cell;
      drawFloor(ctx, tx, ty, cell, (x + y) % 2 === 0);
      if (srcGrid && srcGrid[y] && srcGrid[y][x] === 1) drawWall(ctx, tx, ty, cell);
    }
  }
  ctx.restore();

  // goal (fixed)
  drawGoal(ctx, ox + (g.goal.x + 0.5) * cell, oy + (g.goal.y + 0.5) * cell, cell, time);

  // player (unrotated, drawn last, may be mid-step; little hop while walking)
  let ppos = g.player;
  let hop = 0;
  if (g.walkAnim) {
    const a = Math.min(1, g.walkAnim.t);
    const e = 1 - Math.pow(1 - a, 2.2);
    ppos = {
      x: g.walkAnim.from.x + (g.walkAnim.to.x - g.walkAnim.from.x) * e,
      y: g.walkAnim.from.y + (g.walkAnim.to.y - g.walkAnim.from.y) * e,
    };
    hop = Math.sin(a * Math.PI);
  }
  drawPlayer(ctx, ox + (ppos.x + 0.5) * cell, oy + (ppos.y + 0.5) * cell, cell,
    g.refuseAnim > 0.5, time, hop);

  return { cell, ox, oy };
}

function drawPlayer(ctx, cx, cy, cell, refused, t, hop = 0) {
  const r = cell * 0.31;
  let shakeX = 0;
  if (refused) shakeX = Math.sin(t / 18) * cell * 0.06;
  // soft aura
  ctx.save();
  ctx.globalAlpha = 0.14;
  disc(ctx, cx, cy, r * 1.9, refused ? PALETTE.refused : PALETTE.player);
  ctx.restore();
  drawPlayerSprite(ctx, cx + shakeX, cy, r, { refused, time: t, hop });
}

// --- HUD -------------------------------------------------------------------

function pill(ctx, x, y, w, h, r, bg, text, color, font, align = 'left') {
  fillRoundRect(ctx, x, y, w, h, r, bg);
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, align === 'center' ? x + w / 2 : x + 14, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

export function drawHud(rc, g, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const lv = g.levels[g.index];

  // level chip
  const idx = `${g.index + 1} / ${g.levels.length}`;
  ctx.font = `700 15px ${font}`;
  const iw = ctx.measureText(idx).width + 30;
  pill(ctx, 40, 28, iw, 30, 15, 'rgba(255,255,255,0.85)', idx, PALETTE.accentDeep, `700 15px ${font}`);

  // level name
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 26px ${font}`;
  ctx.fillText(lv.name, 40, 96);

  // right-side counters
  ctx.textAlign = 'right';
  const turnsTxt = `转 ${Math.round(g.shownTurns)}`;
  ctx.font = `700 22px ${font}`;
  const tw1 = ctx.measureText(turnsTxt).width;
  fillRoundRect(ctx, W - 40 - tw1 - 24, 30, tw1 + 24, 30, 15, 'rgba(255,255,255,0.85)');
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(turnsTxt, W - 52, 51);

  const stepsTxt = `步 ${Math.round(g.shownSteps)}   最少 ${lv.turns} 转`;
  ctx.font = `600 14px ${font}`;
  const tw2 = ctx.measureText(stepsTxt).width;
  fillRoundRect(ctx, W - 40 - tw2 - 22, 66, tw2 + 22, 26, 13, 'rgba(255,255,255,0.65)');
  ctx.fillStyle = PALETTE.textDim;
  ctx.fillText(stepsTxt, W - 51, 84);
  ctx.textAlign = 'left';

  // progress dots
  const dotR = 4, gap = 14;
  const startX = W - 40 - (g.levels.length - 1) * gap;
  for (let i = 0; i < g.levels.length; i++) {
    const cx = startX + i * gap;
    const isCur = i === g.index;
    const isDone = g.cleared.has(i);
    ctx.save();
    ctx.globalAlpha = isCur || isDone ? 1 : 0.35;
    disc(ctx, cx, 106, isCur ? dotR + 2 : dotR,
      isCur ? PALETTE.accent : isDone ? PALETTE.goal : '#c9b8a5');
    ctx.restore();
  }

  // bottom hints
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `15px ${font}`;
  ctx.fillText(lv.hint ?? '', 40, H - 62);
  ctx.globalAlpha = 0.8;
  ctx.font = `13px ${font}`;
  ctx.fillText('走 ←↑↓→/WASD    顺转 Q 逆转 E    提示 H    重来 R    换关 [ ]    静音 M', 40, H - 32);
  ctx.globalAlpha = 1;

  // stuck? the on-demand hint pill floats above the bottom hints
  if (opts.hint) {
    ctx.save();
    ctx.font = `700 16px ${font}`;
    const hw = ctx.measureText(opts.hint).width + 44;
    fillRoundRect(ctx, W / 2 - hw / 2 - 2.5, H - 154.5, hw + 5, 39, 19.5, 'rgba(124,196,255,0.9)');
    fillRoundRect(ctx, W / 2 - hw / 2, H - 152, hw, 34, 17, 'rgba(255,255,255,0.95)');
    ctx.fillStyle = PALETTE.accentDeep;
    ctx.textAlign = 'center';
    ctx.fillText(opts.hint, W / 2, H - 130);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  if (g.refuseAnim > 0.35) {
    const alpha = Math.min(1, (g.refuseAnim - 0.35) / 0.3);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 17px ${font}`;
    const msg = '转不了 — 墙会压在当前位置';
    const mw = ctx.measureText(msg).width + 44;
    fillRoundRect(ctx, W / 2 - mw / 2, H - 112, mw, 34, 17, 'rgba(255,255,255,0.92)');
    ctx.fillStyle = PALETTE.refused;
    ctx.textAlign = 'center';
    ctx.fillText(msg, W / 2, H - 90);
    ctx.textAlign = 'left';
    ctx.restore();
  }
}

export function drawWin(rc, g, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const t = Math.min(1, g.winAnim / 420);
  const lv = g.levels[g.index];
  const stars = opts.stars;

  ctx.save();
  ctx.globalAlpha = 0.62 * t;
  ctx.fillStyle = '#fff3e0';
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = t;

  const bw = 496, bh = 258;
  const bx = (W - bw) / 2, by = (H - bh) / 2;
  // shadow, gold rim, white card
  fillRoundRect(ctx, bx + 4, by + 7, bw, bh, 26, 'rgba(214,168,120,0.45)');
  fillRoundRect(ctx, bx, by, bw, bh, 26, PALETTE.goalDark);
  fillRoundRect(ctx, bx + 3, by + 3, bw - 6, bh - 6, 23, PALETTE.white);

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 30px ${font}`;
  ctx.fillText('过关！', W / 2, by + 58);

  for (let i = 0; i < 3; i++) {
    const appear = Math.max(0, Math.min(1, (g.winAnim - 120 - i * 130) / 220));
    if (appear <= 0) continue;
    const filled = i < stars;
    const pop = 0.7 + 0.3 * appear + (filled ? 0.08 * Math.sin(g.winAnim / 300 + i) : 0);
    drawPuffyStar(ctx, W / 2 + (i - 1) * 60, by + 112, 17 * pop,
      filled ? PALETTE.star : '#e8ddcc', filled ? PALETTE.goalDark : '#d8cbb6', appear);
  }

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `600 15px ${font}`;
  ctx.fillText(
    stars === 3 ? `完美 — 用的就是最少的 ${lv.turns} 转` : `你用了 ${g.turns} 转，最少 ${lv.turns} 转`,
    W / 2, by + 162
  );

  // Three actions on the overlay: next / retry / exit. Click a pill or use
  // the keyboard (Enter / R / Esc). Same rects are exported via winButtons()
  // so main.mjs hit-tests clicks against exactly what is drawn here.
  for (const b of winButtons(W, H)) {
    const primary = b.id === 'next';
    fillRoundRect(ctx, b.x + 2.5, b.y + 3.5, b.w, b.h, b.h / 2, 'rgba(214,168,120,0.45)');
    if (primary) {
      fillRoundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2, PALETTE.accent);
    } else {
      // blue rim via two fills (renders the same everywhere, no stroke needed)
      fillRoundRect(ctx, b.x - 2.5, b.y - 2.5, b.w + 5, b.h + 5, (b.h + 5) / 2, 'rgba(124,196,255,0.9)');
      fillRoundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2, PALETTE.white);
    }
    ctx.fillStyle = primary ? '#ffffff' : PALETTE.text;
    ctx.font = `700 15px ${font}`;
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 5);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.restore();
}

// Button rects for the win overlay, in logical canvas coordinates.
export function winButtons(W, H) {
  const bw = 496, bh = 258;
  const bx = (W - bw) / 2, by = (H - bh) / 2;
  const w = 142, h = 46, gap = 15;
  const x0 = bx + (bw - (3 * w + 2 * gap)) / 2;
  const y = by + 192;
  return [
    { id: 'next', label: '下一关 Enter', x: x0, y, w, h },
    { id: 'retry', label: '再试一次 R', x: x0 + w + gap, y, w, h },
    { id: 'exit', label: '退出 Esc', x: x0 + 2 * (w + gap), y, w, h },
  ];
}

export function drawTitle(rc, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const t = opts.time;

  const grd = ctx.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, PALETTE.bg0);
  grd.addColorStop(1, PALETTE.bg1);
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);
  drawSkyClouds(ctx, W, H, t);

  // mini scene: a tray rotates under the blob — the whole game in one picture
  const scx = W / 2, scy = H * 0.235;
  const s = 150;
  ctx.save();
  ctx.translate(scx, scy);
  ctx.rotate((t / 4200) % (Math.PI * 2));
  fillRoundRect(ctx, -s / 2 - 5, -s / 2 - 5, s + 10, s + 10, 22, 'rgba(63,151,221,0.55)');
  fillRoundRect(ctx, -s / 2, -s / 2, s, s, 18, 'rgba(255,255,255,0.9)');
  ctx.restore();
  drawPlayerSprite(ctx, scx, scy + 6, 34, { time: t });

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 92px ${font}`;
  ctx.fillText('TURN', W / 2, H * 0.46 + 24);

  ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t / 420);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 19px ${font}`;
  ctx.fillText('按 Enter 选择关卡', W / 2, H * 0.46 + 168);
  ctx.globalAlpha = 1;

  ctx.fillStyle = 'rgba(165,146,127,0.85)';
  ctx.font = `600 13px ${font}`;
  ctx.fillText('走 ←↑↓→/WASD    顺转 Q 逆转 E    提示 H    重来 R    选关 Esc    静音 M', W / 2, H - 56);

  if (opts.cleared > 0) {
    ctx.fillStyle = PALETTE.goalDark;
    ctx.font = `700 13px ${font}`;
    const stars = typeof opts.stars === 'number' ? `    ★ ${opts.stars}/${opts.total * 3}` : '';
    ctx.fillText(`已通关 ${opts.cleared}/${opts.total}${stars}`, W / 2, H - 32);
  }
  ctx.textAlign = 'left';
}
