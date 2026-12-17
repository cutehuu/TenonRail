'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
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

  const cache = read('content/js/tenonrailAudioCache.js');
  pass('offline path prefixes work-', /AUDIO_ROOT \+ '\/work-' \+ String\(workId\)/.test(cache));
  pass('follow-read url not cached', /follow-read/i.test(cache) && /不能缓存跟读录音/.test(cache));
  pass('myRead download rejected', /getPlaybackSource\(\) === 'myRead'/.test(cache));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/follow-read-cache-key', run };
