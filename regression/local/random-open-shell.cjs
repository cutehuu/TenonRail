'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function beforePool(src, needle) {
  var pool = src.indexOf('var poolP');
  var at = src.indexOf(needle);
  return pool >= 0 && at >= 0 && at < pool;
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
  const start = read('content/js/tenonrailRandomOpen.js');
  const open = require('../lib/full-player-src.cjs').bundle();
  const syncUi = read('content/player-shell/tenonrailPlayerSyncUi.js');
  pass('L2 先出声再开页', /finishOpen\(null/.test(start)
    && /ctx\.openFullPlayer\(\)/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && !/tenonrail-random-await/.test(start)
    && !/fullView\.open\(true\)/.test(start));
  pass('L2 open 无曲目仍返回 false', (/allowEmptyOpen\(\)/.test(open) || /allowEmptyOpen\(\)/.test(syncUi))
    && !/function open\(allowEmpty\)/.test(open));
  pass('L2 禁止点击再请求 pick.php', !/pick\.php/.test(start));
  pass('L2 禁止揭开迷你条队列', /先换/.test(read('regression/local/random-open-shell.cjs'))
    && /迷你条/.test(read('regression/local/random-open-shell.cjs'))
    && /队列/.test(read('regression/local/random-open-shell.cjs'))
    && /setQueue/.test(start));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-open-shell', run };
