// Render the loading screen and level select (locked + partial + all-clear
// states) to PNG through the software canvas, so their layout can be checked.
// Run: node test/screen_shots.mjs

import fs from 'node:fs';
import { createCanvas, writePNG } from './softcanvas.mjs';

const R = await import(new URL('../game/render.mjs', import.meta.url).href);
const S = await import(new URL('../game/screens.mjs', import.meta.url).href);
const SV = await import(new URL('../game/save.mjs', import.meta.url).href);

const levels = JSON.parse(fs.readFileSync(new URL('../levels.json', import.meta.url), 'utf8'));
const W = 960, H = 720;
const FONT = 'system-ui, sans-serif';

fs.mkdirSync(new URL('../shots/', import.meta.url), { recursive: true });

function shoot(name, draw) {
  const canvas = createCanvas(W, H);
  draw({ ctx: canvas, W, H });
  writePNG(canvas, new URL(`../shots/${name}.png`, import.meta.url));
  console.log(`wrote shots/${name}.png`);
}

// 1. loading, mid-way
shoot('10_loading', rc => {
  S.drawLoading(rc, { font: FONT, time: 1200, progress: 0.62, label: '构建画面…' });
});

// 2. level select, fresh save (only level 1 unlocked)
{
  const save = SV.emptySave();
  const layout = S.levelSelectLayout(W, H, levels.length);
  shoot('11_select_fresh', rc => {
    S.drawLevelSelect(rc, {
      font: FONT, time: 800, levels, save, selected: 0, layout,
      totalStarCount: SV.totalStars(save),
    });
  });
}

// 3. level select, partial progress (mixed stars, some locked)
{
  const save = SV.emptySave();
  const stars = [3, 3, 2, 1, 3, 2];       // levels 1-6 cleared
  stars.forEach((s, i) => SV.recordResult(save, i, s, i + 1, 10 + i));
  save.last = 6;
  const layout = S.levelSelectLayout(W, H, levels.length);
  shoot('12_select_partial', rc => {
    S.drawLevelSelect(rc, {
      font: FONT, time: 1600, levels, save, selected: 6, layout,
      totalStarCount: SV.totalStars(save),
    });
  });
}

// 4. level select, all cleared (36 stars)
{
  const save = SV.emptySave();
  for (let i = 0; i < levels.length; i++) SV.recordResult(save, i, 3, i + 1, 10 + i);
  const layout = S.levelSelectLayout(W, H, levels.length);
  shoot('13_select_all', rc => {
    S.drawLevelSelect(rc, {
      font: FONT, time: 2400, levels, save, selected: levels.length - 1, layout,
      totalStarCount: SV.totalStars(save),
    });
  });
}

// 5. title with progress shown
{
  const save = SV.emptySave();
  for (let i = 0; i < 5; i++) SV.recordResult(save, i, 3, i + 1, 10);
  shoot('14_title_progress', rc => {
    R.drawTitle(rc, {
      font: FONT, time: 900,
      cleared: Object.keys(save.cleared).length,
      total: levels.length,
      stars: SV.totalStars(save),
    });
  });
}

console.log('\nscreen shots done');
