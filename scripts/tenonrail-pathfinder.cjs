#!/usr/bin/env node
'use strict';
/* 2026-12-03：探针直通车也要能写受保护装配清单（js-13-probe.php 是 444）。
   装只读哨兵 ⇒ 本进程成为受控产出端，写时临时解锁、写后恢复 444；
   不装则裸写吃 EPERM（实测），绿色通道被物理锁卡死。 */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 探路者（pathfinder）—— 探针绿色通道零件（2026-11-28 主人令）。
 *
 * 本地创建独立探针，或登记已经写好的探针。线上分发统一走主仓发版。
 *
 * 三条纪律：
 *   ① 不碰产品文件（content/player-shell 下的 JS、mobile 安卓目录下的 Java 等一律不动）——
 *      探针是独立 IIFE 文件，挂 global 的 accept 函数，不改任何业务逻辑；
 *   ② 只在装配面登记（content/version-lists/js-*.php 清单加一行）——清单不是产品 JS，是装配；
 *   ③ 产生探针和装配清单后入库，线上分发走主仓中控台发版。
 *
 * 用法：
 *   node scripts/tenonrail-pathfinder.cjs --name=<探针名> --plan=<契约文件> [--list=js-08-player-shell]
 *   node scripts/tenonrail-pathfinder.cjs --file=<已写好的探针文件> [--list=js-08-player-shell]
 *   node scripts/tenonrail-pathfinder.cjs --self-check
 *
 * --plan 契约文件格式（每行一条）：
 *   探针名: hero.expand.probe       # accept 的 probeId
 *   reason: heroprobe               # 非 noise 词才会上报（TenonRailCrashLog.accept 白名单）
 *   观测: pending, pendingReason, panelHidden, heroTake   # 要记的字段名（逗号分）
 *   来源: 从 ctx.miniExpandPending / ctx.panel.hidden 读（写进注释，给人看）
 *
 * 创建物：content/js/probe/<name>.js（独立 IIFE，自执行挂 global.SdyPathfinderProbe.<name>）
 * 登记：在目标清单 return [ ... ] 末尾插入 'js/probe/<name>.js',
 * 旧上传接口返回迁移提示。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PROBE_DIR = path.join(ROOT, 'content', 'js', 'probe');
const LISTS_DIR = path.join(ROOT, 'content', 'version-lists');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
    if (argv[i] === '--' + name) return argv[i + 1] || '';
  }
  return '';
}

/** 解析契约文件 → {probeId, reason, fields:[], note} */
function parseContract(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const out = { probeId: '', reason: '', fields: [], note: '' };
  txt.split(/\r?\n/).forEach(function (line) {
    const m = /^([\u4e00-\u9fffA-Za-z]+)[：:]\s*(.+)$/.exec(line.trim());
    if (!m) return;
    const k = m[1], v = m[2].trim();
    if (/探针名|probe/i.test(k)) out.probeId = v;
    else if (/reason|理由/i.test(k)) out.reason = v;
    else if (/观测|字段|fields/i.test(k)) out.fields = v.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
    else if (/来源|note|说明/i.test(k)) out.note = v;
  });
  return out;
}

/** 生成探针 IIFE（独立文件、自执行、只观测、不写产品） */
function probeBody(name, contract) {
  const fields = contract.fields || [];
  const read = fields.map(function (f) {
    return '          ' + JSON.stringify(f) + ': readField(ctx, ' + JSON.stringify(f) + '),';
  }).join('\n');
  return [
    '/* @pathfinder-probe 探路者创建；独立探针，不写产品文件 */',
    "/** " + name + " 探针：" + (contract.note || '诊断探针，只观测不改行为') + "。 */",
    '(function (global) {',
    "  'use strict';",
    '  function readField(ctx, f) {',
    '    try {',
    '      var src = ctx || global;',
    '      var v = src[f];',
    '      if (v == null) return 0;',
    '      if (typeof v === "boolean") return v ? 1 : 0;',
    '      if (typeof v === "object") return v && v.hidden ? 1 : (v ? 1 : 0);',
    '      return v;',
    '    } catch (e) { return -1; }',
    '  }',
    '  function emit(ctx) {',
    '    try {',
    '      var log = global.TenonRailCrashLog;',
    '      if (!log || typeof log.accept !== "function") return;',
    "      log.accept(" + JSON.stringify(contract.probeId || ('probe.' + name)) + ', {',
    "        reason: " + JSON.stringify(contract.reason || ('probe' + name)) + ',',
    read,
    '        at: Date.now(),',
    '      });',
    '    } catch (e) { void e; }',
    '  }',
    '  global.SdyPathfinderProbe = global.SdyPathfinderProbe || {};',
    '  global.SdyPathfinderProbe[' + JSON.stringify(name) + '] = { emit: emit, readField: readField };',
    '  /* 自执行：在关键事件上挂轻量监听；不碰产品函数 */',
    '  function snap(ev) {',
    '    var doc = global.document;',
    '    var panel = doc && (doc.getElementById("mini-player-panel") || doc.getElementById("full-player-panel"));',
    '    return {',
    '      event: ev,',
    '      pending: global.__tenonrailMiniExpandPending,',
    '      pendingReason: global.__tenonrailMiniExpandPending && global.__tenonrailMiniExpandPending.reason,',
    '      panel: panel ? 1 : 0,',
    '      panelHidden: panel && panel.hidden ? 1 : 0,',
    '      visibility: doc ? doc.visibilityState : "",',
    '      at: Date.now()',
    '    };',
    '  }',
    '  if (global.document && typeof global.document.addEventListener === "function") {',
    '    global.document.addEventListener("click", function (e) {',
    '      var t = e && e.target;',
    '      if (t && (t.id === "mini-meta" || t.closest && t.closest("#mini-meta, #full-player-panel"))) emit(snap("click"));',
    '    }, true);',
    '    global.document.addEventListener("visibilitychange", function () { emit(snap("visibilitychange")); }, true);',
    '  }',
    '})(typeof window !== "undefined" ? window : globalThis);',
    '',
  ].join('\n');
}

/** 在清单插入探针路径；返回 {ok, rel, why} */
function committedProbe(root, probeRel) {
  if (!/^content\/js\/probe\/[a-z0-9][a-z0-9_-]*\.js$/i.test(probeRel)) return false;
  const file = path.join(root, probeRel);
  try {
    if (!fs.lstatSync(file).isFile() || path.relative(fs.realpathSync(root), fs.realpathSync(file)).split(path.sep).join('/') !== probeRel) return false;
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  const { gitAt } = require('./tenonrail-island-onboard.cjs');
  const accepted = gitAt(root, ['rev-parse', '--verify', 'HEAD:' + probeRel]);
  if (accepted.status !== 0) return false;
  const actual = gitAt(root, ['hash-object', '--path=' + probeRel, '--', probeRel]);
  return actual.status === 0 && actual.stdout.trim() === accepted.stdout.trim();
}

function registerList(listName, probeRel, root = ROOT) {
  if (!/^js-[a-z0-9-]+(?:\.php)?$/i.test(listName)) return {ok:false, why:'清单名称无效'};
  if (!committedProbe(root, probeRel)) return {ok:false, why:'探针实物须先点名入库，清单未改'};
  const listPath = path.join(root, 'content', 'version-lists', listName.endsWith('.php') ? listName : listName + '.php');
  if (!fs.existsSync(listPath)) return { ok: false, why: '清单不存在：' + listPath };
  const src = fs.readFileSync(listPath, 'utf8');
  /* 清单里的路径相对 web root（js/...），不是仓库相对（content/js/...）——剥掉 content/ 前缀 */
  const webRel = String(probeRel).replace(/^content\//, '');
  const line = "    '" + webRel + "',";
  if (src.indexOf(webRel) >= 0) return { ok: true, changed: false, rel: listPath, why: '清单已登记' };
  const close = src.lastIndexOf('];');
  if (close < 0) return { ok: false, why: '清单找不到 return [ ... ]; 结构' };
  const newline = src.includes('\r\n') ? '\r\n' : '\n';
  const next = src.slice(0, close) + line + newline + src.slice(close);
  require('./lib/tenonrail-machine-ledger.cjs').replaceTrackedText(listPath, src, next);
  return { ok: true, changed: true, rel: listPath, why: '清单已插入探针登记' };
}

/** 撤销误登记的探针路径（12-03：--file 传错路径会登记垃圾行，须可撤）。 */
function unregisterList(listName, probeRel) {
  if (!/^js-[a-z0-9-]+(?:\.php)?$/i.test(listName) || !/^(?:content\/)?js\/probe\/[a-z0-9][a-z0-9_-]*\.js$/i.test(probeRel))
    return { ok: false, why: '清单或探针路径无效' };
  const listPath = path.join(LISTS_DIR, listName.endsWith(".php") ? listName : listName + ".php");
  if (!fs.existsSync(listPath)) return { ok: false, why: "清单不存在：" + listPath };
  const src = fs.readFileSync(listPath, "utf8");
  const webRel = String(probeRel).split("content/").pop();
  const line = "    '" + webRel + "'," + String.fromCharCode(10);
  if (src.indexOf(line) < 0) return { ok: true, changed: false, why: "清单无此登记" };
  fs.writeFileSync(listPath, src.replace(line, ""), "utf8");
  return { ok: true, changed: true, rel: listPath, why: "已撤销误登记" };
}

/** 直传（绿色通道，不发版） */
function upload() {
  return { ok: false, status: 7, out: '', err: '旧直传入口已关闭，探针入库后随主仓发版' };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const c = { probeId: 'hero.expand.probe', reason: 'heroprobe', fields: ['pending', 'panelHidden'], note: '测试' };
  const body = probeBody('demo', c);
  t('探针是独立 IIFE、挂 global', /^\/\* @pathfinder-probe/m.test(body) && /global\.SdyPathfinderProbe/.test(body));
  t('探针只观测不写产品', !/ctx\.miniExpandPending\s*=/.test(body) && !/\.hidden\s*=/.test(body));
  t('探针带契约字段与 reason', body.indexOf('hero.expand.probe') >= 0 && body.indexOf('heroprobe') >= 0 && body.indexOf('panelHidden') >= 0);
  t('解析器读契约', (function () {
    const f = path.join(ROOT, '.build', 'pf-contract-test.txt');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '探针名: x.y\nreason: xy\n观测: a, b\n来源: 测试\n', 'utf8');
    const o = parseContract(f);
    return o.probeId === 'x.y' && o.reason === 'xy' && o.fields.length === 2;
  })());
  t('实际 Git 装配只收冻结提交中已有且内容相同的探针', (() => {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-probe-register-'));
    const {gitAt} = require('./tenonrail-island-onboard.cjs');
    const probe = 'content/js/probe/demo.js', list = 'content/version-lists/js-13-probe.php';
    const body = 'void 0;\n', initial = '<?php\nreturn [\n];\n';
    function git(args) {
      const result = gitAt(root, args);
      if (result.status !== 0) throw Error(result.stderr);
    }
    function put(rel, value) {
      const dest = path.join(root, rel);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.writeFileSync(dest, value);
    }
    const read = () => fs.readFileSync(path.join(root, list), 'utf8');
    try {
      put(list, initial);
      put(probe, body);
      git(['init', '-q']);
      git(['config', 'core.autocrlf', 'false']);
      git(['config', 'core.hooksPath', path.join(root, '.fixture-hooks')]);
      git(['config', 'user.name', 'Pathfinder QA']);
      git(['config', 'user.email', 'fixture@example.invalid']);
      git(['add', '--', list]);
      git(['commit', '-qm', 'fixture list']);
      if (registerList('js-13-probe', probe, root).ok || read() !== initial) return false;
      git(['add', '--', probe]);
      if (registerList('js-13-probe', probe, root).ok || read() !== initial) return false;
      git(['commit', '-qm', 'fixture probe']);
      put(probe, body + '// uncommitted\n');
      if (registerList('js-13-probe', probe, root).ok || read() !== initial) return false;
      put(probe, body);
      const added = registerList('js-13-probe', probe, root);
      return added.ok && added.changed && read().includes("'js/probe/demo.js',")
        && registerList('js-13-probe', probe, root).changed === false;
    } finally {
      if (path.dirname(root) === require('node:os').tmpdir()) fs.rmSync(root, {recursive:true, force:true});
    }
  })());
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  const name = argVal(argv, 'name');
  const plan = argVal(argv, 'plan');
  const file = argVal(argv, 'file');
  /* 2026-11-28：默认挂专用探针清单 js-13-probe.php（manifest 全页加载、探全局、随发版进包）。
     旧默认 js-01-boot 是 boot 清单，探针混进业务首包不干净；专用清单只放探针，增删不动业务。 */
  const list = argVal(argv, 'list') || 'js-13-probe.php';
  const apply = argv.indexOf('--apply') >= 0;
  if (apply) {
    console.error('线上探针及其装配清单随主仓发版。探针可本地生成，入库后走 node scripts/tenonrail-console.cjs "发版" --exec');
    process.exit(7);
  }
  const unreg = argVal(argv, "unregister");
  if (name || file || unreg) {
    const gate = require('./lib/tenonrail-console-gate.cjs');
    const grant = argv.includes('--pathfinder') && gate.enterAction(ROOT,'tenonrail-part-catalog',argv);
    if (!grant || !grant.ok) {
      console.error('BLOCKED：探路者的写入须经 node scripts/tenonrail-console.cjs 造零件 --exec --pathfinder 及本次动作参数。');
      process.exit(7);
    }
  }
  if (unreg) {
    const reg = unregisterList(list, unreg);
    console.log(JSON.stringify(reg, null, 2));
    process.exit(reg.ok ? 0 : 1);
  }
  if (!name && !file) {
    console.log('用法：--name=<探针名> --plan=<契约> | --file=<现成探针> | --unregister=<路径> [--list=js-XX] | --self-check');
    process.exit(2);
  }
  let probeRel = '';
  if (file) {
    const abs = path.isAbsolute(file) ? file : path.join(ROOT, file);
    if (!fs.existsSync(abs)) { console.error('探针文件不存在：' + abs); process.exit(1); }
    probeRel = path.relative(ROOT, abs).split(path.sep).join('/');
  } else {
    if (!plan) { console.error('缺 --plan 契约文件'); process.exit(1); }
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name)) { console.error('探针名称无效'); process.exit(1); }
    const contract = parseContract(plan);
    fs.mkdirSync(PROBE_DIR, { recursive: true });
    probeRel = 'content/js/probe/' + name + '.js';
    const abs = path.join(ROOT, probeRel);
    if (fs.existsSync(abs) && argv.indexOf('--force') < 0) {
      console.error('探针已存在（要覆盖加 --force）：' + abs);
      process.exit(1);
    }
    fs.writeFileSync(abs, probeBody(name, contract), 'utf8');
    console.log(JSON.stringify({ok:true, probe:probeRel, registered:false, why:'探针已本地生成，入库后由 --file 登记装配'}));
    return;
  }
  const reg = registerList(list, probeRel);
  if (!reg.ok) { console.error('登记失败：' + reg.why); process.exit(1); }
  console.log(JSON.stringify({ ok: true, probe: probeRel, list: reg.rel, why: reg.why, uploaded: false }, null, 2));
}

if (require.main === module) main();
module.exports = { parseContract: parseContract, probeBody: probeBody, registerList: registerList, upload: upload, selfCheck: selfCheck };
