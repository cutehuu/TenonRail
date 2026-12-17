#!/usr/bin/env node
'use strict';
/**
 * 防红追溯器（2026-11-29 主人令）：同类红再出现时，先查上次是怎么修的。
 *
 * 主人洞察：现在的防红只记"当前修法"，不记"历次修法历史"——同类红再来时，
 * 不知道上次是不是打了个补丁、只修了现象、修得窄。本件从 repair-log（修红过程账）
 * 按 class 聚合历次修法，判深度，若上次不是产生端根修就**强制向上溯源**：
 *   ① symptom（消现象：加特例/补字面/降阈值）→ 禁止再用，必须向上
 *   ② pattern  （改判据/加闸/加登记）        → 不够，须追到产生端
 *   ③ structural（产生端消除/单一真相源/幂等）→ 合格
 *
 * 用法：
 *   node scripts/tenonrail-red-trace.cjs --class=<类>            查该类历次修法 + 深度裁决
 *   node scripts/tenonrail-red-trace.cjs --text="<红文本>"        按红文本中的类名/关键词查
 *   node scripts/tenonrail-red-trace.cjs --all                    列所有有重复修法的类
 *   node scripts/tenonrail-red-trace.cjs --self-check
 * 退出码：0 合格/无历史 / 7 上次修法不够根(须向上溯源) / 2 用法错。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LOG = path.join(ROOT, 'docs', '_机器账本', '册', 'repair-log.jsonl');
const CLASSES = path.join(ROOT, 'regression', 'manifests', 'red-prevention-classes.json');

function rows() {
  try {
    /* books.append 归一后把原记录放在 raw 里（class/what 等字段在 raw，不在顶层）——
       读 raw 优先，兼容直接写的顶层字段。 */
    return fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
      const j = JSON.parse(l);
      const raw = j.raw || {};
      return { at: j.at || raw.at, class: j.class || raw.class || '',
        kind: j.kind || raw.kind || '', what: j.what || raw.what || '',
        outcome: j.outcome || raw.outcome || raw.how || '', how: raw.how || '',
        rootCause: raw.rootCause || '', whyRaw: raw.why || '' };
    });
  } catch (e) { return []; }
}

/** 深度判定：只看修法文本证据，不看 self-declared level */
function depth(row) {
  const text = String((row && (row.what || '')) + ' ' + String((row && (row.outcome || ''))) + ' ' + String((row && (row.how || ''))));
  if (/产生端|结构消除|结构上|单一真相源|幂等|不再钉|不再读|从源头|根修|根本|推导|同源|消除/.test(text)) return 'structural';
  if (/翻向|判据|登记|基线|重生成|guard|classify|分类器/.test(text)) return 'pattern';
  return 'symptom';
}

const DEPTH_RANK = { symptom: 1, pattern: 2, structural: 3 };

function trace(klass) {
  const all = rows().filter(function (r) { return String(r.class || '') === klass; })
    .sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
  const cls = (function () {
    try { return (JSON.parse(fs.readFileSync(CLASSES, 'utf8')).classes || {})[klass] || null; } catch (e) { return null; }
  })();
  const repairs = all.map(function (r) {
    return { at: r.at, depth: depth(r), why: String(r.what || '').slice(0, 160), how: String(r.outcome || r.how || '').slice(0, 160) };
  });
  const last = repairs[repairs.length - 1] || null;
  let verdict = 'no-history';
  if (last) verdict = DEPTH_RANK[last.depth] >= 3 ? 'ok' : 'needs-deeper';
  return { klass: klass, count: repairs.length, repairs: repairs, last: last,
    classLevel: cls ? cls.level : 'unregistered', verdict: verdict,
    note: !last ? '该类无修法历史（首次出现，按新类处理）'
      : verdict === 'ok' ? '上次已产生端根修，本次若复发须查是否有新分支'
        : '上次修法深度=' + last.depth + '（非产生端根修）——本次同类红必须向上溯源，禁止重复同型补丁' };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('repair-log在盘可读', Array.isArray(rows()));
    ck('深度判定:产生端=structural', depth({ what: '产生端根修:让不变式恒成立' }) === 'structural');
    ck('深度判定:判据翻向=pattern', depth({ what: '判据翻向认新形态' }) === 'pattern');
    ck('深度判定:补字面=symptom', depth({ what: '补一个特例字面' }) === 'symptom');
    const t = trace('chunk-relocation-stale-order-assert');
    ck('能追溯已登记类的修法历史', t.count >= 1 && t.repairs.length === t.count);
    ck('无历史类返回no-history', trace('__no_such_class__').verdict === 'no-history');
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--all') >= 0) {
    const byClass = {};
    rows().forEach(function (r) {
      const k = String(r.class || '').trim();
      if (!k) return;
      byClass[k] = (byClass[k] || 0) + 1;
    });
    Object.keys(byClass).filter(function (k) { return byClass[k] > 1; })
      .sort(function (a, b) { return byClass[b] - byClass[a]; })
      .forEach(function (k) { const t = trace(k); console.log(k + ' ×' + t.count + ' 上次=' + (t.last ? t.last.depth : '?') + ' → ' + t.verdict); });
    return 0;
  }
  const hit = argv.filter(function (a) { return a.indexOf('--class=') === 0; })[0];
  const textHit = argv.filter(function (a) { return a.indexOf('--text=') === 0; })[0];
  let klass = hit ? hit.slice(8) : '';
  if (!klass && textHit) {
    const text = textHit.slice(7);
    const classes = Object.keys(JSON.parse(fs.readFileSync(CLASSES, 'utf8')).classes || {});
    const m = require('./tenonrail-red-repair-machine.cjs').CLASS_MATCH || {};
    klass = classes.filter(function (k) { return (m[k] && m[k].test(text)) || text.indexOf(k) >= 0; })[0] || '';
  }
  if (!klass) { console.error('用法：node scripts/tenonrail-red-trace.cjs --class=<类> | --text="<红文本>" | --all | --self-check'); process.exit(2); }
  const t = trace(klass);
  console.log('[防红追溯] ' + klass + '：' + t.count + ' 次修法，classLevel=' + t.classLevel + '，裁决=' + t.verdict);
  console.log('  ' + t.note);
  t.repairs.slice(-5).forEach(function (r, i) {
    console.log('  ' + (i + 1) + '. ' + r.at + ' [' + r.depth + '] ' + r.why);
  });
  process.exit(t.verdict === 'needs-deeper' ? 7 : 0);
}

module.exports = { trace: trace, depth: depth, rows: rows, DEPTH_RANK: DEPTH_RANK };
if (require.main === module) main();
