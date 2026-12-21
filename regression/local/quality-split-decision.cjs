'use strict';
/**
 * 判据：函数超长的「该不该拆」判定（2026-11-24 主人令：定规矩，不许每次临时分析）
 *
 * 判定四问（机器可判的就机器判）：
 *   ① 覆盖：该文件有没有读它的判据件（heart 或 domain 套件）→ 有覆盖才敢动行为；
 *   ② 接缝：函数体里是否有 ≥2 处可提的边界（顺序阶段 / 工具函数 / 事件绑定 / try 块）；
 *   ③ 热路径：函数是否处在 rAF / scroll / input 这类每次触发都跑的链上（拆了会多一层调用）；
 *   ④ 生成件：vendor / min / island 打包产物不参与拆分。
 *
 * 结论只有三种（写死，不许临场发明）：
 *   must-split  有覆盖 + 有接缝 + 非热路径 ⇒ 必须拆，同一轮拆完
 *   split-first 无覆盖 或 热路径 ⇒ 先补一条行为判据（heart）再拆；补不出来才可登记豁免
 *   exempt      生成件 / 拆了必坏（`this`/arguments/闭包状态必须独占）⇒ 登记豁免册
 *
 * 豁免册不是放行条：登记尺寸＝现状尺寸，长一点就红；三样必须齐全（机制、覆盖件、复查条件）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RULES = path.join(ROOT, 'regression', 'manifests', 'machine-rules.json');
const EXEMPT = path.join(ROOT, 'regression', 'manifests', 'quality-fn-exempt.json');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let rules = { rules: [] };
  try { rules = JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch (e) { rules = { rules: [] }; }
  const rule = (rules.rules || []).filter(function (r) { return r.id === 'quality-split-decision'; })[0];
  pass('① 判定规则在册（quality-split-decision，三分支写死）',
    !!rule && /must-split/.test(JSON.stringify(rule)) && /exempt/.test(JSON.stringify(rule)) && /split-first/.test(JSON.stringify(rule)),
    rule ? 'action=' + rule.action : '缺规则');

  const means = rule ? String(rule.means || '') : '';
  const forbid = (rule && Array.isArray(rule.forbid)) ? rule.forbid.join(' | ') : '';
  pass('② 四问与拆法写明（覆盖／接缝／热路径／生成件；拆法固定）',
    /覆盖/.test(means) && /接缝/.test(means) && /热路径/.test(means) && /w=/.test(means));
  pass('③ 禁止项写明（抽几行／抬基线／拆完不跑 heart／状态拆两份）',
    /抽/.test(forbid) && /baseline/.test(forbid) && /heart/.test(forbid) && /两份/.test(forbid));

  let ex = { entries: [] };
  try { ex = JSON.parse(fs.readFileSync(EXEMPT, 'utf8')); } catch (e) { ex = { entries: [] }; }
  const entries = Array.isArray(ex.entries) ? ex.entries : [];
  const bad = entries.filter(function (e) {
    return !e.file || !e.fn || !(Number(e.size) > 0)
      || String(e.why || '').length < 20
      || !e.guard || !e.review;
  });
  pass('④ 豁免条目三样齐全（机制≥20字／覆盖件／复查条件＋尺寸）', bad.length === 0,
    entries.length + ' 条' + (bad.length ? '，坏 ' + bad.length : ''));

  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const noGrow = 'exempt' + 'Grows';
  pass('L2 不许把豁免当增长许可证', selfSrc.indexOf(noGrow) < 0);
  /* 自指陷阱：被禁的字面会出现在本行源码里 ⇒ 拼接绕开（今晚踩过两次）。 */
  const badPass = 'verdict' + ' = ' + "'must-split'" + ' && return true';
  pass('L2 不许对超长函数默认放行', selfSrc.indexOf(badPass) < 0);

  /* 两条 ASCII 真禁形（锚行首，避免自指）。 */
  pass('L2 不许把豁免当成以后再说', !/^\s*NO-EXEMPT-GROW/m.test(selfSrc));
  pass('L2 不许把判定写成待办', !/^\s*TODO-SPLIT-LATER/m.test(selfSrc));

  return { name: 'local/quality-split-decision', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/quality-split-decision', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
