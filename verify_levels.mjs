// Validate levels.json against the shared rules.
// Fails if a level is unsolvable, or if its minimum turn count differs from the
// "turns" field declared in the file. Run: node verify_levels.mjs

import fs from 'node:fs';
import { solve, shape, openRatio } from './sim.mjs';

const LEVELS = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

let ok = true;
LEVELS.forEach((lv, i) => {
  const level = { grid: lv.grid, rot: lv.rot };
  let res = null, err = null;
  try { res = solve(level); } catch (e) { err = e.message; }

  const tag = lv.name ?? `level ${i + 1}`;
  if (err) { console.log(`FAIL  ${tag}: ${err}`); ok = false; return; }
  if (!res) { console.log(`FAIL  ${tag}: unsolvable`); ok = false; return; }

  const s = shape(res.path);
  const want = lv.turns;
  const match = want === undefined || res.turns === want;
  if (!match) ok = false;
  console.log(
    `${match ? 'OK  ' : 'FAIL'}  ${tag}: min turns=${res.turns}` +
    (want === undefined ? '' : ` (declared ${want})`) +
    `, turn groups=${s.groups}, steps=${s.steps}, open=${openRatio(level).toFixed(2)}`
  );
  if (process.env.VERBOSE) console.log('        path:', res.path.join(' '));
});

console.log(ok ? '\nALL LEVELS OK' : '\nLEVELS NEED FIXING');
process.exit(ok ? 0 : 1);
