/**
 * §4.2-569 方案自称现网已有的函数、字段、部署路径、探针，必须打开到签名和原文。
 * 只写路径:行号或一小段不算齐。不追溯文档版本早于 2026-10-12e。
 */
'use strict';

function planDay(md) {
  const m = String(md || '').match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return '';
  return m[1] + (m[2] || '');
}

function needsCiteFull(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-12') return true;
  if (day === '2026-10-12' && letter >= 'e') return true;
  return false;
}

function checkCiteFull(md, fails) {
  const ver = planDay(md);
  if (!needsCiteFull(ver)) return;
  const text = String(md || '');
  if (!/函数签名：/.test(text)) {
    fails.push('文档≥2026-10-12e 要改的函数须写函数签名：含现网形参（规范 §4.2-569）');
  }
  if (!/现网已有/.test(text) || !/现网没有/.test(text)) {
    fails.push('文档≥2026-10-12e 方案用到的字段须分别写现网已有与现网没有（规范 §4.2-569）');
  }
  if (!/探针写入：/.test(text)) {
    fails.push('文档≥2026-10-12e 沿用探针须写探针写入：到 accept 的字段（规范 §4.2-569）');
  }
  if (!/行为表原文：/.test(text)) {
    fails.push('文档≥2026-10-12e 引用行为表须写行为表原文：加行号（规范 §4.2-569）');
  }
  if (/待改/.test(text) && /\.php/.test(text) && !/deploy-native-app-server\.cjs:\d+/.test(text)) {
    fails.push('文档≥2026-10-12e 改到的 PHP 须写 deploy-native-app-server.cjs:行号（规范 §4.2-569）');
  }
  if (/extractFn/.test(text) && !/不在文件顶层/.test(text) && !/文件顶层/.test(text)) {
    fails.push('文档≥2026-10-12e extractFn 须写该函数在文件顶层或不在文件顶层（规范 §4.2-569）');
  }
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  const needCallee = day > '2026-10-12' || (day === '2026-10-12' && letter >= 'h');
  if (needCallee) {
    if (!/被调签名：/.test(text)) {
      fails.push('文档≥2026-10-12h 正文点到的被调函数须写被调签名：（规范 §4.2-572）');
    }
    if (!/调用方穷扫：/.test(text)) {
      fails.push('文档≥2026-10-12h 点名的共享函数须写调用方穷扫：和文件:行号（规范 §4.2-572）');
    }
  }
  const needLine = day > '2026-10-12' || (day === '2026-10-12' && letter >= 'i');
  if (needLine) {
    if (!/调用原文：/.test(text)) {
      fails.push('文档≥2026-10-12i 调用方须写调用原文：贴那一行（规范 §4.2-573）');
    }
    if (!/规范原文：/.test(text) || !/闸行号：/.test(text)) {
      fails.push('文档≥2026-10-12i 写已吸纳须给规范原文：和闸行号：（规范 §4.2-573）');
    }
  }
}

function selfCheck() {
  const fails = [];
  checkCiteFull('文档版本：2026-10-12d\n', fails);
  const oldOk = fails.length === 0;
  fails.length = 0;
  checkCiteFull('文档版本：2026-10-12e\n待改 api/a.php\nextractFn\n', fails);
  const newRed = fails.length >= 5;
  fails.length = 0;
  checkCiteFull(
    '文档版本：2026-10-12e\n待改 api/a.php\n函数签名：foo(a)\n现网已有 x\n现网没有 y\n探针写入：a.js:1\n行为表原文：行为表.md:2\ndeploy-native-app-server.cjs:3\nextractFn 不在文件顶层\n',
    fails
  );
  return { ok: oldOk && newRed && fails.length === 0 && calleeOk() };
}

function calleeOk() {
  const bare = [];
  checkCiteFull('文档版本：2026-10-12h\n函数签名：a\n现网已有 x\n现网没有 y\n探针写入：a:1\n行为表原文：b:2\n', bare);
  if (!bare.some(function (f) { return /被调签名|调用方穷扫/.test(f); })) return false;
  const full = [];
  checkCiteFull('文档版本：2026-10-12h\n函数签名：a\n现网已有 x\n现网没有 y\n探针写入：a:1\n行为表原文：b:2\n被调签名：c()\n调用方穷扫：d.js:3\n', full);
  return full.length === 0 && lineOk();
}

function lineOk() {
  const bare = [];
  checkCiteFull('文档版本：2026-10-12i\n函数签名：a\n现网已有 x\n现网没有 y\n探针写入：a:1\n行为表原文：b:2\n被调签名：c()\n调用方穷扫：d.js:3\n', bare);
  if (!bare.some(function (f) { return /调用原文|规范原文/.test(f); })) return false;
  const ok = [];
  checkCiteFull('文档版本：2026-10-12i\n函数签名：a\n现网已有 x\n现网没有 y\n探针写入：a:1\n行为表原文：b:2\n被调签名：c()\n调用方穷扫：d.js:3\n调用原文：e()\n规范原文：f\n闸行号：g:4\n', ok);
  return ok.length === 0;
}

module.exports = { checkCiteFull, needsCiteFull, selfCheck };
