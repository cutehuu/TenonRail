'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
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

  const wrap = read('content/discover-list-wrap.php');
  const js = read('content/js/discoverListChrome.js');
  const app = read('content/js/content-app.js');
  const ver = versionJsText();

  pass('back-above', /discover-list-top[\s\S]*btn-discover-back/.test(wrap));
  pass('play-all-slot', /list-toolbar[\s\S]*btn-discover-play-all/.test(wrap));
  pass('toolbar-no-back', !/list-toolbar[\s\S]*btn-discover-back/.test(wrap));
  pass('playall-tingdan', /playAll:\s*true/.test(js) && /type:\s*'tingdan'/.test(js));
  pass('no-once-loop', !/setLoopMode\(\s*'once'/.test(js));
  pass('probe-hook', /discover\.list\.play-all/.test(js));
  pass('bind-app', /SdyDiscoverListChrome\.bind/.test(app));
  pass('version', /discoverListChrome\.js/.test(ver) && /tenonrailDiscoverWorkList\.js/.test(ver));

  return { ok, lines };
}

module.exports = { name: 'discover-list-chrome', run };
