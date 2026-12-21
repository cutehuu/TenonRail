'use strict';
/* 防红（2026-11-22）：clean 在册的 `*-heart.cjs` 必须真能跑起来。
 * 病根：负锁模板里 `pass()` 引用了 `run()` 局部声明的 `results`（a1fdb0255 同类），
 *       本地单跑不红、只在全量 clean 的干净 worktree 里 `ReferenceError` 炸。
 * 法：只冒烟 `ci-subset.json` 的 `incloud` 册内 heart——require 并真调 `run()`，
 *     抛错（含 ReferenceError）当场红。**不判 res.ok**：heart 自己的判据由 clean 跑；
 *     这里只守「跑得起来」这一层，避免拿不在册的旧正锁当红。
 * 关：不跑 `require.main` 的 CLI 部分，只走 `module.exports.run`（不落盘、不提交）。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function roster() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'ci-subset.json'), 'utf8'));
    return Array.isArray(j.incloud) ? j.incloud : [];
  } catch (e) {
    return [];
  }
}

function run() {
  const lines = [];
  let ok = true;
  const dir = path.join(ROOT, 'regression', 'local');
  const inc = roster();
  const files = fs.readdirSync(dir)
    .filter(function (f) { return /-heart\.cjs$/.test(f); })
    .filter(function (f) { return inc.indexOf('regression/local/' + f) >= 0; })
    .sort();
  let bad = 0;
  files.forEach(function (f) {
    const rel = 'regression/local/' + f;
    let crashed = null;
    try {
      const mod = require(path.join(dir, f));
      if (!mod || typeof mod.run !== 'function') throw new Error('缺 module.exports.run');
      mod.run();
    } catch (e) {
      crashed = e;
    }
    if (crashed) {
      bad += 1;
      ok = false;
      lines.push('[FAIL] ' + rel + ' 跑不起来：' + String((crashed && crashed.message) || crashed).slice(0, 200));
      return;
    }
    lines.push('[OK] ' + rel);
  });
  lines.unshift('[heart-smoke] clean 在册 ' + files.length + ' 份 *-heart.cjs，崩 ' + bad);
  return { name: 'local/heart-smoke', ok: ok, lines: lines };
}

module.exports = { name: 'local/heart-smoke', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
