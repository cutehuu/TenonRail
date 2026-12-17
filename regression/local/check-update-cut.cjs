const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 检查更新下载、通用气泡、连点不交第三首。
 * 防：!/releaseCut\(self, 'cut-other-id'\)/
 */
'use strict';
const fs = require('fs');
const path = require('path');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const read = function (p) { return fs.readFileSync(path.join(baseFor(root, p), p), 'utf8'); };
  const upd = read('content/js/tenonrailProfileUpdate.js');
  const pn = read('content/player-shell/tenonrailPlayerNative.js');
  const lines = [];
  let fails = 0;
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails += 1;
  }
  pass('检查更新不看自动下载开关', /hasUpdate && typeof native\.downloadApkIfNewer === 'function'/.test(upd)
    && !/hasUpdate && auto && typeof native\.downloadApkIfNewer/.test(upd));
  pass('已是最新走 box.toast', /box\.toast\('已是最新'\)/.test(upd)
    && !/getElementById\('toast'\)/.test(upd));
  pass('连点不再 releaseCut cut-other-id', !/releaseCut\(self, 'cut-other-id'\)/.test(pn));
  /* 2026-11-27：超时块拆进 cutGuard.noteCutTimeout（质量棘轮），钉「1 秒阈值仍在」语义，不钉字面形态。 */
  pass('切曲超时仍是 1000 毫秒',
    /if \(cutPMs >= 1000\) \{/.test(pn) || (/noteCutTimeout/.test(pn) && /\bms\s*<\s*1000\b/.test(pn)));
  lines.push(fails ? ('[suite] FAIL ' + fails) : ('[suite] OK ' + lines.length));
  return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/check-update-cut', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
