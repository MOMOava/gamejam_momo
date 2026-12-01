// Pixel-art renderer for TURN. No image assets: every tile is drawn from
// rectangles on an integer grid so it stays crisp.
//
// Visual grammar:
//   - The rot block is drawn as a real rotating square (it eases 90°), because
//     that IS the game's one verb.
//   - The player never rotates and is drawn last, unrotated, with a notch that
//     always points up: proof the room moves and you don't.
//   - The goal is a stone archway that stays fixed, since it sits outside the
//     rotating block.
//
// TURN ANIMATION CORRECTNESS
// The engine applies a rotation instantly. To animate it we must draw the
// PRE-rotation block, rotated by `eased*90°`, so that at eased=1 it lands exactly
// on the post-rotation block the engine already committed. So the caller passes
// in `prevGrid` (the grid before the turn) and we rotate that one.

export const PALETTE = {
  bg0: '#070a10',
  bg1: '#0d1420',
  floor: '#151d2b',
  floorAlt: '#18212f',
  wall: '#39485f',
  wallTop: '#4d6080',
  wallEdge: '#61789e',
  goal: '#e8b94a',
  goalGlow: '#ffd76e',
  player: '#ff6b7f',
  playerDark: '#a83748',
  accent: '#58c4ff',
  text: '#e8eef8',
  textDim: '#8fa3c0',
  refused: '#ffc44d',
  star: '#ffd76e',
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

function drawWall(ctx, x, y, cell) {
  px(ctx, x, y, cell, cell, PALETTE.wall);
  px(ctx, x, y, cell, Math.max(2, cell * 0.10), PALETTE.wallTop);
  px(ctx, x, y, Math.max(2, cell * 0.10), cell, PALETTE.wallEdge);
  px(ctx, x + cell * 0.12, y + cell * 0.58, cell * 0.30, Math.max(1, cell * 0.08), PALETTE.wallTop);
  px(ctx, x + cell * 0.56, y + cell * 0.58, cell * 0.30, Math.max(1, cell * 0.08), PALETTE.wallTop);
}

function drawFloor(ctx, x, y, cell, checker) {
  px(ctx, x, y, cell, cell, checker ? PALETTE.floorAlt : PALETTE.floor);
}

function drawGoal(ctx, cx, cy, cell, t) {
  const r = cell * 0.30;
  const pulse = 0.55 + 0.45 * Math.sin(t / 320);
  ctx.save();
  ctx.globalAlpha = 0.18 + 0.16 * pulse;
  ctx.fillStyle = PALETTE.goalGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.75, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  px(ctx, cx - r, cy - r, r * 2, r * 2, PALETTE.goal);
  px(ctx, cx - r * 0.55, cy - r * 0.55, r * 1.1, r * 1.1, PALETTE.bg0);
  px(ctx, cx - r * 0.55, cy - r * 0.55, r * 1.1, r * 0.26, PALETTE.goalGlow);
}

function drawPlayer(ctx, cx, cy, cell, refused, t) {
  const r = cell * 0.31;
  const glow = refused ? PALETTE.refused : PALETTE.player;
  ctx.save();
  if (refused) cx += Math.sin(t / 18) * cell * 0.06;
  ctx.globalAlpha = 0.20;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  px(ctx, cx - r * 0.82, cy + r * 0.16, r * 1.64, r * 0.66, PALETTE.playerDark);
  // notch: always points up, never rotates
  px(ctx, cx - r * 0.16, cy - r * 0.94, r * 0.32, r * 0.62, PALETTE.bg0);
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

  const [rx, ry, rw] = g.rot;
  const t = g.turnAnim ? Math.min(1, g.turnAnim.t) : 0;
  const eased = 1 - Math.pow(1 - t, 3);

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
  ctx.rotate((Math.PI / 2) * (t > 0 ? eased : 0));
  ctx.translate(-blockCx, -blockCy);

  for (let y = ry; y < ry + rw; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const tx = ox + x * cell, ty = oy + y * cell;
      drawFloor(ctx, tx, ty, cell, (x + y) % 2 === 0);
      if (srcGrid && srcGrid[y] && srcGrid[y][x] === 1) drawWall(ctx, tx, ty, cell);
    }
  }
  ctx.restore();

  // block outline
  ctx.save();
  ctx.strokeStyle = PALETTE.accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 2;
  ctx.strokeRect(
    Math.round(ox + rx * cell) + 0.5,
    Math.round(oy + ry * cell) + 0.5,
    Math.round(rw * cell),
    Math.round(rw * cell)
  );
  ctx.restore();

  // goal (fixed)
  drawGoal(ctx, ox + (g.goal.x + 0.5) * cell, oy + (g.goal.y + 0.5) * cell, cell, time);

  // player (unrotated, drawn last, may be mid-step)
  let ppos = g.player;
  if (g.walkAnim) {
    const a = Math.min(1, g.walkAnim.t);
    const e = 1 - Math.pow(1 - a, 2.2);
    ppos = {
      x: g.walkAnim.from.x + (g.walkAnim.to.x - g.walkAnim.from.x) * e,
      y: g.walkAnim.from.y + (g.walkAnim.to.y - g.walkAnim.from.y) * e,
    };
  }
  drawPlayer(ctx, ox + (ppos.x + 0.5) * cell, oy + (ppos.y + 0.5) * cell, cell, g.refuseAnim > 0.5, time);

  return { cell, ox, oy };
}

// --- HUD -------------------------------------------------------------------

export function drawHud(rc, g, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const lv = g.levels[g.index];

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const idx = `${g.index + 1} / ${g.levels.length}`;
  ctx.font = `600 15px ${font}`;
  const iw = ctx.measureText(idx).width + 22;
  px(ctx, 40, 30, iw, 26, 'rgba(88,196,255,0.13)');
  ctx.strokeStyle = 'rgba(88,196,255,0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(40.5, 30.5, iw - 1, 25);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText(idx, 51, 48);

  ctx.fillStyle = PALETTE.text;
  ctx.font = `600 26px ${font}`;
  ctx.fillText(lv.name, 40, 96);

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `15px ${font}`;
  ctx.fillText(lv.hint ?? '', 40, H - 62);

  ctx.fillStyle = 'rgba(143,163,192,0.72)';
  ctx.font = `13px ${font}`;
  ctx.fillText('走 ←↑↓→/WASD    转 Q    重来 R    换关 [ ]    静音 M', 40, H - 32);

  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `600 22px ${font}`;
  ctx.fillText(`转 ${Math.round(g.shownTurns)}`, W - 40, 52);
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `14px ${font}`;
  ctx.fillText(`步 ${Math.round(g.shownSteps)}   最少 ${lv.turns} 转`, W - 40, 76);

  const dotR = 3.5, gap = 13;
  const startX = W - 40 - (g.levels.length - 1) * gap;
  for (let i = 0; i < g.levels.length; i++) {
    const cx = startX + i * gap;
    ctx.beginPath();
    ctx.arc(cx, 98, i === g.index ? dotR + 1.5 : dotR, 0, Math.PI * 2);
    ctx.fillStyle = i === g.index ? PALETTE.accent
      : (g.cleared.has(i) ? PALETTE.goal : 'rgba(143,163,192,0.28)');
    ctx.fill();
  }
  ctx.textAlign = 'left';

  if (g.refuseAnim > 0.35) {
    ctx.globalAlpha = Math.min(1, (g.refuseAnim - 0.35) / 0.3);
    ctx.fillStyle = PALETTE.refused;
    ctx.font = `600 17px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText('转不了 — 墙会压在当前位置', W / 2, H - 96);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}

export function drawWin(rc, g, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const t = Math.min(1, g.winAnim / 420);
  const lv = g.levels[g.index];
  const stars = opts.stars;

  ctx.save();
  ctx.globalAlpha = 0.70 * t;
  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = t;

  const bw = 460, bh = 214;
  const bx = (W - bw) / 2, by = (H - bh) / 2;
  px(ctx, bx, by, bw, bh, 'rgba(18,26,38,0.97)');
  ctx.strokeStyle = 'rgba(88,196,255,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `600 30px ${font}`;
  ctx.fillText('过关', W / 2, by + 56);

  for (let i = 0; i < 3; i++) {
    const appear = Math.max(0, Math.min(1, (g.winAnim - 120 - i * 130) / 220));
    if (appear <= 0) continue;
    const filled = i < stars;
    drawStar(ctx, W / 2 + (i - 1) * 56, by + 106, 17 * (0.7 + 0.3 * appear),
      filled ? PALETTE.star : 'rgba(143,163,192,0.26)', appear);
  }

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `15px ${font}`;
  ctx.fillText(
    stars === 3 ? `完美 — 用的就是最少的 ${lv.turns} 转` : `你用了 ${g.turns} 转，最少 ${lv.turns} 转`,
    W / 2, by + 156
  );

  // Hint line: says what Enter will actually do on THIS level, and pulses once
  // the reveal animation has settled so it reads as "your turn".
  const isLast = g.index >= g.levels.length - 1;
  const settled = g.winAnim > 900;
  ctx.globalAlpha = settled ? (0.62 + 0.38 * Math.sin(g.winAnim / 260)) : 0.5;
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `14px ${font}`;
  ctx.fillText(isLast ? 'Enter 返回选关    R 重来' : 'Enter 下一关    R 重来', W / 2, by + 186);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawStar(ctx, cx, cy, r, color, alpha) {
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
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawTitle(rc, opts) {
  const { ctx, W, H } = rc;
  const font = opts.font;
  const t = opts.time;

  const grd = ctx.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#0a0d14');
  grd.addColorStop(1, '#101a28');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, H * 0.40);
  ctx.rotate((t / 4200) % (Math.PI * 2));
  ctx.strokeStyle = 'rgba(88,196,255,0.18)';
  ctx.lineWidth = 2;
  const s = 150;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = 'rgba(88,196,255,0.09)';
  const s2 = 212;
  ctx.strokeRect(-s2 / 2, -s2 / 2, s2, s2);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `700 92px ${font}`;
  ctx.fillText('TURN', W / 2, H * 0.40 + 26);

  ctx.fillStyle = PALETTE.accent;
  ctx.font = `16px ${font}`;
  ctx.fillText('房间绕着你转 90° — 你不动', W / 2, H * 0.40 + 72);

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = `15px ${font}`;
  ctx.fillText('12 关 · 每关的最少转数都由求解器证明', W / 2, H * 0.40 + 106);

  ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t / 420);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `600 19px ${font}`;
  ctx.fillText('按 Enter 选择关卡', W / 2, H * 0.40 + 170);
  ctx.globalAlpha = 1;

  ctx.fillStyle = 'rgba(143,163,192,0.7)';
  ctx.font = `13px ${font}`;
  ctx.fillText('走 ←↑↓→/WASD    转 Q    重来 R    选关 Esc    静音 M', W / 2, H - 56);

  if (opts.cleared > 0) {
    ctx.fillStyle = PALETTE.goal;
    ctx.font = `13px ${font}`;
    const stars = typeof opts.stars === 'number' ? `    ★ ${opts.stars}/${opts.total * 3}` : '';
    ctx.fillText(`已通关 ${opts.cleared}/${opts.total}${stars}`, W / 2, H - 32);
  }
  ctx.textAlign = 'left';
}
