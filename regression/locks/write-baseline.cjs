'use strict';

const fs = require('fs');
const { spawnSync } = require('child_process');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const PRODUCT = [
  'content/js/tenonrailLoadCut.js',
  'content/js/tenonrailCutAlign.js',
  'content/player-shell/nativePlaylistSeek.js',
  'content/player-shell/tenonrailPlayerNative.js',
  'content/player-shell/playerCore.js',
];

function run() {
  const root = repoRoot();
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-write-baseline.cjs')], {
    encoding: 'utf8',
    cwd: root
  });
  const lines = [];
  let ok = r.status === 0;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const prod = PRODUCT.map(function (rel) {
    try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch (e) { return ''; }
  }).join('\n');
  /* 单一写入口后，产品文件不得再直写这两个状态；直写只许在 tenonrailStateWrite.js。 */
  pass('L2 禁直写 _cutPending', !/_cutPending\s*=/.test(prod));
  pass('L2 禁直写 _loadWantId', !/_loadWantId\s*=/.test(prod));
  if (ok) lines.push('[OK] 写点基线：playback_url、scrollTop、_loadWantId、_cutPending、_audioExpiresAt 的产品赋值都是 1');
  else {
    lines.push('[FAIL] 写点基线：产品赋值和锁不一致');
    String(r.stdout || '').split(/\r?\n/).forEach(function (line) {
      if (line.indexOf('[write-baseline]') === 0) lines.push(line);
    });
    String(r.stderr || '').split(/\r?\n/).forEach(function (line) {
      if (line) lines.push(line);
    });
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'write-baseline', run: run };
