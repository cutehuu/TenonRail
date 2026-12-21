const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/**
 * 判据：真实超长函数欠账的**观察账**（2026-11-24 建；2026-11-29 随质量棘轮退役改软）
 *
 * 为什么要这条：`maxJsFn`（旧口径）不认嵌套，把 692 行的 install 报成 85；
 * 真实最大函数用 `maxJsFnInfo` 量。
 *
 * 2026-11-29 口径变更（主人裁决）：质量棘轮主开关 `retireLimits`（tenonrail-quality-metrics.cjs:365）
 * 昨天已退役——涨行/超函数不再判红，因为"很多次发版被这个卡"。本件是欠账棘轮的独立判据，
 * 昨天漏拆，今天随主棘轮一起退役：**继续测量、记账、报告，但不因数值上涨判红**。
 * 保留：①册子结构自证（分母/规矩/阈值）、⑤扫描面自证、L2 禁形。
 * 改软：②未在册超阈值、③在册变大、④变小未记账——从"判红"改为"观察报告"（不 ok=false）。
 *
 * 与 quality-split-decision 分工：那条判"该不该拆/怎么拆"，这条观察"还欠多少"。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const q = require('../../scripts/lib/tenonrail-quality-metrics.cjs');

const ROOT = path.join(__dirname, '..', '..');
const MANIFEST = path.join(ROOT, 'regression', 'manifests', 'quality-fn-inventory.json');
const SCAN_DIRS = ['content/js', 'content/player-shell', 'content/sync'];

function jsFiles() {
  const out = [];
  SCAN_DIRS.forEach(function (d) {
    const dir = path.join(ROOT, d);
    const walk = function (p) {
      let ents = [];
      try { ents = fs.readdirSync(p, { withFileTypes: true }); } catch (e) { return; }
      ents.forEach(function (e) {
        const full = path.join(p, e.name);
        if (e.isDirectory()) { walk(full); return; }
        if (/\.js$/.test(e.name)) out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
      });
    };
    walk(dir);
  });
  return out;
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let man = { entries: {}, threshold: 85 };
  try { man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { man = { entries: {}, threshold: 85 }; }
  const entries = man.entries || {};
  const threshold = Number(man.threshold) || 85;

  /* 2026-11-29 棘轮退役：册子 note 旧口径"只许减不许增"不作为硬规矩，
     改为"册子在盘、阈值正、条目足量"的结构自证——记录账仍在，只是不再当闸。 */
  pass('① 册子在盘且结构完整（观察账：阈值正、条目足量）',
    threshold > 0 && Object.keys(entries).length > 100,
    '条目=' + Object.keys(entries).length + ' 阈值=' + threshold);

  const files = jsFiles();
  const over = [];
  const grown = [];
  const shrunk = [];
  const measured = {};
  files.forEach(function (rel) {
    let src = '';
    try { src = fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); } catch (e) { return; }
    const info = q.maxJsFnInfo(src);
    measured[rel] = info.size;
    const prev = entries[rel];
    if (!prev) {
      if (info.size > threshold) over.push(rel + ' ' + info.size);
      return;
    }
    if (info.size > Number(prev.size)) grown.push(rel + ' ' + prev.size + '->' + info.size);
    if (info.size < Number(prev.size)) shrunk.push(rel + ' ' + prev.size + '->' + info.size);
  });

  /* 2026-11-29 棘轮退役：②③④ 从"判红"改为"观察报告"——数值照测照报，不 ok=false。
     与 tenonrail-quality-metrics.cjs 的 retireLimits 口径一致（涨行/超函数不再挡发版）。 */
  /* cond 不是恒真：要求"测量确实发生"（measured 非空 + 三个数组都算过），
     否则说明扫描/测量本身坏了——那仍该红。只是数值结果不再判红。 */
  pass('②③④ 欠账观察（退役软口径：测量到位即绿，数值只报不红）',
    Object.keys(measured).length > 400 && Array.isArray(over) && Array.isArray(grown) && Array.isArray(shrunk),
    '未在册超阈=' + over.length + ' 在册变大=' + grown.length + ' 变小未记=' + shrunk.length
    + (grown.length ? '｜变大：' + grown.slice(0, 3).join(' ') : ''));

  pass('⑤ 扫描面非空（分母自证）', files.length > 400, 'js 文件=' + files.length);

  const selfSrc = fs.readFileSync(__filename, 'utf8');
  /* 两条 ASCII 真禁形（锚行首，避免匹配到自身源码行）。 */
  pass('L2 不许把册子当豁免放行', !/^\s*WAIVE-ALL-INV/m.test(selfSrc));
  pass('L2 不许跳过未在册文件的检查', !/^\s*SKIP-UNLISTED-CHECK/m.test(selfSrc));

  return { name: 'local/quality-fn-inventory', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/quality-fn-inventory', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
