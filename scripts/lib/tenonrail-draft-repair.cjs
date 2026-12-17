#!/usr/bin/env node
'use strict';
/**
 * 写稿机 · 修稿能力（2026-11-25，主人令）
 *
 * 病：唯一入口 --ask 只会"接着补槽"（fill/deliver），遇到历史遗留稿（被手写改过／行漂移／
 *     开刀状态误改／空稿／缺格／写偏／改想法）就卡死，agent 被迫学内部件命令——违背唯一入口。
 * 治：本 lib 在唯一入口内部做「稿况诊断 + 机械修复编排」：
 *     已有底层能力（--renew 重钉）自动做；其余如实回问或报"待底层能力"，**不造参数、不假修**。
 *
 * 诚实边界：九类里只有 drift/line-drift 有现成机械修复（--renew --write）。
 *   empty/state-conflict/lack-cell 需要新底层命令（seed 只新建不覆盖、fill 无复原旗标）——
 *   本轮 diagnose 如实识别并回问，不假装修好；后续逐类补底层能力。
 *   rewrite/add-knife 是语义决策，机器不编，回问事实。
 *
 * 铁律：不改正文槽（fill 职责）、不开刀、不碰产品件、不退化出新对外命令。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const MACHINE = path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs');

function sh(args, opts) {
  const r = cp.spawnSync(process.execPath, [MACHINE].concat(args), Object.assign({
    cwd: ROOT, encoding: 'utf8', timeout: 600000, maxBuffer: 16 * 1024 * 1024,
  }, opts || {}));
  return { status: r.status == null ? 1 : r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}
function parseJson(out) {
  const i = String(out || '').indexOf('{');
  if (i < 0) return null;
  try { return JSON.parse(String(out).slice(i)); } catch (e) { return null; }
}
/** 九类稿况诊断（机读）。只诊断不改盘。 */
function diagnose(planRel, opts) {
  const o = opts || {};
  const abs = path.join(ROOT, planRel);
  if (!fs.existsSync(abs)) return { ok: false, why: '稿不在盘：' + planRel, symptoms: [] };
  const src = String(fs.readFileSync(abs, 'utf8'));
  /* fast 模式：夹具/判据用纯文本诊断，不 spawn 写稿机（写稿机单次启动分钟级）。
     真实修稿仍走完整 check/renew，不省证据。 */
  const chk = o.fast ? {} : (parseJson(sh(['--check', planRel]).out) || {});
  const ren = o.fast ? {} : (parseJson(sh(['--renew', planRel]).out) || {});
  const ledger = require('./tenonrail-machine-ledger.cjs').readLedger()
    .filter(function (r) { return r && r.path === planRel && r.action === 'seed'; });
  /* 2026-11-26 修正：state-conflict 原判据依赖 _机器写账 里该稿的 seed 行，
     真稿（写稿机 seed、kickoff 开刀）账里未必有这一行（实测 seed 行=0）⇒ 漏判，
     人只能手改状态行。改为直接看文首状态：非"未开刀"且非"已交付"就是开刀半截态。 */

  /* 空稿判定按体裁：总图纸/收口图纸没有甲乙节是体裁决定，不是空稿；
     用「有标题 + 有实质节（任意 ## 节带表格或正文行）」判。 */
  const hasTitle = /^#\s+/m.test(src);
  const hasBody = /^##\s+.+/m.test(src) && src.split(/\r?\n/).filter(function (l) {
    return /^\|/.test(l) || (/^-\s+/.test(l) && l.length > 6) || /^\S.{12,}$/.test(l);
  }).length >= 3;
  const empty = !hasTitle || !hasBody;
  const drift = !!(chk.drift && chk.drift.ok === false && chk.drift.known === true);
  const lineDrift = Number((ren.before || {}).drift || 0) > 0;
  const stale = Number((ren.before || {}).staleCite || 0) > 0;
  const ambiguous = Number((ren.before || {}).ambiguous || 0) > 0 || (ren.manual || []).length > 0;
  const m = /^状态：\s*(\S+)/m.exec(src);
  const face = m ? m[1] : '';
  /* 状态字面即事实：非"未开刀"且非"已交付"就是开刀半截态，不再依赖账里有无 seed 行。 */
  const stateConflict = !!face && face !== '未开刀' && face !== '已交付';
  const needHeads = ['甲', '已拍板', '乙'];
  const missingHeads = needHeads.filter(function (h) { return !new RegExp('^##\\s+' + h, 'm').test(src); });
  const isMaster = /体裁：总图纸/.test(src);
  const missingGrid = isMaster ? !/^##\s+分格表/m.test(src) && !/收口：是/.test(src) : false;
  const lackCell = (missingHeads.length > 0 || missingGrid) && !empty;
  const ask = String(o.ask || '');

  const symptoms = [];
  if (drift) symptoms.push({ id: 'drift', kind: 'mechanical', ready: true, how: '--renew --write 重钉锚点' });
  if (lineDrift) symptoms.push({ id: 'line-drift', kind: 'mechanical', ready: true, how: '行号重钉（--renew --write）' });
  if (stale || ambiguous) symptoms.push({ id: 'ambiguous-cite', kind: 'ask', ready: false, how: '引文多处命中/失效，不猜，回问' });
  /* 2026-11-27 补欠账（上次报告"本次未做"的 --seed --repair）：空稿/缺格现在有底层能力——
     tenonrail-draft-repair-shell.cjs 调 plan-gate --shell 补缺失 ## 节，已有节一字不动。 */
  if (empty) symptoms.push({ id: 'empty', kind: 'mechanical', ready: true,
    how: '空稿补骨架：tenonrail-draft-repair-shell 补缺失节（已有节不动）' });
  /* 2026-11-26：状态复原能力已落地（lib/tenonrail-draft-repair-state.cjs）——
     只在产品件未落时回退"已开刀→未开刀"，产品件已落则拒（防掩错误）。 */
  if (stateConflict) symptoms.push({ id: 'state-conflict', kind: 'mechanical', ready: true,
    how: '状态复原：产品件未落时回退已开刀→未开刀（tenonrail-draft-repair-state），已落则拒' });
  if (lackCell) symptoms.push({ id: 'lack-cell', kind: 'mechanical', ready: true,
    how: '缺格补骨架：tenonrail-draft-repair-shell 补缺失节（已有节不动）' });
  if (/写偏|写错|不对|改成|换成|改用|不要原方案|另一种实现|改想法/.test(ask)) {
    symptoms.push({ id: 'rewrite', kind: 'ask', ready: false, how: '改想法/写偏：不覆盖旧正文，回问事实或新起版本稿' });
  }
  if (/加.{0,2}刀|改刀|加一格|新增.*格/.test(ask)) {
    symptoms.push({ id: 'add-knife', kind: 'ask', ready: false, how: '加刀改刀：回问刀心语义' });
  }
  return { ok: true, plan: planRel, isMaster: isMaster, symptoms: symptoms,
    check: { verdict: chk.verdict || '', drift: !!drift },
    renew: { before: ren.before || {}, edits: (ren.edits || []).length, manual: (ren.manual || []).length },
    lastSeed: ledger.length ? { at: ledger[ledger.length - 1].at, action: ledger[ledger.length - 1].action } : null };
}

/**
 * 机械修复 + 如实回问。opts.apply=true 才落盘。
 * ready=false 的项一律进 asked（含"待底层能力"），绝不假装修好。
 */
function repair(planRel, ask, opts) {
  const o = opts || {};
  if(o.apply){
    const grant=require('./tenonrail-console-gate.cjs').verifyDraftRepair(ROOT,planRel);
    if(!grant.ok) return {ok:false,why:grant.why,fixed:[],asked:[],stages:[]};
    planRel=grant.rel;
  }
  const d = diagnose(planRel, { ask: ask, fast: !!o.fast });
  if (!d.ok) return { ok: false, why: d.why, fixed: [], asked: [], stages: [] };
  const stages = [];
  const fixed = [];
  const asked = [];
  d.symptoms.forEach(function (s) {
    if (!s.ready) { asked.push(s); stages.push(s.id + '=ask'); return; }
    if (!o.apply) { stages.push(s.id + '=dry'); return; }
    /* 状态复原走专用零件（只改状态行、产品件已落则拒），其余机械修复走 --renew。 */
    const ok = s.id === 'state-conflict'
      ? (function () {
        const rs = require('./tenonrail-draft-repair-state.cjs');
        return rs.repairState(planRel, { why: '修稿机机械修复：开刀未落状态复原' }).ok === true;
      })()
      : (s.id === 'empty' || s.id === 'lack-cell')
        ? (function () {
          const rsh = require('./tenonrail-draft-repair-shell.cjs');
          return rsh.repairShell(planRel, { apply: true, genre: o.genre }).ok === true;
        })()
        : (function () { const r = sh(['--renew', planRel, '--write']); return r && r.status === 0; })();
    stages.push(s.id + '=' + (ok ? 'ok' : 'fail'));
    if (ok) fixed.push(s.id);
    else asked.push({ id: s.id, kind: 'ask', ready: false,
      how: '机械修复没过：' + (s.id === 'state-conflict' ? '产品件可能已落或状态非已开刀' : '重钉未过') });
  });
  return { ok: true, fixed: fixed, asked: asked, stages: stages, symptoms: d.symptoms };
}

module.exports = { ROOT: ROOT, diagnose: diagnose, repair: repair, sh: sh, parseJson: parseJson };

if (require.main === module) {
  const argv = process.argv.slice(2);
  /* 2026-11-26：补 --self-check——原来无参会把空串当稿路径读目录崩 EISDIR，
     施工口拿不到自证命令（遇红先修机器的反例）。 */
  if (argv.indexOf('--self-check') >= 0) {
    const rs = require('./tenonrail-draft-repair-state.cjs');
    const ok = rs.selfCheck().ok;
    console.log('[修稿机] 状态复原自检 ' + (ok ? '全绿' : '有红'));
    process.exit(ok ? 0 : 1);
  }
  const plan = argv[0] || '';
  const ask = (argv.filter(function (a) { return a.indexOf('--ask=') === 0; })[0] || '').slice(6);
  const apply = argv.indexOf('--apply') >= 0;
  if (apply) {console.error('[BLOCKED] 请经中控写稿点名已有稿，修稿零件的直接调用只提供诊断');process.exit(7);}
  if (argv.indexOf('--diagnose') >= 0) {
    console.log(JSON.stringify(diagnose(plan, { ask: ask }), null, 2));
  } else {
    console.log(JSON.stringify(repair(plan, ask, { apply: apply }), null, 2));
  }
  process.exit(0);
}
