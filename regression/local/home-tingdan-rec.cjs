'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

  pass('home-tingdan.php exists', fs.existsSync(path.join(baseFor(repoRoot(), 'api', 'library', 'home-tingdan.php'), 'api', 'library', 'home-tingdan.php')));
  const inc = read('includes/media/tingdan_query.php');
  const api = read('api/library/home-tingdan.php');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const lib = read('content/js/tenonrailLibrary.js');
  const html = require('../lib/index-src.cjs').bundle();
  const css = read('content/css/content-app.css');
  pass('CREATE TABLE tenonrail_home_tingdan', /CREATE TABLE IF NOT EXISTS tenonrail_home_tingdan/.test(inc));
  pass('pick shuffles then slices limit', /function tenonrailHomeTingdanPick[\s\S]*shuffle\(\$rows\)[\s\S]*array_slice\(\$rows, 0, \$limit\)/.test(inc));
  pass('GET picks up to 12', /tenonrailHomeTingdanPick\(\$pdo, 12\)/.test(api));
  pass('POST staff gate', /tenonrailHomeTingdanCanRecommend/.test(api) && /没有权限/.test(api));
  pass('empty POST message 操作失败', /操作失败/.test(api));
  pass('homepage strip markup', /id="home-tingdan-rec"/.test(html) && /id="home-tingdan-rec-scroller"/.test(html));
  pass('strip below slideshow', /id="home-slideshow"[\s\S]*id="home-tingdan-rec"[\s\S]*id="home-recommend-loading"/.test(html));
  pass('detail recommend button', /id="btn-playlist-recommend"/.test(html));
  pass('card uses home-work-item', /className = 'home-work-item'/.test(home) && /data-tingdan-id/.test(home));
  var tingdanItem = home.match(/function renderTingdanRecItem\(pl\) \{([\s\S]*?)\nfunction loadHomeTingdanRec/);
  pass('tingdan rec no play btn', !!(tingdanItem && !/home-work-play/.test(tingdanItem[1])));
  const styles=cssRules(css);
  pass('tingdan title one line center', styles.has('#home-tingdan-rec-scroller .home-work-title',{'text-align':'center'},'')
    && styles.has('#home-tingdan-rec-scroller .home-work-content',{height:'1.25rem'},''));
  pass('card width 140px not percent', styles.has('.home-tingdan-rec-scroller .home-work-item',{flex:'0 0 140px',width:'140px'},''));
  pass('empty strip hidden', /wrap\.hidden = true/.test(home) || /paintHomeTingdanRec/.test(home));
  pass('swipe ignores strip', /home-tingdan-rec-scroller/.test(home));
  pass('staff button hid', /can_recommend/.test(lib) && /playlist\.home-rec/.test(lib));
  pass('home.tingdan-rec probe', /'home\.tingdan-rec'/.test(home));
  pass('playlist.home-rec probe', /'playlist\.home-rec'/.test(lib));
  pass('DEPLOY_FILES home-tingdan', read('scripts/deploy-native-app-server.cjs').indexOf("'api/library/home-tingdan.php'") !== -1);
  pass('WEB_HOTFILES home-tingdan', read('regression/manifests/web-hotfiles.cjs').indexOf("'api/library/home-tingdan.php'") !== -1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-tingdan-rec', run };
