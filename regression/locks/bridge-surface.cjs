'use strict';

const fs = require('fs');
const { spawnSync } = require('child_process');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const JS_DIRS = ['content/js', 'content/player-shell'];

function run() {
  const root = repoRoot();
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-bridge-surface.cjs')], {
    encoding: 'utf8',
    cwd: root
  });
  const lines = [];
  let ok = r.status === 0;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const js = JS_DIRS.map(function (dir) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) return '';
    return fs.readdirSync(abs).filter(function (f) { return f.endsWith('.js'); }).map(function (f) {
      try { return fs.readFileSync(path.join(abs, f), 'utf8'); } catch (e) { return ''; }
    }).join('\n');
  }).join('\n');
  /* JS 只许调插件方法；Java 内部方法不得被 JS 直调。 */
  pass('L2 禁 JS 直调 Java 内部 replaceItemUrl', !/TenonRailPlayback\.replaceItemUrl/.test(js));
  pass('L2 禁 JS 直调 Java 内部 setMediaItems', !/TenonRailPlayback\.setMediaItems/.test(js));
  if (ok) lines.push('[OK] 壳方法面：硬调用未覆盖 = 0');
  else {
    lines.push('[FAIL] 壳方法面：JS 硬调用了壳上没有的方法');
    String(r.stdout || '').split(/\r?\n/).forEach(function (line) {
      if (line.indexOf('缺 ') === 0 || line.indexOf('[bridge-surface] JS 有而壳没有') === 0) lines.push(line);
    });
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'bridge-surface', run: run };
