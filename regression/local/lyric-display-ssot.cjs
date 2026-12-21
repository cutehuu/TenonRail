'use strict';
/**
 * L3 唯一真相源锁（规范 §4.2-501）。
 * L3 = 点名字段的赋值穷扫：多一个写者就红。不是「某行还在」的 L1。
 * 扫描字段从方案点名的唯一真相字段读取。规范不预设字段名。
 * 登记表按字段分开。没有登记的字段直接红，禁止假绿。
 * 扫描只走 content/js 与 content/player-shell。
 * blankOtherCue 第 131 行已删。ALLOW 只留 tenonrailStateWrite.js 这一处赋值。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const DIRS = ['content/js', 'content/player-shell'];
const ALLOW = {
  'tenonrailStateWrite.js': 'obj._loadWantId = value'
};

function walkJs(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkJs(abs, out);
    else if (ent.name.endsWith('.js')) out.push(abs);
  });
}

function namedFields() {
  const root = repoRoot();
  const found = [];
  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
      if (!name.endsWith('.md')) return;
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      if (!/是否涉及唯一真相源：\s*涉及/.test(text)) return;
      const re = /唯一真相字段：`(?:[A-Za-z0-9_]+\.)?([A-Za-z_][A-Za-z0-9_]*)`/g;
      let m;
      while ((m = re.exec(text))) {
        if (found.indexOf(m[1]) < 0) found.push(m[1]);
      }
    });
  }
  scanDir(path.join(root, 'docs'));
  scanDir(path.join(root, 'docs', '历史方案'));
  return found;
}

function assignments(field) {
  const root = repoRoot();
  const files = [];
  const re = new RegExp('\\b' + field + '\\s*=');
  DIRS.forEach(function (rel) {
    walkJs(path.join(root, rel), files);
  });
  const hits = [];
  files.forEach(function (abs) {
    const base = path.basename(abs);
    const text = fs.readFileSync(abs, 'utf8');
    text.split(/\r?\n/).forEach(function (line, i) {
      if (re.test(line)) {
        hits.push({ base: base, line: i + 1, text: line.trim() });
      }
    });
  });
  return hits;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const fields = namedFields();
  pass('方案点名了唯一真相字段', fields.length === 1);
  const field = fields[0] || '';
  pass('该字段有登记表', field === '_loadWantId');
  const hits = field === '_loadWantId' ? assignments(field) : [];
  const seen = {};
  hits.forEach(function (hit) {
    const want = ALLOW[hit.base];
    seen[hit.base] = (seen[hit.base] || 0) + 1;
    pass(
      hit.base + ':' + hit.line + ' 在登记表',
      !!want && hit.text.indexOf(want) >= 0 && seen[hit.base] === 1
    );
  });
  Object.keys(ALLOW).forEach(function (base) {
    pass(base + ' 仍有这一处赋值', seen[base] === 1);
  });
  pass('没有登记表以外的写者', hits.length === Object.keys(ALLOW).length);
  const root = repoRoot();
  const jsFiles = [];
  DIRS.forEach(function (rel) {
    walkJs(path.join(root, rel), jsFiles);
  });
  const body = jsFiles.map(function (abs) {
    return fs.readFileSync(abs, 'utf8');
  }).join('\n');
  pass('L2 禁止装句把引擎 id 写进屏上字段', !/_loadWantId\s*=\s*eng0/.test(body));
  pass('L2 禁止清句把下一首 id 写进屏上字段', !/player\._loadWantId\s*=\s*nextId/.test(body));
  const std = fs.readFileSync(path.join(repoRoot(), 'docs', '鲁班锁-实施方案标准规范.md'), 'utf8');
  pass('规范点名本套件', std.indexOf('lyric-display-ssot') >= 0);
  pass('规范写了 L3', std.indexOf('L3 = 点名字段的赋值穷扫') >= 0);
  pass('规范写扫描字段从方案读', std.indexOf('扫描字段从方案点名的唯一真相字段读取') >= 0);
  pass('规范写两层闸', std.indexOf('两层闸') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-display-ssot', run: run };
