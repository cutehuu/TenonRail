'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 拍板引文含竖线时写入用标准反斜杠转义不失真，表格行读入把转义竖线当内容不当列分隔符（判据锻造机生成；等级 1）
 * 契约：拍板引文含竖线时写入用标准反斜杠转义不失真，表格行读入把转义竖线当内容不当列分隔符
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调 parseClaimLines，验竖线写入标准转义、表格读回不截断。 */
  const mod = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-fill-claims.cjs'));
  const CODE = 's.src = (/^(?:https?:|\\/|js\\/)/.test(key)';
  const rows = mod.parseClaimLines('1. 修路径 锚 `content/js/a.js:30` `' + CODE + '`');
  const escaped = rows[0] && rows[0].text;
  pass('编号行含竖线 → 写成标准转义 \\|（不是全角 ／）',
    !!escaped && escaped.indexOf('\\|') >= 0 && escaped.indexOf('／') < 0, String(escaped).slice(-60));
  pass('转义后代码内容不丢（\| 还原即原文）',
    !!escaped && escaped.replace(/\\\|/g, '|').indexOf(CODE) >= 0);

  /* 表格行读入：\| 当内容、不当列分隔符 */
  const table = mod.parseClaimLines('| 1 | 修路径 锚 `content/js/a.js:30` `' + CODE.replace(/\|/g, '\\|') + '` |');
  pass('表格行读入：转义竖线不截断决定', table.length === 1
    && table[0].text.replace(/\\\|/g, '|').indexOf(CODE) >= 0,
    table.length === 1 ? String(table[0].text).slice(-60) : '行数=' + table.length);

  /* 变异自证：全角化的旧形态必须被这条判据拒绝 */
  const oldForm = '1. 修路径 `' + CODE.replace(/\|/g, '／') + '`';
  const oldRows = mod.parseClaimLines(oldForm);
  const oldEsc = oldRows[0] && oldRows[0].text;
  pass('变异自证：旧全角形态不含标准转义（反例不成立）',
    !!oldEsc && oldEsc.indexOf('\\|') < 0 && oldEsc.indexOf('／') >= 0);

  return { name: 'local/claim-pipe-escape', ok: ok, lines: lines };
}
module.exports = { name: 'local/claim-pipe-escape', run: run };
