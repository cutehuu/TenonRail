#!/usr/bin/env node
/* 通用宿主适配器（P2-11 ⑥）。
 *
 * 唯一真相源：config/archon-hooks.json
 * 产物：      .tenonrail/hooks.json   —— 宿主无关的注册表，任何 IDE/编辑器都能读
 *
 * 为什么要有它：P2-11 ⑥ 要求「卸载 Cursor 后开机灌输/红召唤/记忆召回仍生效」。
 * 只有 cursor 一个适配器时，这条无法演示——产物和真相源都在 Cursor 的地盘上。
 * 本件把注册表落到**宿主目录之外的 .tenonrail/**，并提供 --run 直接派发，
 * 证明这些钩子不依赖任何特定 IDE。
 *
 *   node adapters/generic-hooks.cjs --check [--root=<根>]  只比对（0 一致 / 1 不一致）
 *   node adapters/generic-hooks.cjs --write [--root=<根>]  不一致时重建（--root 指定分发副本所在根）
 *   node adapters/generic-hooks.cjs --run=<事件>  按产物派发该事件的所有命令（宿主无关执行）
 *   node adapters/generic-hooks.cjs --json       打印两侧摘要
 *   node adapters/generic-hooks.cjs --self-check 自证
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_REL = 'config/archon-hooks.json';
const TARGET_REL = '.tenonrail/hooks.json';

/** 从单源算出宿主无关的注册表。带上 schema 与说明，读的人知道它是什么。 */
function render(source) {
  if (!source || typeof source !== 'object' || !source.hooks || typeof source.hooks !== 'object') {
    throw new Error('单源缺 hooks 对象：' + SOURCE_REL);
  }
  const events = Object.keys(source.hooks);
  return JSON.stringify({
    schema: 'tenonrail-host-hooks.v1',
    note: '宿主无关的 hook 注册表，由 adapters/generic-hooks.cjs 从 config/archon-hooks.json 生成。'
      + '任何宿主读它、按事件跑里面的 command 即可；不依赖 Cursor。',
    version: source.version,
    events: events,
    hooks: source.hooks,
  }, null, 2) + '\n';
}

function readSource(root) {
  const abs = path.join(root || ROOT, SOURCE_REL);
  if (!fs.existsSync(abs)) throw new Error('单源不存在：' + SOURCE_REL);
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

/* 产物落项目侧（hook 是按工作区注册的），与 cursor 适配器同口径。 */
function targetRoot(root) {
  if (root) return path.resolve(root); // 显式 root 无条件优先；root===ROOT 也要写框架仓根的分发副本
  try { return require('../scripts/lib/tenonrail-paths.cjs').projectHome() || ROOT; } catch (e) { return ROOT; }
}
function targetPath(root) { return path.join(targetRoot(root), TARGET_REL); }

function compare(opts) {
  const o = opts || {};
  const want = render(readSource(o.root));
  const abs = targetPath(o.root);
  if (!fs.existsSync(abs)) return { ok: false, why: '产物不存在：' + TARGET_REL };
  const got = fs.readFileSync(abs, 'utf8');
  if (got !== want) return { ok: false, why: '产物与单源不一致：' + TARGET_REL };
  return { ok: true, why: '产物与单源一致' };
}

function write(opts) {
  const o = opts || {};
  const want = render(readSource(o.root));
  const abs = targetPath(o.root);
  if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === want) {
    return { ok: true, changed: false, why: '一致，不落盘' };
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const modePrior = fs.existsSync(abs) ? fs.statSync(abs).mode : null;
  if (modePrior !== null) fs.chmodSync(abs, modePrior | 0o200); // 受保护分发副本临时可写
  try { fs.writeFileSync(abs, want, 'utf8'); }
  finally { if (modePrior !== null) fs.chmodSync(abs, modePrior); } // 权限还原
  return { ok: true, changed: true, why: '已重建 ' + TARGET_REL };
}

/** 宿主无关派发：按事件跑该事件下的每条 command。这是"不依赖 Cursor"的可执行证据。 */
function runEvent(event, opts) {
  const o = opts || {};
  if(Object.hasOwn(o,'taskId')){
    if(event!=='preToolUse'||!o.root||!o.taskId||!o.input)return {ok:false,reason:'缺少调用身份或原始工具事件'};
    const gate=require('../scripts/tenonrail-hand-knife-hook.cjs');
    const record=gate.contractTool(o.root,o.taskId,'generic',o.input);
    return {ok:record.decision.allowed,event,receipt:record,permission:record.decision.allowed?'allow':'deny'};
  }
  const reg = JSON.parse(fs.readFileSync(targetPath(o.root), 'utf8'));
  const list = (reg.hooks && reg.hooks[event]) || [];
  const results = [];
  list.forEach(function (h) {
    const cmd = String((h && h.command) || '');
    if (!cmd) return;
    const r = cp.spawnSync(cmd, { cwd: targetRoot(o.root), shell: true, encoding: 'utf8', timeout: o.timeout || 60000 });
    results.push({ command: cmd, status: r.status, failClosed: !!(h && h.failClosed) });
  });
  return { ok: results.every(function (x) { return x.status === 0 || !x.failClosed; }), event: event, ran: results.length, results: results };
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  const os = require('os');
  const src = readSource();

  ck('单源可读且含 hooks', !!(src.hooks && Object.keys(src.hooks).length));
  const want = render(src);
  let parsed = null;
  try { parsed = JSON.parse(want); } catch (e) { /* 留空 */ }
  ck('产物是合法 JSON 且带宿主无关 schema', !!parsed && parsed.schema === 'tenonrail-host-hooks.v1');
  ck('产物与单源事件数一致', !!parsed && parsed.events.length === Object.keys(src.hooks).length);
  ck('产物不落在 .cursor/ 下', TARGET_REL.indexOf('.cursor') < 0 && TARGET_REL.indexOf('.tenonrail/') === 0);
  const cliSrc = fs.readFileSync(__filename, 'utf8');
  ck('--check CLI 接 --root', /--check[\s\S]{0,160}compare\(argVal\('root'\)/.test(cliSrc));
  ck('--write CLI 接 --root', /--write[\s\S]{0,160}write\(argVal\('root'\)/.test(cliSrc));
  ck('显式root=ROOT时产物落框架仓根', targetPath(ROOT) === path.join(ROOT, TARGET_REL));
  ck('write临时解锁444产物', /chmodSync\(abs, modePrior \| 0o200\)/.test(cliSrc));

  /* 隔离仓：改了单源，check 变红、write 修好 */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-generic-hooks-'));
  try {
    fs.mkdirSync(path.join(d, 'config'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, SOURCE_REL), path.join(d, SOURCE_REL));
    const w1 = write({ root: d });
    ck('隔离仓：首次 write 会落盘', w1.ok && w1.changed === true);
    ck('隔离仓：落盘后 check 一致', compare({ root: d }).ok === true);
    const w2 = write({ root: d });
    ck('幂等：一致时 write 不落盘', w2.ok && w2.changed === false);
    const p = path.join(d, TARGET_REL);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    j.hooks.stop = [{ command: 'node -e "process.exit(0)"', failClosed: false }];
    fs.writeFileSync(p, JSON.stringify(j), 'utf8');
    ck('隔离仓：产物被改动后 check 变红', compare({ root: d }).ok === false);
  } finally {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
  }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const argVal = function (n) {
    const p = '--' + n + '=';
    for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length);
    return '';
  };
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--check') >= 0) {
    const r = compare(argVal('root') ? { root: argVal('root') } : undefined);
    console.log('[generic-hooks] ' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--write') >= 0) {
    const r = write(argVal('root') ? { root: argVal('root') } : undefined);
    console.log('[generic-hooks] ' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ source: SOURCE_REL, target: TARGET_REL, compare: compare() }, null, 2));
    process.exit(0);
  }
  if(argv.includes('--register-task')){
    const root=argVal('root'),spec=JSON.parse(fs.readFileSync(0,'utf8'));
    if(!root||!path.isAbsolute(root)||!spec.task||!spec.mode||!spec.targets?.length)throw Error('项目根、任务、模式和目标都须明确');
    const gate=require('../scripts/lib/tenonrail-console-gate.cjs');
    const contract=gate.taskContract(root,spec.task,spec.mode,spec.targets,spec.policy);
    console.log(JSON.stringify(gate.taskView(root,contract)));
    return;
  }
  const ev = argVal('run');
  if (ev) {
    const scoped=argv.some(x=>x.startsWith('--task-id=')||x.startsWith('--root='));
    const r = runEvent(ev,scoped?{taskId:argVal('task-id'),root:argVal('root'),input:JSON.parse(fs.readFileSync(0,'utf8'))}:{});
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--register-task --root=<项目根> 从标准输入登记契约 | --check | --write | --run=preToolUse --task-id=<已登记任务> --root=<项目根> | --run=<事件> | --json | --self-check');
  process.exit(2);
}

module.exports = { render: render, readSource: readSource, compare: compare, write: write, runEvent: runEvent, selfCheck: selfCheck, TARGET_REL: TARGET_REL };
