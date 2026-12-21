'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 已完整冻（对错） 未完整不冻 必须 / 不得
   活路标改 docs/鲁班锁-行为表.md 已完整就是冻结合同
   活路标改 scripts/lib/tenonrail-plan-keep.cjs STRIP_RANDOM
   playAt(0, { force: true }) openUrl(cfg.apiBase, 10) takeChanged */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function dirRows(table) {
  const start = table.indexOf('\n## 目录');
  const rest = table.slice(start + 1);
  const endRel = rest.search(/\n## /);
  const sec = endRel < 0 ? rest : rest.slice(0, endRel);
  const rows = [];
  sec.split(/\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cols = ln.split('|').slice(1, -1).map(function (s) { return s.trim(); });
    if (cols.length < 4 || cols[0] === '一级') return;
    rows.push({ mark: cols[2], freeze: cols[3] });
  });
  return rows;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const table = read('docs/鲁班锁-行为表.md');
  const daily = read('.cursor/rules/behavior-table-daily.mdc');
  const rows = dirRows(table);
  pass('已完整就是冻结合同', /已完整就是冻结合同/.test(table) && /必须 \/ 不得/.test(table));
  pass('冻结表不是单元测试', /冻结表不是单元测试/.test(table) && /regression\/local/.test(table));
  pass('目录有冻结列', /\| 冻结 \|/.test(table) && rows.length >= 40);
  const mismatch = rows.filter(function (r) {
    if (/^完整/.test(r.mark)) return !/^冻/.test(r.freeze);
    if (/^未完整/.test(r.mark)) return !/^不冻/.test(r.freeze);
    return true;
  });
  pass('完整冻未完整不冻', mismatch.length === 0);
  if (mismatch.length) lines.push('[FAIL] ' + mismatch.slice(0, 4).map(function (r) {
    return r.mark.slice(0, 12) + '/' + r.freeze;
  }).join('；'));
  pass('日常规则认冻结例外', /冻结行例外/.test(daily) && /不准把表改成新实现/.test(daily));
  const openSec = table.split(/## 随机页\r?\n/)[1] || '';
  const flow = openSec.split('## 随机页 · 点赞')[0] || '';
  pass('开页必须出声不得 return false', /必须/.test(flow)
    && /playAt\(0, \{ force: true \}\)/.test(flow)
    && /不得 `held = false; return false`/.test(flow));
  pass('开池必须 n=10', /openUrl\(cfg\.apiBase, 10\)/.test(flow));
  pass('关自选必须比 keys', /takeChanged/.test(flow) && /不得关层必换队/.test(flow));
  const standby = read('content/js/tenonrailAudioStandby.js');
  const open = read('content/js/tenonrailRandomOpen.js');
  const apply = read('content/js/tenonrailRandomPickApply.js');
  pass('产品码仍守冻结字面', /playAt\(0, \{ force: true \}\)/.test(standby)
    && !/held = false;\s*return false/.test(standby)
    && /openUrl\(cfg\.apiBase, 10\)/.test(open)
    && /SdyRandomPickSnap\.takeChanged\(\)/.test(apply));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'behavior-table-freeze', run };
