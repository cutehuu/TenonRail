#!/usr/bin/env node
'use strict';
/**
 * 排障机零件模具（薄壳）——形状定义已上收到通用核 tenonrail-part-mold.cjs（2026-11-27）。
 *
 * 全仓唯一的标准件形状定义在 scripts/lib/tenonrail-part-mold.cjs；本件只是排障机域的入口，
 * 转调通用核并锁定 prefix='tenonrail-debug-' / seedTag='tenonrail:debug-part-mold'（历史 5 零件兼容）。
 * 单写者 --produce-part 走同一个通用核，只是 prefix='tenonrail-'——从此没有两套模具形状。
 *
 * 用法：
 *   node scripts/tenonrail-debug-part-mold.cjs --emit <name> --duty="<一句话职责>"
 *        --body=<函数体文件> --tests=<自证用例文件> [--out=<目标路径>]
 *   node scripts/tenonrail-debug-part-mold.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const core = require('./lib/tenonrail-part-mold.cjs');

const mold = core.moldLegacy;   /* 老契约：返回纯字符串，排障机 5 零件按此产出 */

function selfCheck() {
  /* 委托通用核：形状断言只有一处；薄壳自证「转调通 + 仍锁 debug 前缀」 */
  const r = core.selfCheck();
  const checks = r.checks.slice();
  const sampleLegacy = mold({ name: 'probe-gate', duty: '验证薄壳转调通用核的 debug 前缀',
    body: 'function probeGate(x) {\n  return !!x;\n}',
    tests: "ck('x', probeGate(1));" });
  checks.push({ name: '薄壳转调通用核：debug seed 兼容',
    ok: /tenonrail:debug-part-mold seed=/.test(sampleLegacy) && /tenonrail-debug-part-mold 单点定义形状/.test(sampleLegacy) });
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log([
      '排障机零件模具（薄壳；形状定义在全仓通用核 tenonrail-part-mold.cjs）',
      '  --emit <name> --duty="<一句话职责>" --body=<函数体文件> --tests=<自证用例文件> [--out=<目标路径>]',
      '  --self-check',
      '  参考体量：' + core.MOLD_MAX_LINES + ' 行（仅参考不硬压）；能拆真拆、拆不动保持现状，不为凑行数硬压',
    ].join('\n'));
    return 0;
  }
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[模具自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const val = function (flag) {
    const hit = a.find(function (x) { return x.indexOf(flag + '=') === 0; });
    return hit ? hit.slice(flag.length + 1) : '';
  };
  const at = a.indexOf('--emit');
  const name = at >= 0 ? a[at + 1] : '';
  if (!name) { console.error('用法：--emit <name> --duty=... --body=... --tests=...'); return 2; }
  const readFile = function (rel, label) {
    if (!rel) throw new Error(label + ' 文件未给');
    const p = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
    return fs.readFileSync(p, 'utf8');
  };
  try {
    const src = mold({
      name: name, duty: val('--duty'),
      body: readFile(val('--body'), 'body'), tests: readFile(val('--tests'), 'tests'),
    });
    const out = val('--out') || ('scripts/lib/tenonrail-debug-' + name + '.cjs');
    const abs = path.isAbsolute(out) ? out : path.join(ROOT, out);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, src, 'utf8');
    console.log('[模具] 已产标准件 ' + out + '（' + src.split(/\r?\n/).length + ' 行，自带自证+反锁）');
  } catch (e) {
    console.error('[模具] 拒产：' + String(e && e.message || e));
    return 1;
  }
  return 0;
}
module.exports = { mold: mold, selfCheck: selfCheck, MOLD_MAX_LINES: core.MOLD_MAX_LINES };
if (require.main === module) process.exit(main());
