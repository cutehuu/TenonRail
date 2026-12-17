/**
 * 搬件改引用防红（2026-11-22）
 *
 * 2026-11-22 两次实证：裸词替换会误伤标识符——
 *   1. 搬 `lyrics-panel` 时把 CSS 类名 `tenonrail-full-player-lyrics` 改成 `tenonrail-full-lyrics-panel`，
 *      4 个播放页文件各坏一行，满屏歌词的 class 匹配不上；
 *   2. 反向替换又把本名就叫 `content/css/player-lyrics-chazuo.css` 的路径改坏（14 处）。
 *
 * 本套件锁四件：
 *   1. 工具只做「路径形态」替换（<段>/ 且前面是 / 或引号）；
 *   2. 负锁：类名/文件名结尾形态必须**不动**（这两条一模一样复现了当时的坑）；
 *   3. 正锁：相对引用与完整路径必须**改**（别为了防误伤把真引用也放过）；
 *   4. 工具源码里不许出现裸词替换（`split(fromSeg).join` 那型）。
 *
 * 防：!/裸词替换误伤标识符/
 * 防：!/防误伤过度把真引用也放过/
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOL = path.join(ROOT, 'scripts/tenonrail-path-rename.cjs');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  pass('搬件工具在盘', fs.existsSync(TOOL), 'scripts/tenonrail-path-rename.cjs');
  if (!fs.existsSync(TOOL)) return { ok: false, lines: lines };
  const tool = require(TOOL);

  /* 负锁 1：CSS 类名结尾（当时坏的就是这条） */
  const cls = tool.plan("lyricsClass: 'tenonrail-full-player-lyrics'", 'player-lyrics', 'lyrics-panel');
  pass('负锁：类名 tenonrail-full-player-lyrics 不许被改（现 hits=' + cls.hits.length + '）',
    cls.hits.length === 0 && cls.out.indexOf('tenonrail-full-player-lyrics') >= 0);

  /* 负锁 2：文件名中段（反向替换坏的就是这条） */
  const css = tool.plan("css: 'content/css/player-lyrics-chazuo.css'", 'player-lyrics', 'lyrics-panel');
  pass('负锁：player-lyrics-chazuo.css 不许被改（现 hits=' + css.hits.length + '）',
    css.hits.length === 0 && css.out.indexOf('player-lyrics-chazuo.css') >= 0);

  /* 正锁 1：相对引用必须改 */
  const rel = tool.plan("var m = require('./lyrics-panel/lyrics-render.js');", 'lyrics-panel', 'player-lyrics');
  pass('正锁：相对引用 ./lyrics-panel/x.js 必须被改',
    rel.hits.length === 1 && rel.out.indexOf("./player-lyrics/lyrics-render.js") >= 0);

  /* 正锁 2：首包清单里的完整路径必须改 */
  const php = tool.plan("    'player-shell/lyrics-panel/tenonrailPoetryForm.js',", 'lyrics-panel', 'player-lyrics');
  pass('正锁：首包清单完整路径必须被改',
    php.hits.length === 1 && php.out.indexOf("'player-shell/player-lyrics/tenonrailPoetryForm.js'") >= 0);

  /* 负锁 3：工具源码不许出现裸词全量替换 */
  const src = fs.readFileSync(TOOL, 'utf8');
  pass('负锁：工具源码不许有 split(段).join 那型裸词替换',
    !/\.split\((?:\w+|fromSeg)\)\s*\.join\((?:\w+|toSeg)\)/.test(src));

  /* 真禁形（ASCII，可被源码回退真实违反）：工具一旦退回裸词替换，下面两条立刻红 */
  pass('真禁：工具不许把裸词当路径替换（replace(fromSeg, toSeg) 形态）', !/\.replace\(\s*fromSeg\s*,/.test(src));
  pass('真禁：工具不许丢掉引号/斜杠前缀类（路径形态的唯一锚点）', !/new RegExp\(\s*esc\(fromSeg\)\s*\)/.test(src));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'path-rename-guard', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
