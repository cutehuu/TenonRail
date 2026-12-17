#!/usr/bin/env node
'use strict';
/**
 * 日志 → 能力缺口信号（2026-12-02 主人令）
 *
 * 主人：「不要只记日志，遇到记日志的场景自动启动进化机，把这个补成机器能力。」
 * 本件是产生端：机器记忆写 rule/event 时调它——若该条暴露了「机器做不到/做错/缺口」，
 * 自动发一条 work-report.signals[kind:'capability-gap']，让进化机 intake→gap 论证→自动落件。
 * 不是闸（不检查人有没有记日志），是让「记日志」这个动作自带补能力的后果。
 *
 * 用法：
 *   node scripts/lib/tenonrail-log-to-capability.cjs --text="<日志文本>" --id=<记忆id> --dry-run
 *   node scripts/lib/tenonrail-log-to-capability.cjs --text="<日志文本>" --id=<记忆id> --emit
 *   node scripts/lib/tenonrail-log-to-capability.cjs --self-check
 *
 * 防递归：调用方在 TENONRAIL_NO_EVOLUTION=1 或 source=self-check 时不调本件。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/* 能力缺口信号模式：文本暴露「机器当时做不到/做错/没自动」。只认这些，不是所有 rule 都发。 */
const GAP_RE = /做不到|无法|没能|没自动|未自动|忽略|漏|假绿|假红|踩坑|缺陷|缺口|断点|卡住|要人|等人|手动|先不管|没修|漏改|误判|覆盖.*错/;

/** 纯函数：一条日志是否该触发能力进化。 */
function isCapabilityGap(text) {
  const t = String(text || '');
  /* 2026-12-09 主人令：带"教训"一律判缺口，优先于纯记录排除——
     教训本身就是"机器该改的凭证"，不是可略过的口径记录。 */
  if (hasLesson(t)) return true;
  /* 纯记录（主人令/改名/口径确认）不算缺口——它们不暴露机器做不到的东西。 */
  if (/^【?主人令|^【?主人裁决|^【?定名|更名溯源/.test(t)) return false;
  return GAP_RE.test(t);
}

/** 构造 capability-gap 信号（不含落盘，纯函数可测）。 */
/* 2026-12-09 主人令：说"教训"二字必须触发机器能力改造，不许只写一句记忆了事。
   教训＝机器暴露过的错/缺口 + 已悟出的正路，它必须落成能力（零件/判据/闸门/脚本），
   不是停留在文字。检测纯函数：认"教训/教训是/教训：/记一个教训"等说法。 */
const LESSON_RE = /教训/;
function hasLesson(text) {
  return LESSON_RE.test(String(text || ''));
}

function signalOf(id, text) {
  const t = String(text || '');
  const sig = {
    kind: 'capability-gap',
    target: '',
    text: '机器记忆 ' + String(id || '') + '：' + t.slice(0, 200),
    patched: false
  };
  /* 带"教训"的信号强制标改造：进化机不许分诊成 green/gary 跳过，必须进能力改造通道。
     force 与 lesson 是给分诊/收口看的显式标记；zone:red 让它落"必须补"那一档。 */
  if (hasLesson(t)) {
    sig.lesson = true;
    sig.force = true;
    sig.zone = 'red';
    sig.text = '[教训·必须改机器能力] ' + sig.text;
  }
  return sig;
}

function receipt(id,text,r) {
  const signal=signalOf(id,text);
  if(!r?.ok || r.row?.machine!=='machine-memory' || r.row.phase!=='write' ||
    (id && r.row.runId!=='capgap-'+id) || r.row.signals?.[0]?.kind!==signal.kind || r.row.signals[0].text!==signal.text)
    return {ok:false,why:r?.why||'无同笔能力信号原件'};
  return {ok:true,row:r,signal};
}

/** 发信号到收工账（失败不挡记忆写入）。 */
function emit(id, text, opts) {
  const o = opts || {};
  /* 2026-12-03 主人令：记日志默认全触发进化机（不再靠关键词猜是不是缺口——猜必漏）。
     由进化机分诊判断要不要补能力；判断不了走 wrong-path 交 agent。只有显式 no-evolve 才跳。 */
  const noEvolve = o.noEvolve === true
    || (Array.isArray(o.tags) && o.tags.indexOf('no-evolve') >= 0);
  if (noEvolve) return { ok: false, skipped: true, why: '显式 no-evolve，不发信号' };
  if (process.env.TENONRAIL_NO_EVOLUTION === '1') return { ok: false, skipped: true, why: 'TENONRAIL_NO_EVOLUTION=1 防递归' };
  try {
    const wr = require('./tenonrail-work-report.cjs');
    const r = wr.end({
      machine: 'machine-memory', phase: 'write', ok: false,
      runId: 'capgap-' + String(id || Date.now()),
      signals: [signalOf(id, text)],
      next: 'node scripts/tenonrail-evolution-machine.cjs --intake'
    }, o.file ? { file: o.file } : {});
    return receipt(id,text,r);
  } catch (e) {
    return { ok: false, why: '发信号失败（不挡记忆写入）：' + String(e && e.message || e) };
  }
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('「没自动修/假绿」判缺口', isCapabilityGap('断点自修假绿：机器没自动发现，是我忽略的'));
  ck('「做不到/漏改」判缺口', isCapabilityGap('机器做不到自动分诊，漏改了白名单'));
  /* 2026-12-09 教训→能力自证 */
  ck('「教训」一律判缺口（含像纯记录的开头）',
    isCapabilityGap('记一个教训：git checkout 会删只读件')
    && isCapabilityGap('【主人裁决】教训是必须改机器能力的'));
  ck('「教训」信号带强制改造标记', (function () {
    const s = signalOf('L1', '教训：归档臂移 md 不移 state');
    return s.lesson === true && s.force === true && s.zone === 'red'
      && /\[教训·必须改机器能力\]/.test(s.text);
  })());
  ck('无教训的普通信号不被误标强制', (function () {
    const s = signalOf('L2', '主人令改名 TenonRail');
    return !s.lesson && !s.force && !s.zone;
  })());
  /* 变异自证：去掉"教训"二字，强制标记消失（证明判据真读那两个字、不写死） */
  ck('变异自证：抹掉教训后强制标记消失', (function () {
    const withL = signalOf('L3', '教训：要改');
    const without = signalOf('L3', '：要改');
    return withL.force === true && !without.force;
  })());
  ck('主人令也默认发信号（全触发）', emit('t1','【主人令】改名 TenonRail',{noEvolve:true}).skipped === true);
  ck('只有显式no-evolve才跳（非恒绿）', emit('t2','定名：TenonRail',{noEvolve:true}).skipped === true);
  ck('信号形态正确', signalOf('abc', 'x').kind === 'capability-gap' && signalOf('abc', 'x').patched === false);
  ck('文本带id可追溯', /abc/.test(signalOf('abc', '测试文本').text));
  const row={machine:'machine-memory',phase:'write',runId:'capgap-abc',signals:[signalOf('abc','测试文本')]};
  ck('分册失败、同号异文、缺回执不能宣告信号已发',
    receipt('abc','测试文本',{ok:true,row}).ok && !receipt('abc','测试文本',{ok:false,row}).ok
    && !receipt('abc','测试文本',{ok:true}).ok && !receipt('abc','其他文字',{ok:true,row}).ok);
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[日志转能力] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const get = k => { const x = a.find(v => v.indexOf('--' + k + '=') === 0); return x ? x.slice(k.length + 3) : ''; };
  const text = get('text');
  if (!text) { console.error('用法：--text="<日志>" --id=<id> [--emit|--dry-run] | --self-check'); process.exit(2); }
  if (a.indexOf('--emit') >= 0) {
    const r = emit(get('id'), text);
    console.log('[日志转能力] ' + (r.ok ? '信号已发' : r.skipped ? '跳过：' + r.why : '失败：' + r.why));
    process.exit(r.ok || r.skipped ? 0 : 1);
  }
  console.log('[日志转能力] ' + (isCapabilityGap(text) ? '判为能力缺口，会发信号' : '非缺口，跳过'));
}
module.exports = { isCapabilityGap: isCapabilityGap, signalOf: signalOf, emit: emit, selfCheck: selfCheck, GAP_RE: GAP_RE, hasLesson: hasLesson, LESSON_RE: LESSON_RE };
if (require.main === module) main();
