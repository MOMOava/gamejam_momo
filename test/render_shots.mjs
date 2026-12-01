// Render every screen of the REAL render.mjs through the software canvas and
// write PNGs, so the visual layer can be inspected without a browser.
// Run: node test/render_shots.mjs

import fs from 'node:fs';
import { createCanvas, writePNG } from './softcanvas.mjs';

const R = await import(new URL('../game/render.mjs', import.meta.url).href);
const E = await import(new URL('../game/engine.mjs', import.meta.url).href);

const levels = JSON.parse(fs.readFileSync(new URL('../levels.json', import.meta.url), 'utf8'));
const W = 960, H = 720;
const FONT = 'system-ui, sans-serif';

const outDir = new URL('../shots/', import.meta.url);
fs.mkdirSync(outDir, { recursive: true });

function shoot(name, draw) {
  const canvas = createCanvas(W, H);
  const rc = { ctx: canvas, W, H };
  draw(rc, canvas);
  writePNG(canvas, new URL(`../shots/${name}.png`, import.meta.url));
  console.log(`wrote shots/${name}.png`);
}

// 1. title
shoot('01_title', (rc) => {
  R.drawTitle(rc, { time: 1200, font: FONT, cleared: 3, total: levels.length });
});

// 2. level 1, idle
{
  const g = E.createGame(levels);
  E.loadLevel(g, 0);
  shoot('02_level1', (rc) => {
    R.drawBoard(rc, g, { time: 0, hudTop: 128, hudBottom: 104, prevGrid: null });
    R.drawHud(rc, g, { font: FONT });
  });
}

// 3. mid-rotation (the signature moment)
{
  const g = E.createGame(levels);
  E.loadLevel(g, 0);
  E.tryTurn(g);
  g.turnAnim.t = 0.55;                    // hold the animation mid-flight
  shoot('03_turning', (rc) => {
    R.drawBoard(rc, g, { time: 400, hudTop: 128, hudBottom: 104, prevGrid: g.prevGrid });
    R.drawHud(rc, g, { font: FONT });
  });
}

// 4. late hard level
{
  const g = E.createGame(levels);
  E.loadLevel(g, 9);
  shoot('04_level10', (rc) => {
    R.drawBoard(rc, g, { time: 0, hudTop: 128, hudBottom: 104, prevGrid: null });
    R.drawHud(rc, g, { font: FONT });
  });
}

// 5. win overlay, 3 stars
{
  const g = E.createGame(levels);
  E.loadLevel(g, 4);
  g.state = 'won';
  g.turns = levels[4].turns;
  g.winAnim = 900;
  shoot('05_win', (rc) => {
    R.drawBoard(rc, g, { time: 0, hudTop: 128, hudBottom: 104, prevGrid: null });
    R.drawHud(rc, g, { font: FONT });
    R.drawWin(rc, g, { font: FONT, stars: 3 });
  });
}

// 6. refusal feedback
{
  const g = E.createGame(levels);
  E.loadLevel(g, 0);
  g.refuseAnim = 1;
  shoot('06_refuse', (rc) => {
    R.drawBoard(rc, g, { time: 200, hudTop: 128, hudBottom: 104, prevGrid: null });
    R.drawHud(rc, g, { font: FONT });
  });
}

console.log('\nall screens rendered');
