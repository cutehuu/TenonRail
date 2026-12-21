'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const fv = path.join(repoRoot(), 'content', 'player-shell', 'fullPlayerView.js');
  const extras = path.join(repoRoot(), 'content', 'player-shell', 'fullPlayerStudyExtras.js');
  const comments = path.join(repoRoot(), 'content', 'js', 'tenonrailWorkCommentPage.js');
  const share = path.join(repoRoot(), 'content', 'player-shell', 'tenonrailPlayerShareSheet.js');
  const study = path.join(repoRoot(), 'content', 'player-shell', 'tenonrailPlayerStudySheet.js');
  const playlist = path.join(repoRoot(), 'content', 'player-shell', 'tenonrailPlayerPlaylistSheet.js');
  const src = require('../lib/full-player-src.cjs').bundle()
    + fs.readFileSync(extras, 'utf8')
    + (fs.existsSync(comments) ? fs.readFileSync(comments, 'utf8') : '')
    + (fs.existsSync(share) ? fs.readFileSync(share, 'utf8') : '')
    + (fs.existsSync(study) ? fs.readFileSync(study, 'utf8') : '')
    + (fs.existsSync(playlist) ? fs.readFileSync(playlist, 'utf8') : '');
  const ok = /function fillOverlayChrome/.test(src)
    && /function settlePlayerOverlay/.test(src)
    && /player\.share\.open/.test(src)
    && /player\.comments\.open/.test(src)
    && /player\.queue\.open/.test(src)
    && /player\.study\.open/.test(src)
    && /extra\.sheetKind/.test(src)
    && /extra\.vis/.test(src)
    && /extra\.z/.test(src)
    && /extra\.playerZ/.test(src)
    && /acceptStudyExtras/.test(src)
    && /extra\.sheetKind = extra\.sheetKind/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] player-web overlay vis/z/sheetKind' : '[FAIL] player-web overlay vis/z/sheetKind'],
  };
}

module.exports = { name: 'locks/player-web-settlement', run };
