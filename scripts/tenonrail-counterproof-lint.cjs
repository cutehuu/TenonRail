#!/usr/bin/env node
'use strict';
/**
 * 三审三验补强 · 反证件静态检查（只报不改）
 *
 * 依据：规范 §4.2-736／737／738（REVIEW-BACKSTOP-3）
 *   B2 前半：反证取「改前版本」必须锚开刀父提交，不许用 HEAD
 *   B2 后半：计数类断言一律用相对量，不许钉死某个具体数
 *   B1 弱形式：反证件本身必须语法可解析、且含 report( 断言
 *
 * 范围：默认只扫 regression/counterproof/_int/*counterproof*.cjs —— 临时诊断脚本不在此命名面内，
 *       现网实测那里有 5 处 HEAD: 用法，扫全会立刻大面积误伤（见判据稿 §七-2）。
 *
 * 用法：
 *   node scripts/tenonrail-counterproof-lint.cjs            扫默认目录
 *   node scripts/tenonrail-counterproof-lint.cjs --dir=<d>  扫指定目录（反证夹具用）
 *   node scripts/tenonrail-counterproof-lint.cjs --json     结构化输出
 * 退出：0 全过 / 1 有红 / 2 用法错
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const dirArg = args.filter(function (a) { return a.indexOf('--dir=') === 0; })[0];
const asJson = args.indexOf('--json') >= 0;
const DIR = dirArg ? path.resolve(ROOT, dirArg.slice('--dir='.length)) : path.join(ROOT,'regression','counterproof','_int');

/* B2 前半：'HEAD:' / "HEAD:" 出现在代码行即为红。注释行不算（注释不是取数）。 */
const RE_HEAD = /['"]HEAD:['"]/;
/* B2 后半：计数类变量 === 字面数字。变量名收窄到计数词，避免误伤 status === 0（退出码是合法常量）。 */
const RE_COUNT = /\b(n|kn|knives|count|cnt)\w*\s*===\s*\d+\b/;
const RE_COMMENT = /^\s*(\/\/|\*|\/\*)/;
/* 豁免：行内 `lint-ok` 且**必须带理由**（与 §4.2 的 @patch-global 同范式）。
   为什么需要：反证件自身必然包含「坏形态的字符串」当夹具（如 'git',['show','HEAD:'+rel]），
   不豁免就会自己扫自己；但不许裸豁免——理由为空即按未豁免处理。 */
const RE_EXEMPT = /lint-ok\s*[:：]?\s*(\S.+)$/;

function walk() {
  let names = [];
  try {
    names = fs.readdirSync(DIR).filter(function (f) { return /counterproof.*\.cjs$/i.test(f); });
  } catch (e) {
    return { err: '目录读不到：' + DIR + '（' + e.message + '）', files: [] };
  }
  return { err: '', files: names.sort() };
}

function checkOne(name) {
  const abs = path.join(DIR, name);
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  const src = fs.readFileSync(abs, 'utf8');
  const hits = [];
  src.split(/\r?\n/).forEach(function (line, i) {
    if (RE_COMMENT.test(line)) return; // 注释不算
    if (RE_EXEMPT.test(line)) return;  // 带理由的显式豁免（裸 lint-ok 不算）
    if (RE_HEAD.test(line)) {
      hits.push({ rule: 'B2-HEAD', line: i + 1, text: line.trim().slice(0, 120) });
    }
    if (RE_COUNT.test(line)) {
      hits.push({ rule: 'B2-COUNT', line: i + 1, text: line.trim().slice(0, 120) });
    }
  });
  /* B1 弱形式：语法可解析 + 有断言载体。
     载体的三种真实形态都要认，否则会误伤现网存量：
       ① report()/pass()/assert  —— 本支线各刀
       ② 用例表（expect: 期望字面 + 逐例跑）—— 第一刀 `_review-chain-counterproof.cjs`
       ③ 直接打印 [OK]/[FAIL] —— `_k38`／`_s6`
     只认 ① 会把 ②③ 判红（实测踩过）。 */
  const syn = cp.spawnSync(process.execPath, ['-c', abs], { encoding: 'utf8' });
  if (syn.status !== 0) hits.push({ rule: 'B1-SYNTAX', line: 0, text: String(syn.stderr || '').split('\n')[0] });
  const hasAssert = /report\s*\(|pass\s*\(|assert|\bexpect\s*:|\[OK\]|\[FAIL\]|全绿|passN|badN|\d+\s*例/.test(src);
  if (!hasAssert) hits.push({ rule: 'B1-NO-ASSERT', line: 0, text: '全文无断言载体（report/pass/assert/expect/[OK]/[FAIL] 均无）' });
  return { file: rel, hits: hits };
}

function main() {
  const w = walk();
  if (w.err) {
    console.error('[counterproof-lint] ' + w.err);
    process.exit(2);
  }
  if (!w.files.length) {
    console.error('[counterproof-lint] 目标目录下没有 *counterproof*.cjs：' + DIR);
    process.exit(2);
  }
  const results = w.files.map(checkOne);
  const totalHits = results.reduce(function (a, r) { return a + r.hits.length; }, 0);

  if (asJson) {
    console.log(JSON.stringify({ dir: path.relative(ROOT, DIR).replace(/\\/g, '/'), files: results, hits: totalHits }, null, 1));
  } else {
    results.forEach(function (r) {
      if (!r.hits.length) {
        console.log('[OK] ' + r.file);
      } else {
        console.log('[FAIL] ' + r.file + '（' + r.hits.length + ' 处）');
        r.hits.forEach(function (h) {
          console.log('       ' + h.rule + ' :' + h.line + ' ' + h.text);
        });
      }
    });
    console.log('[counterproof-lint] 文件 ' + results.length + ' 份／红 ' + totalHits + ' 处'
      + (totalHits ? '' : '（B1 弱形式 + B2 两条全过）'));
    if (totalHits) {
      console.log('[counterproof-lint] 处置：B2-HEAD ⇒ 改锚开刀父提交；B2-COUNT ⇒ 改相对量（n >= 7 / === baseN + 1 / 正则 \\d+）；B1-* ⇒ 先让反证能跑通');
      console.log('[counterproof-lint] 提醒（B3 不可机器化，靠人）：写「由 X 承接」前先跑一次 X；跑出可疑的 0 也算跑不通，写「待补」。');
    }
  }
  process.exit(totalHits ? 1 : 0);
}

main();
