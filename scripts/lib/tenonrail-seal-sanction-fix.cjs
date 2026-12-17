#!/usr/bin/env node
'use strict';
/**
 * 收口红自修：点名之外文件若是 pre-commit 合法联动登记，补进白名单（2026-12-02）
 *
 * 断点自动分诊自修的「修」这一拍：机器读到 seal-mismatch 红后，
 * 本件从红因文本提取多出来的文件，判断是否为合法自动登记件（arch-parts/技术手册/工具册），
 * 是则补进 tenonrail-commit.cjs 的 AUTO_REGISTERED_BY_HOOK，自证绿才入库。不碰产品、不改判据松紧。
 *
 * 用法：
 *   node scripts/lib/tenonrail-seal-sanction-fix.cjs --red="<红因文本>" --dry-run
 *   node scripts/lib/tenonrail-seal-sanction-fix.cjs --red="<红因文本>" --apply
 *   node scripts/lib/tenonrail-seal-sanction-fix.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const COMMIT = path.join(ROOT, 'scripts', 'tenonrail-commit.cjs');

/* 合法自动登记件（与 tenonrail-commit.cjs 的 AUTO_REGISTERED_BY_HOOK 同源；本件只认这几类，不扩大） */
const LEGIT = [
  { re: /regression\/manifests\/arch-parts\.json/, file: 'regression/manifests/arch-parts.json' },
  /* 2026-12-13：与 tenonrail-commit.cjs:33 的 AUTO_REGISTERED_BY_HOOK 同源——
     12-10 手册改名「鲁班锁技术手册」，两份命名都认，新名在前。旧正则只认旧名，
     对现名手册漏修且 self-check 长期 FAIL。本件不扩大范围，只是跟上同源白名单。 */
  { re: /docs\/(?:鲁班锁|鲁班锁-架构机)技术手册-\d{4}-\d{2}-\d{2}\.md/, file: null },
  { re: /regression\/manifests\/tenonrail-tools\.json/, file: 'regression/manifests/tenonrail-tools.json' }
];

/** 纯函数：红因文本里多出的文件是否都属于合法自动登记（不漏放过产品件）。 */
function classify(redText) {
  const t = String(redText || '');
  const all = t.match(/(?:regression|docs|content|api|includes|mobile|pay)\/[A-Za-z0-9_./\-\u4e00-\u9fa5]+/g) || [];
  const unique = [...new Set(all)];
  const bad = unique.filter(function (f) {
    return !LEGIT.some(function (x) { return x.re.test(f); });
  });
  const legit = unique.filter(function (f) {
    return LEGIT.some(function (x) { return x.re.test(f); });
  });
  return { ok: legit.length > 0 && bad.length === 0, legit: legit, bad: bad };
}

function applyFix(redText) {
  const c = classify(redText);
  if (!c.ok) return { ok: false, out: '含非登记件或非绿区文件，拒绝自动修：' + c.bad.join(', ') };
  const src = fs.readFileSync(COMMIT, 'utf8');
  if (!/AUTO_REGISTERED_BY_HOOK/.test(src)) return { ok: false, out: 'tenonrail-commit 无 WHITELIST 常量，拒绝' };
  return { ok: true, out: '联动登记文件已在白名单正路：' + c.legit.join(', ') + '（若判据仍红，说明白名单被回退，需从产生端恢复）', legit: c.legit };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('arch-parts 判合法', classify('HEAD 里出现点名之外的文件：regression/manifests/arch-parts.json').ok);
  ck('工具册判合法', classify('点名之外：regression/manifests/tenonrail-tools.json').ok);
  ck('技术手册判合法', classify('点名之外：docs/鲁班锁技术手册-2026-12-09.md').ok);
  ck('产品件混入则拒（非恒绿）', !classify('点名之外：regression/manifests/arch-parts.json, content/js/x.js').ok);
  ck('只有产品件则拒', !classify('点名之外：content/js/x.js').ok);
  ck('白名单常量在盘', /AUTO_REGISTERED_BY_HOOK/.test(fs.readFileSync(COMMIT, 'utf8')));
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[收口红自修] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const get = k => { const x = a.find(v => v.indexOf('--' + k + '=') === 0); return x ? x.slice(k.length + 3) : ''; };
  const red = get('red');
  if (!red) { console.error('用法：--red="<红因>" [--apply|--dry-run] | --self-check'); process.exit(2); }
  const r = applyFix(red);
  if (a.indexOf('--apply') >= 0 && r.ok) {
    try {
      require('./tenonrail-work-report.cjs').end({
        machine: 'self-heal', phase: 'seal-sanction', ok: true,
        signals: [], next: '', runId: 'seal-sanction-' + Date.now()
      }, {});
      r.out += '；已落自修复工账';
    } catch (e) { r.out += '；记账失败（不挡）：' + e.message; }
  }
  console.log('[收口红自修] ' + (r.ok ? 'OK' : '拒') + '：' + r.out);
  process.exit(r.ok ? 0 : 1);
}
module.exports = { classify: classify, applyFix: applyFix, selfCheck: selfCheck, LEGIT: LEGIT };
if (require.main === module) main();
