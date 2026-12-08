// Structural validation of levels.json.
// (This logic used to live in check_godot.mjs together with the GDScript checks;
// the Godot build was removed, so only this part remains.)
//
// Checks things the solver cannot: that the data itself is well formed, so a
// typo produces a clear message instead of a confusing solve failure.
// Run: node check_levels.mjs

import fs from 'node:fs';

const levels = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

let problems = 0;
const fail = msg => { console.log('  PROBLEM: ' + msg); problems++; };

console.log(`--- levels.json: ${levels.length} levels ---`);

const seenNames = new Set();

levels.forEach((lv, i) => {
  const where = lv.name ?? `level ${i + 1}`;
  const before = problems;

  if (typeof lv.name !== 'string' || !lv.name.trim()) fail(`${where}: missing name`);
  else if (seenNames.has(lv.name)) fail(`${where}: duplicate name`);
  else seenNames.add(lv.name);

  if (!Array.isArray(lv.grid) || !lv.grid.length) { fail(`${where}: missing grid`); return; }

  const h = lv.grid.length;
  const w = lv.grid[0].length;

  if (h !== 11 || w !== 11) fail(`${where}: grid is ${w}x${h}, expected 11x11`);

  lv.grid.forEach((row, y) => {
    if (typeof row !== 'string') fail(`${where}: row ${y} is not a string`);
    else if (row.length !== w) fail(`${where}: row ${y} width ${row.length} != ${w}`);
  });

  const flat = lv.grid.join('');
  const players = (flat.match(/P/g) || []).length;
  const goals = (flat.match(/G/g) || []).length;
  const unknown = flat.replace(/[#.PG]/g, '');

  if (players !== 1) fail(`${where}: ${players} player start(s), expected exactly 1`);
  if (goals !== 1) fail(`${where}: ${goals} goal(s), expected exactly 1`);
  if (unknown) fail(`${where}: unknown character(s) ${JSON.stringify([...new Set(unknown)].join(''))}`);

  if (!Array.isArray(lv.rot) || lv.rot.length !== 4) fail(`${where}: rot must be [x, y, w, h]`);
  else {
    const [rx, ry, rw, rh] = lv.rot;
    if (rw !== rh) fail(`${where}: rot block must be square, got ${rw}x${rh}`);
    if (rx < 0 || ry < 0 || rx + rw > w || ry + rh > h) fail(`${where}: rot block falls outside the grid`);
  }

  if (!Number.isInteger(lv.turns) || lv.turns < 0) fail(`${where}: turns must be a non-negative integer`);

  if (problems === before) console.log(`  OK  ${where}`);
});

console.log(problems === 0 ? '\nLEVELS DATA OK' : `\n${problems} PROBLEM(S)`);
process.exit(problems === 0 ? 0 : 1);
