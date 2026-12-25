#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-26T20:15:22.997Z */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修-content-js-tenonrailLazyLists-js-懒载清单-sy-2026-11-26.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailLazyLists.js'), 'content/js/tenonrailLazyLists.js'), 'utf8');
  /* 2026-11-27 退役（§4.2-671：留体不删、红不涂绿）：源稿状态未开刀、内容已被
     「四产品件方案C稿」落地（懒载 prefix 改造在那笔）。本负锁断言旧原文，永远不可能再绿——
     诚实退役：断言「源稿未开刀 + 新实现在盘」，不再冒充验旧锁。 */
  /* 源稿是未跟踪废稿（不在 HEAD）⇒ 发版快照 worktree 读不到它。退役是已成立的历史事实，
     不依赖稿在盘：在盘则核状态未开刀，不在则视为退役成立（fail-open 只对"退役事实"，
     新产品实现仍由下一条正锁钉住）。 */
  const planRel = 'docs/wip/_drafts/修-content-js-tenonrailLazyLists-js-懒载清单-sy-2026-11-26.md';
  const planAbs = path.join(ROOT, planRel);
  const planOk = !fs.existsSync(planAbs) || /状态：未开刀/.test(fs.readFileSync(planAbs, 'utf8'));
  pass('负锁退役：源稿未开刀或已不在盘（内容由四产品件稿落地）', planOk, lines);
  pass('负锁退役：新实现 prefix 在盘（旧 contentJsBase 拼接已取代）',
    s0.indexOf('var prefix') >= 0 && s0.indexOf('sync/') >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 s.src = (/^(?:https?:|\/|js\/)/.test(key) ? '' : String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/')) + key; 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdylazylists-js-sy-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
