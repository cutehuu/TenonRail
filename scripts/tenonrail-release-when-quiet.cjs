#!/usr/bin/env node
'use strict';
/**
 * 静默窗口发版（2026-11-25）
 *
 * 病：两个窗同时改机器件时，发版快照总撞中间态（实测连 4 轮，每轮 13 分钟白跑）：
 *     快照钉的是当刻 HEAD，而另一窗每几分钟就推一笔。
 *
 * 本件：等「世界静止」再起发版——
 *   ① HEAD 连续 --stable 秒不动；
 *   ② 没有 release-auto / deploy-orchestrator 在跑；
 *   ③ 没有 git 进程、没有 .git/index.lock；
 *   ④ 若盘上有立刻修单：先跑发版五检（出链）；绿 ⇒ 旧单按证据作废（归档），红 ⇒ 退出交会话修。
 * 然后前台 spawn release-auto（继承 stdio），退出码即它的退出码。
 *
 * 用法：
 *   node scripts/tenonrail-release-when-quiet.cjs --stable=180 --timeout=5400
 * 退出：release 的退出码；3=等不到静默窗口；4=旧单根因仍在（真红）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, dflt) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 3) : dflt;
}
const STABLE_SEC = Number(arg('stable', 180));
const TIMEOUT_SEC = Number(arg('timeout', 5400));
const TICKET = path.join(ROOT, 'docs', 'wip', '_修红器-立刻修.md');

function run(cmd, args, opts) {
  return cp.spawnSync(cmd, args, Object.assign({ cwd: ROOT, encoding: 'utf8' }, opts || {}));
}
function head() {
  const r = run('git', ['rev-parse', 'HEAD']);
  return r.status === 0 ? String(r.stdout || '').trim() : '';
}
function releaseAlive() {
  const ps = run('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'release-auto|deploy-orchestrator' } | Select-Object -ExpandProperty ProcessId"],
    { encoding: 'utf8', timeout: 20000 });
  return String(ps.stdout || '').trim().length > 0;
}
function gitBusy() {
  if (fs.existsSync(path.join(ROOT, '.git', 'index.lock'))) return true;
  const ps = run('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='git.exe'\" | Select-Object -ExpandProperty ProcessId"],
    { encoding: 'utf8', timeout: 20000 });
  return String(ps.stdout || '').trim().length > 0;
}
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(50, ms)); }
function stamp() {
  const d = new Date();
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function archiveTicket(why) {
  const dst = path.join(ROOT, 'docs', 'wip', '_修红器-撤单记录-' + stamp() + '.md');
  try {
    fs.renameSync(TICKET, dst);
    console.log('[quiet] 旧修单按证据作废并归档：' + path.basename(dst));
    console.log('[quiet] 原因：' + why);
    return true;
  } catch (e) { console.log('[quiet] 归档失败：' + e.message); return false; }
}

function main() {
  const t0 = Date.now();
  let lastHead = head();
  let sameSince = Date.now();
  console.log('[quiet] 等静默窗口：HEAD=' + String(lastHead).slice(0, 9) + ' stable=' + STABLE_SEC + 's');
  while (Date.now() - t0 < TIMEOUT_SEC * 1000) {
    sleep(5000);
    const h = head();
    if (h !== lastHead) { lastHead = h; sameSince = Date.now(); console.log('[quiet] HEAD 变了 → ' + String(h).slice(0, 9) + '，重新计时'); continue; }
    if (releaseAlive()) { sameSince = Date.now(); console.log('[quiet] 有发版在跑，等'); continue; }
    if (gitBusy()) { sameSince = Date.now(); console.log('[quiet] git 忙/有锁，等'); continue; }
    if (Date.now() - sameSince < STABLE_SEC * 1000) continue;

    /* 静默达成：先处理旧单 */
    if (fs.existsSync(TICKET)) {
      console.log('[quiet] 盘上有立刻修单：先出链跑发版五检出证据');
      const sr = run(process.execPath, ['scripts/tenonrail-ship-ready.cjs', '--print'], { encoding: 'utf8', timeout: 300000 });
      const out = String(sr.stdout || '') + String(sr.stderr || '');
      if (sr.status === 0) {
        archiveTicket('出链五检在现树全绿（旧单描述的红在 HEAD ' + String(lastHead).slice(0, 9) + ' 复跑已不存在）');
      } else {
        console.log('[quiet] 五检仍红 ⇒ 真红交会话：');
        console.log(out.split(/\r?\n/).filter(function (l) { return /FAIL|\[OK\] 发版五检/.test(l); }).slice(0, 6).join('\n'));
        return 4;
      }
    }
    console.log('[quiet] 静默窗口达成（HEAD ' + String(lastHead).slice(0, 9) + '），起发版');
    const env = Object.assign({}, process.env, { TENONRAIL_DEPLOY_HEAL_LOOP: '0', TENONRAIL_RELEASE_WAIT_MIN: '3' });
    const r = cp.spawnSync(process.execPath, ['scripts/tenonrail-release-auto.cjs', '--preset=store', '--max=1'], { cwd: ROOT, stdio: 'inherit', env: env });
    return r.status == null ? 1 : r.status;
  }
  console.log('[quiet] 等满 ' + TIMEOUT_SEC + 's 没有静默窗口，退出（不空转）');
  return 3;
}

process.exit(main());
