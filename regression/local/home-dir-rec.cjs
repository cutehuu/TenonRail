'use strict';
const cssRules = require('../lib/css-rules.cjs');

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

  const catalog = read('includes/media/catalog_query.php');
  const group = read('includes/media/catalog_directory_group.php');
  const home = require('../lib/home-shell-src.cjs').bundle() + read('content/js/catalogHomeRecBtn.js');
  const html = require('../lib/index-src.cjs').bundle();
  const css = read('content/css/content-app.css');
  const pref = read('includes/tenonrail_user_listen_pref.php');
  const authorInc = read('includes/media/author_home_query.php');

  pass('types no ava/len filter', /ava NOT LIKE '%\/山水.jpg'/.test(catalog) === false && /CHAR_LENGTH\(TRIM\(zhiding\)\) BETWEEN/.test(catalog) === false);
  pass('types ORDER BY id', /FROM tuijian[\s\S]*ORDER BY id ASC/.test(catalog));
  pass('type sort stable', /return a\.i - b\.i/.test(home) && /localeCompare\(bn, 'zh'\)/.test(home) === false);
  pass('collection attachNonLevel1', /tenonrailCatalogGroupDynastyDirectory\(\$rows, \$kind === 'collection'\)/.test(catalog) && /\$attachNonLevel1 \|\| \$level === 2/.test(group));
  pass('collection leaf level1', /if \(\!\$items && \$attachNonLevel1\)/.test(group) && /\$items\[\] = \['id' => \$pid, 'name' => \$selfName\]/.test(group));
  pass('collection leaf opens works', /var sole = kind === 'collection'/.test(home) && /openCatalogFromList\(kind, group\.id\)/.test(home));
  pass('DEPLOY_FILES catalog group', read('scripts/deploy-native-app-server.cjs').indexOf("'includes/media/catalog_directory_group.php'") !== -1);
  pass('author pool table', /CREATE TABLE IF NOT EXISTS tenonrail_home_author/.test(authorInc));
  pass('author pick 12', /tenonrailHomeAuthorPick\(\$pdo, 12\)/.test(read('api/library/home-author.php')));
  pass('author rec markup', /id="home-author-rec"/.test(html) && /id="home-author-rec-scroller"/.test(html));
  pass('ticai after author', /id="home-author-rec"[\s\S]*id="home-ticai-rec"[\s\S]*id="home-foryou"/.test(html) && /推荐体裁/.test(html));
  pass('ticai pool only', /tenonrail_home_ticai/.test(read('includes/media/ticai_home_query.php')) && !/FROM fenlei WHERE name IS NOT NULL/.test(read('includes/media/ticai_home_query.php')));
  const styles=cssRules(css);
  pass('author card 72px', styles.has('#home-author-rec-scroller .home-work-item',{flex:'0 0 72px',width:'72px'},''));
  pass('author square + name center', styles.has('#home-author-rec-scroller .home-work-image',{'aspect-ratio':/^1\s*\/\s*1$/},'')
    && styles.has('#home-author-rec-scroller .home-work-title',{'text-align':'center'},''));
  pass('author catalog flags', /tenonrailHomeAuthorIsIn/.test(catalog) && /author: function/.test(home) && /home-author.php/.test(home));
  pass('foryou like-only', /function tenonrailHomeForYouPick/.test(pref) && /tenonrail_home_rec_like_rows/.test(pref));
  pass('foryou markup', /id="home-foryou"/.test(html) && /为你推荐/.test(html));
  pass('foryou after author', /id="home-author-rec"[\s\S]*id="home-foryou"/.test(html) && /id="home-foryou"[\s\S]*id="home-tingdan-rec"/.test(html) === false);
  pass('foryou group 228px', styles.has('.home-foryou-group',{flex:'0 0 228px',width:'228px'},''));
  pass('foryou cover 40px', styles.has('.home-foryou-cover',{width:'40px',height:'40px'},''));
  pass('foryou work cover url', /item\.cover_url/.test(home) && /tenonrailWorkCoverFromRow/.test(read('includes/media/work_audio.php')));
  pass('foryou triangle no circle', !styles.any(cssRules.scope('.home-foryou-play'),'border-radius',/.+/)
    && styles.has('.home-foryou-play',{'border-left':/^12px solid\b/},''));
  pass('rec swipe nested', /function recHScrollerFrom/.test(home) && /function recAtHEdge/.test(home) && /home-foryou-scroller/.test(home) && /home-heji-rec-scroller/.test(home) && /home-type-rec-scroller/.test(home));
  pass('touch-action pan-y', styles.has('.home-foryou-scroller',{'touch-action':'pan-x pan-y'},''));
  pass('play-all nowrap', styles.has('#home-catalog-play-all.tenonrail-qin-capsule',{padding:'8px 6px','white-space':'nowrap'},''));
  pass('home.author-rec probe', /'home\.author-rec'/.test(home));
  pass('home.foryou probe', /'home\.foryou'/.test(home));
  pass('home.foryou fail abort', /function reportStrip/.test(read('content/js/tenonrailHomeRecFail.js')) && /SdyHomeRecFail\.reportStrip/.test(home) && /SdyHomeRecFail\.failLayer/.test(home));
  pass('home.rec-swipe probe', /'home\.rec-swipe'/.test(home));
  pass('dir.type-list probe', /'dir\.type-list'/.test(home));
  pass('dir.collection-list probe', /'dir\.collection-list'/.test(home));
  pass('DEPLOY_FILES home-author', read('scripts/deploy-native-app-server.cjs').indexOf("'api/library/home-author.php'") !== -1);
  pass('DEPLOY_FILES home-foryou', read('scripts/deploy-native-app-server.cjs').indexOf("'api/library/home-foryou.php'") !== -1);
  pass('WEB_HOTFILES home-author', read('regression/manifests/web-hotfiles.cjs').indexOf("'api/library/home-author.php'") !== -1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-dir-rec', run };
