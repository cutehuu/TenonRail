'use strict';
/**
 * 入库开关真生效（刀 T 落地）· 预写闸
 * （docs/鲁班锁-入库开关真生效实施方案.md，产品刀：改 content/js/tenonrailCrashLog.js 一处门）
 *
 * 三态：写稿期目标锁现红（门还没装）；契约锁任何时候真读现网，不写死常量；
 *   翻面后同一批目标锁转正锁。
 *
 * 活路标改 content/js/tenonrailCrashLog.js 动作 persist
 * 活路标改 docs/鲁班锁-行为表.md 动作 入库开关
 * 活路标改 regression/local/persist-switch.cjs 动作 persist-switch
 * 活路标改 scripts/lib/tenonrail-probe-contract.cjs 动作 persistRoute
 * 门只此一处 obsKnownOff postFollowProbe persistConsole(item) wouldPersist
 * 榜与考卷 rankSuccessPersisted 判据缺席 seek-stale-exp
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/if \(!item\.extra\.persist\) \{/
 *   !/if \(item\.extra\.persist\) \{/
 *   !/persist === false[\s\S]{0,40}persistConsole/
 *   !/'ok ok-ui ok-store boot-sweep/.test\(/
 * 防：把没写字段也当 false ⇒ 全部探针静默
 * 防：真值反用（persist 为 true 反而拦）
 * 防：门越界拦 console 通道
 * 防：在判据件里复制第二份噪声词表
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const PLAN_CANDIDATES = [
  'docs/鲁班锁-入库开关真生效实施方案.md',
  'docs/历史方案/鲁班锁-入库开关真生效实施方案.md',
];
const PLAN_REL = PLAN_CANDIDATES.find(function (p) { return fs.existsSync(path.join(ROOT, p)); }) || PLAN_CANDIDATES[0];
const CRASH_REL = 'content/js/tenonrailCrashLog.js';
const BEHAVIOR_REL = 'docs/鲁班锁-行为表.md';
const LIB_REL = 'scripts/lib/tenonrail-probe-contract.cjs';
const SEEK_REL = 'content/player-shell/nativePlaylistSeekHit.js';
const SWITCH_REL = 'regression/local/persist-switch.cjs';
const CRASH_DIR = 'content/js';
const SHELL_DIR = 'content/player-shell';
const FORBIDS = [
  '!/if \\(!item\\.extra\\.persist\\) \\{/',
  '!/if \\(item\\.extra\\.persist\\) \\{/',
  '!/persist === false[\\s\\S]{0,40}persistConsole/',
  "!/'ok ok-ui ok-store boot-sweep/.test\\(/",
];
const phase = 'after';

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function exists(rel) { return fs.existsSync(path.join(ROOT, String(rel).replace(/\//g, path.sep))); }


/** 声明面真值：逐处过本地包装层，算出「写了 false」与「走得到门」两笔账（判据口径不参与） */
function resolveDeclarations(would) {
  const files = [];
  [CRASH_DIR, SHELL_DIR].forEach(function (dir) {
    (function walk(rel) {
      const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) return;
      fs.readdirSync(abs, { withFileTypes: true }).forEach(function (e) {
        const rr = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) walk(rr);
        else if (/\.js$/.test(e.name)) files.push(rr);
      });
    })(dir);
  });
  const out = { declared: 0, reach: 0, would: 0, overwritten: 0, reasons: {} };
  files.forEach(function (rel) {
    const src = read(rel).split(/\r?\n/);
    src.forEach(function (ln, i) {
      if (!/persist:\s*false/.test(ln) || /^\s*(\/\/|\*|\/\*)/.test(ln)) return;
      out.declared += 1;
      let fn = '';
      for (let k = i; k >= Math.max(0, i - 8); k--) {
        const m = src[k].match(/([A-Za-z_$][\w$]*)\s*\(\s*['{]/);
        if (m) { fn = m[1]; break; }
      }
      let body = '';
      if (fn) {
        for (let j = 0; j < src.length; j++) {
          if (src[j].indexOf('function ' + fn + '(') >= 0) { body = src.slice(j, j + 16).join('\n'); break; }
        }
      }
      if (/extra\.persist\s*=\s*extra\.reason/.test(body)) { out.overwritten += 1; return; }
      out.reach += 1;
      const reason = (src.slice(Math.max(0, i - 8), i + 5).join(' ').match(/reason\s*[:=]\s*'([a-z0-9][\w.-]*)'/) || [, 'fail'])[1];
      if (would(reason)) { out.would += 1; out.reasons[reason] = 1; }
    });
  });
  out.uniqueWould = Object.keys(out.reasons).length;
  return out;
}
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const crash = read(CRASH_REL);
  const behavior = read(BEHAVIOR_REL);
  const lib = read(LIB_REL);
  const seek = read(SEEK_REL);
  const own = read(SWITCH_REL);

  // ---- 运行时实测的现网总体（不写死常量）----
  const c = require(path.join(ROOT, LIB_REL));
  const contracts = c.extractProbeContracts(ROOT);
  const declared = contracts.filter(function (r) { return r.persist === 'false'; });
  const declaredReasons = {};
  declared.forEach(function (r) { declaredReasons[r.reason] = 1; });
  const stillInTable = declared.filter(function (r) { return c.wouldPersist(ROOT, r.reason); });
  const stillReasons = {};
  stillInTable.forEach(function (r) { stillReasons[r.reason] = 1; });
  const stillCount = Object.keys(stillReasons).length;
  const audit = require(path.join(ROOT, 'scripts/tenonrail-probe-contract-audit.cjs'));
  const decl = resolveDeclarations(function (r) { return c.wouldPersist(ROOT, r); });

  // ---- 契约：任何时候都得是真的 ----
  pass('契约：方案在盘且产品清单点名崩溃件', /入库开关真生效/.test(plan) && /本刀产品文件清单：content\/js\/tenonrailCrashLog\.js/.test(plan));
  pass('契约：声明面真值（逐处 grep 级）17 处上下，少到没有面就撤本刀', decl.declared >= 15);
  pass('契约：走得到落库入口的声明（过本地包装层后）占多数', decl.reach >= 12 && decl.overwritten >= 1 && decl.reach + decl.overwritten === decl.declared);
  pass('契约：声明里今天确实还有会入库的（唯一 reason 数 >5，其余已被名单或早退挡住）', decl.would >= 8 && decl.uniqueWould > 5);
  pass('契约：本地包装层无条件重算该字段的点位数（本刀不认领，只登记）', decl.overwritten === 3);
  pass('契约：崩溃件的落库入口与 console 入口是两枝（不得合并成一条门）',
    /function persist\(item\) \{/.test(crash) && /function persistConsole\(item\) \{/.test(crash));
  pass('契约：obsKnownOff 早退在落库入口之内（门的位置锚点存在）', /if \(obsKnownOff\(\)\) \{/.test(crash));
  pass('契约：follow 通道兜底枝最终仍调 persist（一处门覆盖三通道）',
    /function postFollowProbe\(probeId, extra, packed\) \{/.test(crash) && /persist\(packed\)/.test(crash));
  pass('契约：噪声词表唯一住在崩溃件，PHP 孪生仍与它一致（判据只转调）',
    /'ok ok-ui ok-store boot-sweep/.test(crash) && (function () { const d = c.noiseTwinDrift(ROOT); return d.ok; })());
  pass('契约：行为表那一行已写单例语义（合同源在，本刀只补全局）', /persist: false/.test(behavior));
  pass('契约：崩溃件已在质检域且有带 why 的豁免（登记面零动作）', (function () {
    const m = require(path.join(ROOT, 'scripts/lib/tenonrail-qa-path-map.cjs'));
    const map = m.loadPathMap(ROOT);
    return m.mustMapRel(CRASH_REL, map) && m.domainsFor(CRASH_REL, map).length > 0
      && m.isExemptFile(m.canonicalProductRel(CRASH_REL), m.loadExempt(ROOT))
      && m.exemptWhyFor(CRASH_REL, ROOT).length > 0;
  })());
  pass('契约：本刀不碰他窗在途注册面（run.cjs 不在闸清单里）', (function () {
    const mm = plan.match(/本刀闸\/规范文件清单：([^\n]+)/);
    return !!mm && mm[1].indexOf('regression/run.cjs') < 0;
  })());

  // ---- 反锁镜像：四处同形 + 任何时候都不许出现在执行格/判据里 ----
  pass('L2 禁旧：把没写字段也当 false（全部探针静默）',
    !/if \(!item\.extra\.persist\) \{/.test(crash + lib + read('scripts/tenonrail-correctness-scan.cjs')));
  pass('L2 禁旧：真值反用（persist 为 true 反而拦）',
    !/if \(item\.extra\.persist\) \{/.test(crash + lib));
  pass('L2 禁旧：门越界拦 console 通道',
    !/persist === false[\s\S]{0,40}persistConsole/.test(crash));
  pass('L2 禁旧：在判据件里复制第二份噪声词表',
      [lib, read('scripts/tenonrail-probe-contract-audit.cjs'), read('scripts/tenonrail-correctness-scan.cjs')].join(String.fromCharCode(10)).indexOf('ok-store boot-sweep/.test(') < 0);
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) {
      const body = t.slice(2, t.length - 1);
      return plan.indexOf(t) >= 0 && own.indexOf(body) >= 0;
    }));

  // ---- 目标态断言：三态位 ----
  if (phase === 'before') {
    pass('目标负锁：落库入口今天读不到那个字段（现绿＝本刀还没开工）',
      !/extra\.persist/.test(crash));
    pass('目标负锁：判据只认带 reason 字面的行，声明面比它宽（补齐属刀 B）', declared.length < decl.declared);
    pass('目标负锁：判据今天不看字段（三参形态）',
      /function persistRoute\(root, reason, probe\) \{/.test(lib) && !/persistField/.test(lib));
    pass('目标负锁：榜今天仍把声明不入库的 reason 排在里面',
      (function () {
        const persisted = audit.rankSuccessPersisted();
        return persisted.some(function (r) { return stillReasons[r.reason]; });
      })());
  } else {
    pass('门装在唯一落库入口，且在 enrich 之前',
      (function () {
        const i = crash.indexOf('function persist(item) {');
        const body = crash.slice(i, crash.indexOf('\n    }', i));
        return /extra\.persist/.test(body) && /=== false/.test(body)
          && body.indexOf('extra.persist') < body.indexOf('enrich(item)');
      })());
    pass('判据跟着执行格改：persistRoute 读字段参',
      /function persistRoute\(root, reason, probe, persistField\) \{/.test(lib));
    pass('字段读不到按未声明（不许默认拦掉），名单层结论不变',
      c.persistRoute(ROOT, 'seek-stale-exp', 'native-play.cut', '') === '崩溃表'
        && c.persistRoute(ROOT, 'seek-stale-exp', 'native-play.cut', 'false') === '不入库'
        && c.persistRoute(ROOT, 'ok', 'random.page', 'false') === '不入库');
    pass('榜里声明不入库的 reason 全部退场（门生效的直接可证伪面）',
      (function () {
        const persisted = audit.rankSuccessPersisted();
        return persisted.every(function (r) { return !stillReasons[r.reason]; });
      })());
    pass('考卷乙组翻转：seek-stale-exp 判「已修成立」',
      (function () {
        const sc = require(path.join(ROOT, 'scripts/tenonrail-correctness-scan.cjs'));
        const rc = sc.recallAgainstKnown(sc.buildRows({ net: null, netAbsent: '套件离线核卷' }), { net: null });
        const row = rc.filter(function (r) { return r.项 === 'seek-stale-exp 仍入库'; })[0];
        return !!row && row.判定 === '已修成立';
      })());
    pass('行为表写了全局一句（不再是单例），且没被改成第二条门',
      /入库开关/.test(behavior));
    pass('门只此一处：console 与 follow 两枝都不得自己判字段（保持锁）',
      !/extra\.persist/.test(crash.slice(crash.indexOf('function persistConsole(item) {'))) && !/extra\.persist/.test(crash.slice(crash.indexOf('function postFollowProbe(probeId, extra, packed) {'), crash.indexOf('function isPageAsImageUrl')))
      );
  }

  // ---- 动作字面（§4.2-174：套件正文须同时含完整相对路径与朴素动作字面）----
  ['persist', '入库开关', 'persist-switch', 'persistRoute', 'seek-stale-exp', 'rankSuccessPersisted',
    'obsKnownOff', 'postFollowProbe', 'persistConsole(item)', 'wouldPersist', '判据缺席', 'persist: false',
    'content/js/tenonrailCrashLog.js', 'docs/鲁班锁-行为表.md', 'regression/local/persist-switch.cjs',
    'scripts/lib/tenonrail-probe-contract.cjs'].forEach(function (tok) {
    pass('act ' + tok, own.indexOf(tok) >= 0);
  });

  if (!ok) return { ok: false, lines: lines.concat(['persist-switch FAIL']) };
  lines.push('persist-switch suite OK（声明面 ' + decl.declared + ' 处 / 到门 ' + decl.reach + ' 处 / 今天真入库 ' + decl.would + ' 处、唯一 reason ' + decl.uniqueWould + ' 个 / 被包装层覆盖 ' + decl.overwritten + ' 处；判据现口径认到 reason 的声明点 ' + declared.length + ' 处）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'persist-switch', run: run, phase: phase, FORBIDS: FORBIDS };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
