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
  const row = read('content/profile-progress-keep-row.php');
  const pick = read('content/profile-progress-keep-pick.php');
  const js = read('content/js/tenonrailProgressKeep.js');
  pass('row is button not select', /progress-keep-row/.test(row) && /progress-keep-state/.test(row) && !/<select/.test(row));
  pass('pick page like dm', /profile-progress-keep-overlay/.test(pick)
    && /data-keep="forever"/.test(pick)
    && /tenonrail-dm-check/.test(pick)
    && !/<select/.test(pick));
  pass('js opens overlay stack', /SdyOverlayStack\.push\('profile-progress-keep'/.test(js)
    && /function openPick/.test(js)
    && /function save/.test(js)
    && /accept\('settings\.progress-keep'/.test(js));
  pass('js forbids native select bind', !/progress-keep-select/.test(js) && !/getElementById\('progress-keep-select'\)/.test(js));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/progress-keep-page', run };
