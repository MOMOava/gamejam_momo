// Generates levels.js (levels as a plain global) and checks it matches levels.json.
// Run: node build_levels.mjs
//       node build_levels.mjs --check   (verify only, exit 1 on drift)

import fs from 'node:fs';

const json = JSON.parse(fs.readFileSync(new URL('./levels.json', import.meta.url), 'utf8'));

const ZH = {
  '01 - Turn The Room': 'Q：整间房顺时针转 90°，E 是逆时针。房间在动，你不动。',
  '02 - Roundabout': '有时候一次就够——但你要先走到对的位置。',
  '03 - One Perfect Corner': '一个完美的转角。往哪边转由你决定。',
  '04 - Long Way Round': '两次，而且转与转之间要走很远。耐心也是谜题的一部分。',
  '05 - Narrow Gate': '唯一的门只有一格宽，而且它会跟着房间转。',
  '06 - Revolving Doors': '这扇门现在两个方向都能转了。',
  '07 - Two Springs': '围栏有一种朝向朝北开，另一种朝向朝东开。',
  '08 - Crossroads': '两次。每个选择都通向不同的门。',
  '09 - Winding Wings': '三次。每个侧翼只朝一个方向打开。',
  '10 - Turnabout Lane': '三次，绕远路依然是唯一的路。',
  '11 - Shifting Gates': '三次。每转一次，门就换一个方向。',
  '12 - Mirror Loop': '两条路都通——只有一条短。',
  '13 - Pendulum': '来回摆动房间，才能穿针引线。',
  '14 - The Deep End': '五次。这一关不能靠走路解决。',
  '15 - Corkscrew': '五次，螺旋着拧到出口。',
  '16 - Lighthouse': '六次。光束在扫，你站在原地。',
  '17 - Windmill': '六次。每片风叶都要转到正确的朝向。',
  '18 - Carousel': '七次。转了一圈又一圈，路越走越窄。',
  '19 - Ouroboros': '八次。衔尾蛇咬住了自己的尾巴。',
  '20 - Grand Finale': '九次。你学到的一切，同时用上。',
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
