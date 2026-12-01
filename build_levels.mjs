// Generates levels.js (levels as a plain global) and checks it matches levels.json.
// Run: node build_levels.mjs
//       node build_levels.mjs --check   (verify only, exit 1 on drift)

import fs from 'node:fs';

const json = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

const ZH = {
  '01 - Turn The Room': 'Q：整间房顺时针转 90°。房间在动，你不动。',
  '02 - Twice Around': '一次不够。转，走，再转。',
  '03 - The Third Corner': '三次。注意缺口转到哪个方向。',
  '04 - Long Way Round': '三次，而且每次之间都要走很远。耐心也是谜题的一部分。',
  '05 - Narrow Gate': '唯一的门只有一格宽，而且它会跟着房间转。',
  '06 - Four Doors': '四次。每转一次，你刚走过的那条路就关了。',
  '07 - Two Springs': '围栏有一种朝向朝北开，另一种朝向朝东开。',
  '08 - Five Corners': '五次。围栏每次只朝一个方向开口。',
  '09 - Five Turning': '五次，而且绕远路是唯一的路。',
  '10 - Six Turns Deep': '六次。这一关不能靠走路解决。',
  '11 - Seven Gates': '七次。每道门只在它自己的方向开一次。',
  '12 - The Last Turn': '八次。没有捷径。',
};

const payload = json.map(lv => ({
  name: lv.name,
  hint: ZH[lv.name] ?? lv.hint ?? '',
  turns: lv.turns,
  rot: lv.rot,
  grid: lv.grid,
}));

const body =
  '// AUTO-GENERATED from levels.json by build_levels.mjs — do not edit by hand.\n' +
  '// Exposed as a global so index.html can work without fetch()/module CORS.\n' +
  'window.LEVELS = ' + JSON.stringify(payload, null, 2) + ';\n';

const target = new URL('./levels.js', import.meta.url);
const check = process.argv.includes('--check');

if (check) {
  if (!fs.existsSync(target)) { console.log('levels.js is missing — run: node build_levels.mjs'); process.exit(1); }
  const cur = fs.readFileSync(target, 'utf8');
  if (cur !== body) { console.log('levels.js is OUT OF DATE — run: node build_levels.mjs'); process.exit(1); }
  console.log(`levels.js is current (${payload.length} levels)`);
  process.exit(0);
}

fs.writeFileSync(target, body);
console.log(`wrote levels.js (${payload.length} levels)`);
