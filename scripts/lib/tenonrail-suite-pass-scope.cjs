#!/usr/bin/env node
'use strict';
/**
 * 套件 pass 作用域（防 suite-uncaught-results 类红）
 * 病灶：顶层 function pass + run 内 const results = [] ⇒ require 时 results 未定义。
 */
const fs = require('fs');
const path = require('path');

function diagnosePassScope(src) {
  const s = String(src || '');
  const topPass = /^function pass\([^)]*\)\s*\{[^}]*results\.push/m.test(s);
  const runHasResults = /function run\(\)\s*\{[\s\S]*const results = \[\]/.test(s);
  const nested = /function run\(\)\s*\{[\s\S]*function pass\(/.test(s);
  const bug = topPass && runHasResults && !nested;
  return {
    ok: !bug,
    bug: bug ? 'pass-outside-run-results' : '',
    topPass: topPass,
    runHasResults: runHasResults,
    nested: nested,
  };
}

function fixPassScopeSrc(src) {
  const d = diagnosePassScope(src);
  if (!d.bug) return { ok: true, skipped: true, src: src, out: 'pass 形态已合规' };
  let out = src;
  out = out.replace(/^function pass\([^)]*\)\s*\{[^}]*\}\s*\r?\n/m, '');
  out = out.replace(
    /(const results = \[\];)/,
    '$1\n  function pass(name, ok) { results.push({ name: name, ok: !!ok }); }'
  );
  out = out.replace(/pass\(([^,]+),\s*([^,]+),\s*lines\)/g, 'pass($1, $2)');
  return { ok: true, skipped: false, src: out, out: '内嵌 pass→results' };
}

/**
 * @param {string} root repo root
 * @param {string} rel regression/local/foo.cjs
 */
function fixPassScopeFile(root, rel) {
  const p = path.join(root, rel.split('/').join(path.sep));
  if (!fs.existsSync(p)) return { ok: false, out: '无文件 ' + rel };
  const before = fs.readFileSync(p, 'utf8');
  const r = fixPassScopeSrc(before);
  if (r.skipped) return { ok: true, skipped: true, out: r.out, patched: [] };
  fs.writeFileSync(p, r.src, 'utf8');
  return { ok: true, patched: [rel.replace(/\\/g, '/')], out: r.out };
}

function fixPassScopeByName(root, suiteName) {
  return fixPassScopeFile(root, 'regression/local/' + suiteName + '.cjs');
}

module.exports = {
  diagnosePassScope: diagnosePassScope,
  fixPassScopeSrc: fixPassScopeSrc,
  fixPassScopeFile: fixPassScopeFile,
  fixPassScopeByName: fixPassScopeByName,
};