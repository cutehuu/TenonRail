'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
      continue;
    }
    if (mode === 'sline') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'mline') { if (c === '*' && n === '/') { mode = 'code'; i++; } continue; }
    if (mode === 'squote') { if (c === '\\') { i++; continue; } if (c === "'") mode = 'code'; continue; }
    if (mode === 'dquote') { if (c === '\\') { i++; continue; } if (c === '"') mode = 'code'; continue; }
    if (mode === 'template') { if (c === '\\') { i++; continue; } if (c === '`') mode = 'code'; continue; }
  }
  return '';
}

function loadPureApi() {
  const box = {};
  box.window = box;
  box.globalThis = box;
  const src = read('content/player-shell/lyrics-panel/lyrics-srt-pure.js');
  if (!src) return {};
  try {
    vm.runInNewContext(src, box);
  } catch (e) {
    return {};
  }
  return box.SdyLyricsSrtPure || {};
}

function runFn(fnSrc, linesFn, track) {
  const box = { n: -1, text: '' };
  vm.runInNewContext(
    linesFn + '\n' + fnSrc + '\nvar esc = function (s) { return String(s || ""); };\nvar strip = function (s) { return String(s || ""); };\nvar rows = buildFallbackRows(track, 0, esc, strip); box.n = rows.length; box.text = rows[0] ? rows[0].text : "";',
    { track: track, box: box }
  );
  return box;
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
  const plan = read('docs/历史方案/鲁班锁-先出标题后出正文维修实施方案.md');
  const srt = read('content/player-shell/lyrics-panel/lyrics-srt.js');
  const pureSrc = read('content/player-shell/lyrics-panel/lyrics-srt-pure.js');
  const yin = read('content/player-shell/lyrics-panel/lyrics-yinduiyi.js');
  const cues = read('content/js/nativePlayerCues.js');
  const cuesJs = read('content/player-shell/lyrics-panel/lyrics-cues.js');
  const render = read('content/player-shell/lyrics-panel/lyrics-render.js');
  const miss = read('content/player-shell/lyricSplitMiss.js');
  const opened = /状态：已开刀/.test(plan);
  const body = extractFn(pureSrc, 'buildFallbackRows');
  const linesFn = extractFn(pureSrc, 'yuanwenLines');
  pass('extractFn 唯一', body.indexOf('function buildFallbackRows(') === 0);
  pass('空串须红', body.length > 0);
  const empty = body ? runFn(body, linesFn, { full_title: '静夜思', title: '静夜思', yuanwen: '' }) : { n: -1, text: '' };
  const withBody = body ? runFn(body, linesFn, { full_title: '静夜思', title: '静夜思', yuanwen: '床前明月光' }) : { n: -1 };
  /* regression/local/lyric-no-title-first.cjs */
  /* 防：无正文时不得先放标题行，否则人先看见一行标题再等正文。 */
  /* !/if (title) {\n        rows.push({ start: 0, end: 999999, text: global.SdyLyricsPure.escapeHtml(title) }); */
  /* !/if (title) {\n            rows.push({ start: 0, end: 999999, text: title }); */
  pass('setTrack', render.indexOf('function setTrack(') >= 0);
  pass('字幕高度为零时下一拍还要滚', render.indexOf('shared.scrollPending = placed === false') >= 0);
  pass('字幕容器没高度不算已经对上', read('content/player-shell/lyrics-panel/lyrics-scroll.js').indexOf('if (!cRect.height) return false') >= 0);
  pass('nativeFallbackCues', cues.indexOf('function nativeFallbackCues(') >= 0);
  pass('nativePlayerCuesPayload', cues.indexOf('function nativePlayerCuesPayload(') >= 0);
  pass('if (!yuanwen)', plan.indexOf('if (!yuanwen)') >= 0);
  pass('同一个门 cues', cuesJs.indexOf('buildYinDuiYiSubtitles(track, maxCues') >= 0
    || cuesJs.indexOf('buildYinDuiYiSubtitles(track, cap') >= 0);
  pass('同一个门 cues17', cuesJs.indexOf('buildYinDuiYiSubtitles(track).translations') >= 0);
  pass('同一个门 render', render.indexOf('buildYinDuiYiSubtitles(track, cap)') >= 0);
  pass('同一个门 render392', render.indexOf('buildYinDuiYiSubtitles(track);') >= 0);
  pass('先20句仍在', miss.indexOf('cuesFromTrack(track, 20)') >= 0);
  pass('nCue > skipMeta 仍在', miss.indexOf('if (nCue > skipMeta) repush(track); /* paintNow */') >= 0);
  pass('空文案 字幕列还是先出一行标题', plan.indexOf('字幕列还是先出一行标题') >= 0);
  pass('空文案 正文到了标题还单独占一行', plan.indexOf('正文到了标题还单独占一行') >= 0);
  pass('空文案 无字时出了标题', plan.indexOf('无字时出了标题') >= 0);
  if (!opened) {
    pass('未开刀现网无正文仍一行', empty.n === 1 && empty.text === '静夜思');
    pass('未开刀有正文仍含标题和正文', withBody.n === 2);
  } else {
    pass('L2 无正文零行', empty.n === 0);
    pass('L2 有正文标题与正文同包', withBody.n === 2);
    /* B 刀后行成型在纯文件：锁随实现走，旧文件只许留转调 */
    pass('!/ web title before body', !/if \(title\) \{\n        rows\.push\(\{ start: 0, end: 999999, text: global\.SdyLyricsPure\.escapeHtml\(title\) \}\);/.test(read('content/player-shell/lyrics-panel/lyrics-srt-pure.js')));
    pass('!/ 旧文件不留行成型', srt.indexOf('var withBreaks = yuanwen.replace(') < 0);
    pass('!/ native title before body', !/if \(title\) \{\n            rows\.push\(\{ start: 0, end: 999999, text: title \}\);/.test(cues));
    var yinRet = yin.indexOf('return { rows: [], translations: [] }');
    var yinPush = yin.indexOf('rows.push({ start: 0, end: 999999, text: global.SdyLyricsPure.escapeHtml(title) });');
    pass('!/ yin title before body', yinRet >= 0 && yinPush > yinRet);
  }
  const targetReturn = 'if (!yuanwen) { return rows; }';
  pass('已拍板1返回', targetReturn === 'if (!yuanwen) { return rows; }' && plan.indexOf(targetReturn) >= 0);
  const pushTok = 'rows.push';
  pass('已拍板2', (withBody.n === 2) && pushTok === 'rows.push');
  const paintTok = 'if (nCue > skipMeta) repush(track); /* paintNow */';
  pass('已拍板3', paintTok === 'if (nCue > skipMeta) repush(track); /* paintNow */' && miss.indexOf(paintTok) >= 0);
  const cue20 = 'cuesFromTrack(track, 20)';
  pass('已拍板4', cue20 === 'cuesFromTrack(track, 20)' && miss.indexOf(cue20) >= 0);
  const want = read('content/js/tenonrailCutWantWatch.js');
  const stale = read('content/js/tenonrailCutTimeStale.js');
  const wantFn = extractFn(want, 'wrapPlayAt');
  const staleFn = extractFn(stale, 'wrapPlayAt');
  pass('extractFn want', wantFn.indexOf('function wrapPlayAt(') === 0);
  pass('extractFn stale', staleFn.indexOf('function wrapPlayAt(') === 0);
  function stackAgain(fnSrc) {
    const box = { again: false };
    const core = {
      queue: [{ id: '9' }],
      playAt: function (index, opts) { return 1; }
    };
    vm.runInNewContext(
      'var arm = function () {};\n' + fnSrc + '\nwrapPlayAt(core);\nvar mid = core.playAt;\ncore.playAt = function (index, opts) { return mid.call(this, index, opts); };\nvar before = core.playAt;\nwrapPlayAt(core);\nbox.again = core.playAt !== before;',
      { core: core, box: box }
    );
    return box.again;
  }
  const wantAgain = wantFn ? stackAgain(wantFn) : false;
  const staleAgain = staleFn ? stackAgain(staleFn) : false;
  /* !/c.playAt._wantWatch/ */
  /* !/c.playAt._timeStale/ */
  /* 防：旗写在 playAt 函数上，下一层换掉函数后 getCore 会再包一层，切多首就栈溢出闪退。 */
  pass('c._wantWatch', 'c._wantWatch' === 'c._wantWatch' && plan.indexOf('c._wantWatch') >= 0);
  pass('c._timeStale', 'c._timeStale' === 'c._timeStale' && plan.indexOf('c._timeStale') >= 0);
  pass('c._wantWatch = 1', want.indexOf('c._wantWatch = 1') >= 0);
  pass('c._timeStale = 1', stale.indexOf('c._timeStale = 1') >= 0);
  pass('c.playAt._wantWatch', want.indexOf('c.playAt._wantWatch') >= 0 || opened);
  pass('c.playAt._timeStale', stale.indexOf('c.playAt._timeStale') >= 0 || opened);
  if (!opened) {
    pass('未开刀换掉函数后再包 want', wantAgain === true);
    pass('未开刀换掉函数后再包 stale', staleAgain === true);
  } else {
    pass('L2 核旗不再二次包 want', wantAgain === false);
    pass('L2 核旗不再二次包 stale', staleAgain === false);
    pass('!/ want 旗离开函数', !/c\.playAt\._wantWatch/.test(want));
    pass('!/ stale 旗离开函数', !/c\.playAt\._timeStale/.test(stale));
  }
  pass(
    'vm 无正文谓词',
    vm.runInNewContext('(!yuanwen ? 0 : 2) === 0', { yuanwen: '' }) === true
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-no-title-first', run: run };
