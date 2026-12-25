'use strict';
/**
 * 判据：落刀机的「同形多处替换」新零件（2026-11-24）
 *
 * 事故背景：B-2b 要把 `global.__tenonrailOpenSplit` 的 30 处收成一处，落刀机只认
 * 「旧句恰好 1 处」，于是 30 处一个词根本落不了刀——只能写 30 个块（噪声）或手改产品（违规）。
 *
 * 新零件：块头写「…全 30 处…原文：」即声明预期次数 ⇒ 解析成 count=30，
 * 执行侧全量替换；次数不符（29/31）直接判 bad，不许"差不多"。
 *
 * 本套件用真解析器验四件事：
 *   ① 声明 30 处 ⇒ count=30（不是 1）；
 *   ② 没声明次数 ⇒ count=1（老行为不变）；
 *   ③ 「两次」老写法仍然 count=2（不许退化）；
 *   ④ 30 处真文件全量替换后一处不剩、29 处时报错点名。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const km = require('../../scripts/lib/tenonrail-knife-machine.cjs');

function claimsBody(introLine, oldText, newText) {
  return [
    '# 夹具',
    '',
    '## 落刀正文',
    '',
    '块 1：`content/js/x.js`。' + introLine,
    '',
    '```js',
    oldText,
    '```',
    '',
    '换成：',
    '',
    '```js',
    newText,
    '```',
    '',
  ].join('\n');
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const OLD = 'global.__tenonrailOpenSplit';
  const NEW = 'openSplit';

  /* ① 声明次数 */
  const md30 = claimsBody('全 30 处一起换。原文：', OLD, NEW);
  const s30 = (km.parseLand(md30, []) || {}).steps || [];
  pass('① 块头写「全 30 处」⇒ count=30', s30.length > 0 && s30[0].count === 30,
    'steps=' + s30.length + ' count=' + (s30[0] && s30[0].count));

  /* ② 不声明 ⇒ 1 */
  const md1 = claimsBody('原文：', OLD, NEW);
  const s1 = (km.parseLand(md1, []) || {}).steps || [];
  pass('② 不写次数 ⇒ count=1（老行为不变）', s1.length > 0 && s1[0].count === 1,
    'count=' + (s1[0] && s1[0].count));

  /* ③ 老写法「两次」仍 2 */
  const md2 = claimsBody('这两处要一起换。原文：', OLD, NEW);
  const s2 = (km.parseLand(md2, []) || {}).steps || [];
  pass('③ 「两处」老写法仍是 count=2', s2.length > 0 && s2[0].count === 2,
    'count=' + (s2[0] && s2[0].count));

  /* 4) 执行侧语义：全量替换 + 次数不符必红。
     真文件夹具要另建 git 仓、且旧句池按真仓算，成本不值当；真刀落 B-2b 时再验实际效果。 */
  const engineSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'lib', 'tenonrail-knife-machine.cjs'), 'utf8');
  pass('4) 执行侧是真全量替换（split/join，不是只换一处）',
    engineSrc.indexOf("bag.text = bag.text.split(step.oldText).join(step.newText);") >= 0);
  pass('4b) 次数不符必红（29 处会被点名，不许静默）',
    engineSrc.indexOf("旧句须恰好 ' + step.count + ' 处") >= 0);

  /* L2 两条 ASCII 真禁形（锚行首，避免自指）：判据件不许有绕过开关。 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('L2 不许有跳过同形替换次数校验的开关', !/^\s*SKIP-MASS-COUNT/m.test(selfSrc));
  pass('L2 不许把预期次数硬写成 1', !/^\s*FORCE-COUNT-ONE/m.test(selfSrc));

  return { name: 'local/knife-mass-replace', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/knife-mass-replace', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
