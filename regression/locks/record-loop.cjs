'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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
  const src = read('content/js/tenonrailRecordLoop.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  pass('record.loop accept', /accept\('record\.loop'/.test(src));
  pass('myRead or square once', /src === 'myRead' \|\| src === 'square'/.test(src)
    && /setLoopMode\('once'\)/.test(src));
  pass('restore work loop', /_loopBeforeRecord/.test(src) && /reason: 'restore'/.test(src));
  pass('forbid list on record', !/setLoopMode\('list'\)/.test(src) && !/setLoopMode\('keep'\)/.test(src));
  pass('core wrap resolve', /_resolvePlayUrl/.test(src) && /function wrapCore/.test(src));
  pass('ended once still stops', /_onTrackEnded/.test(core) && /mode === 'once'/.test(core));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/record-loop', run };
