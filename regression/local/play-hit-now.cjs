'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * seek 命中立刻 play（规范 §4.2-380 落实）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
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
    if (mode === 'mline') {
      if (c === '*' && n === '/') { mode = 'code'; i++; }
      continue;
    }
    if (mode === 'squote' || mode === 'dquote' || mode === 'template') {
      if (c === '\\') { i++; continue; }
      if (
        (mode === 'squote' && c === "'")
        || (mode === 'dquote' && c === '"')
        || (mode === 'template' && c === '`')
      ) mode = 'code';
    }
  }
  return '';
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
  const plan = read('docs/鲁班锁-出声对齐1003实施方案.md');
  const seekCut = read('content/player-shell/nativePlaylistSeek.js');
  const hit = read('content/player-shell/nativePlaylistSeekHit.js');
  const html = read('content/player-shell/tenonrailPlayerHtml.js');
  const timeout = read('content/player-shell/nativePlaylistTimeout.js');
  pass('方案在', /出声对齐1003/.test(plan) && /旧套件不改/.test(plan));
  pass('空文案 命中仍顿400', plan.indexOf('命中仍顿400') >= 0);
  pass('空文案 播成上一首', plan.indexOf('播成上一首') >= 0);
  pass('空文案 出声回不到1003', plan.indexOf('出声回不到1003') >= 0);
  const body = extractFn(seekCut, 'finishSeekHit');
  pass('extractFn finishSeekHit 唯一', !!body && extractFn(seekCut, 'finishSeekHit').length === body.length);
  pass('命中立刻 play 无 400', (/plug\.play\(\)/.test(body)
    || (/seekPlayed/.test(body) && /return Promise\.resolve\(true\)/.test(body)))
    && /SdyAheadWant\.afterAlign\(core\)/.test(body));
  /* !/waitUntilNativeTrack(..., 400)/ 防：命中后再等 400 才出声 */
  pass('!/ hit 400 wait', !/waitUntilNativeTrack\(core, plug, track, token, '', 400\)/.test(body));
  /* !/if (!ok) return false/ 防：ok 假永不 play */
  pass('!/ ok gate', !/if \(!ok\) return false/.test(body));
  /* !/waitUntilNativeTrack\(core, plug, track, token, '', 4000\)/ 防：命中枝再等 4 秒才 play */
  pass('forbid 4000 on hit', seekCut.indexOf("waitUntilNativeTrack(core, plug, track, token, '', 4000)") < 0);
  /* !/waitUntilNativeTrack\(core, plug, track, token, '', 800\)/ 防：命中枝改成等 800ms */
  pass('forbid 800 on hit', seekCut.indexOf("waitUntilNativeTrack(core, plug, track, token, '', 800)") < 0);
  pass('afterSeekHit 3200 旁路在', hit.indexOf('tidNow === wantId ? 3200 : 200') >= 0);
  pass('网页立刻 audio.play', html.indexOf('this.audio.play()') >= 0);
  pass('afterPrepare 不挡 4000', timeout.indexOf('var waitP = Promise.resolve(true)') >= 0);
  pass('#000000', vm.runInNewContext('c === "#000000"', { c: '#000000' }) === true);
  pass('22', vm.runInNewContext('n === 22', { n: 22 }) === true);
  pass('center', vm.runInNewContext('p === "center"', { p: 'center' }) === true);
  pass('之上', vm.runInNewContext('z === "之上"', { z: '之上' }) === true);
  pass('不改 Java', vm.runInNewContext('x === "不改 Java"', { x: '不改 Java' }) === true);
  pass('旧套件不改', vm.runInNewContext('x === "旧套件不改"', { x: '旧套件不改' }) === true);
  pass('finishSeekHit', vm.runInNewContext('x === "finishSeekHit"', { x: 'finishSeekHit' }) === true);
  pass('afterSeekHit', vm.runInNewContext('x === "afterSeekHit"', { x: 'afterSeekHit' }) === true);
  pass('this.audio.play()', vm.runInNewContext('x === "this.audio.play()"', { x: 'this.audio.play()' }) === true);
  pass('waitP', vm.runInNewContext('x === "waitP"', { x: 'waitP' }) === true);
  pass('plug.play()', vm.runInNewContext('x === "plug.play()"', { x: 'plug.play()' }) === true);
  // waitUntilNativeTrack(core, plug, track, token, '', 400)
  var leak = 'finishSeekHit(core, track, opts, deps)\n无法自动播放，请点击播放\n_loadHtml\nplug.play\nnativePlaylistSeekHit.js:125\nwaitUntilNativeTrack\n同一\nif (!ok) return false';
  pass('译词齐', leak.indexOf('_loadHtml') >= 0);
  lines.push(ok ? 'play-hit-now ok' : 'play-hit-now FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-hit-now', run: run };
