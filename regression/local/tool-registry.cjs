'use strict';
/**
 * 防红：工具登记册（2026-11-23，P1-7 的机器化）
 *
 * 复盘问的那句："工具不是有个清单吗？加工具进清单没收成机器能力吗？怎么会落下"——
 * 答：清单一直是**手册里人写的表**，加新工具时没有任何机器动作要求登记，所以"新增了但没人跑"
 * 机器从来没见过，21 个就是这样攒出来的。
 *
 * 本件钉四件事：
 *   ① 盘上每个 `scripts/tenonrail-*.cjs` 都在册（新工具不登记＝红）；
 *   ② 册里每个（未标 removed 的）都在盘上（删了不更新册＝红）；
 *   ③ `kind=manual` 且 `status=active` 的必须写「什么时候跑」（说不出来就该标 review 或删）；
 *   ④ `status=review` 的数量不许增加（处置清单只减不增，抬顶要写理由）。
 *   ⑥ 标 removed 的条目文件路径必须真不在盘上（防旧件退役状态被搬到新件名）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const REG_REL = 'regression/manifests/tenonrail-tools.json';
const REVIEW_CAP = 7;   /* 2026-11-23 首次处置后为 7；只减不增 */

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const tools = fs.readdirSync(path.join(ROOT, 'scripts'))
    .filter(function (f) { return /^tenonrail-.*\.cjs$/.test(f); })
    .map(function (f) { return 'scripts/' + f; }).sort();
  let reg = null;
  try { reg = JSON.parse(fs.readFileSync(path.join(ROOT, REG_REL), 'utf8')); } catch (e) { reg = null; }
  pass('登记册在盘可解析', !!reg && !!reg.tools);
  if (!reg) return { name: 'local/tool-registry', ok: false, lines: lines };
  const inReg = reg.tools;
  const missing = tools.filter(function (t) { return !inReg[t]; });
  /* 扫描面只到 scripts/tenonrail-*.cjs；册里的 scripts/lib/*.cjs 不在扫描面，但盘上在就不算幽灵。
     2026-12-09：原来只要不在扫描面就判幽灵 ⇒ 在盘的 lib 件既不能保留又不能退役，账实永远对不上。 */
  const ghost = Object.keys(inReg).filter(function (k) {
    return inReg[k].status !== 'removed' && tools.indexOf(k) < 0 && !fs.existsSync(path.join(ROOT, k));
  });
  const noWhen = Object.keys(inReg).filter(function (k) {
    const e = inReg[k];
    return e.status === 'active' && e.kind === 'manual' && !String(e.when || '').trim().replace(/^（.*）$/, '');
  });
  const review = Object.keys(inReg).filter(function (k) { return inReg[k].status === 'review'; });
  pass('① 盘上 ' + tools.length + ' 个工具全在册', missing.length === 0, missing.slice(0, 6).join(', '));
  pass('② 册里没有幽灵（删了要更新册）', ghost.length === 0, ghost.slice(0, 6).join(', '));
  pass('③ manual 类都说得出「什么时候跑」', noWhen.length === 0, noWhen.slice(0, 6).join(', '));
  /* 2026-11-23（主人令「并不是所有不可逆都要我点头，技术上论证过可删那就删」）：
     删件的判据不是"请示"，而是四条同时满足——refs=0 / 有后继 / 有理由 / 在册可恢复。
     这条断言把「删了要留账」钉住：removed 条目必须带 successor 与 removedWhy。 */
  const removed = Object.keys(inReg).filter(function (k) { return inReg[k].status === 'removed'; });
  const removedNoLedger = removed.filter(function (k) {
    const e = inReg[k];
    return !String(e.successor || '').trim() || !String(e.removedWhy || '').trim();
  });
  pass('⑤ 已删工具都留了账（后继＋理由）', removedNoLedger.length === 0,
    removedNoLedger.slice(0, 6).join(',') || ('已删 ' + removed.length + ' 个'));
  pass('④ 待删清单只减不增（≤' + REVIEW_CAP + '）', review.length <= REVIEW_CAP, '现 ' + review.length);
  /* 2026-12-18 补：removed 的语义是『盘上已不在』。若条目文件路径还在盘上却标 removed，
     通常是脱敏/搬册时把旧件的退役记录安到了新件名上（read-trace 那次），
     判据⑤讨账会因此恒红。这里按事实判：在盘却 removed = 状态搬错。 */
  const removedButOnDisk = removed.filter(function (k) { return fs.existsSync(path.join(ROOT, k)); });
  pass('⑥ 标 removed 的工具确实已不在盘上（防旧状态搬到新名）', removedButOnDisk.length === 0,
    removedButOnDisk.slice(0, 6).join(','));
  return { name: 'local/tool-registry', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/tool-registry', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
