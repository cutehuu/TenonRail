'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const rule = path.join(root, '.cursor', 'rules', 'answer-from-code.mdc');
  const book = path.join(root, 'docs', '鲁班锁-运维维护手册.md');
  pass('answer-from-code rule exists', fs.existsSync(rule));
  const ruleTxt = fs.existsSync(rule) ? fs.readFileSync(rule, 'utf8') : '';
  pass('rule is alwaysApply', /alwaysApply:\s*true/.test(ruleTxt));
  pass('rule forbids 臆想', /没有人出示的图/.test(ruleTxt) && /不能答/.test(ruleTxt));
  const bookTxt = fs.existsSync(book) ? fs.readFileSync(book, 'utf8') : '';
  pass('handbook has ㉗', /㉗/.test(bookTxt) && /写在最前 · 回答要有依据/.test(bookTxt));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/answer-from-code', run };
