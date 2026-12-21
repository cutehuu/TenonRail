#!/usr/bin/env node
'use strict';
/**
 * 测试机（中控台五期 · 2026-11-29 主人令）：模拟产出、测后有记录、测中不破坏、结束不留痕。
 *
 * 总纲（主人 2026-11-29 修正）：从一开始就对，断言仅兜底。
 *   测试机自己造临时产品根，TENONRAIL_ROOT/TENONRAIL_LIVE_ROOT 在**进程启动时就指向它**——
 *   机器从第一行代码起读的就是模拟产品，没有"读到真产品"的可能。
 *   真产品路径根本不传给测试机（不是传了再拦，是不传）。
 *   入口断言只作最后兜底（防手滑覆盖环境变量）。
 *
 * 边界（主人同意）：允许诗匣自己的真提交/OSS 测试前缀；不许碰鲁班锁产品面/真账本。
 * 测后记录写影子账（临时目录内），结束输出摘要到对话、临时目录整体删除——人看到记录，盘上不留。
 *
 * 用法：
 *   node scripts/tenonrail-test-machine.cjs --scenario=<脚本名> [--keep] [--json]
 *   node scripts/tenonrail-test-machine.cjs --list           列测试场景
 *   node scripts/tenonrail-test-machine.cjs --self-check     自检
 * 退出码：0 通过 / 3 测试红 / 1 工具坏。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const ROOT = path.join(__dirname, '..');
/* 2026-12-08（拆耦合）：诗匣产品目录属产品仓，不按机器仓拼；取不到才回退。 */
const PRODUCT = (function () {
  try {
    const _p = require('./lib/tenonrail-project-config.cjs').project();
    const home = String((_p && _p.projectHome) || '').replace(/\\/g, '/');
    if (home) { const c = path.join(home, 'products', 'versebox'); if (fs.existsSync(c)) return c; }
  } catch (e) { /* 回落机器仓 */ }
  return path.join(ROOT, 'products', 'versebox');
})();
const TESTS = path.join(ROOT, 'products', 'versebox', 'tests');
const SHADOW = path.join(os.tmpdir(), 'tenonrail-test-shadow');

/** 造临时产品根：从诗匣复制最小产品面（结构上隔离，不碰 content/） */
function makeSandbox() {
  try { fs.mkdirSync(SHADOW, { recursive: true }); } catch (e) {}
  const dir = fs.mkdtempSync(path.join(SHADOW, 'case-'));
  fs.mkdirSync(dir, { recursive: true });
  ['index.html', 'poems.json'].forEach(function (f) {
    const src = path.join(PRODUCT, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f));
  });
  return { dir: dir, root: dir, env: Object.assign({}, process.env,
    { TENONRAIL_ROOT: dir, TENONRAIL_LIVE_ROOT: dir, TENONRAIL_TEST_MODE: '1' }) };
}

/** 入口兜底断言（不是主防线——主防线是结构上不传真路径） */
function guard(box) {
  const real = path.join(ROOT, 'content').replace(/\\/g, '/').toLowerCase();
  const given = String(box.env.TENONRAIL_ROOT || '').replace(/\\/g, '/').toLowerCase();
  if (given.indexOf(real) >= 0) throw new Error('兜底：测试根指向真产品 content/，拒绝运行');
  return true;
}

/** 影子账：记录写临时目录，不写真账本 */
function shadowLog(box, row) {
  const p = path.join(box.dir, '_test-shadow.jsonl');
  fs.appendFileSync(p, JSON.stringify(Object.assign({ at: new Date().toISOString() }, row)) + '\n', 'utf8');
}

function runScenario(name, opts) {
  const o = opts || {};
  const file = path.join(TESTS, name + '.cjs');
  if (!fs.existsSync(file)) throw new Error('测试脚本不在盘：' + name);
  const box = makeSandbox();
  guard(box);
  let result;
  try {
    /* 测试脚本在沙箱环境里跑，读 TENONRAIL_ROOT 指向的模拟产品 */
    const r = cp.spawnSync(process.execPath, [file], {
      cwd: ROOT, encoding: 'utf8', env: box.env, timeout: 60000,
    });
    result = { ok: r.status === 0, exit: r.status, out: String(r.stdout || '').slice(0, 2000),
      err: String(r.stderr || '').slice(0, 500) };
    shadowLog(box, { scenario: name, exit: r.status, ok: result.ok });
  } catch (e) {
    result = { ok: false, exit: 1, err: String(e && e.message || e) };
    shadowLog(box, { scenario: name, exit: 1, ok: false, err: result.err });
  }
  /* 结束不留痕：影子账摘要输出后整个临时目录删除（--keep 调试用） */
  let shadow = [];
  try { shadow = fs.readFileSync(path.join(box.dir, '_test-shadow.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse); } catch (e) {}
  if (!o.keep) {
    try { fs.rmSync(box.dir, { recursive: true, force: true }); } catch (e) {}
  }
  return { scenario: name, ok: result.ok, exit: result.exit, out: result.out,
    err: result.err, shadow: shadow, kept: !!o.keep, sandbox: box.dir };
}

function scenarioNames() {
  try { return fs.readdirSync(TESTS).filter(function (f) { return /\.cjs$/.test(f); }).map(function (f) { return f.replace(/\.cjs$/, ''); }); }
  catch (e) { return []; }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('诗匣产品面在盘（独立于 content/）', fs.existsSync(path.join(PRODUCT, 'index.html'))
      && fs.existsSync(path.join(PRODUCT, 'poems.json')));
    const box = makeSandbox();
    ck('沙箱根不在真产品 content/ 内', box.env.TENONRAIL_ROOT.indexOf(path.join(ROOT, 'content')) < 0);
    ck('沙箱含模拟产品文件', fs.existsSync(path.join(box.dir, 'index.html')));
    let guarded = false;
    try { guard({ env: { TENONRAIL_ROOT: path.join(ROOT, 'content') } }); } catch (e) { guarded = true; }
    ck('兜底断言：指回真产品时拒绝', guarded);
    shadowLog(box, { scenario: '__selftest__', ok: true });
    ck('影子账写沙箱内不写真账', fs.existsSync(path.join(box.dir, '_test-shadow.jsonl')));
    try { fs.rmSync(box.dir, { recursive: true, force: true }); } catch (e) {}
    ck('清理后沙箱不在盘', !fs.existsSync(box.dir));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--list') >= 0) {
    const names = scenarioNames();
    console.log('测试场景 ' + names.length + ' 个：' + (names.join('、') || '(未造)'));
    return 0;
  }
  const hit = argv.filter(function (a) { return a.indexOf('--scenario=') === 0; })[0];
  if (!hit) { console.error('用法：node scripts/tenonrail-test-machine.cjs --scenario=<名> [--keep] | --list | --self-check'); process.exit(2); }
  const r = runScenario(hit.slice(11), { keep: argv.indexOf('--keep') >= 0 });
  console.log('[测试机] ' + r.scenario + '：' + (r.ok ? '通过' : '红')
    + '（沙箱 ' + (r.kept ? '保留 ' + r.sandbox : '已清理') + '）');
  if (r.out) console.log(r.out.split('\n').slice(0, 6).join('\n'));
  if (r.err) console.log('[err] ' + r.err.split('\n').slice(0, 3).join('\n'));
  process.exit(r.ok ? 0 : 3);
}

module.exports = { makeSandbox: makeSandbox, guard: guard, runScenario: runScenario,
  shadowLog: shadowLog, scenarioNames: scenarioNames };
if (require.main === module) main();
