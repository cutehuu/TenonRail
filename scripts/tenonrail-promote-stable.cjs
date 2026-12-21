#!/usr/bin/env node
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
/**
 * 正式版提升（promote_stable）·带闸（2026-11-11 EVOLVE-2 第五步）
 *
 * 现状：正式发版靠「口令」人工点一下 `api/release-promote.php`（仅站长），点完没有任何程序复核
 * 「提的是不是刚验过的那一版」。这一步错一次，全量用户就吃到一个没验过的包。
 *
 * 本件把提升做成四道闸 + 一次可复核的动作：
 *   1. 本地 latest 号必须等于线上 latest 静态清单号（提的是刚上线那版，不是旧号）；
 *   2. stable 号必须 ≠ latest 号（没有可提的就直说）；
 *   3. latest 的 zip 必须两腿可取（Range 206）——包不完整不提；
 *   4. 发版守卫不得在跑（避免与正在进行的发版抢 HEAD/发布位）。
 * 通过后：默认只打印计划（dry-run）；`--apply` 才真的 POST，并用站长会话（回归账号）鉴权。
 *
 * 用法：
 *   node scripts/tenonrail-promote-stable.cjs              只体检 + 打印计划
 *   node scripts/tenonrail-promote-stable.cjs --apply      真提升（需 SDY_REGRESSION_LOGIN_USER/PASS 且该号是站长）
 *
 * 退出码：0 可提/已提；1 闸红（列出原因）；2 环境不满足（无口令会话/网络不通）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BASE = (process.env.SDY_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
const { fetchUrl } = require('../regression/lib/http-fetch.cjs');
const { loginWebSession, resolveRegressionAccounts, regressionAccountsHint } = require('../regression/lib/login-http.cjs');

async function json(url) {
  const r = await fetchUrl(url, { timeout: 20000 });
  if (!(r.status >= 200 && r.status < 300)) throw new Error('HTTP ' + r.status + ' ← ' + url);
  return JSON.parse(r.body);
}

function localRev() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'mobile', 'native', 'manifest.json'), 'utf8'));
    return /^\d+$/.test(String(j.revision || '')) ? String(j.revision) : '';
  } catch (e) { return ''; }
}

async function mirrorStableToOss(revision) {
  const publishRoot = path.join(ROOT, 'app', 'mobile', 'native');
  const manifest = JSON.parse(fs.readFileSync(path.join(publishRoot, 'manifest.json'), 'utf8'));
  if (String(manifest.revision || '') !== revision) throw new Error('本地 OTA 实物与已切换的正式修订不一致');
  require('./mobile-native-ota-index.cjs').assertManifestMatchesDisk(publishRoot, manifest, 'stable-owner-mirror');
  return require('./ota-oss-pack.cjs').uploadOtaChannel({
    channel: 'stable', revision: revision, publishRoot: publishRoot,
    zipPath: path.join(publishRoot, revision + '.zip'), files: manifest.files, manifest,
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('用法：node scripts/tenonrail-promote-stable.cjs [--apply]（默认为只读核验，正式切换须站长会话）');
    return;
  }
  const apply = argv.indexOf('--apply') >= 0;
  const fails = [];
  let latest = null, stable = null;
  try {
    latest = await json(BASE + '/app/mobile/native/manifest.json');
    stable = await json(BASE + '/app/mobile/native-stable/manifest.json');
  } catch (e) {
    console.error('[promote] 线上两份清单读不到，拒绝提升：' + ((e && e.message) || e));
    process.exit(2);
  }
  const lr = String(latest.revision || '');
  const sr = String(stable.revision || '');
  const lc = localRev();
  if (!lr) fails.push('线上 latest 清单缺 revision');
  if (lc && lc !== lr) fails.push('本地 latest ' + lc + ' ≠ 线上 latest ' + lr + '（提的不是刚上线那版）');
  if (lr && sr === lr) fails.push('stable 已经等于 latest（' + sr + '），没有可提的');
  /* 提升前只验 latest 腿的 zip：stable 腿的同号 zip 是 promote 时由 native 复制过去的，
     提升前当然 404——把它当红灯就是拿「还没发生的事」当失败（本轮实测踩到一次）。 */
  try {
    const r = await fetchUrl(BASE + '/app/mobile/native/' + lr + '.zip', { headers: { Range: 'bytes=0-1023' }, timeout: 15000 });
    if (Number(r.status) !== 206) fails.push('latest 腿的 ' + lr + '.zip 取不到（HTTP ' + r.status + '）');
  } catch (e) {
    fails.push('zip 探测失败：' + ((e && e.message) || e));
  }
  /* 守卫在跑就不许动发布位 */
  try {
    const g = spawnSync(process.execPath, ['scripts/tenonrail-release-guard.cjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
    if (g.status !== 0) fails.push('发版守卫在跑（或状态不可读），先等它收尾：' + String(g.stdout || '').trim().slice(0, 120));
  } catch (e) { /* 守卫不可用时不阻断，但记录 */ }

  console.log('[promote] 计划：stable ' + (sr || '?') + ' → ' + (lr || '?'));
  if (fails.length) {
    console.log('[promote] 闸红 ' + fails.length + ' 条：');
    fails.forEach(function (f) { console.log('  - ' + f); });
    process.exit(1);
  }
  if (!apply) {
    console.log('[promote] 体检通过（dry-run）。真提升加 --apply；需要站长会话（仅站长可转正式版）。');
    process.exit(0);
  }
  const accounts = resolveRegressionAccounts();
  if (!accounts.length) {
    console.error('[promote] 没有回归账号口令，无法鉴权：' + regressionAccountsHint());
    process.exit(2);
  }
  const s = await loginWebSession(BASE, accounts[0]);
  if (s.error) { console.error('[promote] 登录失败：' + s.error); process.exit(2); }
  const cookie = Object.keys(s.jar || {}).map(function (k) { return k + '=' + s.jar[k]; }).join('; ');
  const res = await fetchUrl(BASE + '/api/release-promote.php', { method: 'POST', headers: { Cookie: cookie }, body: '' });
  let out = {};
  try { out = JSON.parse(res.body); } catch (e) { out = {}; }
  if (res.status !== 200 || !out.success) {
    console.error('[promote] 提升失败 HTTP ' + res.status + '：' + (out.message || res.body.slice(0, 200)));
    process.exit(1);
  }
  const after = await json(BASE + '/app/mobile/native-stable/manifest.json');
  let ok = String(after.revision || '') === lr;
  if (ok) {
    /* 提升后 stable 腿的 zip 必须真的到得了（这是「提完之后用户能不能更新」的判据） */
    try {
      const z = await fetchUrl(BASE + '/app/mobile/native-stable/' + lr + '.zip', { headers: { Range: 'bytes=0-1023' }, timeout: 15000 });
      if (Number(z.status) !== 206) { ok = false; console.log('[promote] ! stable 腿 zip 取不到：HTTP ' + z.status); }
    } catch (e) { ok = false; console.log('[promote] ! stable 腿 zip 探测失败：' + ((e && e.message) || e)); }
  }
  console.log('[promote] 提升完成：stable ' + sr + ' → ' + String(after.revision || '?') + (ok ? '  ✓' : '  ✗ 与 latest 不符'));
  if (!ok) process.exit(1);
  try {
    const mirror = await mirrorStableToOss(lr);
    if (!mirror.ok) throw new Error(mirror.reason || 'OSS 没有成功回执');
    console.log('[promote] 正式站点与 OSS 镜像已写入，revision=' + lr);
  } catch (error) {
    console.error('[promote] 正式站点已切换，OSS 镜像待核对：' + error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch(function (e) { console.error('[promote] fatal: ' + ((e && e.message) || e)); process.exit(1); });
}
