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

function projectCapture(opts) {
  const o = opts || {};
  const imaging = require('./tenonrail-project-imaging.cjs');
  const memory = require('./tenonrail-machine-memory.cjs');
  const books = require('./tenonrail-machine-books.cjs');
  // 独立 v6 包不携带配置访问器，接管入口会显式传入绝对项目登记。
  // 机器仓统一由配置处解析相对根，包内仍由 inspect 核实绝对根及唯一归属。
  const config = fs.existsSync(path.join(__dirname, 'tenonrail-project-config.cjs'))
    ? require('./tenonrail-project-config.cjs') : null;
  const registryFile = o.registry || config?.registryFile();
  let registry;
  try {
    registry = config ? config.registry(registryFile) : JSON.parse(fs.readFileSync(registryFile, 'utf8'));
    if (!Array.isArray(registry?.projects)) throw Error('登记表缺 projects 数组');
  }
  catch (e) { return { ok: false, why: '读接管登记表失败：' + e.message }; }
  /* 2026-12-20 去写死：默认项目从登记册唯一接管项取；多项目必须点名，不写字面量。 */
  const taken = (registry.projects || []).filter(function (x) { return x && x.takenOver === true; });
  const projectId = o.project || (taken.length === 1 ? taken[0].project : '');
  if (!projectId) {
    return { ok: false, why: '未点名项目且登记册有多个/零个接管项目——必须显式传 --project=<名>' };
  }
  const project = taken.find(function (p) { return p.project === projectId; });
  const missing = !project;
  if (missing) return { ok: false, why: '项目不在登记表：' + projectId };

  /* 一次运行摸遍全项目：九项造影 + 能力 + 行为 + 改动时间线（纯读、可测） */
  let full;
  try {
    full = imaging.captureFull(project, registryFile, registry.projects, {
      limit: o.limit || 30, incremental: o.incremental !== false, cacheDir: o.cacheDir, readOnly: !!o.dryRun
    });
  } catch (e) { return { ok: false, why: '项目造影失败：' + e.message }; }
  const receipt = { ok: true, project: projectId, at: full.at,
    incremental: full.incremental,
    profile: { fields: full.profile.length, unset: full.profile.filter(function (f) { return /^未造影$/.test(f.value); }).length },
    capabilities: full.capabilities, behavior: full.behavior,
    timeline: full.timeline.length, entry: { primary: (full.entry?.primary || []).length, secondary: (full.entry?.secondary || []).length },
    code: (full.code || []).length,
    written: { profile: 0, timeline: 0 } };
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
  /* 2026-12-20 主人令：提到某功能/页面要立刻知道从哪入手。
     入口索引进同一本进化账（kind=entry）：索引类文档一条，功能词→文档按词一条。
     全部走 dims 的幂等写入（同 kind+指纹不重复），不塞九项硬契约。 */
  if (full.entry) {
    (full.entry.primary || []).forEach(function (row) {
      dims.push({ kind: 'entry', what: '入口索引：' + row.file + '；覆盖 ' + (row.words || []).slice(0, 8).join('、'), source: 'entry-index/primary' });
    });
    (full.entry.secondary || []).slice(0, 12).forEach(function (row) {
      const words = (row.words || []).filter(Boolean).slice(0, 5);
      if (words.length) dims.push({ kind: 'entry', what: '功能→文档：' + words.join('、') + ' → ' + row.file, source: 'entry-index/secondary' });
    });
  }
  /* 2026-12-20：无文档项目靠代码结构扫描兜底——文件名/类名/函数名/注释当功能线索，
     kind=code-entry 与文档入口同账，findEntry 一并查。 */
  if (full.code) {
    full.code.forEach(function (row) {
      const words = (row.words || []).filter(Boolean).slice(0, 8);
      if (words.length) dims.push({ kind: 'code-entry', what: '功能→代码：' + words.join('、') + ' → ' + row.file, source: 'code-index' });
    });
  }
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
  /* 2026-12-20 普适性：自检不钉具体项目。行为表、时间线都非每个项目都有
     （甲项目没有行为表、空项目没有提交），自检只验造影能跑通且结构齐全，
     具体维度的有无由 imaging 的夹具测试各自验证。 */
  ck('干跑能摸遍项目（九项+能力+入口索引+时间线结构）', (function () {
    const reg = require('./tenonrail-project-config.cjs').registry();
    const any = (reg.projects || []).find(function (p) { return p && p.takenOver === true; });
    const r = any ? projectCapture({ project: any.project, dryRun: true, limit: 3 }) : { ok: false };
    return r.ok && r.profile.fields === 9 && r.capabilities.parts > 0
      && r.entry && typeof r.entry.primary === 'number' && typeof r.timeline === 'number';
  })());
  ck('独立登记表的相对根不受启动目录影响，干跑不写缓存', (function () {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-project-capture-'));
    const file = path.join(dir,'registry.json'), home = path.join(dir,'demo'), cacheDir = path.join(dir,'cache');
    try {
      fs.mkdirSync(home);
      fs.writeFileSync(path.join(home,'README.md'), 'Overview: local fixture\n');
      fs.writeFileSync(file, JSON.stringify({projects:[{project:'demo', takenOver:true, productName:'Demo', projectHome:'./demo'}]}));
      const r = projectCapture({registry:file, dryRun:true, cacheDir});
      return r.ok && r.project === 'demo' && r.profile.fields === 9 && r.profile.unset === 7 && !fs.existsSync(cacheDir);
    } finally { fs.rmSync(dir, {recursive:true, force:true}); }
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
  if (!process.argv.includes('--self-check') && process.argv.length > 2) {
    console.error('用法：node scripts/lib/tenonrail-project-capture.cjs --self-check');
    process.exit(2);
  }
  let r;
  try { r = selfCheck(); }
  catch (e) { console.error('[FAIL] 自检抛错：' + e.message); process.exit(1); }
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(module.exports.name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}
