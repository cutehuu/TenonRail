'use strict';

/**
 * PHPGATE：PHP 运行时解析（两道闸共用这一份，禁止再写第二份）。
 *
 * 三档顺序写死（2026-11-28 主人令：PHP 是公共运行时，上 G 盘根目录）：
 *   ① 环境变量 TENONRAIL_PHP（指哪打哪，沙箱反跑就用它）
 *   ② 公共运行时 <PHP_HOME>/php.exe（其他项目复用，不进 tenonrail）
 *   ③ PATH 上的 php
 * 找到就真跑 `-v` 取版本串（读数是跑出来的，不写死）；三档全空 ⇒ ok:false。
 * 公共绝对路径天然解决「快照 worktree 没 .tools/php」的老问题，不再需要 repo/liveRoot 派生档。
 *
 *   const php = require('./lib/tenonrail-php-runtime.cjs');
 *   const ctx = php.resolve(root);            // {ok, cmd, version, source, tier, tried}
 *   php.lint(root, abs, ctx);                  // {ok, missing, out}
 *   php.reportLine(ctx, 扫, 红);               // 'php=… 扫=N 红=M'
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ENV_VAR = 'TENONRAIL_PHP';
const PROBE_MS = 20000;
const LINT_MS = 30000;

function isFile(p) {
  try { return !!p && fs.statSync(p).isFile(); } catch (e) { return false; }
}

function liveRootOf(root) {
  try {
    const rr = require('../../regression/lib/repo-root.cjs');
    return String(rr.repoLiveRoot ? rr.repoLiveRoot() : '') || '';
  } catch (e) { return ''; }
}

function candidates(root) {
  const env = String(process.env[ENV_VAR] || '').trim();
  const out = [];
  if (env) out.push({ tier: 1, source: ENV_VAR, cmd: env });
  /* 2026-11-28：主人令公共运行时上 G 盘根目录；绝对路径在快照 worktree 里也成立。
     TENONRAIL_NO_SHARED_PHP=1 只给反跑夹具用，模拟"三档全空"。 */
  if (!String(process.env.TENONRAIL_NO_SHARED_PHP || '').trim()) {
    out.push({ tier: 2, source: 'shared-win', cmd: '<PHP_HOME>\\php.exe' });
  }
  out.push({ tier: 3, source: 'PATH', cmd: 'php' });
  return out;
}

function versionOf(cmd) {
  const r = spawnSync(cmd, ['-v'], { encoding: 'utf8', timeout: PROBE_MS });
  if (r.error || r.status !== 0) return '';
  return String(r.stdout || '').split(/\r?\n/)[0].trim();
}

function resolve(root, opts) {
  const cache = opts && opts.cache;
  if (cache && cache.php) return cache.php;
  const picked = { ok: false, cmd: '', version: '', source: '', tier: 0, tried: [] };
  candidates(root).forEach(function (c) {
    if (picked.ok) return;
    if (c.tier !== 3 && !isFile(c.cmd)) {
      picked.tried.push(c.source + '=absent');
      return;
    }
    const v = versionOf(c.cmd);
    if (!v) {
      picked.tried.push(c.source + '=no-response');
      return;
    }
    picked.ok = true;
    picked.cmd = c.cmd;
    picked.version = v;
    picked.source = c.source;
    picked.tier = c.tier;
    picked.tried.push(c.source + '=ok');
  });
  if (cache) cache.php = picked;
  return picked;
}

function lint(root, abs, ctx) {
  if (!ctx || !ctx.ok) return { ok: true, missing: true, out: '' };
  const r = spawnSync(ctx.cmd, ['-l', abs], { encoding: 'utf8', cwd: root, timeout: LINT_MS });
  if (r.error) {
    return { ok: false, missing: false, out: 'php -l 起不来：' + String(r.error.message || r.error.code) };
  }
  if (r.status !== 0) {
    return { ok: false, missing: false, out: String(r.stderr || r.stdout || 'php -l failed').trim() };
  }
  return { ok: true, missing: false, out: String(r.stdout || '').trim() };
}

function reportLine(ctx, scanned, red) {
  return 'php=' + (ctx && ctx.ok ? ctx.version : 'missing(' + (ctx && ctx.tried ? ctx.tried.join(',') : '') + ')')
    + ' 扫=' + scanned + ' 红=' + red;
}

module.exports = {
  ENV_VAR: ENV_VAR,
  candidates: candidates,
  resolve: resolve,
  lint: lint,
  reportLine: reportLine
};
