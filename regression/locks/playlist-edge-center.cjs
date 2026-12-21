'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const pad = fs.readFileSync(path.join(root, 'content/player-shell/tenonrailPlaylistEdgeScroll.js'), 'utf8');
  const wrap = fs.readFileSync(path.join(root, 'content/player-shell/tenonrailPlaylistPadCenter.js'), 'utf8');
  const open = fs.readFileSync(path.join(root, 'content/js/tenonrailNativeSheetOpen.js'), 'utf8');
  const ok = /maxSt/.test(pad)
    && /edge/.test(pad)
    && /!edge/.test(pad)
    && /paddingTop = '0px'/.test(pad)
    && /SdyPlaylistEdgeScroll/.test(wrap)
    && /reason: 'throw'/.test(open)
    && /native-sheet\.open/.test(open)
    && /TenonRailNativeSheetOpen/.test(open)
    && !/paddingTop = pad/.test(pad);
  return {
    ok: ok,
    lines: [ok ? '[OK] playlist edge center + queue throw' : '[FAIL] playlist edge center + queue throw'],
  };
}

module.exports = { name: 'locks/playlist-edge-center', run };
