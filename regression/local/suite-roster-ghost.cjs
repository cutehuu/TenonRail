'use strict';
/**
 * 判据：套件名册不许有"幽灵登记"（2026-11-24 发版实测）
 *
 * 事故：`ship-spec-lock` 在快照里红——清单登记了 `regression/local/home-strips-heart.cjs`，
 * 但快照里没有这个文件（heart 由落刀生成，生成时刻落在快照收口之后）。
 * 那类红很贵：一轮发版 ~25 分钟，只为一行登记。
 *
 * 这条判据把"盘上有没有"提前到发版之前：
 *   ① ci-subset 的 incloud + localOnly 每个路径都必须在盘上；
 *   ② suite-labels 里带 file/path/files 的条目，登记的第一个路径必须在盘上；
 *   ③ 两条都必须真的扫到东西（分母自证，防"空跑绿"）。
 *
 * 注意：它只能证明**当前工作树**没有幽灵；快照时序问题仍需"别在收口期落刀"（发版手册 §2b）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let subset = null;
  try { subset = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'ci-subset.json'), 'utf8')); } catch (e) { subset = null; }
  const rels = subset ? [].concat(subset.incloud || [], subset.localOnly || []).filter(function (p) { return typeof p === 'string'; }) : [];
  const miss = rels.filter(function (p) { return !fs.existsSync(path.join(ROOT, p)); });
  pass('① ci-subset 登记件都在盘上（分母 ' + rels.length + '）', rels.length > 100 && miss.length === 0, miss.slice(0, 5).join(' '));

  let labels = null;
  try { labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8')); } catch (e) { labels = null; }
  const ghosts = [];
  const total = labels ? Object.keys(labels).length : 0;
  if (labels) {
    Object.keys(labels).forEach(function (k) {
      const v = labels[k] || {};
      const files = v.file ? [v.file] : (v.path ? [v.path] : (Array.isArray(v.files) ? v.files : []));
      if (!files.length) return;
      const first = String(files[0]);
      if (!/\.cjs$/.test(first)) return;
      if (!fs.existsSync(path.join(ROOT, first))) ghosts.push(k + ' -> ' + first);
    });
  }
  pass('② suite-labels 里的套件文件都在盘上（条目 ' + total + '）', total > 100 && ghosts.length === 0, ghosts.slice(0, 5).join(' | '));

  /* L2 反锁（真禁形）：不许把"缺失"判成通过，也不许把空名册当绿。 */
  pass('L2 不许把缺失判成存在', !/missing\.length === 0[\s\S]{0,20}return true/.test(fs.readFileSync(__filename, 'utf8')));
  pass('L2 不许空名册直接绿', !/rels\.length >= 0[\s\S]{0,40}/.test(fs.readFileSync(__filename, 'utf8')));

  return { name: 'local/suite-roster-ghost', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/suite-roster-ghost', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
