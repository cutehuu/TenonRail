#!/usr/bin/env node
'use strict';
/**
 * 发版卫士 · CLI 入口（2026-12-06 主人令：整套能力和接线做完整）。
 *
 * 诊断核心在 scripts/lib/tenonrail-release-guardian.cjs（七灯、纯读、幂等可重入）。
 * 本壳只做一件事：注入真探针（调六台现成机器只读检查），把诊断结果打印成人话灯表。
 * 上一轮夭折归因由诊断核心直接读 .deploy-state.json + deploy-runs.jsonl（无需探针）。
 *
 * 用法：
 *   node scripts/tenonrail-release-guardian.cjs            读七盏灯，打印灯表与修法，exit=灯红数
 *   node scripts/tenonrail-release-guardian.cjs --json     机器可读输出
 *   node scripts/tenonrail-release-guardian.cjs --self-check  本壳自证
 * 注意：本壳只读、零写盘，不改状态账、不下发版——诊断灯绿后走中控「升号发版」。
 */
const cp = require('child_process');
const core = require('./lib/tenonrail-release-guardian.cjs');

/* 内建探针：SFTP 握手是异步的且发版机起链前自己会验，这里只做配置存在性只读检查。 */
function builtinSftpConfig() {
  try {
    require('./deploy-sftp.cjs').loadSiteDeployEnv();
    return { ok: true, why: '项目部署身份与站点配置齐（握手由发版机起链前验）' };
  } catch (e) { return { ok: false, why: '读部署配置失败：' + e.message }; }
}

/* 内建探针：升号成员自证空跑——对当前在途的关键机器件跑 --self-check，红的点名。
   这里不是全仓 802 判据（那是发版链 qa_local 的活），只做起链前的"关键成员"空跑。 */
function builtinSelfVerify() {
  const members = [
    'scripts/lib/tenonrail-dialogue-hub.cjs',
    'scripts/tenonrail-console.cjs',
    'scripts/tenonrail-release-guardian.cjs'
  ];
  const bad = [];
  members.forEach(function (rel) {
    if (!require('fs').existsSync(rel)) return;
    const r = cp.spawnSync(process.execPath, [rel, '--self-check'],
      { encoding: 'utf8', cwd: process.cwd(), timeout: 60000 });
    if (r.status !== 0) bad.push(rel + '(exit=' + r.status + ')');
  });
  return bad.length ? { ok: false, why: '升号成员自证红：' + bad.join('、'), needHuman: true }
    : { ok: true, why: '关键成员自证空跑通过' };
}

/* 非 JSON 探针取最后一条有用行——中控类命令先印一大段第一念 guide，
   结论在尾部；从开头 slice 会把口号当结果（2026-12-06 实测）。 */
function lastUsefulLine(out) {
  const lines = String(out || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (/第一念|真实名称|问你就要回|用真实名称|^【/.test(l)) continue;
    return l.slice(0, 160);
  }
  return lines.length ? lines[lines.length - 1].slice(0, 160) : '';
}

function exec(cmd) {
  if (cmd === 'builtin:sftpConfig') return builtinSftpConfig();
  if (cmd === 'builtin:selfVerify') return builtinSelfVerify();
  const parts = String(cmd).split(/\s+/);
  const r = cp.spawnSync(parts[0], parts.slice(1), { encoding: 'utf8', cwd: process.cwd(), timeout: 30000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if (r.error) return { ok: false, why: '探针执行失败：' + r.error.message };
  /* 先解析 JSON——多数探针用 exit 非 0 表示"检查出红"，不是"探针坏了"，
     这类要读 JSON 的 ok 字段拿真结果，别把整段 JSON 塞进 why（2026-12-06 实测）。 */
  let j = null;
  try { j = JSON.parse(out); } catch (e) { /* 非 JSON 走下面 */ }
  if (j && typeof j.ok === 'boolean') return { ok: j.ok, why: j.why || j.hint || '' };
  if (j && typeof j.blocked === 'boolean') return { ok: !j.blocked, why: j.why || '' };
  if (r.status !== 0) return { ok: false, why: '探针 exit=' + r.status + '：' + lastUsefulLine(out) };
  return { ok: true, why: lastUsefulLine(out) };
}

function guardianCli(opts) {
  const o = opts || {};
  const probe = o.probe || { run: exec };
  return core.releaseGuardian({ probe: probe, root: o.root || process.cwd() });
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('核心自证绿', core.selfCheck().ok);
  ck('注入假探针+空账 root 全绿时 CLI 报可发版', (function () {
    /* lastRun 灯直读真账，不受假探针控制；要它绿须给空账 root（首次发版）。 */
    const noBook = require('path').join(require('os').tmpdir(), 'guardian-empty-book-' + Date.now());
    const r = guardianCli({ probe: { run: function () { return { ok: true }; } }, root: noBook });
    return r.ok === true && /升号发版/.test(r.next);
  })());
  ck('假探针全红时 CLI 报红且给修法', (function () {
    const noBook = require('path').join(require('os').tmpdir(), 'guardian-empty-book2-' + Date.now());
    const r = guardianCli({ probe: { run: function () { return { ok: false, why: '假红' }; } }, root: noBook });
    /* lastRun 直读空账=绿，六盏探针灯红；断言六盏探针灯全红，不要求 lastRun 红。 */
    return r.ok === false && r.redCount === 6
      && r.lamps.filter(function (l) { return l.id !== 'lastRun'; }).every(function (l) { return !l.ok; });
  })());
  ck('反例：探针抛异常不崩 CLI', (function () {
    const r = guardianCli({ probe: { run: function () { throw new Error('boom'); } } });
    return r.ok === false && r.redCount > 0;
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  const r = guardianCli();
  if (a.indexOf('--json') >= 0) { console.log(JSON.stringify(r, null, 2)); }
  else {
    console.log('发版卫士 · 七灯诊断：');
    r.lamps.forEach(function (l) {
      console.log('  [' + (l.ok ? '绿' : '红') + '] ' + l.label + (l.why ? ' —— ' + l.why : ''));
      if (!l.ok && l.fixCmd) console.log('        修法：' + l.fixCmd);
    });
    console.log('结论：' + r.hint);
    if (r.next) console.log('下一步：' + r.next);
  }
  process.exitCode = r.redCount;
}

if (require.main === module) main();
module.exports = { guardianCli: guardianCli, selfCheck: selfCheck, exec: exec };
