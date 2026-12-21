'use strict';
/**
 * 判据：重复造轮子举报（2026-11-26）
 * 守"agent 不知道有零件又手写一个新的"——即使没先 match，提交/审查时举报功能重复。
 * 用 provides 的中文 bigram 相似度（不受标点影响），占位 provides（machine 壳）不参与。
 * 变异自证：候选 provides 与已有逐字相同 → 必须报 SIMILAR（非恒绿）。
 */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const dup = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-duplicate.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const parts = dup.loadParts();
  const all = dup.scanAll(parts);
  pass('全册互扫无重复（含机器壳占位不假阳）', all.ok === true,
    all.pairs.length ? JSON.stringify(all.pairs.slice(0, 3)) : 'parts=' + parts.length);
  pass('占位 provides 不参与判定（防 machine 壳假阳）',
    dup.jaccard('整机入口（扫描登记）', '整机入口（扫描登记）') === 0);
  /* 真禁形两条：判定不得恒返回 OK、不得恒返回 DUP */
  const src = require('fs').readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-duplicate.cjs'), 'utf8');
  pass('判定不硬编码（真禁形）',
    !/return\s*\{\s*verdict:\s*'OK'/.test(src.replace(/verdict = verdict === 'OK'/g, ''))
    && !/alwaysDuplicate\(/.test(src));
  pass('占位过滤不可跳过（真禁形）',
    !/skipPlaceholder\(/.test(src) && !/isPlaceholder\s*=\s*\(\)\s*=>\s*false\(/.test(src));
  /* 变异自证：逐字相同 → SIMILAR；无关 → OK（证明可证伪） */
  const real = parts[0] || { provides: '测试能力' };
  const same = dup.check({ id: 'probe-mutant', provides: real.provides }, parts);
  const unrelated = dup.check({ id: 'probe-mutant', provides: 'zzz 完全不相干的量子纠缠能力' }, parts);
  pass('变异自证：逐字相同报 SIMILAR / 无关报 OK',
    same.verdict !== 'OK' && unrelated.verdict === 'OK');
  return { name: 'local/part-duplicate', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/part-duplicate', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[part-duplicate] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
