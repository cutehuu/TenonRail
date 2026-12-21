'use strict';

const fs = require('fs');
const { spawnSync } = require('child_process');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ERROR_EXITS = [
  'api/square/feed.php', 'api/library/comments.php', 'api/content/catalog.php',
  'api/user-behavior-log.php', 'api/crash-log.php', 'api/follow/counts.php',
  'api/random/pool.php', 'api/work-extras.php', 'api/discover/ranks.php',
  'api/get-doc-export.php', 'api/get-conversations.php', 'api/get-messages.php'
];

function run() {
  const root = repoRoot();
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-api-dialect.cjs')], {
    encoding: 'utf8',
    cwd: root
  });
  const lines = [];
  let ok = r.status === 0;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const errSrc = ERROR_EXITS.map(function (rel) {
    try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch (e) { return ''; }
  }).join('\n');
  /* 错误出口不得把失败写成 200 空包。 */
  pass('L2 禁 catch 回空数组 ok', !/catch[\s\S]{0,160}?sdy_api_ok\(\s*\[\s*\]/.test(errSrc));
  pass('L2 禁 错误出口回空 ok', !/sdy_api_ok\(\s*\[\s*\]\s*\)/.test(errSrc));
  if (ok) lines.push('[OK] 接口失败不再回成功空包');
  else {
    lines.push('[FAIL] 还有 catch 把失败写成空态');
    String(r.stdout || '').split(/\r?\n/).forEach(function (line) {
      if (line.indexOf('[api-dialect]') === 0) lines.push(line);
    });
    String(r.stderr || '').split(/\r?\n/).forEach(function (line) {
      if (line) lines.push(line);
    });
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'api-dialect-empty', run: run };
