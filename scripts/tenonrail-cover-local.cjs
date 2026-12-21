#!/usr/bin/env node
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
/**
 * 随机封面本地化（2026-11-29 主人令）：把固定随机图库搬到本地，不再从网络拉。
 *
 * 事实（主人给）：15000 篇作品里 <200 有自己的封面（tu/），绝大多数用固定随机图库。
 * 代码证据：includes/media/category_query.php:264-265
 *   $seed = workId % 260 + 1; return 'https://<server.host>/avasuiji/'.$seed.'.jpg';
 *   即固定 260 张 avasuiji/1..260.jpg。
 * 显示尺寸：列表封面 .work-thumb 48×48 / 40×40 CSS px → 压到 120×120 WebP 足够（2.5x retina）。
 * 原图约 170KB/张 × 260 ≈ 44MB；压后目标 <5KB/张 × 260 ≈ 1.3MB，APK 可接受。
 *
 * 用法：
 *   node scripts/tenonrail-cover-local.cjs --fetch        下载 260 张原图到 .tmp-cover-local/
 *   node scripts/tenonrail-cover-local.cjs --compress     压成 WebP 到 content/avasuiji/（需 Pillow）
 *   node scripts/tenonrail-cover-local.cjs --sync-apk     同步到 APK assets
 *   node scripts/tenonrail-cover-local.cjs --verify       验 260 张齐全 + 总体积
 *   node scripts/tenonrail-cover-local.cjs --self-check
 * 退出码：0 绿 / 1 失败。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, '.tmp-cover-local');
const OUT = path.join(ROOT, 'content', 'avasuiji');
const APK = path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'public', 'app', 'your-project', 'avasuiji');
const N = 260;
const BASE = 'https://' + TENONRAIL_HOST + '/avasuiji/';

function fetchAll() {
  try { fs.mkdirSync(SRC, { recursive: true }); } catch (e) {}
  let ok = 0;
  for (let i = 1; i <= N; i++) {
    const dst = path.join(SRC, i + '.jpg');
    if (fs.existsSync(dst) && fs.statSync(dst).size > 1000) { ok++; continue; }
    const r = cp.spawnSync('curl', ['-s', '--max-time', '15', BASE + i + '.jpg', '-o', dst],
      { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
    if (r.status === 0 && fs.existsSync(dst) && fs.statSync(dst).size > 1000) ok++;
    else process.stderr.write('下载失败 ' + i + '\n');
  }
  console.log('[封面本地] 下载完成 ' + ok + '/' + N);
  return ok === N;
}

function compress() {
  const py = path.join(ROOT, 'scripts', 'lib', 'tenonrail-cover-compress.py');
  const r = cp.spawnSync('python', [py, SRC, OUT, String(N)], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
  process.stdout.write(String(r.stdout || ''));
  if (r.status !== 0) process.stderr.write(String(r.stderr || ''));
  return r.status === 0;
}

function syncApk() {
  try { fs.mkdirSync(APK, { recursive: true }); } catch (e) {}
  let n = 0;
  for (let i = 1; i <= N; i++) {
    const src = path.join(OUT, i + '.webp');
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(APK, i + '.webp'));
    n++;
  }
  console.log('[封面本地] APK 同步 ' + n + '/' + N);
  return n === N;
}

function verify() {
  let n = 0, bytes = 0;
  for (let i = 1; i <= N; i++) {
    const p = path.join(OUT, i + '.webp');
    if (fs.existsSync(p)) { n++; bytes += fs.statSync(p).size; }
  }
  const apkN = fs.existsSync(APK) ? fs.readdirSync(APK).filter(function (f) { return /\.webp$/.test(f); }).length : 0;
  console.log('[封面本地] web=' + n + '/' + N + ' apk=' + apkN + '/' + N
    + ' 体积=' + (bytes / 1024 / 1024).toFixed(2) + 'MB');
  return { n: n, apkN: apkN, bytes: bytes, ok: n === N && apkN === N };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('常量 260 张', N === 260);
    ck('源URL格式正确', /^https:\/\/[^/]+\/avasuiji\/1\.jpg$/.test(BASE + '1.jpg'));
    /* 2026-12-08（拆耦合）：category_query.php 属产品件，先按项目根找，再回退机器仓；
       两处都没有就打 [SKIP]，不计入 checks —— 不把"没验"当"验过了"。 */
    const _cq = (function () {
      try {
        const _p = require('./lib/tenonrail-project-config.cjs').project();
        const home = String((_p && _p.projectHome) || '').replace(/\\/g, '/');
        if (home) { const c = path.join(home, 'includes', 'media', 'category_query.php'); if (fs.existsSync(c)) return c; }
      } catch (e) { /* 回落机器仓 */ }
      const c2 = path.join(ROOT, 'includes', 'media', 'category_query.php');
      return fs.existsSync(c2) ? c2 : '';
    })();
    if (!_cq) console.log('[SKIP] 后端兜底函数未验：产品件 category_query.php 不在盘');
    else ck('后端兜底函数还在（本地化不改后端）', /avasuiji/.test(fs.readFileSync(_cq, 'utf8')));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--fetch') >= 0) process.exit(fetchAll() ? 0 : 1);
  if (argv.indexOf('--compress') >= 0) process.exit(compress() ? 0 : 1);
  if (argv.indexOf('--sync-apk') >= 0) process.exit(syncApk() ? 0 : 1);
  if (argv.indexOf('--verify') >= 0) { const r = verify(); process.exit(r.ok ? 0 : 1); }
  console.error('用法：node scripts/tenonrail-cover-local.cjs --fetch|--compress|--sync-apk|--verify|--self-check');
  process.exit(2);
}

module.exports = { fetchAll: fetchAll, compress: compress, syncApk: syncApk, verify: verify, N: N, OUT: OUT, APK: APK };
if (require.main === module) main();
