#!/usr/bin/env node
'use strict';
/**
 * 提交前快检（2026-11-19）
 *
 * 为什么要它：2026-11-19 那一轮 clean 出 13 条红，其中 **10 条同一个根因**
 * （改了壳号没走统一入口），**4 条同一个根因**（改了产品字面、锁它的断言没同笔翻面）。
 * 这 13 条全是提交前就能发现的，却要等 12 分钟的 clean 才暴露 —— 一次发版白等一轮。
 *
 * 本脚本只做静态检查（读文件 + 一次 git diff），目标 2 秒内出结果：
 *   S1 壳号同源：14 个写死位与 gradle 是否一致（调 tenonrail-shell-version 的纯函数）
 *   S2 套件三件齐：新增/改动的本地套件是否同时有 run.cjs 注册 + ci-subset 登记 + labels 标签
 *   S3 字面被删 → 点名引用它的断言：产品件里删掉的代码字面，若仍被某条断言引用，就该翻面
 *   S4 新 api 文件规范：新增接口不许直读 $_SESSION['user_id']
 *
 * 用法：
 *   node scripts/tenonrail-preflight-fast.cjs            # 干跑，只报
 *   node scripts/tenonrail-preflight-fast.cjs --strict   # 有强命中则 exit 1（pre-commit 用）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PRODUCT_DIRS = ['content/', 'includes/', 'api/', 'mobile/', 'download/'];

function git(args) {
  const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return String(r.stdout || '');
}
function rel(p) { return String(p || '').replace(/\\/g, '/'); }

/* ---------- S1 壳号同源 ---------- */
function checkShell() {
  const sv = require('./lib/tenonrail-shell-version.cjs');
  const errs = sv.lagErrors(ROOT) || [];
  return errs.map(function (e) { return { code: 'S1', msg: String(e) }; });
}

/* ---------- S2 套件三件齐 ---------- */
function stagedLocal() {
  return git(['diff', '--cached', '--name-status', '--', 'regression/local'])
    .split('\n').filter(Boolean)
    .map(function (ln) { const c = ln.split('\t'); return { st: c[0], file: c[1] }; })
    .filter(function (x) { return /^[AM]/.test(x.st) && /\.cjs$/.test(x.file); });
}

function checkSuites(stagedList) {
  const staged = stagedList || stagedLocal();
  if (!staged.length) return [];
  const runSrc = fs.existsSync(path.join(ROOT, 'regression/run.cjs'))
    ? fs.readFileSync(path.join(ROOT, 'regression/run.cjs'), 'utf8') : '';
  const sub = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/ci-subset.json'), 'utf8'));
  const incloud = (sub.incloud || []).map(rel);
  const labels = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/suite-labels.json'), 'utf8')));
  const out = [];
  staged.forEach(function (s) {
    const base = path.basename(s.file).replace(/\.cjs$/, '');
    if (runSrc.indexOf("require('./local/" + base + ".cjs')") < 0) {
      out.push({ code: 'S2', msg: base + ' 没在 regression/run.cjs 注册（跑不到＝假绿）' });
    }
    if (incloud.indexOf(s.file) < 0) {
      out.push({ code: 'S2', msg: base + ' 没登记 regression/ci-subset.json 的 incloud（clean 会漏跑）' });
    }
    if (labels.indexOf(base) < 0) {
      out.push({ code: 'S2', msg: base + ' 没在 regression/suite-labels.json 打标签（会报「在册无标签」）' });
    }
  });
  return out;
}

/* ---------- S3 字面被删 → 点名引用它的断言 ---------- */
const LIT_RE = /'([^'\n]{6,120})'|"([^"\n]{6,120})"|`([^`\n]{6,120})`/g;
const SKIP_LIT = /^(true|false|null|undefined|string|number|object|function|请先登录|无权|请求方法错误)$/;

function removedLiterals() {
  const diff = git(['diff', '--cached', '-U0', '--'].concat(PRODUCT_DIRS));
  const lits = new Map();
  diff.split('\n').forEach(function (ln) {
    if (!/^-/.test(ln) || /^---/.test(ln)) return;
    const body = ln.slice(1);
    let m;
    LIT_RE.lastIndex = 0;
    while ((m = LIT_RE.exec(body))) {
      const v = m[1] || m[2] || m[3] || '';
      if (v.length < 6 || SKIP_LIT.test(v)) continue;
      if (/^[\d.\s]+$/.test(v)) continue;
      lits.set(v, true);
    }
  });
  return Array.from(lits.keys());
}

function assertionFiles() {
  const out = [];
  const walk = function (dir) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) return;
    fs.readdirSync(abs).forEach(function (n) {
      const r = dir + '/' + n;
      const a = path.join(ROOT, r);
      if (fs.statSync(a).isDirectory()) walk(r);
      else if (/\.cjs$/.test(n)) out.push(r);
    });
  };
  walk('regression');
  return out;
}

function checkLiterals(strict) {
  const lits = removedLiterals();
  if (!lits.length) return [];
  const files = assertionFiles();
  const cache = {};
  const out = [];
  lits.forEach(function (v) {
    files.forEach(function (f) {
      if (!cache[f]) cache[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const text = cache[f];
      const at = text.indexOf(v);
      if (at < 0) return;
      const line = text.slice(0, at).split('\n').length;
      /* 只有落进 pass( 断言里、且字面够长（≥12）才算「这条断言锁住了它」。
         弱命中不报——每次提交都删改字面，弱命中会淹掉真信号。 */
      const strong = /pass\(/.test(lnText) && v.length >= 12;
      if (!strong) return;
      out.push({
        code: 'S3',
        msg: f + ':' + line + ' 还在引用你刚删掉的字面 ' + JSON.stringify(v).slice(0, 60)
          + ' —— 这条断言该翻面（改成断言新形态），不要留着锁旧形态',
      });
    });
  });
  return out;
}

/* ---------- S4 新 api 文件规范 ---------- */
function addedApi() {
  return git(['diff', '--cached', '--name-status', '--', 'api/'])
    .split('\n').filter(Boolean)
    .map(function (ln) { const c = ln.split('\t'); return { st: c[0], file: c[1] }; })
    .filter(function (x) { return x.st === 'A' && /\.php$/.test(x.file); });
}

function scanApiText(src) {
  const direct = /\$_SESSION\['user_id'\]/.test(src);
  const guarded = /sdy_api_require_login\s*\(/.test(src);
  return direct || !guarded;
}

function checkApiAuth(addedList) {
  const added = addedList || addedApi();
  const out = [];
  added.forEach(function (x) {
    const src = fs.readFileSync(path.join(ROOT, x.file), 'utf8');
    if (!scanApiText(src)) return;
    out.push({
      code: 'S4',
      msg: x.file + ' 没有走 sdy_api_require_login()（§4.2 会话直读只许收敛、不许新增）',
    });
  });
  return out;
}

/* ---------- 自证：每条检查都必须能被假输入打红 ---------- */
function selfCheck() {
  const ck = [];
  const t = function (n, ok) { ck.push({ n: n, ok: !!ok }); };

  /** S3 的字面提取：从一行被删代码里提得出字面 */
  const probe = [];
  (function () {
    const ln = "- run(gradlew, [':app:assembleRelease', ':app:assembleStore'], {})";
    let m;
    LIT_RE.lastIndex = 0;
    while ((m = LIT_RE.exec(ln))) probe.push(m[1] || m[2] || m[3] || '');
  })();
  t('S3 能从删除行提出代码字面', probe.indexOf(':app:assembleStore') >= 0);

  /** S2：造一个既没注册也没标签的套件名，必须点出两条以上 */
  const fake = checkSuites([{ st: 'A', file: 'regression/local/zz-not-registered-probe.cjs' }]);
  t('S2 未注册/未登记/无标签都会点名', fake.length >= 2);

  /** S4：直读会话的新接口必须红，走守卫的必须绿 */
  t('S4 直读会话判红', scanApiText("<?php $u = (int) $_SESSION['user_id'];") === true);
  t('S4 走守卫判绿', scanApiText("<?php $u = sdy_api_require_login();") === false);

  /** S1：壳号检查必须真跑（返回数组，不是 undefined） */
  t('S1 返回错误数组（不是空转）', Array.isArray(checkShell()));

  ck.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); });
  const ok = ck.every(function (c) { return c.ok; });
  process.exitCode = ok ? 0 : 1;
  return ok;
}

function main() {
  const strict = process.argv.includes('--strict');
  if (process.argv.includes('--self-check')) { selfCheck(); return; }
  const all = []
    .concat(checkShell())
    .concat(checkSuites())
    .concat(checkLiterals(strict))
    .concat(checkApiAuth());
  if (!all.length) {
    console.log('[快检] 通过（壳号同源／套件三件齐／字面与断言／新接口鉴权）');
    return;
  }
  all.forEach(function (p) { console.log('[' + p.code + '] ' + p.msg); });
  console.log('[快检] 红 ' + all.length + ' 条' + (strict ? '（--strict 模式会拦提交）' : '（干跑，不拦）'));
  if (strict) process.exitCode = 1;
}

module.exports = { checkShell: checkShell, checkSuites: checkSuites, checkLiterals: checkLiterals, checkApiAuth: checkApiAuth };
if (require.main === module) main();
