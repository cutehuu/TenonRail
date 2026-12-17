'use strict';

/**
 * 事故锁：发现页作者头不得把 ava=0 拼成 /0；打开作者后要拉实时 catalog 头像。
 */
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

  const js = read('content/js/content-app.js') + read('content/js/discoverRank.js')
    + read('content/js/tenonrailDiscoverCatalogOpen.js');
  const php = read('includes/media/category_query.php');
  const mediaFnStart = php.indexOf('function tenonrailMediaPublicPath');
  const mediaFnEnd = php.indexOf('\nfunction ', mediaFnStart + 10);
  const mediaFn = mediaFnStart >= 0
    ? php.slice(mediaFnStart, mediaFnEnd < 0 ? php.length : mediaFnEnd)
    : '';

  pass('absMaybe rejects placeholder ava', /function isPlaceholderAva/.test(js) && /if \(isPlaceholderAva\(path\)\) return ''/.test(js));
  pass('openAuthorList refreshes live author head', /refreshAuthorHead\(author\.id\)/.test(js) && /kind=author&id=/.test(js));
  const ranks = read('api/discover/ranks.php') + read('includes/sdy_discover_ranks_http.php');
  const snap = read('includes/sdy_discover_snap.php');
  pass('ranks overlay live author ava', ranks.indexOf('sdy_discover_authors_apply_live_ava') >= 0);
  pass('snap has live ava overlay', snap.indexOf('function sdy_discover_authors_apply_live_ava') >= 0);
  pass('rank list skips placeholder img', /work-thumb--empty/.test(js) && /absMaybe\(coverRaw\)/.test(js));

  return { name: 'discover-author-live-ava', ok: ok, lines: lines };
}

module.exports = { name: 'discover-author-live-ava', run };
