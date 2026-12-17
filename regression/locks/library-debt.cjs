'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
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
    'content/js/tenonrailLibrary.js',
    'add-playlist modal suspends native overlay',
    /setNativePlayerUiSuspended\(true, 'tingdan'\)/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan showAddSheet accept each exit',
    /libraryAccept\('native-sheet\.show'/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan hideAddPlaylist accept',
    /libraryAccept\('native-sheet\.hide'/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan overlay back closer releases native sheet',
    /SdyOverlayStack\.push\('add-playlist-modal'[\s\S]{0,80}hideAddPlaylist/
  );

  check(
    'includes/media/work_audio.php',
    'work api item includes yinduiyi switch',
    /yinduiyi' =>/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan hide waits for bottom-sheet close animation',
    /function hideAddPlaylist[\s\S]*setTimeout\([\s\S]{0,80}300/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan sheet is visible before the playlist fetch',
    /SdyStateWrite\.reveal\(sheet\);[\s\S]*loadPlaylists\(true\)/
  );

  check(
    'content/js/tenonrailLibrary.js',
    'tingdan sheet closes when clicking the transparent mask',
    /addModal\.addEventListener\('click'/
  );

  check(
    'api/content/works.php',
    'recommend payload includes rec_ms',
    /\$payload\['rec_ms'\] = \$recMs/
  );

  check(
    'includes/media/works_query.php',
    'player title-only search uses contiguous title like',
    /titleOnly[\s\S]*\$escaped \. '%'/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/library-debt', run };
