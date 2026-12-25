const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function check(rel, name, re) {
    const abs = path.join(baseFor(root, rel || ''), rel);
    const src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (re.test(src)) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  check('includes/tenonrail_lyric_split.php', 'split hash from yp body', /function tenonrail_lyric_split_hash_from_row/);
  check('api/lyric-split.php', 'GET miss still returns yp hash', /reason' => 'miss'/);
  check('includes/tenonrail_lyric_split_put.php', 'POST upsert ON DUPLICATE KEY', /function tenonrail_lyric_split_put[\s\S]*ON DUPLICATE KEY UPDATE cue_n = VALUES\(cue_n\)/);
  check('scripts/deploy-native-app-server.cjs', 'DEPLOY tenonrail_lyric_split_put.php', /includes\/tenonrail_lyric_split_put\.php/);
  {
    const incSrc = fs.readFileSync(path.join(baseFor(root, 'includes/tenonrail_lyric_split.php'), 'includes/tenonrail_lyric_split.php'), 'utf8');
    if (!/min\(count\(\$raw\),\s*400\)/.test(incSrc)) lines.push('[OK] no 400 cue cap');
    else {
      ok = false;
      lines.push('[FAIL] no 400 cue cap');
    }
  }
  pass('prefetch then save', /function prefetchSplit[\s\S]*function saveSplit|function saveSplit[\s\S]*function prefetchSplit/.test(lyricsPanelSrc.bundle()));
  check('content/player-shell/tenonrailMiniSyncTrack.js', 'mini prefetch click', /prefetchSplit\(track, 'click'\)/);
  check('content/js/nativePlayerCues.js', 'native timed reads cuesFromTrack', /cuesFromTrack/);
  check('scripts/deploy-native-app-server.cjs', 'DEPLOY lyric-split.php', /api\/lyric-split\.php/);
  check('scripts/deploy-native-app-server.cjs', 'DEPLOY tenonrail_lyric_split.php', /includes\/tenonrail_lyric_split\.php/);
  check('regression/manifests/web-hotfiles.cjs', 'HOT lyric-split.php', /api\/lyric-split\.php/);
  const incSrc = fs.readFileSync(path.join(baseFor(root, 'includes/tenonrail_lyric_split.php'), 'includes/tenonrail_lyric_split.php'), 'utf8');
  const putSrc = fs.readFileSync(path.join(baseFor(root, 'includes/tenonrail_lyric_split_put.php'), 'includes/tenonrail_lyric_split_put.php'), 'utf8');
  pass('L2 禁止 400 条截断', !/min\(count\(\$raw\),\s*400\)/.test(incSrc));
  pass('L2 禁止 REPLACE INTO 写拆句', !/REPLACE INTO tenonrail_lyric_split/.test(putSrc));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-split', run };
