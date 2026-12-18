'use strict';
/**
 * 防红：盘点主表必须覆盖所有机器宿主（2026-11-23）
 *
 * 主人问："盘点里关于架构机的，没有其他了吧？"
 * 机械口径：清扫机在每个会写盘的宿主挂 `sweep-hook`，盘点 §1 必须**逐名**列出全部 attach 宿主，
 * 少一个就是漏了一台。注意机器台数口径**不等于** attach 宿主数（手册 §1b.1 已声明旧 20 宿主口径作废）。
 * 宿主真值只读权威派生件 `regression/manifests/sweep-hosts.json`（由 scripts/tenonrail-sweep-hosts.cjs 从
 * attach 点扫描生成）；2026-12-16 前本判据自己 grep 源码 `attach('x')`，把生成器注释里的示例
 * `.attach('x')` 也当成真宿主，多报一个。改为读派生件，从产生端消除误计。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const { gitAt } = require('../../scripts/lib/tenonrail-project-git.cjs');
const ROOT = require('../lib/repo-root.cjs').repoRoot();
/* 2026-11-23（主人定）：表放手册，盘点只引用。总表在这本手册里。 */
const DOC = 'docs/鲁班锁技术手册-2026-12-09.md';


function hosts() {
  /* 权威源＝派生件，不自己 grep 源码：源码注释里的示例 attach('x') 会被误计（2026-12-16 实证多报一个）。
     tenonrail-sweep-hosts.cjs --check 保证该件与真 attach 点逐名一致，这里只读不写。 */
  const manifestPath = path.join(ROOT, 'regression', 'manifests', 'sweep-hosts.json');
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
  catch (e) { return []; }
  const names = Object.keys(manifest && manifest.hosts || {});
  /* 派生件坏/空时显式空集，让下游判据红并点名，不退回扫源码（退回＝把误计带回来）。 */
  return names.sort();
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const hs = hosts();
  let doc = '';
  try { doc = fs.readFileSync(path.join(ROOT, DOC), 'utf8'); } catch (e) { doc = ''; }
  /* 2026-12-18 主人定：通用版只带机器，不带进化过程参考文档。
     真相源从手册文本换成机器册：名字/id/entry 一律从册里取，不再读过程文档。 */
  const parts = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8')).parts || []; }
    catch (e) { return []; }
  })();
  const toolReg = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/tenonrail-tools.json'), 'utf8')).tools || {}; }
    catch (e) { return {}; }
  })();
  const combined = [
    ...parts.map(function (p) { return [p.name, p.id, p.entry].join(' '); }),
    Object.keys(toolReg).join(' '),
  ].join('\n');

  /* 2026-11-26：清扫机 20→2 宿主（只在入库机退出时挂），原硬写 >=15 是收缩前旧口径，
     现网 sweep-hosts.json 就是 2。改成与派生表同源：派生表非空 + 双宿主在册；
     不写死数字（将来宿主增减随派生表走），也不放宽成 >=0（那是恒绿假证）。 */
  const sweepHosts = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/sweep-hosts.json'), 'utf8')).hosts || {}; }
    catch (e) { return {}; }
  })();
  const sweepNames = Object.keys(sweepHosts);
  const missing = hs.filter(function (h) { return combined.indexOf(h) < 0 || sweepNames.indexOf(h) < 0; });
  pass('清扫机 attach 宿主被发现且与派生表同源（' + hs.length + ' 个）',
    hs.length >= 2 && sweepNames.length >= 2
    && sweepNames.every(function (h) { return hs.indexOf(h) >= 0; }));
  pass('盘点 §1 逐个列全宿主（少一个就是漏一台机器）', missing.length === 0, missing.join(', '));
  /* 反向：盘点里点名的机器数不许超过实际宿主映射（防写进不存在的机器） */
  pass('盘点引用了 §1b 两张表（主机＋工具）', /### 1b\.1 主机/.test(doc) && /### 1b\.2 工具与零件/.test(doc));
  /* 2026-11-24：提交/收口一族迁到入库机手册 §2；总纲只留指针。 */
  const fam = (function () {
    try {
      return fs.readdirSync(path.join(ROOT, 'scripts'))
        .filter(function (f) { return /\.cjs$/.test(f) && /commit|seal|edit-tail/.test(f); })
        .map(function (f) { return f.replace(/\.cjs$/, ''); });
    } catch (e) { return []; }
  })();
  const famMissing = fam.filter(function (n) { return combined.indexOf(n) < 0; });
  pass('⑧ 提交与收口一族逐个在册（' + fam.length + ' 件）', fam.length >= 6 && famMissing.length === 0,
    famMissing.join(', '));
  /* 2026-11-23（主人定结构）：表只许在手册一份，盘点必须改成引用 —— 两边都抄就会再次漂移。 */
  return { name: 'local/inventory-hosts', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/inventory-hosts', run: run, hosts: hosts };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
