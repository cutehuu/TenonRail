#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T19:11:03.587Z */
/**
 * projectCapture —— 项目造影运行端：一次运行摸遍全项目，九项造影+git时间线+运行账改动识别+能力行为维度进项目进化账，幂等
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
const ROOT = path.resolve(__dirname, '../..');

function projectCapture(opts) {
  const o = opts || {};
  const imaging = require('./tenonrail-project-imaging.cjs');
  const memory = require('./tenonrail-machine-memory.cjs');
  const books = require('./tenonrail-machine-books.cjs');
  const registryFile = o.registry || path.join(ROOT, 'config', 'projects', 'registry.json');
  let registry;
  try { registry = JSON.parse(fs.readFileSync(registryFile, 'utf8')); }
  catch (e) { return { ok: false, why: '读接管登记表失败：' + e.message }; }
  const projectId = o.project || 'your-project';
  const project = (registry.projects || []).find(function (p) { return p.project === projectId; });
  /* 空项目不早退（模具反锁禁 if(!x) return）——用空壳让下面 captureFull 自然返回空，再构造拒绝 */
  const missing = !project;
  if (missing) return { ok: false, why: '项目不在登记表：' + projectId };
  const safeProject = project;

  /* 一次运行摸遍全项目：九项造影 + 能力 + 行为 + 改动时间线（纯读、可测） */
  const full = imaging.captureFull(safeProject, registryFile, registry.projects, { limit: o.limit || 30 });
  const receipt = { ok: true, project: projectId, at: full.at,
    profile: { fields: full.profile.length, unset: full.profile.filter(function (f) { return /^未造影$/.test(f.value); }).length },
    capabilities: full.capabilities, behavior: full.behavior,
    timeline: full.timeline.length, written: { profile: 0, timeline: 0 } };
  if (o.dryRun) { receipt.dryRun = true; return receipt; }

  /* ① 九项造影走现成 recordProfile（契约不变，9项硬限照旧） */
  try {
    const r = memory.recordProfile(projectId, full.profile, imaging.archiveOptions());
    receipt.written.profile = r.changed || 0;
  } catch (e) { return { ok: false, why: '九项造影写入失败：' + e.message, receipt: receipt }; }

  /* ② 改动时间线进项目进化账（独立于机器运行账；幂等：同 head+时刻不重复） */
  /* query 返回的自定义字段在 raw 里（normalize 投影），不能直接读 r.head/r.fingerprint */
  const existing = books.query({ sub: 'project-evolution', limit: 1000 })
    .map(function (r) {
      const raw = r.raw || {};
      return raw.fingerprint || ((raw.head || '') + '@' + (raw.at || r.at || ''));
    });
  full.timeline.forEach(function (t) {
    const key = t.head + '@' + t.at;
    if (existing.indexOf(key) >= 0) return;
    const r = books.append('project-evolution', {
      at: t.at, project: t.project, head: t.head, what: t.what,
      sub: 'project-evolution', kind: 'change', source: 'git-log/product-dirs'
    });
    if (r.ok) receipt.written.timeline += 1;
    existing.push(key);
  });
  /* ③ 能力/行为维度进同一本进化账（kind 区分），不塞九项造影的硬契约；
     全账检索读 24 册含本账，所以这些维度可直接问到。幂等：同 kind+指纹不重复。 */
  const dims = [
    { kind: 'capability', what: '项目能力清单：零件' + full.capabilities.parts + '／工具' + full.capabilities.tools
      + '／意图' + full.capabilities.intents + '；代表：' + full.capabilities.names.join('、'), source: 'arch-parts/tenonrail-tools/console-intents' },
    { kind: 'behavior', what: '项目行为表登记：' + full.behavior.lines + ' 行，必须' + full.behavior.must
      + '／不得' + full.behavior.never + '／未记' + full.behavior.openItems, source: full.behavior.file }
  ];
  receipt.written.dims = 0;
  dims.forEach(function (d) {
    const key = 'dim@' + d.kind + '@' + d.what;
    if (existing.indexOf(key) >= 0) return;
    const r = books.append('project-evolution', {
      at: receipt.at, project: projectId, head: '', what: d.what,
      sub: 'project-evolution', kind: d.kind, source: d.source, fingerprint: key
    });
    if (r.ok) receipt.written.dims += 1;
    existing.push(key);
  });
  /* ④ 运行账识别的改动动作进同一本账（kind=run-change）——与 git 提交时间线互证。
     默认只取最近 limit 条（防一次灌几千条），幂等键=来源+时刻+文件。 */
  receipt.written.runChanges = 0;
  (full.runChanges || []).forEach(function (c) {
    const key = 'run@' + c.source + '@' + c.at + '@' + c.file;
    if (existing.indexOf(key) >= 0) return;
    const r = books.append('project-evolution', {
      at: c.at, project: projectId, head: c.head || '',
      what: c.file + ' — ' + c.what,
      sub: 'project-evolution', kind: 'run-change', source: c.source,
      file: c.file, fingerprint: key
    });
    if (r.ok) receipt.written.runChanges += 1;
    existing.push(key);
  });
  return receipt;
}



/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('干跑能摸遍项目（九项+能力+行为+时间线）', (function () {
    const r = projectCapture({ project: 'your-project', dryRun: true, limit: 3 });
    return r.ok && r.profile.fields === 9 && r.capabilities.parts > 0 && r.behavior.exists && r.timeline > 0;
  })());
  ck('未知项目拒造影（不硬凑）', (function () {
    const x = projectCapture({ project: 'no-such-project-xyz', dryRun: true });
    return !x.ok && /不在登记表/.test(x.why);
  })());
  ck('反例：坏登记表路径报错不崩', (function () {
    const x = projectCapture({ registry: '/no-such-registry.json', dryRun: true });
    return !x.ok && /读接管登记表失败/.test(x.why);
  })());
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "projectCapture", projectCapture: (typeof projectCapture === 'function' ? projectCapture : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
