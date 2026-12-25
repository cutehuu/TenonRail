'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-纯色与古风开页速度实施方案.md');
  const contracts = read('regression/domains/mode-open-speed/contracts.json');
  const enter = read('content/js/tenonrailNativeEnterColor.js');
  const imageBg = read('mobile/android/app/src/main/java/com/your-project/app/SdyImageBg.java');
  pass('方案已开刀', /状态：已开刀/.test(plan));
  pass('不先出黑屏', /不先出黑屏/.test(plan) && /不先出黑屏/.test(contracts));
  pass('不挡开页', /不挡开页/.test(plan) && /不挡开页/.test(contracts));
  pass('沿用到底不闪', /沿用到底不闪/.test(plan) && /沿用到底不闪/.test(contracts));
  pass('同一作品不再拉取', /同一作品不再拉取/.test(plan) && /同一作品不再拉取/.test(contracts));
  pass('纯色开页不再 return resolveColorHex', !/return env\.resolveColorHex\(coverUrl\)/.test(enter) && /waitHex:\s*0/.test(enter));
  pass('古风 attach 不再涂黑', !/setBackgroundColor\(0xFF000000\)/.test(imageBg));
  pass('开页慢时拆开 plug 与 continue', /openPlugMs/.test(read('content/js/tenonrailLyricBindReport.js')) && /afterMs/.test(read('content/js/nativePlayerEnter.js')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/mode-open-speed', run };
