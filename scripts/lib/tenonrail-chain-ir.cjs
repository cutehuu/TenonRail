'use strict';
/**
 * 鲁班锁 · 鲁班锁机器交接链 IR（chain IR，2026-12-06）
 *
 * 病：机器之间的交接（写稿→落刀→发版→修红）过去是「用户逐条下命令串起来的」，
 *     没有一份声明 A→B→C 的 chain IR。分流层（console-intents）只管「一句话落到哪台机器」，
 *     机器之间怎么交接没人声明，改一处交接要翻好几台机器。
 *
 * 产生端正解：交接从本件这一份权威声明派生——
 *   CHAIN：每段 { id, title, machine, to, onFailure, resume, handoff }；
 *   机器字段是 scripts/ 下的 cjs 文件名（无扩展名）。
 * 本件只读派生、只验一致性（机器文件在不在、指向的段存不存在），不写盘、不调机器。
 * （放在本件而非 regression/manifests 的 JSON：manifests 是账本，只许各自工具 --write，
 *   chain 没有独立写工具；本件即它的单一真相源。）
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

const CHAIN = [
  { id:'debug', title:'排障', machine:'tenonrail-daily-debug', to:'draft', handoff:'症状、可复核根因、产品原文及写稿受理号' },
  { id:'draft', title:'写稿', machine:'tenonrail-draft-machine', to:'cut', onFailure:'evolve', handoff:'同任务当前稿及写完门凭据' },
  { id:'cut', title:'落刀', machine:'tenonrail-kickoff-cut', to:'release', onFailure:'evolve', handoff:'原稿、产品提交、守卫及刀测，内测授权独立核实' },
  { id:'release', title:'发版', machine:'tenonrail-release-auto', to:null, onFailure:'redfix', handoff:'成功须有同轮入库归档和线上读回。外部结果未知先核对' },
  { id:'redfix', title:'整轮修红', machine:'tenonrail-evolution-machine', to:'release', handoff:'收齐红、停止外发、逐项复验并核实同一产品后才续发' },
  { id:'evolve', title:'修机', machine:'tenonrail-evolution-machine', to:null, resume:['draft','cut'], handoff:'修复自证后按原任务重写。已落刀只续验收' },
];

/** 纯函数：校链（段 id 唯一、machine 有值、to 指向存在的段、成功终点、失败归路）。 */
function validate(chain) {
  const segs = (chain || CHAIN);
  const fails = [];
  const ids = {};
  segs.forEach(function (seg) {
    if (!seg || !seg.id) { fails.push('段缺 id'); return; }
    if (!seg.machine) fails.push('段 ' + seg.id + ' 缺 machine');
    if (ids[seg.id]) fails.push('段 id 重复：' + seg.id);
    ids[seg.id] = 1;
  });
  segs.forEach(function (seg) {
    if (seg && seg.to && !ids[seg.to]) fails.push('段 ' + seg.id + ' 指向不存在的段：' + seg.to);
  });
  for (const seg of segs) for (const next of [seg?.onFailure,...(seg?.resume || [])].filter(Boolean))
    if (!ids[next]) fails.push('断点指向未知阶段 '+next);
  if (!segs.length) fails.push('链为空');
  return fails;
}

function machineExists(root, machine) {
  if (!machine) return false;
  return fs.existsSync(path.join(root || ROOT, 'scripts/' + String(machine) + '.cjs'));
}

function describe(chain) {
  return ((chain || CHAIN) || []).map(function (seg) {
    return seg.title + '（' + seg.machine + '）' + (seg.to ? ' → ' + seg.to : seg.resume ? ' → '+seg.resume.join(' / ') : '（成功终点）')
      + (seg.onFailure ? '，失败 → '+seg.onFailure : '') + '。' + (seg.handoff || '');
  });
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('链段数 ≥ 4', CHAIN.length >= 4);
  ck('链校验无 fail', validate(CHAIN).length === 0);
  ck('每段 machine 文件真实存在', CHAIN.every(function (s) { return machineExists(ROOT, s.machine); }));
  ck('交付链在成功时终止，失败分别回到修机和整轮修红', (function () {
    const byId = {};
    CHAIN.forEach(function (s) { byId[s.id] = s; });
    return byId.debug.to==='draft' && byId.draft.to==='cut' && byId.cut.to==='release'
      && !byId.release.to && byId.release.onFailure==='redfix' && byId.redfix.to==='release'
      && byId.cut.onFailure==='evolve' && byId.draft.onFailure==='evolve'
      && validate([...CHAIN,{id:'bad',machine:'none',onFailure:'unknown'}]).length>0;
  })());
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}

module.exports = { CHAIN: CHAIN, validate: validate, machineExists: machineExists, describe: describe, selfCheck: selfCheck };

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[chain-IR] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const fails = validate(CHAIN);
  console.log(JSON.stringify({ ok: fails.length === 0, fails: fails, chain: describe(CHAIN) }, null, 2));
}
