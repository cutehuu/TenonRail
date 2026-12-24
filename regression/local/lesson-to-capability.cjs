'use strict';
/**
 * 判据：教训→机器能力（2026-11-26 主人令：写机器记忆的同时写成能力，且确保记忆真起作用）。
 * 守四件：① 无凭据的教训不许只写记忆；② 凭据必须是真在盘的判据/零件/处方；
 *         ③ 带凭据的规矩进开机必用清单且标用没用；④ consult 留痕能销冷宫。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const l2c = require(path.join(ROOT, 'scripts/lib/tenonrail-lesson-to-capability.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const src = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-lesson-to-capability.cjs'), 'utf8');

  pass('真判据/零件凭据认得', l2c.capOk('gate:draft-evo-handoff') && l2c.capOk('part:code-tracer'));
  pass('假凭据被拒（非恒绿）', !l2c.capOk('gate:never-exists-xyz') && !l2c.capOk('part:never-exists-xyz'));
  /* 无凭据 record 在 validate 阶段就拒，不写真账 */
  const noCap = l2c.record('这条教训没有任何能力凭据不许只写记忆', [], '判据自检');
  pass('无凭据的教训被拒（记忆必须配能力）', noCap.ok === false && /能力凭据/.test(String(noCap.why)));

  const mand = l2c.mandate();
  pass('必用清单形状齐（id/text/caps/used）', Array.isArray(mand) && mand.every(function (m) {
    return m.id && m.text && Array.isArray(m.caps) && typeof m.used === 'boolean';
  }));
  const hasLedger = fs.existsSync(l2c.CAP_FILE);
  pass('带凭据的教训在册（有本地账则两条在册，无本地账则核对凭据可核验且清单为空）',
    l2c.capOk('gate:sweep-machine') && l2c.capOk('gate:draft-evo-handoff') &&
    mand.every(function (m) { return m.caps.length > 0 && m.caps.every(function (c) { return l2c.capOk(c); }); }) &&
    (hasLedger ? (mand.some(function (m) { return m.caps.indexOf('gate:sweep-machine') >= 0; })
      && mand.some(function (m) { return m.caps.indexOf('gate:draft-evo-handoff') >= 0; })) : mand.length === 0));

  /* 真禁形（ASCII 强反锁）：不许把凭据校验写成恒真、不许绕过 write 直接 append 记忆 */
  pass('真禁形：capOk 不硬编码恒真（函数式）', !/function\s+capOk\([^)]*\)\s*\{\s*return\s+true/.test(src));
  pass('真禁形：capOk 不硬编码恒真（箭头式）', !/capOk\s*=\s*\(\)\s*=>\s*true/.test(src)
    && !/return\s+exists\([^)]*\)\s*\|\|\s*true/.test(src));
  const recBody = src.split('function record')[1].split('function mandate')[0] || '';
  const rejectAt = recBody.indexOf('valid.length === 0');
  const appendAt = recBody.indexOf('appendFileSync');
  pass('真禁形：无凭据拒写闸在登记之前', rejectAt >= 0 && appendAt > rejectAt
    && /appendFileSync\(CAP_FILE/.test(recBody));

  return { name: 'local/lesson-to-capability', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/lesson-to-capability', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[lesson-to-capability] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
