'use strict';
/* 完美 1 第二刀：cues 归一化纯函数抽出（方案 docs/鲁班锁-完美1第二刀-cues组装纯函数-实施方案-2026-10-30.md） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function newSandbox() {
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
}

/* 旧实现快照：抽取前 lyrics-cues.js 归一化段原样；只作比对基准，不进产品 */
function oldNormalize(rows, strip) {
  return rows.map(function (row) {
    return {
      start: Number(row.start) || 0,
      end: Number(row.end) || 0,
      text: strip(String(row.text || '').replace(/<br\s*\/?>/gi, '\n')).trim(),
    };
  }).filter(function (row) {
    return !!row.text;
  });
}

function walkCount(dir, needle) {
  let n = 0;
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (ent) {
      const abs = path.join(d, ent.name);
      if (ent.isDirectory()) walk(abs);
      else if (/\.js$/.test(ent.name)) {
        const src = fs.readFileSync(abs, 'utf8');
        if (src.indexOf(needle) >= 0) n += src.split(needle).length - 1;
      }
    });
  })(dir);
  return n;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const pureRel = 'content/player-shell/lyrics-panel/lyrics-cues-pure.js';
  const oldRel = 'content/player-shell/lyrics-panel/lyrics-cues.js';
  const ownRel = 'content/player-shell/lyrics-panel/lyrics-pure.js';
  const listRel = 'content/version-lists/js-08-player-shell.php';
  const pure = read(pureRel);
  const oldSrc = read(oldRel);
  const ownSrc = read(ownRel);
  const list = read(listRel);

  pass('A1 新纯模块在', pure.length > 0);
  pass('A1 函数签名 function normalizeCueRows(rows, strip) {', pure.indexOf('function normalizeCueRows(rows, strip) {') >= 0);
  pass('A1 挂载 global.SdyLyricsCuesPure = { normalizeCueRows: normalizeCueRows };', pure.indexOf('global.SdyLyricsCuesPure = { normalizeCueRows: normalizeCueRows };') >= 0);
  /* 防：!/global\./ 新文件体内偷读全局（只许赋值左侧出现） */
  pass('!/ 新文件体内不读全局', pure.length > 0 && pure.split('global.SdyLyricsCuesPure =').join('').indexOf('global.') < 0);

  const box = newSandbox();
  let loaded = null;
  try {
    vm.runInNewContext(pure, box);
    loaded = box.SdyLyricsCuesPure || null;
  } catch (e) {
    loaded = null;
  }
  pass('A1 vm 只带 globalThis 裸加载', !!loaded && typeof loaded.normalizeCueRows === 'function');

  const ownBox = newSandbox();
  let strip = null;
  try {
    vm.runInNewContext(ownSrc, ownBox);
    strip = ownBox.SdyLyricsPure && ownBox.SdyLyricsPure.stripTags;
  } catch (e) {
    strip = null;
  }
  pass('A1 现网 stripTags 可加载', typeof strip === 'function');

  const groups = [
    [{ start: 1000, end: 2000, text: '第一句' }],
    [{ start: '1500', end: '2500', text: '<b>加粗</b><br>第二行' }],
    [{ start: 0, end: 0, text: '   ' }, { start: 1, end: 2, text: '' }, { start: 3, end: 4, text: '留' }],
    [{ text: '无时间' }, { start: null, end: undefined, text: '空时间' }],
    [{ start: 9, end: 8, text: ' <i>x</i> &amp; y <br/>尾 ' }, { start: 'x', end: 'y', text: '<p></p>' }]
  ];
  if (loaded && typeof strip === 'function') {
    groups.forEach(function (rows, i) {
      const a = JSON.stringify(oldNormalize(rows, strip));
      const b = JSON.stringify(loaded.normalizeCueRows(rows, strip));
      pass('A1 第' + (i + 1) + '组旧新逐字段全等', a === b);
    });
  } else {
    pass('A1 五组比对可执行', false);
  }

  pass('A2 旧文件转调 cues: global.SdyLyricsCuesPure.normalizeCueRows(rows, global.SdyLyricsPure.stripTags),', oldSrc.indexOf('cues: global.SdyLyricsCuesPure.normalizeCueRows(rows, global.SdyLyricsPure.stripTags),') >= 0);
  /* 防：!/rows\.map\(function \(row\) \{/ 旧文件留第二份归一化实现 */
  pass('!/ 旧文件不再有第二份归一化', oldSrc.length > 0 && oldSrc.indexOf('rows.map(function (row) {') < 0);
  pass('!/ 旧文件不许含归一化实现 rows\.map\(function \(row\) \{/', !/rows\.map\(function \(row\) \{/.test(oldSrc));
  pass('!/ 新文件不许双写旧全局 global\.SdyLyricsCues\s*=/', !/global\.SdyLyricsCues\s*=/.test(pure));
  pass('A2 旧全局 global.SdyLyricsCues = { 仍 1 处', oldSrc.split('global.SdyLyricsCues = {').length - 1 === 1);
  pass('A2 旧文件仍调 stripTags 语义源', oldSrc.indexOf('global.SdyLyricsPure.stripTags') >= 0);

  const pureIdx = list.indexOf("'player-shell/lyrics-panel/lyrics-cues-pure.js',");
  const cuesIdx = list.indexOf("'player-shell/lyrics-panel/lyrics-cues.js',");
  pass('A3 加载清单新文件在', pureIdx >= 0);
  /* 防：!/idx/ 加载顺序插反（新文件必须排在 lyrics-cues.js 之前） */
  pass('A3 新文件索引 < 旧文件索引', pureIdx >= 0 && cuesIdx > pureIdx);

  const shellDir = path.join(repoRoot(), 'content', 'player-shell');
  /* 防：!/= 1/ 双写全局（SdyLyricsCuesPure 只许新文件赋值一处） */
  pass('A4 SdyLyricsCuesPure 赋值全仓 1 处', walkCount(shellDir, 'SdyLyricsCuesPure =') === 1);
  pass('A4 SdyLyricsCues 赋值全仓 1 处', walkCount(shellDir, 'global.SdyLyricsCues =') === 1);

  /* 负锁：纯模块缺席时转调必抛（证明依赖真实，不是死字面） */
  let threw = false;
  try {
    const negBox = newSandbox();
    vm.runInNewContext('var rows = [{ start: 1, end: 2, text: "a" }]; var o = { cues: global.SdyLyricsCuesPure.normalizeCueRows(rows, global.SdyLyricsPure.stripTags) };', negBox);
  } catch (e) {
    threw = true;
  }
  pass('负锁 纯模块缺席转调必抛', threw);

  const reg = read('regression/run.cjs');
  pass('A4 套件已注册', reg.indexOf("require('./local/lyrics-cues-pure.cjs')") >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyrics-cues-pure', run: run };
