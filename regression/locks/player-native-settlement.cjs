'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const abs = path.join(root, 'content', 'js', 'tenonrailNativePlayer.js');
  const acc = path.join(root, 'content', 'js', 'nativePlayerAccept.js');
  const sheet = path.join(root, 'content', 'js', 'nativePlayerAcceptSheet.js');
  const webSheet = path.join(root, 'content', 'js', 'nativePlayerWebSheet.js');
  const diag = path.join(root, 'content', 'js', 'nativePlayerSheet.js');
  const src = fs.readFileSync(abs, 'utf8')
    + '\n' + (fs.existsSync(acc) ? fs.readFileSync(acc, 'utf8') : '')
    + '\n' + (fs.existsSync(sheet) ? fs.readFileSync(sheet, 'utf8') : '')
    + '\n' + (fs.existsSync(webSheet) ? fs.readFileSync(webSheet, 'utf8') : '')
    + '\n' + (fs.existsSync(diag) ? fs.readFileSync(diag, 'utf8') : '');
  const ok = /function nativeSheetEl/.test(src)
    && /extra\.sheetKind = env\.nativeWebSheetKind/.test(src)
    && /extra\.vis = extra\.sheetKind \? 1 : 0/.test(src)
    && /miss\.sheetKind = kind/.test(src)
    && /if \(!extra\.reason\)/.test(src)
    && /acceptOnce\('native-sheet\.open'/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] native-sheet vis/z/sheetKind' : '[FAIL] native-sheet vis/z/sheetKind'],
  };
}

module.exports = { name: 'locks/player-native-settlement', run };
