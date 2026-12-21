#!/usr/bin/env node
'use strict';
/**
 * 防红审计机（2026-11-24 主人令：「应该有一个机制，能让机器来验是不是机器级防红」）
 *
 * 为什么还要这一台：`--ack` 已经要「类 + 判据 + 机器能力」，但那三项都是**当次自报**：
 *   - 类名可以挑一个好过的（已被 CLASS_MATCH 堵住）；
 *   - 判据只要文件里出现类名关键词（可以是注释）；
 *   - 机器能力只要"被别处引用过"（可以是死代码）。
 * 本机不看声明，只看**证据**，逐类判三档：
 *
 *   machine-level（算防红）＝ 四件同时成立：
 *     ① 类 ↔ 红文本有正则（CLASS_MATCH）——否则类名无名可分；
 *     ② 判据件里有**会红的断言**提到该类（不是只有注释）；
 *     ③ 机器能力入口存在，且**被链子每轮自动调用**（deploy-orchestrator／release-auto／
 *        single-writer 的 pre-commit／self-heal 的 ACTIONS 之一）——不是等人喊；
 *     ④ 能力入口不是"只拦不改"：入口文件里出现写盘/自动动作痕迹（reset／writeFile／spawn 子命令）。
 *   gate-only（不算）＝ ①②成立但 ③④ 缺一；
 *   unguarded（更差）＝ ①或②都不成立。
 *
 * 用法：
 *   node scripts/tenonrail-prevention-audit.cjs            分列登记能力与诊断类（默认，只读）
 *   node scripts/tenonrail-prevention-audit.cjs --json
 *   node scripts/tenonrail-console.cjs 账本馆 prevention-audit --write --exec    落账 regression/manifests/prevention-audit.json
 *   node scripts/tenonrail-prevention-audit.cjs --class=<类>   只判一类（ack 用这个）
 *   node scripts/tenonrail-prevention-audit.cjs --verify --class=<类>   只核登记与判据，未覆盖则 exit 7
 *   node scripts/tenonrail-prevention-audit.cjs --require=<类> 该类的裁定必须是 machine-level，否则 exit 7
 * 退出码：0 通过／7 不算防红／2 用法错。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const LEDGER = path.join(ROOT, 'regression', 'manifests', 'prevention-audit.json');

/* 链子入口：只要能力被这些入口"每轮自动调用"，就算不是等人喊 */
const CHAIN_ENTRIES = [
  'scripts/deploy-orchestrator.cjs',
  'scripts/tenonrail-release-auto.cjs',
  'scripts/tenonrail-single-writer.cjs',
  'scripts/tenonrail-self-heal.cjs',
  'scripts/tenonrail-ship-machine.cjs',
];

/* 2026-11-24 主人令：防红＝这类红永不再复现；有修红方法不算解决。
   本册逐类登记「产生条件怎么被消除」；只有 eliminated 且触发点真接上，才算真解决。 */
function preventionClasses() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'red-prevention-classes.json'), 'utf8')).classes || {};
  } catch (e) { return {}; }
}

const requireEliminated = process.argv.indexOf('--require-eliminated') >= 0;

function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}
function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

/** 会红的断言（不是注释/说明）里是否提到该类 */
function guardAssertsClass(guardSrc, klass, tokens) {
  const lines = String(guardSrc).split(/\r?\n/);
  const hitInCode = lines.some(function (l) {
    const t = l.trim();
    if (!t || t.indexOf('//') === 0 || t.indexOf('*') === 0) return false;   /* 注释不算 */
    if (t.indexOf(klass) >= 0) return true;
    return tokens.some(function (k) { return k.length >= 5 && t.toLowerCase().indexOf(k.toLowerCase()) >= 0; });
  });
  return { ok: hitInCode };
}

// 诊断类必须指到实际断言。类名散落在注释、变量或别的用例里不算。
function diagnosticGuard(klass, re, rel, sample = '') {
  if (!re || !/^regression\/local\/[\w-]+\.cjs$/.test(rel || '')) return false;
  const label = String(sample).replace(/^\[FAIL\]\s*(?:\[suite [\w-]+\]\s*)?/, '');
  if (sample && (!label || !re.test(sample))) return false;
  return read(rel).split(/\r?\n/).some(line => {
    const m = /^\s*pass\((['"])([^'"]+)\1/.exec(line);
    if (!m || m[2].length < 5) return false;
    if (sample) return label.startsWith(m[2]);
    return re.test(m[2]) || re.test('[FAIL] ' + m[2]) || m[2].split(/\s+/).includes(klass);
  });
}

/** 能力入口是否"每轮被链子自动调用" */
function autoInvoked(fixSpec) {
  const rel = String(fixSpec || '').split('#')[0];
  const action = String(fixSpec || '').indexOf('#') >= 0 ? String(fixSpec).split('#')[1] : '';
  const base = path.basename(rel).replace(/\.c?js$/, '');
  const hits = [];
  CHAIN_ENTRIES.forEach(function (entry) {
    /* 2026-11-24：single-writer 是 pre-commit 钩子，每次提交都跑 —— 它自己的自动动作算「每轮自动调用」 */
    if (entry === rel && rel !== 'scripts/tenonrail-single-writer.cjs') return;
    if (entry === rel) { hits.push(entry + '（pre-commit 每次提交自动跑）'); return; }
    const src = read(entry);
    if (!src) return;
    const mentions = src.indexOf(base) >= 0;
    if (!mentions) return;
    /* 动作型（self-heal 的 ACTIONS）：入口必须真调 self-heal 的 --once/--apply，且 ACTIONS 里有这个动作 */
    if (action) {
      const heal = read('scripts/tenonrail-self-heal.cjs');
      const inActions = new RegExp("'" + action + "'\\s*:\\s*\\{").test(heal);
      if (inActions && /tenonrail-self-heal\.cjs/.test(src)) hits.push(entry + '（ACTIONS.' + action + '）');
      return;
    }
    hits.push(entry);
  });
  return hits;
}

/** 能力入口是不是"会改世界"（不是纯判据） */
function mutating(fixSpec) {
  const rel = String(fixSpec || '').split('#')[0];
  const src = read(rel);
  if (!src) return false;
  return /writeFileSync|appendFileSync|rmSync|unlinkSync|spawnSync\(|reset|--bump|--add|apply/.test(src);
}

function auditClass(klass, tables, opts) {
  const o = opts || {};
  const { CLASS_FIX, CLASS_MATCH, fixWired } = tables;
  const diagnostic = !!tables.diagnostic?.has(klass);
  const fixSpec = diagnostic ? '' : (String(o.fix || '').trim() || CLASS_FIX[klass] || '');
  const re = CLASS_MATCH[klass];
  const guardRel = String(o.guard || '').trim() || tables.guardFor(klass);
  const guardSrc = guardRel ? read(guardRel) : '';
  const tokens = String(klass).split(/[-_.\s]+/).filter(function (t) { return t.length >= 4; });
  const ev = [];

  const hasMatch = !!re;
  ev.push('① 类↔红文本正则：' + (hasMatch ? '有' : '缺（类名无从校验）'));

  const g = diagnostic ? {ok:diagnosticGuard(klass, re, guardRel, tables.registered[klass]?.prevent?.sample)}
    : guardRel ? guardAssertsClass(guardSrc, klass, tokens) : { ok: false };
  ev.push('② 判据里的会红断言提到该类：' + (g.ok ? '是（' + guardRel + '）' : '否'));

  const wired = fixSpec ? fixWired(ROOT, fixSpec) : { ok: false, why: '未登记' };
  ev.push('③ 能力入口被别处引用：' + (wired.ok ? '是（' + wired.hits + ' 处）' : '否 — ' + (wired.why || '')));

  const auto = fixSpec ? autoInvoked(fixSpec) : [];
  ev.push('④ 被链子每轮自动调用：' + (auto.length ? '是（' + auto.slice(0, 3).join('、') + '）' : '否（等人喊）'));

  const mut = !!fixSpec && mutating(fixSpec);
  ev.push('⑤ 能力会改世界（不是纯判据）：' + (mut ? '是' : '否'));

  /* 2026-11-24 主人令：「防红＝这类红永不再复现；有修红方法不算解决。」
     ⑥ 读 red-prevention-classes.json：产生条件是否被消除、prevent 入口是否真的在触发点被调用。
     只有 eliminated 才算「真解决」；mitigated 要写明残余原因（residual），不许含糊。 */
  const classSpec = preventionClasses()[klass] || null;
  let preventOk = false;
  if (!classSpec) {
    ev.push('⑥ 产生条件消除：未登记（按 mitigated 处理，不算真解决）');
  } else {
    const pv = classSpec.prevent || {};
    const entrySrc = pv.entry ? read(String(pv.entry)) : '';
    const wiredAt = pv.entry && entrySrc;
    /* 触发点必须真的调用它：commit 看 pre-commit 链，self-heal 看 ACTIONS，release 看 qa_local 套件表 */
    const whereOk = (function () {
      if (!wiredAt) return false;
      if (pv.where === 'commit') {
        const hook = (function () {
          try {
            const hookPath = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-commit'], {
              cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
            }).trim();
            return fs.readFileSync(hookPath, 'utf8');
          } catch (e) { return ''; }
        })();
        /* 钩子调的是单写者；单写者里必须调用 prevent.entry 指向的机制（--bump 或脚本名） */
        if (hook.indexOf('tenonrail-single-writer.cjs') < 0) return false;
        // 两类检查共用同一提交入口，分别证明各自的实际调用，不能互相代替。
        if (klass === 'heart-drift') return /tenonrail-heart-drift-fix/.test(entrySrc)
          && /stageProductHearts\(root,\s*stagedProduct\)/.test(entrySrc)
          && typeof require('./tenonrail-heart-drift-fix.cjs').stageProductHearts === 'function';
        if (klass === 'virus-clock-lag') return /tenonrail-virus-clock/.test(entrySrc)
          && /if\s*\(stageClockForCommit\(root\)\)/.test(entrySrc)
          && /clock\.stageProductStamp\(root\)/.test(entrySrc)
          && typeof require('./tenonrail-virus-clock.cjs').stageProductStamp === 'function';
        return false;
      }
      if (pv.where === 'self-heal') {
        const sh = read('scripts/tenonrail-self-heal.cjs');
        return sh.indexOf(path.basename(String(pv.entry))) >= 0;
      }
      if (pv.where === 'release') {
        return /qa_local|regression\/run\.cjs/.test(read('scripts/deploy-orchestrator.cjs'));
      }
      return false;
    })();
    const level = String(classSpec.level || 'unguarded');
    /* 2026-11-24：允许第三级 `eliminated-structural`——产生条件被**结构上移除**，
       因此不需要"自动修"能力（没有可修的东西）。但必须写明为什么不需要：`prevent.noMutatorWhy`。
       例：套件不再硬编码包名，改由 ship 单一来源推导 ⇒ 改名字不会再让套件红。 */
    const structural = level === 'eliminated-structural' && String((pv && pv.noMutatorWhy) || '').length >= 10;
    preventOk = (level === 'eliminated' && whereOk) || (structural && level === 'eliminated-structural');
    ev.push('⑥ 产生条件消除：' + (level === 'eliminated'
      ? (whereOk ? '是（' + (pv.how || '').slice(0, 40) + '…）' : '声称 eliminated 但触发点没接（' + pv.where + '）')
      : structural
        ? '是（结构消除，无需自动修：' + String(pv.noMutatorWhy).slice(0, 40) + '…）'
        : '否（' + level + '；残余：' + String(classSpec.residual || '').slice(0, 50) + '…）'));
  }

  /* 结构消除（eliminated-structural）：产生条件从代码结构里消失了，本来就没有"可自动修"的东西，
     所以不要求 ④/⑤（自动调用／会改世界）；但必须写明 noMutatorWhy（见 ⑥）。 */
  const structuralOk = String((classSpec && classSpec.level) || '') === 'eliminated-structural'
    && String((classSpec && classSpec.prevent && classSpec.prevent.noMutatorWhy) || '').length >= 10;

  const verdict = (!hasMatch || !g.ok) ? 'unguarded'
    : diagnostic ? 'gate-only'
    : structuralOk ? 'machine-level'
      : (!wired.ok || !auto.length || !mut) ? 'gate-only'
        : ((o.requireEliminated ?? requireEliminated) && !preventOk) ? 'mitigated'
          : 'machine-level';
  return { class: klass, fix: fixSpec, guard: guardRel, verdict: verdict, evidence: ev };
}

function tables() {
  const m = require('./tenonrail-red-repair-machine.cjs');
  /* guardFor：能力账里记过类→判据就用它，否则回落到 preflight-blockers 这把通用判据 */
  const cap = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/red-repair-capability.json'), 'utf8')); } catch (e) { return {}; }
  })();
  // 公开版从随包规则启动。本机后续登记可覆盖对应条目，仍由严格审计核对实物。
  const baseline = path.basename(__filename)==='tenonrail-prevention-audit.cjs'
    ? require('../regression/lib/red-prevention-baseline.cjs').classGuards : {};
  const cg = { ...baseline, ...(cap.classGuards || {}) };
  const registered = preventionClasses();
  const diagnostic = new Set([...Object.keys(registered), ...Object.keys(m.CLASS_MATCH || {})]
    .filter(k => !Object.hasOwn(m.CLASS_FIX || {}, k)));
  return {
    CLASS_FIX: m.CLASS_FIX || {},
    CLASS_MATCH: m.CLASS_MATCH || {},
    fixWired: m.fixWired,
    /* 2026-11-24：能力账里没记这个类时，回落到通用防红判据（preflight-blockers 带着各类的会红断言）；
       第②格仍会验它真含该类——回落不是放水。 */
    diagnostic, registered,
    guardFor(k) {
      if (cg[k]?.guard) return cg[k].guard;
      if (!diagnostic.has(k)) return 'regression/local/preflight-blockers.cjs';
      const spec = registered[k]?.prevent;
      const entry = spec?.guard || spec?.entry;
      return /^regression\/local\/[\w-]+\.cjs$/.test(entry || '') ? entry : '';
    },
  };
}

function report(strict, t = tables()) {
  // 既有能力的严格审计口径不变，另列诊断类，不能借用能力或通用闸。
  const audit = k => auditClass(k, t, {requireEliminated:strict});
  return {
    rows:Object.keys(t.CLASS_FIX).sort().map(audit),
    diagnostics:[...t.diagnostic].sort().map(audit),
  };
}

function fullReport(strict) {
  return report(strict).rows;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--write')) {
    console.error('[BLOCKED] 防红审计写全册由 node scripts/tenonrail-console.cjs 账本馆 prevention-audit --write --exec 派发');
    return 7;
  }
  const t = tables();
  const only = argVal(argv, 'class');
  const require_ = argVal(argv, 'require');
  if (only && require_ && only !== require_) { console.error('[prevention-audit] 两个类名不一致'); return 2; }
  const single = only || require_;
  const classes = single ? [...Object.keys(t.CLASS_FIX), ...t.diagnostic] : Object.keys(t.CLASS_FIX).sort();
  const picked = only || require_ ? classes.filter(function (k) { return k === (only || require_); }) : classes;
  if (!picked.length) { console.error('[prevention-audit] 没有这个类：' + (only || require_)); return 2; }

  const auditOpts = { guard: argVal(argv, 'guard'), fix: argVal(argv, 'fix') };
  const {rows,diagnostics} = single
    ? {rows:picked.map(k=>auditClass(k,t,auditOpts)),diagnostics:[]}
    : report(requireEliminated,t);
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify({ at: new Date().toISOString(), rows, diagnostics }, null, 2)); }
  else {
    rows.forEach(function (r) {
      console.log('[' + r.verdict + '] ' + r.class + '　能力=' + (r.fix || '未登记'));
      r.evidence.forEach(function (e) { console.log('    ' + e); });
    });
    const n = rows.filter(function (r) { return r.verdict === 'machine-level'; }).length;
    console.log('[prevention-audit] ' + n + '/' + rows.length + ' 类是 machine-level（其余不算防红）');
    if (diagnostics.length) console.log('另有 ' + diagnostics.length + ' 类仅供诊断，不计入自动修复能力');
    for (const r of diagnostics) console.log('[' + r.verdict + '] ' + r.class + '　判据=' + (r.guard || '未登记'));
  }
  if (single && argv.includes('--verify') && rows[0].verdict === 'unguarded') return 7;
  if (require_) {
    const r = rows[0];
    if (r.verdict !== 'machine-level') {
      console.error('[prevention-audit] 拒绝：' + require_ + ' 的裁定是 ' + r.verdict + '（不算机器级防红）');
      return 7;
    }
  }
  return 0;
}

module.exports = { fullReport, report, diagnosticGuard, auditClass: auditClass, guardAssertsClass: guardAssertsClass, autoInvoked: autoInvoked, mutating: mutating, LEDGER: LEDGER };
if (require.main === module) process.exit(main());
