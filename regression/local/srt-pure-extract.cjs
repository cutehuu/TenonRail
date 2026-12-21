'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 模块化第一批：SRT 解析纯函数抽出（方案 docs/鲁班锁-模块化第一批纯函数抽出实施方案-2026-10-30.md） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function loadMod(rel) {
  return loadMods([rel]);
}

function loadMods(rels) {
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.SdyLyricsPure = {
    escapeHtml: function (s) { return String(s || ''); },
    stripTags: function (s) { return String(s || ''); }
  };
  for (let i = 0; i < rels.length; i++) {
    const src = read(rels[i]);
    if (!src) return null;
    try {
      vm.runInNewContext(src, sandbox);
    } catch (e) {
      return null;
    }
  }
  return sandbox;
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

  const srtRel = 'content/player-shell/lyrics-panel/lyrics-srt.js';
  const pureRel = 'content/player-shell/lyrics-panel/lyrics-srt-pure.js';
  const listRel = 'content/version-lists/js-08-player-shell.php';
  const srt = read(srtRel);
  const pure = read(pureRel);
  const list = read(listRel);

  pass('旧文件不在', srt.length === 0);
  /* 防：!/function parseSrtBody\(/ 旧路径不得再留第二份解析实现 */
  pass('!/ 旧路径无解析实现', !/function parseSrtBody\(/.test(srt));
  /* 防：!/var src = String\(srtContent\)/ 主循环不得留在旧路径 */
  pass('!/ 旧路径无 SRT 主循环', !/var src = String\(srtContent\)/.test(srt));
  /* 防：!/function buildFallbackSubtitles\(/ 旧路径不得再留外壳 */
  pass('旧路径不再有 buildFallbackSubtitles', !/function buildFallbackSubtitles\(/.test(srt));
  /* 防：!/SdyLyricsPure/ 新文件不得依赖渲染侧全局 */
  pass('!/ 新文件不含 SdyLyricsPure', pure.indexOf('SdyLyricsPure') < 0);
  /* 防：!/eval/ 两文件都不许用 eval 转调 */
  pass('!/ 两文件无 eval', !/eval\s*\(/.test(srt) && !/eval\s*\(/.test(pure));
  pass('旧路径不再转调', srt.indexOf('pure.parseSrt(') < 0);

  const iPure = list.indexOf("'player-shell/lyrics-panel/lyrics-srt-pure.js',");
  const iOld = list.indexOf("'player-shell/lyrics-panel/lyrics-srt.js',");
  pass('js-08 已登记新文件', iPure >= 0);
  pass('清单不再有旧行', iPure >= 0 && iOld < 0);
  pass('新文件赋值字面在', pure.indexOf('global.SdyLyricsSrtPure = { parseSrtTime: parseSrtTime, parseSrt: parseSrt, yuanwenLines: yuanwenLines, buildFallbackRows: buildFallbackRows };') >= 0);
  /* 防：兜底行成型搬走后旧文件仍留第二份实现（B 刀） */
  pass('旧路径不再留转调', srt.indexOf('pure.buildFallbackRows(') < 0);
  pass('!/ 旧文件不留第二份行成型', srt.indexOf('var withBreaks = yuanwen.replace(') < 0);
  pass('新文件行成型实现', pure.indexOf('function buildFallbackRows(track, maxCues, esc, strip) {') >= 0);

  let a = 0;
  let b = 0;
  let c = 0;
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (e) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
        return;
      }
      if (!/\.js$/.test(e.name)) return;
      const t = fs.readFileSync(p, 'utf8');
      const m1 = t.match(/SdyLyricsSrt\s*=/g);
      if (m1) a += m1.length;
      const m2 = t.match(/SdyLyricsSrtPure\s*=/g);
      if (m2) b += m2.length;
      const m3 = t.match(/global\.SdyLyricsSrt\./g);
      if (m3) c += m3.length;
    });
  })(path.join(baseFor(repoRoot(), 'content/player-shell'), 'content/player-shell'));
  pass('SdyLyricsSrt 赋值为 0（现 ' + a + '）', a === 0);
  pass('SdyLyricsSrtPure 赋值唯一（现 ' + b + '）', b === 1);
  pass('全仓读取 SdyLyricsSrt 为 0（现 ' + c + '）', c === 0);

  pass('新文件在', pure.length > 0);
  pass('新文件挂纯实现', pure.indexOf('global.SdyLyricsSrtPure = {') >= 0 && pure.indexOf('parseSrtBody(') >= 0);

  const mod = loadMod(pureRel) || {};
  const api = mod.SdyLyricsSrtPure || {};
  const parse = api.parseSrt;
  const sample = '1\n00:00:01,000 --> 00:00:02,500\n床前明月光\n\n2\n00:00:03,000 --> 00:00:04,500\n疑是地上霜\n';
  let cues = null;
  try {
    cues = typeof parse === 'function' ? parse(sample) : null;
  } catch (e) {
    cues = null;
  }
  pass('A1 两条 cues 文本', Array.isArray(cues) && cues.length === 2 && cues[0].text === '床前明月光' && cues[1].text === '疑是地上霜');
  pass('A1 时间换算', Array.isArray(cues) && Math.abs(cues[0].start - 1) < 1e-9 && Math.abs(cues[0].end - 2.5) < 1e-9);
  let memoHit = false;
  try {
    memoHit = typeof parse === 'function' && parse(sample) === parse(sample);
  } catch (e) {
    memoHit = false;
  }
  pass('A1 同串 memo 同引用', memoHit);
  let capped = null;
  try {
    capped = typeof parse === 'function' ? parse(sample, 1) : null;
  } catch (e) {
    capped = null;
  }
  pass('A1 cap 生效', Array.isArray(capped) && capped.length === 1);

  /* 正文清洗在纯文件。旧外壳已删，兜底行改由纯函数注入 esc / strip。 */
  pass('正文清洗在纯文件', pure.indexOf('var lines = yuanwenLines(clean);') >= 0);
  pass('!/ 旧路径不留第二份清洗', srt.indexOf('[（(][^）)]*[）)]') < 0);
  let fallback = null;
  try {
    fallback = typeof api.buildFallbackRows === 'function'
      ? api.buildFallbackRows({ title: '静夜思', yuanwen: '床前明月光（注）\n疑是地上霜' }, 0, function (s) { return String(s || ''); }, function (s) { return String(s || ''); })
      : null;
  } catch (e) {
    fallback = null;
  }
  pass('A1 兜底字幕逐行（去注释/丢空行）', Array.isArray(fallback) && fallback.length === 3 && fallback[0].text === '静夜思' && fallback[1].text === '床前明月光' && fallback[2].text === '疑是地上霜');

  const callers = [
    ['content/player-shell/lyrics-panel/lyrics-cues.js', 'global.SdyLyricsSrtPure.parseSrt('],
    ['content/player-shell/lyrics-panel/lyrics-render.js', 'global.SdyLyricsSrtPure.parseSrt('],
    ['content/player-shell/lyrics-panel/lyrics-split.js', 'global.SdyLyricsSrtPure.parseSrt('],
    ['content/player-shell/lyricsPanel.js', 'global.SdyLyricsSrtPure.parseSrt('],
    ['content/js/nativePlayerCues.js', 'panel.parseSrt(srtContent)']
  ];
  callers.forEach(function (row) {
    pass('调用方不改 ' + row[0], read(row[0]).indexOf(row[1]) >= 0);
  });
  pass('render 探针改读纯出口', read('content/player-shell/lyrics-panel/lyrics-render.js').indexOf('parseN: global.SdyLyricsSrtPure.parseSrt(track && track.srt).length,') >= 0);
  pass('split 云切分改读纯出口', read('content/player-shell/lyrics-panel/lyrics-split.js').indexOf('var cues = global.SdyLyricsSrtPure.parseSrt(track.srt);') >= 0);
  pass('split 回退回调改读纯出口', read('content/player-shell/lyrics-panel/lyrics-split.js').indexOf('parseSrt: global.SdyLyricsSrtPure.parseSrt,') >= 0);
  pass('面板转调改读纯出口', read('content/player-shell/lyricsPanel.js').indexOf('return global.SdyLyricsSrtPure.parseSrt(srtContent);') >= 0);
  /* 防：!/track && track.srt/ 本刀不准在 split 判空处新增该形态（render 原有的一处保持不动） */
  /* 防：!/function (s) { return ... }/ 回退回调不准包一层匿名包装 */
  /* 防：!/parseSrt: global.SdyLyricsSrt.parseSrt/ 回退回调字段不准写回旧全局名 */
  /* 防：!/parseN: global.SdyLyricsSrt.parseSrt(track && track.srt).length,/ 探针行不准写回旧全局名 */
  /* 防：!/var cues = global.SdyLyricsSrt.parseSrt(track.srt);/ 云切分不准写回旧全局名 */
  /* 防：!/return global.SdyLyricsSrt.parseSrt(srtContent);/ 面板转调不准写回旧全局名 */

  const cuesFile = 'content/player-shell/lyrics-panel/lyrics-cues.js';
  pass('cues 定时读取换纯出口', read(cuesFile).indexOf('var parsed = global.SdyLyricsSrtPure.parseSrt(track.srt, cap);') >= 0);
  pass('cues 兜底行改读纯出口', read(cuesFile).indexOf('rows = global.SdyLyricsSrtPure.buildFallbackRows(track, cap, global.SdyLyricsPure.escapeHtml, global.SdyLyricsPure.stripTags);') >= 0);
  pass('!/ cues 不再直读旧全局', read(cuesFile).indexOf('global.SdyLyricsSrt.') < 0);
  pass('cues 仍读纯解析出口', read(cuesFile).indexOf('global.SdyLyricsSrtPure.parseSrt(') >= 0);
  pass('!/ cues 兜底不再调旧外壳', read(cuesFile).indexOf('global.SdyLyricsSrt.buildFallbackSubtitles(') < 0);
  pass('!/ cues 解析不改签名', read(cuesFile).indexOf('parseSrt(srt, cap)') < 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/srt-pure-extract', run: run };
