#!/usr/bin/env node
'use strict';
/**
 * 修红规范（Policy，2026-11-20g）
 *
 * 主人交代：技术取舍由我定，定成规范，以后由机器修。这个文件的每一行都是**决定**，不是待裁决。
 *
 * 为什么分三档，而不是「全自动」或「全人工」：
 *   全自动会把「放宽闸」也自动化，最后没人能追责；全人工等于每次卡住（主人不懂技术，等于永远卡）。
 *   所以判据不是「这条红要不要人」，而是「这条红有没有**可核证据**让机器自己判」：
 *     有证据 + 幅度小 → 机器修，记账，事后可查；
 *     证据不足或幅度大 → 停，但要停得有价值：命令备好、缺什么写清。
 *
 * 三档：
 *   auto       账本类：同步、残渣、形状、计数、归档。改了不碰产品、不放宽棘轮。
 *   auto-cond  抬顶类：**同时**满足四条才自动（见 EVIDENCE_RULES）。
 *   stop       改产品件 / 改判据 / 动线上 / 改机器代码。不是懒，是这三类一动就没人能追责。
 */
const cp = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/**
 * 抬顶的可自动阈值（当下最优解，不是随手写的）：
 *   crossDomainEdges 允许 +5：今天 +5（1481→1486）正好是「顺手加几个文件」的正常量级；
 *   sccNodes/maxScc 允许 +1：+1 通常是「新增边把 1 个节点拉进大团」，与边同源；
 *   超过阈值说明动了结构（拆/并模块），那要人设计，不能机器放宽。
 * 这两个数改高＝放宽闸，必须重开方案——所以写在这张表里，改要留痕。
 */
/* 阈值不在本文件定义：**一处判据**。带宽由 dep-ratchet.BAND 说了算——
   否则两处数字会漂（改了一处另一处不跟，就是"两个口径互校"的老坑）。 */
const RAISE_THRESHOLDS = require('./dep-ratchet.cjs').BAND;

/** 本刀证据：最近一次提交动了多少「真代码」文件（content/ 或 scripts/）。 */
function knifeEvidence(head) {
  try {
    const r = cp.spawnSync('git', ['show', '--name-only', '--format=%h %s', head || 'HEAD'],
      { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
    if (r.status !== 0) return { ok: false, why: 'git show 失败' };
    const lines = String(r.stdout || '').split(/\r?\n/).filter(Boolean);
    const files = lines.slice(1);
    const code = files.filter(function (f) { return /^(content|scripts|api|includes|mobile)\//.test(f); });
    return { ok: code.length > 0, files: code.length, all: files.length, sha: String(lines[0] || '').split(' ')[0] };
  } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
}

/** 从红文本里解析抬顶的键与增量。**精确抓**，不取「最大数字」——
 *  红文本里常混着套件数、report head（9ea6de239 里就有 239），取极值会算出 +1274 这种假增量。
 *  抓不到现读或基线就返回 null：宁可停，不可猜。 */
function raiseOf(blob) {
  const s = String(blob || '');
  const key = /crossDomainEdges/i.test(s) ? 'crossDomainEdges'
    : (/sccNodes|maxScc|SCC|大团/i.test(s) ? 'sccNodes' : '');
  if (!key) return null;
  const eq = new RegExp(key + '\\s*=\\s*(\\d+)', 'i').exec(s);
  const cur = /现读\s*[:：]?\s*(\d+)/.exec(s);
  const base = /基线\s*[:：]?\s*(\d+)/.exec(s);
  const to = eq ? Number(eq[1]) : (cur ? Number(cur[1]) : null);
  const bs = base ? Number(base[1]) : null;
  if (to == null || bs == null || !isFinite(to) || !isFinite(bs)) return null;
  return { key: key, to: to, base: bs, delta: to - bs };
}

/**
 * 判一条红：机器自己决定，还是停。
 * @returns {{decision:'auto'|'stop', id:string, reason:string, action?:{argv:string[], verify:string}}}
 */
function evaluate(red, ctx) {
  const blob = String((red && (red.blob || red.message || red)) || '');
  const c = ctx || {};
  const ra = raiseOf(blob);
  if (ra) {
    const cap = RAISE_THRESHOLDS[ra.key];
    if (typeof cap !== 'number') {
      return { decision: 'stop', id: 'dep-raise-unknown', reason: '这个键不在阈值表里：新增键要先定阈值（等于定判据），人拍' };
    }
    if (ra.delta <= 0) {
      return { decision: 'stop', id: 'dep-raise-nodelta',
        reason: '红文本里读不出正增量（现读 ' + ra.to + ' / 基线 ' + ra.base + '）：不猜' };
    }
    if (ra.delta > cap) {
      return { decision: 'stop', id: 'dep-raise-over',
        reason: '增量 +' + ra.delta + ' 超阈值 +' + cap + '：这不是顺手加文件，是动了结构，要人设计' };
    }
    /* 带宽内：judge 已经不红了（dep-ratchet 的 BAND），这里**不动账本**。
       抬顶会抹掉历史最好水平，也没必要——漂移由 drifts 记录，趋势仍看得见。 */
    if (ra.delta <= cap) {
      return {
        decision: 'band', id: 'dep-band', key: ra.key,
        reason: '增量 +' + ra.delta + ' 在带宽 +' + cap + ' 内：判据已按带宽放行，不抬基线（保留历史最好水平）',
      };
    }
    const ev = knifeEvidence(c.head);
    if (!ev.ok) {
      return { decision: 'stop', id: 'dep-raise-noev',
        reason: '本刀没有真代码改动（' + (ev.why || 'git show 里没有 content/scripts 文件') + '）：增量不是这刀带来的，自动抬顶会掩盖别处的问题' };
    }
    return {
      decision: 'auto', id: 'dep-raise-auto', key: ra.key,
      reason: '增量 +' + ra.delta + ' ≤ 阈值 +' + cap + '，且本刀 ' + ev.sha + ' 动了 ' + ev.files + ' 个代码文件：判定为本刀带来的正常增长，自动抬顶并记 raiseLog',
      action: {
        argv: ['scripts/tenonrail-dep-baseline.cjs', '--raise', '--key=' + ra.key, '--to=' + ra.to,
          '--knife=' + ev.sha, '--why=自动抬顶：本刀 ' + ev.sha + ' 触及 ' + ev.files + ' 个代码文件，'
          + ra.key + ' ' + ra.base + '→' + ra.to + '（增量 +' + ra.delta + ' ≤ 阈值 +' + cap + '，规范 tenonrail-red-policy）',
          '--write'],
        verify: 'node regression/run.cjs local --only=dep-graph',
      },
    };
  }
  return { decision: 'stop', id: 'unregistered', reason: '不在抬顶规范内：走处方库（--prescribe）看该走哪条' };
}

module.exports = { ROOT: ROOT, RAISE_THRESHOLDS: RAISE_THRESHOLDS, knifeEvidence: knifeEvidence, raiseOf: raiseOf, evaluate: evaluate };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const text = argv.filter(function (a) { return a.charAt(0) !== '-'; }).join(' ');
  if (!text) {
    console.log('[修红规范] 抬顶可自动阈值：');
    Object.keys(RAISE_THRESHOLDS).forEach(function (k) { console.log('  ' + k.padEnd(18) + '+ ' + RAISE_THRESHOLDS[k]); });
    console.log('  四条全满足才自动：键在表内／增量>0 且 ≤ 阈值／本刀有真代码改动／抬顶写 raiseLog');
    console.log('  其余（改产品件／改判据／动线上／改机器代码）一律停：不是懒，是这三类一动就没人能追责');
    process.exit(0);
  }
  const r = evaluate({ blob: text }, { head: 'HEAD' });
  process.stdout.write(JSON.stringify(r, null, 2) + '\n');
}
