'use strict';
/* 防：!/maxScc: 999/（假例外不得通过）
   防：!/sccNodes: 999/（假例外不得通过）
   防：!/"revokeOwner"\s*:\s*""/（牙齿字段写成空串＝橡皮图章）
   防：!/"revokeWhen"\s*:\s*"/（回收条件只留散文、机器读不到数）
   防：!/exceptionMissing && return []/（缺文件当成通过）
   防：!/base.maxScc === base.maxScc/（基线自己比自己）
   活路动作：existsSync(exPath) */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const EX = 'regression/domains/scc-baseline-exception.json';
const BASE = 'regression/domains/dep-baseline.json';

function read(rel) {
  return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}
function judge(exception, baseline, graph) {
  const f = [];
  if (!exception || exception.version !== 1) f.push('例外件缺/版本不对');
  if (exception && (exception.maxScc !== baseline.maxScc || exception.sccNodes !== baseline.sccNodes)) f.push('例外与基线不一致');
  if (exception && (!exception.reason || !exception.decision || !exception.diagnostic)) f.push('例外缺 reason/decision/diagnostic');
  if (exception && (graph.maxScc > exception.maxScc || graph.sccNodes > exception.sccNodes)) f.push('SCC 回潮');
  return f;
}
/* 牙齿（PLANNED-BASELINE-RISE 11-03）：例外册必须带「谁回收／何时复核／回收条件（机器可读的数）」。
   与 judge 分函数＝棘轮只管方向（下探永不红），这一把管「该撤不撤」；合成一个函数会让 E3 那种下探夹具反被咬红。 */
function teethFails(exception) {
  const f = [];
  if (!exception) return ['例外件缺失'];
  if (!exception.revokeOwner) f.push('缺 revokeOwner（谁负责回收）');
  if (!exception.reviewBy) f.push('缺 reviewBy（到期即红，不许静默延期）');
  if (!exception.revokeWhen) f.push('缺 revokeWhen（回收条件）');
  const rw = exception.revokeWhen;
  if (rw && (typeof rw.maxScc !== 'number' || typeof rw.sccNodes !== 'number')) f.push('revokeWhen 必须是 {maxScc:数, sccNodes:数}');
  if (rw && typeof rw.maxScc === 'number' && typeof exception.maxScc === 'number' && rw.maxScc >= exception.maxScc) f.push('revokeWhen.maxScc 必须严格低于例外值（否则永不触发＝橡皮图章）');
  if (rw && typeof rw.sccNodes === 'number' && typeof exception.sccNodes === 'number' && rw.sccNodes >= exception.sccNodes) f.push('revokeWhen.sccNodes 必须严格低于例外值（同上）');
  return f;
}
function expiredFails(exception, nowMs) {
  const exp = Date.parse(String(exception && exception.reviewBy));
  if (isNaN(exp)) return ['reviewBy 不可解析（' + (exception && exception.reviewBy) + '）'];
  return exp < nowMs ? ['例外已过期（reviewBy=' + exception.reviewBy + '）＝须重新裁，不许静默延期'] : [];
}
function exitFails(filePresent, graph, baseline, line) {
  /* notAbove 走带宽（2026-11-20j）：以前写死 `graph <= baseline`，SCC 涨 1 点就红，
     而 dep-ratchet 那边同一个读数在带宽 1 内是绿的——同一事实两处判据。
     现在两边都读 dep-ratchet.BAND，改阈值只改一处。 */
  var BAND = require('../../scripts/lib/dep-ratchet.cjs').BAND || {};
  var atLine = graph.maxScc <= line.maxScc && graph.sccNodes <= line.sccNodes;
  var baseAtLine = baseline.maxScc <= line.maxScc && baseline.sccNodes <= line.sccNodes;
  var notAbove = graph.maxScc <= baseline.maxScc + (BAND.maxScc || 0)
    && graph.sccNodes <= baseline.sccNodes + (BAND.sccNodes || 0);
  if (filePresent) {
    if (atLine) return ['回收条件已达成而例外仍在册'];
    return [];
  }
  if (atLine && baseAtLine && notAbove) return [];
  if (!atLine) return ['例外文件不在而图仍高于回收线'];
  return ['例外文件不在而基线仍留着旧高度'];
}
function revokeFails(exception, graph) {
  const rw = exception && exception.revokeWhen;
  if (!rw || typeof rw.maxScc !== 'number' || typeof rw.sccNodes !== 'number') return [];
  if (graph.maxScc <= rw.maxScc && graph.sccNodes <= rw.sccNodes) {
    return ['回收条件已达成而例外仍在册（现网 maxScc=' + graph.maxScc + '/sccNodes=' + graph.sccNodes + '，回收线 ' + rw.maxScc + '/' + rw.sccNodes + '）＝须删本例外并回退 dep-baseline'];
  }
  return [];
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const base = JSON.parse(read(BASE));
  const graph = JSON.parse(execFileSync(process.execPath, [path.join(repoRoot(), 'scripts', 'tenonrail-dep-graph.cjs'), '--json'], { cwd: repoRoot(), encoding: 'utf8' }));
  const exPath = path.join(repoRoot(), EX);
  if (!fs.existsSync(exPath)) {
    const missed = exitFails(false, graph, base, { maxScc: 377, sccNodes: 379 });
    missed.forEach(function (w) { ok = false; lines.push('[FAIL] ' + w); });
    pass('例外不在且五态返回空', missed.length === 0 && ok);
    return { ok: ok, lines: lines };
  }
  const ex = JSON.parse(read(EX));
  pass('E1 例外与基线一致', ex.maxScc === base.maxScc && ex.sccNodes === base.sccNodes);
  pass('E2 现网不回潮', graph.maxScc <= ex.maxScc && graph.sccNodes <= ex.sccNodes);
  pass('E3 现网下探不红', judge(ex, base, { maxScc: 364, sccNodes: 371 }).length === 0);
  pass('E4 例外有理由', !!ex.reason && !!ex.decision && !!ex.diagnostic);
  pass('E5 假例外 999 红', judge({ version: 1, maxScc: 999, sccNodes: 999, reason: 'x', decision: 'y', diagnostic: 'z' }, base, graph).length > 0);
  pass('E6 回潮夹具红', judge(ex, base, { maxScc: 379, sccNodes: 381 }).length > 0);
  pass('E7 基线仍 379/373', base.sccNodes === 379 && base.maxScc === 373);
  const runSrc = read('regression/run.cjs');
  pass('E8 点名套件已注册', runSrc.indexOf("require('./local/scc-baseline-exception.cjs'),") >= 0);
  const exRaw = read(EX);
  const baseRaw = read(BASE);
  pass('L2 禁 例外写成 999 假例外', !/"maxScc"\s*:\s*999/.test(exRaw));
  pass('L2 禁 基线抬到 381 以上', !/"(?:sccNodes|maxScc)"\s*:\s*(?:38[1-9]|39\d|[4-9]\d\d|\d{4,})/.test(baseRaw));

  pass('T1 例外有牙齿：revokeOwner／reviewBy／revokeWhen 齐且回收线严格低于例外值（现跑复核点 ' + ex.reviewBy + '／回收线 ' + (ex.revokeWhen && typeof ex.revokeWhen === 'object' ? ex.revokeWhen.maxScc + '/' + ex.revokeWhen.sccNodes : '非数形') + '）', teethFails(ex).length === 0);
  pass('T2 缺任一牙齿字段即红（逐字段夹具）', ['revokeOwner', 'reviewBy', 'revokeWhen'].every(function (field) {
    const c = Object.assign({}, ex);
    delete c[field];
    return teethFails(c).length > 0;
  }));
  pass('T3 回收线写成等于例外值＝橡皮图章，即红（夹具 maxScc:378）', teethFails(Object.assign({}, ex, { revokeWhen: { maxScc: 378, sccNodes: 379 } })).length > 0);
  pass('T4 到期即红（夹具 reviewBy 放到 2020-01-01）', expiredFails(Object.assign({}, ex, { reviewBy: '2020-01-01' }), Date.now()).length > 0);
  pass('T5 未到期不红（未来日夹具；现跑在册例外也已验在 T1）', expiredFails(Object.assign({}, ex, { reviewBy: '2099-01-01' }), Date.now()).length === 0);
  pass('T6 回收条件达成却不撤＝红（夹具把现网放到 377/379）', revokeFails(ex, { maxScc: 377, sccNodes: 379 }).length > 0);
  pass('T7 现跑未达回收线不红（工具实读 maxScc=' + graph.maxScc + '/sccNodes=' + graph.sccNodes + '）', revokeFails(ex, graph).length === 0);
  pass('T8 机器回收线与 lift 散文同数（377/379 不许漂成两个数）',
    !!(ex.revokeWhen && ex.revokeWhen.maxScc === 377 && ex.revokeWhen.sccNodes === 379) && /maxScc ≤377/.test(ex.lift || '') && /sccNodes ≤379/.test(ex.lift || ''));
  const plannedKeys = (Array.isArray(base.planned) ? base.planned : []).map(function (r) { return String(r && r.key); });
  pass('T9 同一格不许两处在册（例外在册而 planned 又写 maxScc/sccNodes＝两个数；现读 planned=' + plannedKeys.length + '）',
    !(plannedKeys.indexOf('maxScc') >= 0 || plannedKeys.indexOf('sccNodes') >= 0));
  pass('T10 下探只归棘轮、该撤归牙齿：两枝互不反咬（judge 对 364/371 绿而 revoke 枝对它红）',
    judge(ex, base, { maxScc: 364, sccNodes: 371 }).length === 0 && revokeFails(ex, { maxScc: 364, sccNodes: 371 }).length > 0);
  pass('L2 禁 牙齿字段写成空串（revokeOwner/reviewBy 空＝橡皮图章）', !/"revokeOwner"\s*:\s*""/.test(exRaw) && !/"reviewBy"\s*:\s*""/.test(exRaw));
  pass('L2 禁 回收条件只留散文（revokeWhen 不许写成字符串）', !/"revokeWhen"\s*:\s*"/.test(exRaw));
  const selfSrc = read('regression/local/scc-baseline-exception.cjs');
  pass('缺文件先 existsSync 再 parse', /if \(!fs\.existsSync\(exPath\)\)/.test(selfSrc) && /exitFails\(false,/.test(selfSrc) && /const ex = JSON\.parse\(read\(EX\)\);/.test(selfSrc));
  const recoverLine = { maxScc: 377, sccNodes: 379 };
  pass('文件还在未到线仍空', exitFails(true, { maxScc: 374, sccNodes: 380 }, { maxScc: 378, sccNodes: 380 }, recoverLine).length === 0);
  pass('文件还在已到线仍提醒', exitFails(true, { maxScc: 377, sccNodes: 379 }, { maxScc: 378, sccNodes: 380 }, recoverLine).length > 0);
  pass('文件不在图仍高', exitFails(false, { maxScc: 378, sccNodes: 380 }, { maxScc: 378, sccNodes: 380 }, recoverLine).indexOf('例外文件不在而图仍高于回收线') >= 0);
  pass('文件不在图到线基线仍高', exitFails(false, { maxScc: 377, sccNodes: 379 }, { maxScc: 378, sccNodes: 380 }, recoverLine).indexOf('例外文件不在而基线仍留着旧高度') >= 0);
  pass('文件不在两边都到线', exitFails(false, { maxScc: 377, sccNodes: 379 }, { maxScc: 377, sccNodes: 379 }, recoverLine).length === 0);
  pass('L2 禁 牙齿三判据被删空（本件必须仍跑 teethFails/expiredFails/revokeFails）',
    /function teethFails\(/.test(selfSrc) && /function expiredFails\(/.test(selfSrc) && /function revokeFails\(/.test(selfSrc)
      && /teethFails\(ex\)/.test(selfSrc) && /expiredFails\(/.test(selfSrc) && /revokeFails\(ex, graph\)/.test(selfSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/scc-baseline-exception', run: run, judge: judge, teethFails: teethFails, expiredFails: expiredFails, revokeFails: revokeFails, exitFails: exitFails };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
