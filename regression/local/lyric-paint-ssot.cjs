'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 绘制读者须认屏上 id（规范 §4.2-513）。
 * 防：只焊 holdLivePush，release / onTrackChange / setTrack 仍推旧曲。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const DIRS = ['content/js', 'content/player-shell'];
const SKIP_BASE = {
  'nativePlayerPush.js': 1,
  'native-player-bridge.js': 1
};

function walkJs(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkJs(abs, out);
    else if (ent.name.endsWith('.js')) out.push(abs);
  });
}

/** 嵌套 function（如 pushOnce）内的调用也要看到外层 _loadWantId / pushWantCue */
function fnPrefix(lines, idx) {
  var i;
  var lastFn = -1;
  for (i = idx; i >= 0; i--) {
    if (/^\s*function\s+[A-Za-z_]/.test(lines[i]) || /^\s*function\s*\(/.test(lines[i])) {
      lastFn = i;
      var chunk = lines.slice(i, idx + 1).join('\n');
      if (/_loadWantId/.test(chunk) || /pushWantCue/.test(chunk)) {
        return chunk;
      }
    }
  }
  if (lastFn >= 0) return lines.slice(lastFn, idx + 1).join('\n');
  return lines.slice(Math.max(0, idx - 40), idx + 1).join('\n');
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
  const root = repoRoot();
  const files = [];
  DIRS.forEach(function (rel) {
    walkJs(path.join(baseFor(root, rel), rel), files);
  });
  const callRe = /(?:updateNativePlayerUi|lyrics\.setTrack)\s*\(/;
  const defRe = /^\s*function\s+updateNativePlayerUi\s*\(/;
  files.forEach(function (abs) {
    const base = path.basename(abs);
    if (SKIP_BASE[base]) return;
    const text = fs.readFileSync(abs, 'utf8');
    const rows = text.split(/\r?\n/);
    rows.forEach(function (line, i) {
      if (!callRe.test(line) || defRe.test(line)) return;
      const pre = fnPrefix(rows, i);
      const gated = /_loadWantId/.test(pre) || /pushWantCue/.test(pre);
      pass(base + ':' + (i + 1) + ' 读屏上 id', gated);
    });
  });
  const next = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailNextLane.js'), 'content', 'js', 'tenonrailNextLane.js'), 'utf8');
  pass('pushWantCue 有 want 不退回旧 track', /if \(want\) return \{ id: want \}/.test(next));
  pass('禁止队列未命中就 return track 当唯一退路', !/if \(want && q && q\.length\) \{[\s\S]*?\}\s*return track;/.test(next));
  const std = fs.readFileSync(path.join(root, 'docs', '鲁班锁-实施方案标准规范.md'), 'utf8');
  pass('规范点名 lyric-paint-ssot', std.indexOf('lyric-paint-ssot') >= 0);
  pass('规范写了 §4.2-513', /§4\.2-513/.test(std));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-paint-ssot', run: run };
