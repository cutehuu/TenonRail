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

function cssRule(source, selector) {
  const escaped = selector.replace(/[.*+?$^{}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp('^[\\t ]*' + escaped + '\\s*\\{([^}]*)\\}', 'm'))?.[1] || '';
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

  pass('home-guji.php exists', fs.existsSync(path.join(baseFor(repoRoot(), 'api', 'library', 'home-guji.php'), 'api', 'library', 'home-guji.php')));
  pass('zhuangding.png', fs.existsSync(path.join(baseFor(repoRoot(), 'content', 'chazuo-assets', 'images', 'zhuangding.png'), 'content', 'chazuo-assets', 'images', 'zhuangding.png')));
  pass('song.png', fs.existsSync(path.join(baseFor(repoRoot(), 'content', 'chazuo-assets', 'images', 'song.png'), 'content', 'chazuo-assets', 'images', 'song.png')));
  const inc = read('includes/media/guji_home_query.php');
  const catalog = read('includes/media/catalog_query.php');
  const api = read('api/library/home-guji.php');
  const catApi = read('api/content/catalog.php');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const html = require('../lib/index-src.cjs').bundle();
  const css = read('content/css/content-app.css');
  pass('CREATE TABLE tenonrail_home_guji', /CREATE TABLE IF NOT EXISTS tenonrail_home_guji/.test(inc));
  pass('pick shuffles then slices limit', /function tenonrailHomeGujiPick[\s\S]*shuffle\(\$rows\)[\s\S]*array_slice\(\$rows, 0, \$limit\)/.test(inc));
  pass('parent_name from 二级 book', /p\.jibie = 2/.test(inc) && /parent_name/.test(inc));
  pass('pick skips 一级', /g\.jibie = 2 OR \(g\.jibie = 3 AND p\.id IS NOT NULL\)/.test(inc));
  pass('cover skips 一级 name', /jibie === 1/.test(home) === false && /jibie === 2 && selfName/.test(home) && /jibie === 3 && bookName/.test(home));
  const styles=cssRules(css);
  pass('book face 江西拙楷', styles.has('.tenonrail-guji-book .name',{'font-family':/江西拙楷/},'')
    && !styles.any(cssRules.scope('.home-guji-rec .name'),/^font(?:-family)?$/,/楷体/));
  pass('App cover 拙楷 convertFileSrc', /function apkZhuokaiHref[\s\S]*convertFileSrc/.test(read('content/js/tenonrailFonts.js')));
  pass('seal via resolveChazuoAsset', /resolveChazuoAsset/.test(home) && /homeGujiAsset/.test(home));
  pass('GET clamps limit 12', /\$limit > 12/.test(api));
  pass('POST staff gate', /tenonrailHomeGujiCanRecommend/.test(api) && /没有权限/.test(api));
  pass('empty POST message 操作失败', /操作失败/.test(api));
  pass('catalog session for can_recommend', catApi.indexOf("require_once __DIR__ . '/../_boot.php';") >= 0);
  pass('ancient entity rec flags', /is_home_rec/.test(catalog) && /can_recommend/.test(catalog));
  pass('一级无推荐钮', /\$level >= 2 && tenonrailHomeGujiCanRecommend/.test(catalog) && /level >= 2/.test(home));
  pass('POST rejects 一级', /一级分类不能推荐/.test(inc));
  pass('homepage strip markup', /id="home-guji-rec"/.test(html) && /id="home-guji-rec-scroller"/.test(html));
  pass('strip below tingdan', /id="home-tingdan-rec"[\s\S]*id="home-guji-rec"[\s\S]*id="home-recommend-loading"/.test(html));
  pass('catalog recommend button', /id="btn-catalog-recommend"/.test(html));
  const card = cssRule(css, '.tenonrail-guji-book');
  const wai = cssRule(css, '.tenonrail-guji-book .name-boxwai');
  const dual = cssRule(css, '.tenonrail-guji-book .name-boxwai--dual');
  const box = cssRule(css, '.tenonrail-guji-book .name-box');
  const frame = cssRule(css, '.tenonrail-guji-book .name-box::before');
  const name = cssRule(css, '.tenonrail-guji-book .name');
  const second = cssRule(css, '.tenonrail-guji-book .name--l2');
  const strip = cssRule(css, '#home-guji-rec-scroller .tenonrail-guji-book');
  pass('book card 100x172.5', /(?:^|;)\s*flex:\s*0 0 100px\s*;/.test(card)
    && /(?:^|;)\s*width:\s*100px\s*;/.test(card) && /(?:^|;)\s*height:\s*172\.5px\s*;/.test(card));
  pass('name box wider + even pad', /margin-left:\s*40px/.test(wai) && /margin-left:\s*26px/.test(dual) && /padding:\s*0 0 15px 0/.test(box));
  pass('古籍禁止水平 padding 挤窄', /padding:\s*0 0 15px 0/.test(box) && !/padding:\s*0 3px 15px 3px/.test(box));
  pass('long title ellipsis', /function clipGujiBookNames/.test(home));
  pass('homepage gap +2px', /margin-left:\s*4px/.test(strip) && /margin-right:\s*4px/.test(strip));
  pass('l2 smaller than l1', /font-size:\s*15px/.test(name) && /font-size:\s*13px/.test(second));
  pass('no important on book name', !!name && !name.includes('important'));
  pass('cover name not bold', /font-weight:\s*400/.test(name) && !/font-weight:\s*(bold|[5-9]00)/.test(name));
  pass('name text clipped', /overflow:\s*hidden/.test(name));
  pass('name-box frame lines', /box-shadow:\s*0 0 0 1px black/.test(box) && /border:\s*1px solid black/.test(frame));
  pass('frame not clipped', !!(box && wai) && !box.includes('overflow') && !wai.includes('overflow'));
  pass('pick max 12', /fetchGujiRec\(12, 'home-guji-rec'/.test(home));
  pass('dual names l2 then l1', /name--l2/.test(home) && /name--l1/.test(home));
  pass('empty strip hidden', /paintHomeGujiRec/.test(home));
  pass('swipe ignores strip', /home-guji-rec-scroller/.test(home) && /home-ancient-guji-scroller/.test(home));
  pass('home.guji-rec probe', /'home\.guji-rec'/.test(home));
  pass('catalog.home-rec probe', /'catalog\.home-rec'/.test(home));
  pass('ancient tab pick 12', /id="home-ancient-guji-rec"/.test(html) && /fetchGujiRec\(12, 'home-ancient-guji-rec'/.test(home));
  pass('catalog book slot', /id="home-catalog-guji-book"/.test(html) && /catalog-hero--guji-split/.test(css) && /catalog-hero--guji-center/.test(css));
  pass('dot display name', /function tenonrailGujiDotDisplayName/.test(inc) && /parent_name \. '·' \. \$name/.test(inc) === false && /\$parentName \. '·' \. \$name/.test(inc));
  pass('catalog display_name', /display_name/.test(catalog) && /tenonrailGujiDotDisplayName/.test(catalog));
  pass('playlist book_name dot', /tenonrailGujiDotDisplayName\(\$gName/.test(read('includes/media/work_audio.php')));
  pass('catalog.guji-book probe', /'catalog\.guji-book'/.test(home));
  pass('ancient.guji-rec probe', /'ancient\.guji-rec'/.test(home));
  pass('playlist.book-tab probe', /'playlist\.book-tab'/.test(read('content/player-shell/miniPlayerBar.js')));
  pass('loadAncientGujiRec on tab', /pageId === 'ancient'[\s\S]*loadAncientGujiRec\(\)/.test(home));
  pass('DEPLOY_FILES home-guji', read('scripts/deploy-native-app-server.cjs').indexOf("'api/library/home-guji.php'") !== -1);
  pass('WEB_HOTFILES home-guji', read('regression/manifests/web-hotfiles.cjs').indexOf("'api/library/home-guji.php'") !== -1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-guji-rec', run };
