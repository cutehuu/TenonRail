#!/usr/bin/env node
'use strict';
/**
 * clean 报告的红 → 收工账信号（2026-11-20e）
 *
 * 病：发版前置读 clean 报告，34 条红只落 1 条摘要进红账（「产品失败 32」）。
 *     进化机看到的是一个数字，看不到是哪 34 条、几个根因、谁能修；
 *     于是所有上游的努力都堵在这一张报告上，只能人肉一条条看。
 *
 * 法：按**受影响的账本键**归并后再上报——一条根因一条信号，附影响套件清单与修复路径。
 *     为什么按"键"不按文本：不同套件的红因措辞不一样（`C2 total 与盘上一致` /
 *     `D9 计数自洽` / `基线三格 = 现读`），但根因是同一个数字（total、crossDomainEdges、scc…）。
 *     按文本归并会得到 34 条，按键归并得到 4~5 条——后者才是人能动手的粒度。
 *
 * 边界（重要）：本库只**分类与指路**，不改任何东西。
 *     - `ledger-raise`（基线涨了要抬顶）必须人点头：抬顶＝放宽棘轮，`--raise` 要 knife+why。
 *     - `product-behavior`（红在产品件/断言）必须人判：改产品还是改断言。
 *     - 只有 `ledger-drift`（纯计数同步）是绿的，可由 self-heal 的既有动作处理。
 */
const fs = require('fs');

/** 键 → 归类。顺序即优先级：一条套件命中多个键时取第一个。 */
const KEY_RULES = [
  /* 依赖图「五格/三格/全图」是跨域边与 SCC 的合成表述——不单列就会掉进 other，
     让 11 个套件被误判成「分不清」。放最前：命中最具体的表述优先。 */
  { key: 'fiveCells', re: /五格|三格|全图|keep-base/i, kind: 'ledger-raise',
    how: 'raise', why: '依赖图五格/三格与基线不符：抬顶要 knife+why，或消掉新增边/环' },
  { key: 'crossDomainEdges', re: /crossDomainEdges|cross\s*与基线|跨域边/i, kind: 'ledger-raise',
    how: 'raise', why: '跨域边涨了：抬顶要 knife+why（--raise），或把新增边的代码消掉' },
  { key: 'scc', re: /sccNodes|maxScc|sccCount|SCC|大团|环/i, kind: 'ledger-raise',
    how: 'raise', why: 'SCC 涨了：抬顶要 knife+why（--raise），或拆环' },
  { key: 'contract', re: /未登记.*(边|跨域)|申报|registry/i, kind: 'ledger-raise',
    how: 'raise', why: '新增跨域边未申报：补申报表（要 why），不是放宽判据' },
  { key: 'catchIgnore', re: /空\s*catch|catch\s*ignore/i, kind: 'product-behavior',
    how: 'human', why: '产品件新增了空 catch：改代码或重开方案改基线，机器不代改产品件' },
  { key: 'suiteTotal', re: /\btotal\b.*(盘上|一致)|计数自洽|账本自洽|在册|套件数/i, kind: 'ledger-drift',
    how: 'write', why: '套件计数与盘上不一致：跑对应工具的 --write/--add 同步（绿区）' },
  { key: 'suiteCeiling', re: /只减不增|不超基线.*套|≤\s*\d+\s*的套页数/i, kind: 'ledger-raise',
    how: 'raise', why: '套件数量上限：抬顶要人点头' },
];

/** 红因行 → 键（没有命中返回 ''）。 */
function keyOf(line) {
  const s = String(line || '');
  for (let i = 0; i < KEY_RULES.length; i += 1) {
    if (KEY_RULES[i].re.test(s)) return KEY_RULES[i].key;
  }
  return '';
}

function ruleOf(key) {
  return KEY_RULES.filter(function (r) { return r.key === key; })[0] || null;
}

/**
 * 把 clean 报告归并成若干根因组。
 * @param {{fail?: string[], diagnose?: Array, reportHead?: string, head?: string}} light
 * @returns {{groups: Array, stale: boolean, failN: number}}
 */
function groupReds(light) {
  const l = light || {};
  const fails = Array.isArray(l.fail) ? l.fail.slice() : [];
  const diag = Array.isArray(l.diagnose) ? l.diagnose : [];
  const byName = {};
  diag.forEach(function (d) { if (d && d.name) byName[d.name] = d; });

  const groups = {};
  function add(key, suite, sample) {
    if (!groups[key]) groups[key] = { key: key, suites: [], samples: [] };
    if (groups[key].suites.indexOf(suite) < 0) groups[key].suites.push(suite);
    if (sample && groups[key].samples.length < 3) groups[key].samples.push(String(sample).slice(0, 160));
  }

  /* 先按诊断行归：一份诊断可能一次带多条红因，取第一条命中的键。 */
  fails.forEach(function (name) {
    const d = byName[name];
    const lines = (d && Array.isArray(d.fails) ? d.fails : []).filter(Boolean);
    if (!lines.length) { add('undiagnosed', name, d ? '' : '（报告里没有该套件的诊断）'); return; }
    let hit = '';
    let sample = '';
    for (let i = 0; i < lines.length; i += 1) {
      const k = keyOf(lines[i]);
      if (k) { hit = k; sample = lines[i]; break; }
    }
    if (!hit) { add('other', name, lines[0]); return; }
    add(hit, name, sample);
  });

  const stale = !!(l.reportHead && l.head && String(l.reportHead) !== String(l.head));
  const order = ['fiveCells', 'crossDomainEdges', 'scc', 'contract', 'catchIgnore', 'suiteTotal', 'suiteCeiling', 'other', 'undiagnosed'];
  const list = Object.keys(groups).sort(function (a, b) {
    return order.indexOf(a) - order.indexOf(b);
  }).map(function (k) { return groups[k]; });
  return { groups: list, stale: stale, failN: fails.length };
}

/**
 * 根因组 → 收工账信号。
 * 上限 8 条：再多就把账淹了，人又会退回去看报告。
 */
function toSignals(light, opts) {
  const o = opts || {};
  const g = groupReds(light);
  const max = o.max || 8;
  const prefix = g.stale ? '[报告过期 head=' + String(light.reportHead || '').slice(0, 9) + '] ' : '';
  const signals = g.groups.slice(0, max).map(function (grp) {
    const r = ruleOf(grp.key);
    let kind = r ? r.kind : 'gate-mismatch';
    let how = r ? r.how : 'human';
    /* 报告过期时不许自动修：这一份是历史快照，先重跑 clean 才谈修。
       否则 self-heal 会对着一份过期报告跑 roster-sync，修好后自证绿——修的是一个不存在的问题。 */
    if (g.stale && kind === 'ledger-drift') { kind = 'gate-mismatch'; how = 'rerun'; }
    const head = grp.samples[0] || '（无红因原文）';
    return {
      kind: kind,
      severity: 'blocking',
      target: 'regression/local/' + (grp.suites[0] || 'unknown') + '.cjs',
      text: prefix + 'clean 红 ' + grp.suites.length + ' 个套件（' + grp.suites.slice(0, 4).join('、')
        + (grp.suites.length > 4 ? '…' : '') + '）：' + head,
      patched: false,
      how: how,
    };
  });
  if (g.groups.length > max) {
    signals.push({
      kind: 'gate-mismatch', severity: 'info', target: '',
      text: prefix + '另有 ' + (g.groups.length - max) + ' 组未列出（根因组共 ' + g.groups.length + ' 组）',
      patched: false, how: 'human',
    });
  }
  return { signals: signals, stale: g.stale, failN: g.failN, groupCount: g.groups.length };
}

/** 报告级下一步：抬顶类给完整命令骨架，同步类给工具名。 */
function nextOf(light) {
  const g = groupReds(light);
  if (!g.failN) return '';
  if (g.stale) {
    return 'clean 报告已过期（head 变过）：先重跑 node scripts/tenonrail-ci-clean-smoke.cjs 拿当前红，'
      + '过期报告只作线索，不据此抬顶也不自动修';
  }
  const raise = g.groups.filter(function (x) { return (ruleOf(x.key) || {}).how === 'raise'; });
  if (raise.length) {
    return 'node scripts/tenonrail-dep-baseline.cjs --raise --key=<键> --to=<现读> --knife=<刀名> --why="<为什么涨>" --write'
      + '（抬顶＝放宽棘轮，须人点头；键见 docs/参考/03-参考-鲁班锁-架构机运转与自进化体系盘点-2026-11-20.md）';
  }
  return 'node scripts/tenonrail-deploy-preflight.cjs（看 clean 报告逐条）';
}

module.exports = {
  KEY_RULES: KEY_RULES, keyOf: keyOf, ruleOf: ruleOf,
  groupReds: groupReds, toSignals: toSignals, nextOf: nextOf,
};

if (require.main === module) {
  const root = require('path').resolve(__dirname, '..', '..');
  let light = null;
  try { light = JSON.parse(fs.readFileSync(require('path').join(root, 'regression', 'manifests', 'ci-clean-smoke.json'), 'utf8')); } catch (e) { light = null; }
  /* 命令行自查：把报告的 head 与当前 HEAD 比，才看得出「这份是过期快照」。
     库里 groupReds 认 reportHead/head 两个字段；原始 json 只有 head，所以这里补齐。 */
  if (light) {
    try {
      const cur = require('child_process').execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
      light = Object.assign({}, light, { reportHead: light.head, head: cur });
    } catch (e2) { /* 取不到 HEAD 就当不过期 */ }
  }
  if (!light) { console.error('[clean-reds] 读不到 ci-clean-smoke.json'); process.exit(2); }
  if (process.argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(toSignals(light), null, 2) + '\n');
  } else {
    const g = groupReds(light);
    console.log('[clean-reds] fail=' + g.failN + ' 根因组=' + g.groups.length + (g.stale ? '（报告过期）' : ''));
    g.groups.forEach(function (x) {
      const r = ruleOf(x.key) || {};
      console.log('  ' + x.key.padEnd(18) + ' ' + String(r.kind || 'gate-mismatch').padEnd(17)
        + ' how=' + String(r.how || 'human').padEnd(6) + ' 影响 ' + x.suites.length + ' 套件');
      if (x.samples[0]) console.log('      ' + x.samples[0].slice(0, 110));
    });
    console.log('[下一步] ' + nextOf(light));
  }
}
