#!/usr/bin/env node
'use strict';

/**
 * 本轮改过的 JS/PHP 必须能解析，再 FTP / ota-only / deploy:fast。
 *
 *   node scripts/assert-syntax-changed.cjs
 *   node scripts/assert-syntax-changed.cjs path/a.js path/b.php
 *   node scripts/assert-syntax-changed.cjs --all-php
 *   node scripts/assert-syntax-changed.cjs --strict
 *   node scripts/assert-syntax-changed.cjs --self-test
 *
 * 无参：git diff HEAD 与暂存区里的 .js/.cjs/.mjs/.php。
 * 有路径：再检查这些文件（gitignore / 乙项目仓也要传进来）。
 * --all-php：改扫仓里全部 tracked 的 .php（发版前想一把过语法时用；件数与红数都报真读数）。
 * --strict（或环境 TENONRAIL_SHIP_STRICT=1）：PHP 运行时三档都找不到 ⇒ exit 2，把「缺运行时」从"算过"改成"没跑"。
 *   普通模式只打 [WARN] no-php，退出码不变（旧行为不误伤本地随手跑）。
 * PHP 取数走 scripts/lib/tenonrail-php-runtime.cjs 的三档解析（TENONRAIL_PHP → .tools/php → PATH），本件不再自己猜。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const phpRuntime = require('./lib/tenonrail-php-runtime.cjs');

const root = path.resolve(__dirname, '..');
/* 2026-11-23（接缝普查）：本件用 git 取"改了哪些文件"，必须打**主仓**。
   隔离发版的快照是目录拷贝、不是 git 仓库：在快照里跑 `git diff` 会返回空串，
   于是这一步变成"没改任何文件"的假绿（发版日志里 `[assert-syntax] no changed js/php` 就是它）。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');
const gitRoot = liveRootLib.liveRootFor(root);
const EXT = /\.(js|cjs|mjs|php)$/i;
const SKIP = /(^|\/)(node_modules|dist|\.gradle|vendor)(\/|$)/;

function gitNames() {
  const opts = { encoding: 'utf8', cwd: gitRoot };
  const a = spawnSync('git', ['diff', '--name-only', 'HEAD'], opts);
  const b = spawnSync('git', ['diff', '--name-only', '--cached'], opts);
  const names = String((a.stdout || '') + '\n' + (b.stdout || ''))
    .split(/\r?\n/)
    .map(function (s) { return s.trim().replace(/\\/g, '/'); })
    .filter(Boolean);
  return names;
}

function allPhpNames() {
  const r = spawnSync('git', ['ls-files', '--', '*.php'], { encoding: 'utf8', cwd: gitRoot });
  if (r.status !== 0) return [];
  return String(r.stdout || '').split(/\r?\n/).map(function (s) { return s.trim().replace(/\\/g, '/'); }).filter(Boolean);
}

function collect(extra, allPhp) {
  const set = {};
  (allPhp ? allPhpNames() : gitNames()).concat(extra || []).forEach(function (rel) {
    const n = String(rel || '').replace(/\\/g, '/');
    if (!n || SKIP.test(n) || !EXT.test(n)) return;
    set[n] = 1;
  });
  return Object.keys(set);
}

function checkOne(rel, ctx) {
  const abs = path.isAbsolute(rel) ? rel : path.join(root, rel);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { rel: rel, ok: true, skip: 'missing' };
  }
  if (/\.php$/i.test(abs)) {
    const one = phpRuntime.lint(root, abs, ctx && ctx.php);
    if (one.missing) {
      return { rel: rel, ok: true, skip: 'no-php' };
    }
    if (!one.ok) {
      return { rel: rel, ok: false, err: one.out };
    }
    return { rel: rel, ok: true };
  }
  const r = spawnSync(process.execPath, ['--check', abs], { encoding: 'utf8' });
  if (r.status !== 0) {
    return { rel: rel, ok: false, err: String(r.stderr || r.stdout || 'node --check failed').trim() };
  }
  return { rel: rel, ok: true };
}

function run(extra, opts) {
  const o = opts || {};
  const ctx = { php: phpRuntime.resolve(root, o) };
  const files = collect(extra, o.allPhp);
  const fails = [];
  let phpScanned = 0;
  let phpRed = 0;
  let phpSkipped = 0;
  files.forEach(function (rel) {
    const one = checkOne(rel, ctx);
    if (/\.php$/i.test(rel)) {
      if (one.skip === 'no-php') phpSkipped += 1;
      else { phpScanned += 1; if (!one.ok) phpRed += 1; }
    }
    if (!one.ok) fails.push(one);
  });
  return {
    files: files,
    fails: fails,
    php: ctx.php,
    phpScanned: phpScanned,
    phpRed: phpRed,
    phpSkipped: phpSkipped
  };
}

function selfTest() {
  const me = 'scripts/assert-syntax-changed.cjs';
  const ctx = { php: phpRuntime.resolve(root) };
  const one = checkOne(me, ctx);
  if (!one.ok) {
    console.error('[FAIL] self --check ' + (one.err || ''));
    process.exit(1);
  }
  console.log('[OK] assert-syntax-changed self-test｜' + phpRuntime.reportLine(ctx.php, 0, 0));
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-test') >= 0) {
    selfTest();
    return;
  }
  const strict = argv.indexOf('--strict') >= 0 || process.env.TENONRAIL_SHIP_STRICT === '1';
  const allPhp = argv.indexOf('--all-php') >= 0;
  const extra = argv.filter(function (a) { return a && a.charAt(0) !== '-'; });
  const out = run(extra, { allPhp: allPhp });
  if (!allPhp) {
    out.files.forEach(function (f) {
      console.log('[assert-syntax] check ' + f);
    });
  }
  if (!out.files.length && !extra.length && !allPhp) {
    console.log('[assert-syntax] no changed js/php');
    console.log('[assert-syntax] ' + phpRuntime.reportLine(out.php, 0, 0));
    return;
  }
  console.log('[assert-syntax] ' + phpRuntime.reportLine(out.php, out.phpScanned, out.phpRed));
  if (out.fails.length) {
    out.fails.forEach(function (f) {
      console.error('[FAIL] ' + f.rel + '\n' + f.err);
    });
    process.exit(1);
  }
  if (!out.php.ok && out.phpSkipped > 0) {
    if (strict) {
      console.error('[FAIL] no-php：' + out.phpSkipped + ' 件 PHP 一次都没检查（三档全空：TENONRAIL_PHP → .tools/php → PATH）；strict/发版模式按「没跑」判，exit 2');
      process.exit(2);
    }
    console.log('[WARN] no-php：' + out.phpSkipped + ' 件 PHP 没做语法检查（三档全空：TENONRAIL_PHP → .tools/php → PATH）——本轮不算检查过');
  }
  console.log('[assert-syntax] ' + out.files.length + ' file(s) ok');
}

module.exports = { collect, checkOne, run };

if (require.main === module) {
  main();
}
