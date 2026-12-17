#!/usr/bin/env node
'use strict';
/**
 * gate 级断点的判据与指纹（2026-11-23）——一处定义，编排器与解释器共用。
 *
 * 病（实测三处，全在这一个 gate() 的周围）：
 *   ① 账写在 `if (fails.length) throw` 之后 ⇒ 红一轮就把本轮已跑绿的 6 个门全丢，
 *      下一轮 prevGates 为空、skipOk=false，七盏灯从头再跑（`.qa-gates.json` 也因此一直不存在）。
 *   ② 输入指纹用 `oldIn && oldIn === curIn` 判：**无 scope 的门**（virus-clock、quality-scan）
 *      指纹恒为空串，空串是假值 ⇒ 这两个门永远跳不了，等于白写持久账。
 *   ③ 指纹算法原来内联在编排器里，解释器／套件要复用只能抄一份 ⇒ 抄的那份必漂。
 *      现在 scopes 与算法都放这里，编排器只传一个「跑 git 读 stdout」的函数。
 *
 * 指纹口径（改这里等于改口径，动了要让 `.qa-gates.json` 作废重录）：
 *   现行：每个 scope 拼 `HEAD:<scope>` 的树哈希 ＋ `|` ＋ 该 scope 的脏件清单
 *   旧账（只有 head 没有 inputs 时）：拼 `<sha>:<scope>` 的树哈希 ＋ `|`（没有脏件项）
 *   2026-11-23（§7.5 两套账）：regression-local 的证据是「整棵树」上的全量 clean。
 *   2026-11-25（主人令·两条线）：改成按**产品线 + 验证线**取指纹（见 GATE_SCOPES 注释）——
 *   文档/口径件提交不再让 10 分钟体检重跑，产品件提交仍然必重跑。
 *   原来写 `['regression']`：只提交产品件时 HEAD:regression 不变 ⇒ 指纹不变 ⇒ 门被跳过，
 *   于是「这棵没验过的树」被上一轮的绿灯冒充。这条洞随两套账一起补掉。
 */
const ROOT_DIR = require('path').resolve(__dirname, '..', '..');

const GATE_SCOPES = {
  door1: ['content'],
  'counterproof-all': ['regression/counterproof/_int','scripts/tenonrail-counterproof-all.cjs'],
  'rollback-drill': ['regression'],
  'rollback-shadow': ['regression'],
  'vue-budget': ['content/js/vue-islands'],
  /* 2026-11-25 主人令（两条线）：产品线 + 验证线 + 根级产品件；
     文档/AGENTS/.cursor 默认不在 scope 里（提交它们不该让 10 分钟体检重跑）。 */
  /* regression-local 的 scope 由 tenonrail-tree-head.shipScopePaths() 给（产品线+验证线+根级产品件），
     再并入 docs 输入；「锚」与「门指纹输入」同一个来源，不再各算一套。 */
  'regression-local': [],
};

/* 2026-11-25 自查补漏：实测 **48 把 ship 轨套件读 49 条 docs 路径**（行为表/改码规范/发版手册…）。
   那些 docs 是验证输入：改了它们而门不重跑，绿读数就是旧的。
   这里把「ship 轨套件实际读的 docs 路径」派生进 scope；没人读的 docs 仍不影响门。 */
const DOCS_INPUTS = (function () {
  const path = require('path');
  const fs = require('fs');
  try {
    const rail = (JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'regression', 'manifests', 'ship-rail.json'), 'utf8')).rail) || {};
    const labels = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'regression', 'suite-labels.json'), 'utf8'));
    const out = {};
    Object.keys(rail).forEach(function (n) {
      if (rail[n] !== 'ship') return;
      const reads = ((labels[n] || labels['local/' + n] || {}).reads) || [];
      reads.forEach(function (r) { if (/^docs\//.test(r)) out[r] = 1; });
    });
    return Object.keys(out).sort();
  } catch (e) { return []; }
})();
GATE_SCOPES['regression-local'] = require('./tenonrail-tree-head.cjs').shipScopePaths(DOCS_INPUTS);

/* `@tree` 是树形态而不是路径：`git rev-parse HEAD^{tree}` / `<sha>^{tree}`。 */
function scopeRef(prefix, scope) {
  return scope === '@tree' ? prefix + '^{tree}' : prefix + ':' + scope;
}

/* 脏件表：`@tree` 看全仓（与「整棵树被验过」同名），路径 scope 只看那块。 */
function scopeDirty(go, scope) {
  return String(go(['status', '--porcelain', '--', scope === '@tree' ? '.' : scope]) || '').trim();
}

function defaultGitOut(args) {
  const { spawnSync } = require('child_process');
  try {
    return String(spawnSync('git', args, { encoding: 'utf8' }).stdout || '');
  } catch (e) { return ''; }
}

/** 某个 gate 在 sha 处的输入指纹（旧账反算用；无脏件项） */
function gateInputHashAt(gitOut, sha, label) {
  const scope = GATE_SCOPES[label] || [];
  const go = gitOut || defaultGitOut;
  let h = '';
  scope.forEach(function (s) {
    h += String(go(['rev-parse', scopeRef(String(sha), s)]) || '').trim();
    h += '|';
  });
  return h;
}

/** 某个 gate 在 HEAD 处的输入指纹（含该 scope 的脏件表） */
function gateInputHash(gitOut, label) {
  const scope = GATE_SCOPES[label] || [];
  const go = gitOut || defaultGitOut;
  let h = '';
  scope.forEach(function (s) {
    h += String(go(['rev-parse', scopeRef('HEAD', s)]) || '').trim();
    h += '|' + scopeDirty(go, s);
  });
  return h;
}

/** 跳过判据：上次 ok、指纹已知（空串也算已知）、指纹相等——三件事分开判 */
function shouldSkipGate(o) {
  const opt = o || {};
  // 反证件读取冻结树之外的发布清单及到期时间，Git 输入相同无法证明现时结果。
  if (['rollback-drill','rollback-shadow','counterproof-all'].includes(opt.label)) return false;
  if (opt.prevGate !== 'ok') return false;
  if (opt.prevInputKnown !== true) return false;
  return String(opt.prevInput) === String(opt.curInput);
}

/** 逐门解释：返回 [{gate, prevGate, prevInput, curInput, known, skip}] */
function explainGates(ledger, gitOut) {
  const led = ledger || {};
  const gates = led.gates || {};
  const inputs = led.inputs || {};
  const names = Object.keys(GATE_SCOPES).concat(Object.keys(gates).filter(function (k) {
    return Object.keys(GATE_SCOPES).indexOf(k) < 0;
  })).filter(function (k, i, a) { return a.indexOf(k) === i; });
  return names.map(function (g) {
    const curInput = gateInputHash(gitOut, g);
    const known = Object.prototype.hasOwnProperty.call(inputs, g);
    const prevInput = known ? String(inputs[g]) : '';
    return {
      gate: g,
      prevGate: gates[g] || '(没跑过)',
      prevInput: known ? prevInput : '(未知)',
      curInput: curInput,
      known: known,
      skip: shouldSkipGate({ label: g, prevGate: gates[g], prevInputKnown: known, prevInput: prevInput, curInput: curInput }),
    };
  });
}

module.exports = {
  GATE_SCOPES: GATE_SCOPES,
  scopeRef: scopeRef,
  scopeDirty: scopeDirty,
  gateInputHash: gateInputHash,
  gateInputHashAt: gateInputHashAt,
  shouldSkipGate: shouldSkipGate,
  explainGates: explainGates,
};

if (require.main === module) {
  const cases = [
    ['无 scope 的门（指纹空串）也要能跳过', { prevGate: 'ok', prevInputKnown: true, prevInput: '', curInput: '' }, true],
    ['反证件读取到期时间与双通道状态，即使旧账同指纹全绿也不能跳过',
      {label:'counterproof-all',prevGate:'ok',prevInputKnown:true,prevInput:'a',curInput:'a'},false],
    ['归档证据发生在宿主，Git 指纹相同时也必须复验', { label: 'rollback-shadow', prevGate: 'ok', prevInputKnown: true, prevInput: 'abc', curInput: 'abc' }, false],
    ['指纹相同跳过', { prevGate: 'ok', prevInputKnown: true, prevInput: 'abc', curInput: 'abc' }, true],
    ['指纹不同不跳过', { prevGate: 'ok', prevInputKnown: true, prevInput: 'abc', curInput: 'abd' }, false],
    ['上次红不跳过', { prevGate: 'fail', prevInputKnown: true, prevInput: '', curInput: '' }, false],
    ['指纹未知（旧账没有）不跳过', { prevGate: 'ok', prevInputKnown: false, prevInput: '', curInput: '' }, false],
  ];
  let bad = 0;
  cases.forEach(function (c) {
    const got = shouldSkipGate(c[1]);
    if (got !== c[2]) bad += 1;
    console.log((got === c[2] ? '[OK] ' : '[FAIL] ') + c[0] + '（期望 ' + c[2] + '，实得 ' + got + '）');
  });
  /* `@tree` 形态：整树哈希，不是 `HEAD:.`（那条 git 会报 path '.' exists on disk）。 */
  const shape = [
    ['@tree 拼成 HEAD^{tree}', scopeRef('HEAD', '@tree'), 'HEAD^{tree}'],
    ['@tree 旧账用 <sha>^{tree}', scopeRef('abc123', '@tree'), 'abc123^{tree}'],
    ['反证入口与运行脚本都使用拆仓后路径',GATE_SCOPES['counterproof-all'].join(','),
      'regression/counterproof/_int,scripts/tenonrail-counterproof-all.cjs'],
    ['路径 scope 仍是 HEAD:<路径>', scopeRef('HEAD', 'regression'), 'HEAD:regression'],
  ];
  shape.forEach(function (k) {
    if (k[1] !== k[2]) bad += 1;
    console.log((k[1] === k[2] ? '[OK] ' : '[FAIL] ') + k[0] + '（期望 ' + k[2] + '，实得 ' + k[1] + '）');
  });
  process.exit(bad ? 1 : 0);
}
