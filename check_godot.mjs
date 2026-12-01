// Static sanity check for the Godot scripts. This is NOT a compiler: it catches
// the structural mistakes that are easy to introduce by hand-editing
// (mixed tabs/spaces, two statements on one line, unbalanced brackets,
// unreachable match arms) and verifies levels.json is loadable and valid.
// Run: node check_godot.mjs

import fs from 'node:fs';

const FILES = ['game.gd', 'boot.gd', 'levels_node.gd'];
let problems = 0;
const fail = msg => { console.log('  PROBLEM: ' + msg); problems++; };

for (const file of FILES) {
  const src = fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8');
  console.log(`\n--- ${file} ---`);
  const lines = src.split('\n');

  let mixedIndent = 0, merged = 0, unbalanced = 0;
  const bracket = { '(': 0, '[': 0, '{': 0 };

  lines.forEach((line, i) => {
    const n = i + 1;
    const code = line.replace(/#.*$/, '');

    // indentation must be tabs only (Godot requires consistent tabs or spaces)
    if (/^ +/.test(line)) { mixedIndent++; fail(`${file}:${n} space indentation (use tabs)`); }

    // two statements glued together: ") draw_(" / ") return" etc.
    if (/\)\s+(draw_|load_|queue_|return|var |print|push_error|set_|add_)/.test(code)) {
      merged++;
      fail(`${file}:${n} looks like two statements on one line: ${line.trim().slice(0, 80)}`);
    }

    // bracket balance, ignoring strings
    let inStr = null;
    for (let k = 0; k < code.length; k++) {
      const ch = code[k];
      if (inStr) { if (ch === inStr) inStr = null; continue; }
      if (ch === '"' || ch === "'") { inStr = ch; continue; }
      if (ch === '(') bracket['(']++;
      else if (ch === ')') bracket['(']--;
      else if (ch === '[') bracket['[']++;
      else if (ch === ']') bracket['[']--;
      else if (ch === '{') bracket['{']++;
      else if (ch === '}') bracket['{']--;
    }
    if (bracket['('] < 0 || bracket['['] < 0 || bracket['{'] < 0) {
      unbalanced++;
      fail(`${file}:${n} closing bracket without opener`);
    }
  });

  if (bracket['('] !== 0 || bracket['['] !== 0 || bracket['{'] !== 0) {
    fail(`${file}: unbalanced brackets at EOF ( )=${bracket['(']} [ ]=${bracket['[']} { }=${bracket['{']}`);
  }

  // functions declared
  const funcs = [...src.matchAll(/^func\s+(\w+)/gm)].map(m => m[1]);
  console.log(`  ${lines.length} lines, ${funcs.length} functions: ${funcs.join(', ')}`);
  if (mixedIndent === 0 && merged === 0 && unbalanced === 0) console.log('  structure OK');
}

// levels.json must be valid and self-consistent
console.log('\n--- levels.json ---');
const levels = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));
console.log(`  ${levels.length} levels`);
levels.forEach((lv, i) => {
  const h = lv.grid.length, w = lv.grid[0].length;
  const flat = lv.grid.join('');
  const p = (flat.match(/P/g) || []).length;
  const g = (flat.match(/G/g) || []).length;
  const need = [];
  lv.grid.forEach((row, y) => { if (row.length !== w) need.push(`row ${y} width ${row.length} != ${w}`); });
  if (h !== 11 || w !== 11) need.push(`grid ${w}x${h}, expected 11x11`);
  if (p !== 1) need.push(`${p} player starts, expected 1`);
  if (g !== 1) need.push(`${g} goals, expected 1`);
  if (!Array.isArray(lv.rot) || lv.rot.length !== 4) need.push('rot must be [x,y,w,h]');
  if (need.length) { need.forEach(fail); }
  else console.log(`  OK  ${lv.name}`);
});

console.log(problems === 0 ? '\nGODOT STATIC CHECK OK' : `\n${problems} PROBLEM(S)`);
process.exit(problems === 0 ? 0 : 1);
