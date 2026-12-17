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

  const php = read('content/personal-home-container.php');
  const js = read('content/js/personal-home/personal-home-init.js');
  const css = read('content/css/personal-home.css');
  const probes = read('regression/local/accept-node-probes.json');

  pass('back button inside hero', /class="hero"[\s\S]*id="personalHomeBackBtn"/.test(php));
  pass('user group after name', /id="heroName"[\s\S]*id="userGroupDisplay"/.test(php));
  pass('actions after follow counts', /id="followCountsRow"[\s\S]*id="messageButtonContainer"/.test(php));
  pass('behavior log left of dots', /id="adminActions"[\s\S]*id="userGroupMenuContainer"/.test(php));
  pass('hero column center', cssRules(css).has('.personal-home-page .hero',{'flex-direction':'column','align-items':'center'},''));
  pass('hero layout accept probe', /settlePersonalHomeHeroLayout[\s\S]*personal-home\.hero-layout/.test(js));
  pass('hero layout in accept-node-probes', /"personal-home\.hero-layout"/.test(probes));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/personal-home-hero', run };
