'use strict';
const cssRules = require('../lib/css-rules.cjs');

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(require('../lib/product-root.cjs').baseFor(repoRoot(),rel), rel.replace(/\//g, path.sep));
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

  const css = read('content/css/content-app.css');
  const view = require('../lib/full-player-src.cjs').bundle();
  const study = read('content/player-shell/tenonrailPlayerStudySheet.js');

  pass(
    'study options wrap four per row',
    cssRules(css).has('#full-study-sheet .full-share-sheet__options',{'flex-wrap':'wrap','overflow-x':'visible'},'')
  );
  pass(
    'study option cells quarter width',
    cssRules(css).has('#full-study-sheet .full-share-opt',{flex:'0 0 25%'},'')
  );
  pass(
    'share options wrap four per row',
    cssRules(css).has('#full-share-sheet .full-share-sheet__options',{'flex-wrap':'wrap','overflow-x':'visible'},'')
  );
  pass(
    'share option cells quarter width',
    cssRules(css).has('#full-share-sheet .full-share-opt',{flex:'0 0 25%'},'')
  );
  pass(
    'study wrap height clip accept',
    /accept\('player\.study\.wrap'/.test(study)
      && /accept\('player\.study\.height'/.test(study)
      && /accept\('player\.study\.clip'/.test(study)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/study-sheet-grid', run };
