'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(repoRoot(), rel.replace(/\//g, path.sep)));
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

  const runJs = read('regression/run.cjs');
  pass('domains README', exists('regression/domains/README.md'));
  pass('follow-read prophecy', exists('regression/domains/follow-read/prophecy.md'));
  pass('ota-url prophecy', exists('regression/domains/ota-url/prophecy.md'));
  pass('splash-hide prophecy', exists('regression/domains/splash-hide/prophecy.md'));
  const mapRel = 'regression/domains/path-map.json';
  pass('path-map exists', exists(mapRel));
  let map = { domains: [] };
  try {
    map = JSON.parse(read(mapRel) || '{"domains":[]}');
  } catch (eMap) {
    pass('path-map parses', false);
  }
  const ids = (map.domains || []).map(function (d) { return d && d.id ? String(d.id) : ''; }).filter(Boolean);
  pass('path-map has at least 28 domains', ids.length >= 28);
  pass(
    'path-map covers app pages',
    ids.indexOf('home') >= 0
      && ids.indexOf('moments') >= 0
      && ids.indexOf('discover') >= 0
      && ids.indexOf('profile') >= 0
      && ids.indexOf('player-web') >= 0
      && ids.indexOf('player-native') >= 0
      && ids.indexOf('messages') >= 0
      && ids.indexOf('video') >= 0
  );
  pass('run.cjs does not require domains/', !/require\(['"]\.\/domains/.test(runJs));

  const view = require('../lib/full-player-src.cjs').bundle();
  const study = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const studyGate = read('content/player-shell/tenonrailPlayerStudyGate.js');
  const aloud = read('content/player-shell/tenonrailPlayerReadAloud.js');
  pass(
    'aloud and follow share hasFollowTimed',
    /function hasFollowTimed\(/.test(view)
      && /readBtn\.hidden = !member \|\| !timedOn/.test(studyGate)
      && /aloudBtn\.hidden = !member \|\| !timedOn/.test(studyGate)
      && /hasFollowTimed/.test(aloud)
      && /function enter\(ctx\)/.test(aloud)
  );
  pass('study timed accept', /accept\('player\.aloud\.timed'/.test(study));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/qa-domains-scaffold', run };
