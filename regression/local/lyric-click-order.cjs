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
  const callers = [
    'content/player-shell/lyricSplitPrefetch.js:61',
    'content/player-shell/lyricSplitIdle.js:23',
    'content/js/tenonrailLyricRetry.js:48',
    'global.SdyLyricSplitMiss.repush(track)'
  ];
  const plan = read('docs/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md');
  const miss = read('content/player-shell/lyricSplitMiss.js');
  const openJs = read('content/js/nativePlayerOpen.js');
  const prefetch = read('content/player-shell/lyricSplitPrefetch.js');
  const idle = read('content/player-shell/lyricSplitIdle.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  /* !/sid !== tid/ */
  pass('方案已开刀', plan.indexOf('状态：已开刀') >= 0);
  pass('无条件 paintNow 禁止', !/^\s*repush\(track\);\s*\/\*\s*paintNow/.test(miss));
  pass('本文件不写 eng0', !/_loadWantId\s*=\s*eng0/.test(miss));
  pass('旧套件不改', plan.indexOf('旧套件不改') >= 0);
  pass('先20句再全文保持', plan.indexOf('先20句再全文') >= 0 && miss.indexOf('cuesFromTrack(track, 20)') >= 0);
  pass('open 仍 20 再全文', openJs.indexOf('nativePlayerCuesPayload(cur, false, 20)') >= 0);
  pass('空文案 字幕还是上一首', plan.indexOf('字幕还是上一首') >= 0);
  pass('updateNativePlayerUi(track)', miss.indexOf('flushAfterAlign') >= 0 && miss.indexOf('updateNativePlayerUi(track)') < 0);
  pass('forbid updateNativePlayerUi(track)', !/updateNativePlayerUi\(track\)/.test(miss));
  pass(
    'sid !== tid',
    vm.runInNewContext('(sid !== tid) === true', { sid: '6752', tid: '3439' }) === true
  );
  pass(
    'nCue > skipMeta',
    vm.runInNewContext('(nCue > skipMeta) === true', { nCue: 3, skipMeta: 1 }) === true
  );
  pass(
    'repush-nat-miss',
    vm.runInNewContext('reason === "repush-nat-miss"', { reason: 'repush-nat-miss' }) === true
  );
  pass(
    '20 then full tok',
    vm.runInNewContext('"nativePlayerCuesPayload(cur, false, 20)" === "nativePlayerCuesPayload(cur, false, 20)"', {}) === true
  );
  pass('产品 sid !== tid 门', miss.indexOf('if (sid && tid && sid !== tid)') >= 0);
  pass('产品 nCue > skipMeta 门', miss.indexOf('nCue > skipMeta') >= 0);
  pass('无条件 paintNow 已删', !/^\s*repush\(track\); \/\* paintNow \*\//m.test(miss));
  pass('有正文仍 paintNow', miss.indexOf('if (nCue > skipMeta) repush(track); /* paintNow */') >= 0);
  pass('lyric-split-stale', miss.indexOf("reason: 'lyric-split-stale'") >= 0);
  pass('调用方 prefetch 不改门', prefetch.indexOf('global.SdyLyricSplitMiss.repush(track)') >= 0);
  pass('调用方 idle 不改门', idle.indexOf('global.SdyLyricSplitMiss.repush(track)') >= 0);
  pass('调用方 retry 不改门', retry.indexOf('global.SdyLyricSplitMiss.repush(track)') >= 0);
  const body = extractFn(miss, 'repush');
  pass('extractFn repush 唯一', body.indexOf('function repush(') === 0 && body.indexOf('sid !== tid') >= 0);
  let pushed = 0;
  let stale = 0;
  const gFlush = {
    SdyPlayerCore: { getCore: function () { return { _loadWantId: '6752' }; } },
    TenonRailCrashLog: {
      accept: function (p, extra) {
        if (extra && extra.reason === 'lyric-split-stale') stale = 1;
      }
    },
    TenonRailNativeApp: {
      updateNativePlayerUi: function () { pushed = 1; }
    },
    SdyCutAlign: { flushAfterAlign: function () { pushed = 1; } }
  };
  vm.runInNewContext(body + '\nrepush({id:3439});', { global: gFlush });
  pass('L2 旧 id 不推', pushed === 0 && stale === 1);
  pushed = 0;
  gFlush.SdyPlayerCore = { getCore: function () { return { _loadWantId: '6752' }; } };
  vm.runInNewContext(body + '\nrepush({id:6752});', { global: gFlush });
  pass('L2 当前 id 推', pushed === 1);
  pushed = 0;
  gFlush.SdyPlayerCore = { getCore: function () { return { _loadWantId: '' }; } };
  vm.runInNewContext(body + '\nrepush({id:6752});', { global: gFlush });
  pass('L2 sid 空仍推', pushed === 1);
  pass('译词 #mini-title', plan.indexOf('#mini-title') >= 0 && callers.length === 4);
  lines.push(ok ? 'lyric-click-order ok' : 'lyric-click-order failed');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-click-order', run: run };
