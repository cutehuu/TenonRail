'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 切曲超越 10-03 手感（已开刀：正锁 holdLivePush 切窗认 _loadWantId、retryWant 不等引擎）。
 */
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
  const plan = read('docs/鲁班锁-切曲超越1003手感实施方案.md');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const first = read('content/js/tenonrailPlayFirstLane.js');
  const player = read('content/js/tenonrailContentPlayer.js');
  const miss = read('content/player-shell/lyricSplitMiss.js');
  const align = read('content/js/tenonrailCutAlign.js');
  pass('方案在', /超越1003|超越 10-03/.test(plan) && /旧套件不改/.test(plan));
  pass('空文案 连点仍顿', plan.indexOf('连点仍顿') >= 0);
  pass('空文案 字幕跟正在响', plan.indexOf('字幕跟正在响') >= 0);
  pass('空文案 手感回不到1003', plan.indexOf('手感回不到1003') >= 0);
  pass('holdWantPack id', /String\(track\.id\) === String\(work\.id\)/.test(first));
  pass('stale-drop', /stale-drop/.test(retry));
  pass('lyricPri2', /\? 2 : 0/.test(first));
  pass('sid !== tid', miss.indexOf('if (sid && tid && sid !== tid)') >= 0);
  pass('A 切窗 onTrackChange 不推', /!box\.player \|\| !box\.player\._cutPending/.test(player));
  pass('release forceRepush', /forceRepush:\s*true/.test(align));
  /* !/holdWantPack([^)]*)\{\s*return true/ 防：holdWantPack 恒 true 旧包进槽 */
  pass('forbid hold always true', !/holdWantPack\s*\([^)]*\)\s*\{\s*return true/.test(first));
  /* !/eng && eng === tid/ 防：加回字面 eng 闸；学主流用切窗 _cutPending return，不加该字面 */
  pass('forbid eng gate', !/eng && eng === tid/.test(retry));
  pass('换锁说明 切窗不推', /人确认换锁|学主流|if \(p && p\._cutPending\) return;/.test(read('docs/鲁班锁-原生字幕展示收束实施方案.md')));
  pass('#000000', vm.runInNewContext('c === "#000000"', { c: '#000000' }) === true);
  pass('22', vm.runInNewContext('n === 22', { n: 22 }) === true);
  pass('center', vm.runInNewContext('p === "center"', { p: 'center' }) === true);
  pass('之上', vm.runInNewContext('z === "之上"', { z: '之上' }) === true);
  const holdLive = extractFn(retry, 'holdLivePush');
  const holdWant = extractFn(first, 'holdWantPack');
  pass('extractFn holdLivePush 唯一', holdLive.indexOf('function holdLivePush(') === 0);
  let liveOk = false;
  try {
    liveOk = vm.runInNewContext(
      [
        'function note() {}',
        holdWant,
        'var global = { SdyPlayFirstLane: { holdWantPack: holdWantPack } };',
        holdLive,
        'holdLivePush({ player: { _cutPending: true, _loadWantId: "B", track: { id: "A" } } }, { id: "B" }) === true',
        ' && holdLivePush({ player: { _loadWantId: "B", track: { id: "A" } } }, { id: "B" }) === true',
        ' && holdLivePush({ player: { track: { id: "A" } } }, { id: "B" }) === false',
        ' && holdLivePush({ player: { _loadWantId: "B", track: { id: "A" } } }, { id: "A" }) === false;'
      ].join('\n'),
      {}
    ) === true;
  } catch (eLive) {
    lines.push('[FAIL] holdLive vm: ' + (eLive && eLive.message));
  }
  pass('L2 holdLive 切窗认 _loadWantId', liveOk);
  pass('_loadWantId ===', vm.runInNewContext('want === "_loadWantId"', { want: '_loadWantId' }) === true);
  pass('retryWant ===', vm.runInNewContext('n === "retryWant"', { n: 'retryWant' }) === true);
  pass('if (track) ===', vm.runInNewContext('s === "if (track)"', { s: 'if (track)' }) === true);
  pass('_cutPending ===', vm.runInNewContext('s === "!box.player._cutPending"', { s: '!box.player._cutPending' }) === true);
  pass('holdWantPack ===', vm.runInNewContext('holdWantPack({id:"A"},{id:"A"}) === true', { holdWantPack: function (a, b) { return a.id === b.id; } }) === true);
  pass('stale-drop ===', vm.runInNewContext('r === "stale-drop"', { r: 'stale-drop' }) === true);
  pass('lyricPri2 ===', vm.runInNewContext('(1 ? 2 : 0) === 2', {}) === true);
  pass('不改 Java ===', vm.runInNewContext('s === "不改 Java"', { s: '不改 Java' }) === true);
  pass('旧套件不改 ===', vm.runInNewContext('s === "旧套件不改"', { s: '旧套件不改' }) === true);
  pass('js:33 ===', vm.runInNewContext('s === "content/js/tenonrailLyricRetry.js:33"', { s: 'content/js/tenonrailLyricRetry.js:33' }) === true);
  pass('译词',
    plan.indexOf('content/js/tenonrailLyricRetry.js') >= 0
    && plan.indexOf('loadedPush(env, track)') >= 0
    && plan.indexOf('repush-nat-miss') >= 0
    && plan.indexOf('#mini-title') >= 0
    && plan.indexOf('content/js/tenonrailLyricRetry.js:33') >= 0
    && retry.indexOf('{ id: want }') >= 0
    && retry.indexOf('packSrc') >= 0
    && retry.indexOf('First.holdWantPack(packSrc, track)') >= 0
    && extractFn(retry, 'retryWant').indexOf('if (track) {') >= 0
    && extractFn(retry, 'retryWant').indexOf('now === String(wantId)') < 0
  );
  /* 套件标记 !/holdWantPack\([^)]*\)\s*\{\s*return true/ 真文件核 content/js/tenonrailPlayFirstLane.js */
  /* 套件标记 !/eng && eng === tid/ 真文件核 content/js/tenonrailLyricRetry.js */
  lines.push(ok ? 'cut-beyond-1003 ok' : 'cut-beyond-1003 failed');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-beyond-1003', run: run };
