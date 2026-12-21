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

  const view = require('../lib/full-player-src.cjs').bundle();
  const sheet = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const app = read('content/js/native/native-share.js') + '\n' + read('content/js/tenonrailNativeApp.js');
  const index = require('../lib/index-src.cjs').bundle();
  const root = read('index.php');
  const land = read('share/index.php');
  const js = read('share/share.js');
  const css = read('share/share.css');
  const site = read('includes/tenonrail_site_base.php');
  const meta = read('includes/tenonrail_share_meta.php');
  const pack = read('scripts/deploy-native-app-server.cjs');

  pass('moments button in share sheet', /data-act="moments"/.test(index));
  pass('moments only unhides on native', /moments\.hidden = !native/.test(sheet));
  const bindX = read('content/player-shell/tenonrailPlayerBindExtras.js');
  pass('moments accept probe', /accept\('player-share\.moments'/.test(view)
    || /accept\('player-share\.moments'/.test(bindX));
  pass('share landing url helper', /https:\/\/songduke\.com\/tenonrail\/share\/\?id=/.test(app));
  pass('root routes /share', /tenonrail_is_share_request\(\)[\s\S]*share\/index\.php/.test(root));
  pass('share path helper', /function tenonrail_is_share_request/.test(site));
  pass('landing url helper', /function tenonrail_share_landing_url/.test(meta));
  pass('landing remembers wechat work', /audioAccessRememberWechatShareWork/.test(land));
  pass('landing boot probe', /accept\('share-landing\.boot'/.test(js));
  pass('landing play probe', /accept\('share-landing\.play'/.test(js));
  pass('landing lyric probe', /accept\('share-landing\.lyric'/.test(js));
  pass('landing cta probe', /accept\('share-landing\.cta'/.test(js));
  pass('landing cta uses --tenonrail-sab', cssRules(css).has('.tenonrail-share-cta',{padding:/--tenonrail-sab/},''));
  pass('deploy pack includes share tree', /'share'/.test(pack));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/share-moments', run };
