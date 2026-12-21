#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 模拟器验收门（2026-11-23，主人令）
 *
 * 主人原话：「所有 bug 修复，都应该上模拟器，如果写稿机写的是不上模拟器，那就修一下写稿机，
 * 然后把 bug 都模拟器上测试一下。」
 *
 * 所以产品刀的「写完」不只算套件绿：还要有一条**设备级**回执——模拟器起得来、App 装得上、
 * 冷起后跑到的是本轮内容（ota/href 对得上），回执落在 `docs/wip/_emu/<稿>.json`。
 *
 * 用法：
 *   node scripts/tenonrail-emu-gate.cjs --plan=<稿>     上模拟器跑一次，写回执（--no-start 不起 AVD）
 *   node scripts/tenonrail-emu-gate.cjs --check <稿>    只读：回执在不在、head 对不对
 *   node scripts/tenonrail-emu-gate.cjs --status        只看设备侧读数，不写回执
 *
 * 关：TENONRAIL_EMU_GATE=0（会打印警告；产品刀默认必过）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'wip', '_emu');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }
function relOf(plan) {
  const bn = path.basename(norm(plan), '.md');
  return 'docs/wip/_emu/' + bn + '.json';
}
function head() {
  try {
    return String(cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  } catch (e) { return ''; }
}
function readReceipt(plan) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, relOf(plan)), 'utf8')); } catch (e) { return null; }
}
function runNode(args, timeout) {
  return cp.spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: timeout || 240000 });
}

/** 只读判定：产品刀必须有「同一 HEAD」上的模拟器回执。 */
function check(plan) {
  const rec = readReceipt(plan);
  if (!rec) {
    return { ok: false, why: '没有模拟器回执：node scripts/tenonrail-emu-gate.cjs --plan=' + norm(plan), receipt: null };
  }
  if (!rec.pass) return { ok: false, why: '模拟器回执是红的：' + String(rec.why || '').slice(0, 120), receipt: rec };
  if (rec.head && head() && rec.head !== head()) {
    return { ok: false, why: '模拟器回执的 head 不是当前 HEAD（' + String(rec.head).slice(0, 9) + ' ≠ ' + head().slice(0, 9) + '）：重跑 --plan=', receipt: rec };
  }
  return { ok: true, why: '', receipt: rec };
}

async function deviceRun(withStart, asserts) {
  const pre = runNode(['scripts/tenonrail-emu-preflight.cjs'].concat(withStart ? [] : ['--no-start']), 240000);
  const preOut = String(pre.stdout || '') + String(pre.stderr || '');
  if (pre.status !== 0) {
    return { pass: false, why: 'AVD 预检未过（路由已尽量自补）', pre: preOut.trim().split(/\r?\n/).slice(-3).join(' | ') };
  }
  let emu = null;
  try { emu = require('./tenonrail-emu-cdp.cjs'); } catch (e) { emu = null; }
  if (!emu) return { pass: false, why: 'tenonrail-emu-cdp 不在盘', pre: preOut.trim().split(/\r?\n/).slice(-2).join(' | ') };
  const ADB = process.env.ANDROID_HOME
    ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe')
    : 'G:\\Android\\Sdk\\platform-tools\\adb.exe';
  const SERIAL = process.env.TENONRAIL_EMU_SERIAL || 'emulator-5554';
  function adb(args, timeout) {
    return cp.spawnSync(ADB, ['-s', SERIAL].concat(args), { encoding: 'utf8', timeout: timeout || 20000 });
  }
  /* 2026-11-23：原来 adbRestartApp + sleep(8s) 一把梭，App 起得慢就 socket hang up（实测本机必红）。
     这里改成**有界就绪探测**：先等 pidof 有值，再等 devtools 出 page，最多各 30s；不 sleep、不看日志。 */
  async function waitFor(fn, budgetMs) {
    const t0 = Date.now();
    while (Date.now() - t0 < budgetMs) {
      const v = fn();
      if (v) return v;
      await emu.sleep(1000);
      if (Date.now() - t0 > budgetMs) break;
    }
    return null;
  }
  try {
    adb(['shell', 'am', 'force-stop', 'com.tenonrail.app']);
    adb(['shell', 'am', 'start', '-n', 'com.tenonrail.app/.MainActivity']);
    const appPid = await waitFor(function () {
      const p = String(adb(['shell', 'pidof', 'com.tenonrail.app']).stdout || '').trim();
      return p || '';
    }, 30000);
    if (!appPid) return { pass: false, why: 'App 起不来（pidof 空）：装没装/闪退', pre: preOut.trim().split(/\r?\n/).slice(-2).join(' | ') };
    adb(['forward', 'tcp:9223', 'localabstract:webview_devtools_remote_' + appPid]);
    const pageReady = await waitFor(function () {
      const r = cp.spawnSync(process.execPath, ['-e', 'fetch("http://127.0.0.1:9223/json/list").then(function(r){return r.text()}).then(function(t){var a=JSON.parse(t);process.stdout.write(a&&a.length?"1":"")}).catch(function(){})'], { cwd: ROOT, encoding: 'utf8', timeout: 8000 });
      return String(r.stdout || '').trim() === '1' ? '1' : '';
    }, 30000);
    if (!pageReady) return { pass: false, why: 'devtools 没出 page（WebView 未起/非调试包）', pre: preOut.trim().split(/\r?\n/).slice(-2).join(' | ') };
    const ws = await emu.connect();
    const ready = await emu.ensureReady(ws);
    try { ws && ws.close(); } catch (eC) { /* 关不掉不挡 */ }
    const boot = (ready && ready.boot) || {};
    const ota = Number(boot.ota || 0);
    const want = Number((ready && ready.wantOta) || 0);
    const href = String(boot.href || '');
    /* 2026-11-24（主人追问后补的判据）：上面四条只是**冒烟**——App 起得来、跑到线上 OTA。
       它们对本轮改动不敏感（本地改不改都绿）。所以新增 `--assert=<js 表达式>`：
       在页面里求值，全为真才算过，回执里留表达式与读数，让「绿」包含「我改的那件事成立」。 */
    const checks = [];
    if (Array.isArray(asserts) && asserts.length) {
      let ws2 = null;
      try { ws2 = await emu.connect(); } catch (eC2) { ws2 = null; }
      for (let i = 0; i < asserts.length; i += 1) {
        const expr = String(asserts[i]);
        let value = null;
        let err = '';
        /* 断言可能在页面还没加载完首页脚本时求值 ⇒ 轮询到成立（最多 20s），
           避免「改动在、断言跑了早一步」这种假红（实测 SdyHomeLaneHold 就撞过）。 */
        for (let t = 0; t < 20; t += 1) {
          try {
            if (!ws2) throw new Error('CDP 未连上');
            value = await emu.evalIn(ws2, '(function(){ try { return (' + expr + '); } catch (e) { return "__ERR__" + String(e && e.message || e); } })()', true, 20000);
          } catch (eEval) { err = String((eEval && eEval.message) || eEval).slice(0, 120); }
          const okNow = !err && value !== null && value !== undefined && value !== false
            && String(value).indexOf('__ERR__') !== 0;
          if (okNow) break;
          await emu.sleep(1000);
        }
        const ok = !err && value !== null && value !== undefined && value !== false
          && String(value).indexOf('__ERR__') !== 0;
        checks.push({ expr: expr, value: typeof value === 'string' ? value.slice(0, 200) : value, err: err, ok: ok });
      }
      try { ws2 && ws2.close(); } catch (eC3) { /* 关不掉不挡 */ }
    }
    const assertOk = checks.length === 0 || checks.every(function (c) { return c.ok; });
    const pass = !!ready && ota > 0 && (!want || ota >= want) && /tenonrail-ota\/current/.test(href) && assertOk;
    return {
      pass: pass,
      why: pass ? '' : (assertOk
        ? ('App 侧读数不对：ota=' + ota + ' want=' + (want || '?') + ' href=' + href.slice(0, 80))
        : ('改动级断言未过：' + checks.filter(function (c) { return !c.ok; }).map(function (c) {
          return c.expr.slice(0, 60) + ' → ' + String(c.value === undefined ? c.err : c.value).slice(0, 60);
        }).join(' | '))),
      ota: ota, wantOta: want, href: href,
      asserts: checks,
      apk: (ready && ready.apk) || null,
      pre: preOut.trim().split(/\r?\n/).slice(-2).join(' | '),
    };
  } catch (e) {
    return { pass: false, why: 'CDP 连不上 App（装没装/起没起）：' + String((e && e.message) || e).slice(0, 140), pre: preOut.trim().split(/\r?\n/).slice(-2).join(' | ') };
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const planArg = (argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '').slice('--plan='.length);
  const checkArg = (argv.filter(function (a) { return a.indexOf('--check=') === 0; })[0] || '').slice('--check='.length)
    || (argv.indexOf('--check') >= 0 ? argv[argv.indexOf('--check') + 1] : '');
  const statusOnly = argv.indexOf('--status') >= 0;
  const noStart = argv.indexOf('--no-start') >= 0;
  const asserts = argv.filter(function (a) { return a.indexOf('--assert=') === 0; })
    .map(function (a) { return a.slice('--assert='.length); })
    .filter(Boolean);

  if (checkArg) {
    const r = check(checkArg);
    console.log('[emu-gate] ' + (r.ok ? '回执绿' : ('红：' + r.why)));
    process.exit(r.ok ? 0 : 1);
  }
  if (!planArg && !statusOnly) {
    console.error('[emu-gate] 用法：--plan=<稿> | --check <稿> | --status（TENONRAIL_EMU_GATE=0 可关）');
    process.exit(2);
  }
  if (String(process.env.TENONRAIL_EMU_GATE || '') === '0') {
    console.log('[emu-gate] ! TENONRAIL_EMU_GATE=0：本次跳过模拟器（产品刀默认必过，别常态关）');
    process.exit(0);
  }
  const r = await deviceRun(!noStart, asserts);
  if (statusOnly) {
    console.log('[emu-gate] ' + (r.pass ? '设备侧绿' : '设备侧红') + '：ota=' + (r.ota || 0)
      + ' href=' + String(r.href || '').slice(0, 60) + ' 预检：' + (r.pre || ''));
    process.exit(r.pass ? 0 : 1);
  }
  const rec = Object.assign({ plan: norm(planArg), at: new Date().toISOString(), head: head(), device: 'emulator-5554' }, r);
  try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { /* 建不了下面会报 */ }
  try { fs.writeFileSync(path.join(ROOT, relOf(planArg)), JSON.stringify(rec, null, 2) + '\n', 'utf8'); }
  catch (eW) { console.error('[emu-gate] 回执写不下：' + ((eW && eW.message) || eW)); process.exit(2); }
  console.log('[emu-gate] ' + (rec.pass ? '绿' : '红') + '：' + (rec.why || ('ota=' + rec.ota + ' href=' + String(rec.href || '').slice(0, 60)))
    + ' → ' + relOf(planArg));
  process.exit(rec.pass ? 0 : 1);
}

module.exports = { check: check, relOf: relOf };

if (require.main === module && process.argv.indexOf('--self-check') < 0) {
  main().catch(function (e) { console.error('[emu-gate] ' + ((e && e.message) || e)); process.exit(2); });
}

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实语义，含反例与反向自证；边界诚实：只覆盖下面的纯函数，不覆盖 IO 与 git 真实行为。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  ck('relOf：按稿名派生 _emu 路径', relOf('docs/wip/a.md') === 'docs/wip/_emu/a.json', relOf('docs/wip/a.md'));
  ck('relOf：无目录前缀时也落到 _emu', relOf('b.md') === 'docs/wip/_emu/b.json', relOf('b.md'));
  ck('反向自证：不同稿名得到不同路径', relOf('a.md') !== relOf('c.md'));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
