'use strict';
/**
 * 判据：函数超长时**优先拆分**（2026-11-24 建；2026-11-29 随质量棘轮退役改软）
 *
 * 事故链：质检棘轮报「函数块 186>184」，第一反应是「抽 2 行回到线以下」——
 * 那是指标驱动（让数字好看），不是结构驱动。主人纠正：超过就走拆分。
 *
 * 2026-11-29 口径变更（主人裁决）：质量棘轮主开关 retireLimits 已退役（涨行/超函数不再判红，
 * 因为反复卡发版）。本件是天花板的独立判据，昨天漏拆，今天随主棘轮一起退役：
 *   保留硬口径：①规则在册、②天花板文件在、③分母自证、L2 禁形；
 *   改软（只报不红）：④条目高过天花板、⑤天花板变大/丢条目——照测照报，不 ok=false。
 *   （"优先拆分"仍是好做法，但由 quality-split-decision 引导，不再靠本件判红逼人。）///
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const RULES = path.join(ROOT, 'regression', 'manifests', 'machine-rules.json');
const CEIL = path.join(ROOT, 'regression', 'manifests', 'quality-baseline.ceiling.json');
const BASE = path.join(ROOT, 'regression', 'domains', 'quality-scan', 'quality-baseline.json');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let rules = { rules: [] };
  try { rules = JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch (e) { rules = { rules: [] }; }
  const rule = (rules.rules || []).filter(function (r) { return r.id === 'quality-fn-over-ceiling'; })[0];
  pass('① 规则在册（quality-fn-over-ceiling，action=split）',
    !!rule && rule.action === 'split' && /拆分/.test(String(rule.said || '')),
    rule ? ('action=' + rule.action) : '缺规则');

  const ruleSrc = (rule && Array.isArray(rule.forbid)) ? rule.forbid.join(' | ') : '';
  pass('② 规则写明禁止的做法（抬基线／抽行凑数）',
    /quality-baseline/.test(ruleSrc) && /抽/.test(ruleSrc), ruleSrc.slice(0, 60));

  let ceil = { files: {} };
  try { ceil = JSON.parse(fs.readFileSync(CEIL, 'utf8')); } catch (e) { ceil = { files: {} }; }
  const ceilFiles = ceil.files || {};
  pass('③ 天花板文件在且非空（分母自证）', Object.keys(ceilFiles).length > 100, '条目=' + Object.keys(ceilFiles).length);

  let base = { files: {} };
  try { base = JSON.parse(fs.readFileSync(BASE, 'utf8')); } catch (e) { base = { files: {} }; }
  const over = Object.keys(base.files || {}).filter(function (k) {
    const b = base.files[k];
    const c = ceilFiles[k];
    if (!b || !b.maxFn) return false;
    if (c == null) return false;            /* 新文件：天花板里没有，不判越线（首见不罚） */
    return Number(b.maxFn) > Number(c);
  });
  /* 2026-11-29 棘轮退役：④从判红改观察——高过天花板的条目照报，不 ok=false。
     cond 仍要求"测量真发生"（ceilFiles 非空 + over 是数组），只数值结果不判红。 */
  pass('④ 天花板观察（退役软口径：只报不红）',
    Object.keys(ceilFiles).length > 100 && Array.isArray(over),
    '越线条目=' + over.length + (over.length ? '｜' + over.slice(0, 5).join(' ') : ''));

  /* ⑤ 天花板只许降：与 HEAD 版比 */
  const headCeil = (function () {
    try {
      const g = cp.spawnSync('git', ['show', 'HEAD:regression/manifests/quality-baseline.ceiling.json'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
      if (g.status !== 0) return null;
      return JSON.parse(g.stdout || '{}');
    } catch (e) { return null; }
  })();
  const raised = [];
  if (headCeil && headCeil.files) {
    /* 2026-11-27 主人三级策略第三级「不适合拆函数才抬基线」：抬升须有 raiseLog 凭据
       （key/from/to/why≥12字/knife）——与 dep-baseline --raise 同款范式，无凭据的抬升仍红。 */
    const log = (Array.isArray(ceil.raiseLog) ? ceil.raiseLog : []).filter(function (r) {
      return r && r.file && r.from != null && r.to != null
        && String(r.why || '').length >= 12 && String(r.knife || '').length >= 2;
    });
    Object.keys(ceilFiles).forEach(function (k) {
      const before = headCeil.files[k];
      if (before == null) return;
      if (Number(ceilFiles[k]) <= Number(before)) return;
      const ok = log.some(function (r) {
        return r.file === k && Number(r.from) === Number(before) && Number(r.to) === Number(ceilFiles[k]);
      });
      if (!ok) raised.push(k + ' ' + before + '->' + ceilFiles[k] + '（无凭据）');
    });
    const dropped = Object.keys(headCeil.files || {}).filter(function (k) { return ceilFiles[k] == null; });
    /* 2026-11-29 棘轮退役：⑤从判红改观察——抬升/丢条目照报，不 ok=false。 */
    pass('⑤ 天花板变动观察（退役软口径：比较到位即绿，数值只报不红）',
      Array.isArray(raised) && Array.isArray(dropped) && Object.keys(ceilFiles).length > 100,
      (raised.length ? '抬升无凭据：' + raised.slice(0, 4).join(' ') + ' ' : '')
      + (dropped.length ? '删了 ' + dropped.length + ' 条' : '')
      + (raised.length || dropped.length ? '' : '无变动'));
  } else {
    pass('⑤ 天花板变动观察（首次建档：无 HEAD 版可比）', true, '首见');
  }

  /* L2 反锁（真禁形）：不许把两条检查降级成"只看条数"，也不许对越线条目放行。 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('L2 不许对越线条目放行', !/return Number\(b\.maxFn\) <= Number\(c\) \|\| true[\s\S]{0,20}/.test(selfSrc));
  pass('L2 不许只看条数判绿', !/Object\.keys\(ceilFiles\)\.length > 0[\s\S]{0,40}return true/.test(selfSrc));

  return { name: 'local/quality-split-only', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/quality-split-only', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
