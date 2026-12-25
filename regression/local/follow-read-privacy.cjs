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

  const audio = read('api/follow-read/audio.php');
  pass('foreign work 403 copy', /不能看别人的录音/.test(audio) && /403/.test(audio));
  pass('assert_self helper', /function tenonrail_follow_read_assert_self/.test(read('includes/tenonrail_follow_read.php')));
  pass('has uses assert_self', /tenonrail_follow_read_assert_self/.test(read('api/follow-read/has.php')));
  pass('delete-account purges follow-read', /tenonrail_follow_read_purge_user/.test(read('api/delete-account.php')));
  pass('export blocks myRead', /audioKind === 'myRead'/.test(read('content/player-shell/tenonrailPlayerAudioExport.js')));
  const probes = read('regression/local/accept-node-probes.json');
  ['follow-read.list', 'follow-read.ask', 'follow-read.rec', 'follow-read.cue', 'follow-read.lock', 'follow-read.glyph', 'follow-read.play', 'follow-read.work-play', 'follow-read.fab', 'follow-read.webmic', 'follow-read.export'].forEach(function (p) {
    pass('probe ' + p, probes.indexOf('"' + p + '"') !== -1);
  });
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/follow-read-privacy', run };
