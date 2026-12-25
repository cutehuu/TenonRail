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
  const plan = read('docs/鲁班锁-纯色黑体只找一次实施方案.md');
  const contracts = read('regression/domains/lyric-heiti/contracts.json');
  pass('方案已开刀', /状态：已开刀/.test(plan));
  pass('只找一次', /只找一次/.test(plan) && /只找一次/.test(contracts));
  pass('不内置黑体', /不内置黑体/.test(plan) && /不内置黑体/.test(contracts));
  pass('不按品牌', /不按品牌/.test(plan) && /不按品牌/.test(contracts));
  const face = read('mobile/android/app/src/main/java/com/your-project/app/SdyHeitiFace.java');
  const paint = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  pass('黑体缓存在 SdyHeitiFace', /private static Typeface cached/.test(face) && /if \(cached != null\)/.test(face));
  pass('失败的 sans-serif 不写入缓存', /return null/.test(face) && /SANS_SERIF/.test(face) && !/cached = Typeface\.SANS_SERIF/.test(face));
  pass('逐字处只读缓存', /return SdyHeitiFace\.get\(\)/.test(paint) && !/HEITI_FAMILIES/.test(paint));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-heiti', run };
