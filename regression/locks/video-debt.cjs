'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (norm === 'content/js/tenonrailVideoPager.js') return require('../lib/video-pager-src.cjs').bundle(root);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'api/get-videos.php',
    'video list parses zongmc piece/artist',
    /tenonrailParsePieceFromTitle/
  );

  check(
    'content/js/tenonrailVideoPager.js',
    'video pager paints parsed title and author',
    /function paintMeta[\s\S]{0,900}tenonrail-vp-artist/
  );

  check(
    'content/js/tenonrailVideoPager.js',
    'video like is thumbs-up, fav is heart, comment is dots',
    /fa-thumbs-up[\s\S]{0,400}fa-comment-dots[\s\S]{0,200}fa-heart[\s\S]{0,200}fa-share/
  );

  check(
    'content/js/tenonrailVideoPager.js',
    'landscape full-screen control copies 全屏观看',
    /全屏观看/
  );

  check(
    'content/js/tenonrailVideoPager.js',
    'landscape back probe',
    /accept\('video\.land\.back'/
  );

  check(
    'content/js/tenonrailVideoPager.js',
    'work swap probe',
    /accept\('video\.swap'/
  );

  check(
    'api/get-videos.php',
    'video list cover key is sp jpg without list-time OSS sign',
    /cover_key/
  );

  check(
    'api/video-cover.php',
    'video cover 302 stays on sp jpg',
    /#\^sp\/\[\^\/\]\+\\.jpe\?g\$#i/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyVideoPlugin.java',
    'video detach hides surface before engine release',
    /SdyVideoHost\.hide\(act\)[\s\S]{0,180}eng\.pause\(\)/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/video-debt', run };
