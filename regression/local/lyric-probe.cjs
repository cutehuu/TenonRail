'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 字幕分段探针（P2）：只加观测，不改播放/字幕行为。
 * 断言源：docs/鲁班锁-字幕分段探针实施方案.md §自测回归 第 1–5、9 条。
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const PAIRS = [
  'lyricSplitPrefetch.js',
  'lyricSplitMiss.js',
  'lyrics-panel/lyrics-split.js',
];

function probeEvents(src) {
  const out = [];
  const marker = 'probePush({';
  let i = 0;
  while ((i = src.indexOf(marker, i)) >= 0) {
    const end = src.indexOf('});', i);
    if (end < 0) break;
    out.push(src.slice(i, end + 3));
    i = end + 3;
  }
  return out;
}

function section(src, from, to) {
  const a = src.indexOf(from);
  if (a < 0) return '';
  const b = to ? src.indexOf(to, a) : -1;
  return src.slice(a, b < 0 ? src.length : b);
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function read(rel) {
    const abs = path.join(baseFor(root, rel), rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  }
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const c = {
    prefetch: read('content/player-shell/lyricSplitPrefetch.js'),
    miss: read('content/player-shell/lyricSplitMiss.js'),
    split: read('content/player-shell/lyrics-panel/lyrics-split.js'),
    aPrefetch: read('app/mobile/native/player-shell/lyricSplitPrefetch.js'),
    aMiss: read('app/mobile/native/player-shell/lyricSplitMiss.js'),
    aSplit: read('app/mobile/native/player-shell/lyrics-panel/lyrics-split.js'),
  };
  const cacheHit = section(c.prefetch, 'if (splitMem[key] && splitMem[key].full && splitMem[key].fp === fpNow) {', 'var held =');
  const catchSec = section(c.prefetch, '}).catch(function () {', '}).then(function () {');

  // 1. probeMark 入口打点与 seq 自增（seq 恒 0 等于没打点）
  pass('1 probeMark 函数在组装面', /function probeMark\(key\) \{/.test(c.split));
  {
    const iSeq = c.split.indexOf('probeSeqAll += 1;');
    const iT0 = c.split.indexOf('probeT0[key] = Date.now();');
    pass('1 probeSeqAll 先自增再记 t0', iSeq >= 0 && iT0 > iSeq);
  }
  {
    const markBody = section(c.split, 'function probeMark(key) {', 'function probeElapsed(key) {');
    pass('1 seq 不得恒 0', markBody.length > 0 && !/probeSeqAll\s*=\s*0;/.test(markBody));
  }
  pass('1 probeMark 在取 key 之后', c.prefetch.indexOf('var key = deps.splitMemKey(track);') >= 0
    && c.prefetch.indexOf('var seq = deps.probeMark(key);') > c.prefetch.indexOf('var key = deps.splitMemKey(track);'));

  // 2. probe-push 四键齐全；同一对象不得二次覆盖 reason
  {
    const evs = probeEvents(c.prefetch + '\n' + c.miss);
    pass('2 probe-push 事件至少四条', evs.length >= 4);
    const five = evs.filter(function (s) {
      return s.indexOf('fetchMs:') >= 0 && s.indexOf('parseMs:') >= 0
        && s.indexOf('bytes:') >= 0 && s.indexOf('firstPushMs:') >= 0
        && s.indexOf('seq: ') >= 0;
    });
    pass('2 每条 probe-push 五键齐全', evs.length > 0 && five.length === evs.length);
    const dup = evs.filter(function (s) { return (s.match(/reason:/g) || []).length > 1; });
    pass('2 同一对象不得二次覆盖 reason', dup.length === 0);
  }

  // 3. 缓存命中兜底：fetchMs 0 表示命中，未测到一律 -1（0 与 -1 不可互换）
  pass('3 命中分支有 probe-push 兜底', cacheHit.indexOf('probePush({') >= 0);
  pass('3 命中分支 fetchMs: 0', /probePush\(\{[\s\S]{0,300}?fetchMs: 0,/.test(cacheHit));
  pass('3 命中分支仍量 firstPushMs', /firstPushMs: deps\.probeElapsed\(key\)/.test(cacheHit));
  pass('3 常量 firstPushMs: 0 即错', !/firstPushMs: 0/.test(c.prefetch + '\n' + c.miss));
  pass('3 命中不得打 fetchMs: -1', !/fetchMs: -1/.test(cacheHit));

  // 4. 既有 reason 集合不变；取数失败留痕
  pass('4 既有 prefetch-local 仍在', c.prefetch.indexOf("reason: 'prefetch-local'") >= 0);
  pass('4 既有 repush 与 cuesFromTrack 仍在', c.miss.indexOf('repush(track);') >= 0 && c.miss.indexOf('cuesFromTrack(track, 20)') >= 0);
  pass('4 取数失败打 fetchErr: 1 且四键 -1', /fetchErr: 1/.test(catchSec) && /fetchMs: -1/.test(catchSec) && /parseMs: -1/.test(catchSec) && /bytes: -1/.test(catchSec));
  pass('4 探针不得抢占取数分支原事件', !/splitApi\([\s\S]{0,300}?reason: 'probe-push'/.test(c.prefetch));

  // 5. 两副本逐字节一致
  PAIRS.forEach(function (p) {
    const a = read('content/player-shell/' + p);
    const b = read('app/mobile/native/player-shell/' + p);
    pass('5 两副本一致 ' + p, a.length > 0 && a === b && a.indexOf('probe') >= 0 && b.indexOf('probe') >= 0);
  });

  // 9. 计时点五字面全在；指纹不读 __lyricParseMs
  pass('9 deps.probeMark(key) 在预取面', c.prefetch.indexOf('deps.probeMark(key)') >= 0);
  pass('9 deps.probeElapsed(key) 在预取与本地解析面', c.prefetch.indexOf('deps.probeElapsed(key)') >= 0 && c.miss.indexOf('deps.probeElapsed(key)') >= 0);
  pass('9 track.__lyricParseMs = parseMs; 在本地解析面', c.miss.indexOf('track.__lyricParseMs = parseMs;') >= 0);
  pass('9 firstPushMs: deps.probeElapsed(key) 两处都在', c.prefetch.indexOf('firstPushMs: deps.probeElapsed(key)') >= 0 && c.miss.indexOf('firstPushMs: deps.probeElapsed(key)') >= 0);
  pass('9 落日志 reason: probe-push 在组装面', c.split.indexOf("reason: 'probe-push'") >= 0 && /function probePush\(extra\)/.test(c.split));
  pass('9 probePush 在预取与本地解析面', c.prefetch.indexOf('deps.probePush(') >= 0 && c.miss.indexOf('deps.probePush(') >= 0);
  pass('9 组装面把 probePush 传进两处 deps', (c.split.match(/probePush: probePush,/g) || []).length === 2);
  {
    const fp = section(c.split, 'function splitFingerprint(track) {', 'function splitMemKey(track) {');
    pass('9 指纹不读 __lyricParseMs', fp.length > 0 && fp.indexOf('__lyricParseMs') < 0);
  }
  pass('9 组装面把三键传进两处 deps', (c.split.match(/probeMark: probeMark,/g) || []).length === 2
    && (c.split.match(/probeElapsed: probeElapsed,/g) || []).length >= 2);
  // 邻居入口不动：三处 prefetchSplit 调用保持原样
  pass('9 调用方未改', read('content/player-shell/tenonrailPlayerBind.js').indexOf("prefetchSplit(track, 'overlay')") >= 0
    && read('content/player-shell/tenonrailMiniSyncTrack.js').indexOf("prefetchSplit(track, 'click')") >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-probe', run: run };
