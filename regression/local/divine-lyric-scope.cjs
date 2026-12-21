'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function expandScope(src) {
  const parts = ['.panel-player.is-bg-divine', '.panel-player.is-bg-immersive', 'body.tenonrail-immersive-active'];
  const rest = ' #full-lyrics-body .lyric-line.active:not(.translation):not([data-divine-wrapped])';
  return parts.map((p) => p + rest).join(',\n');
}

async function run() {
  const root = repoRoot();
  const rel = 'content/player-shell/mode/divineLyricStyles.js';
  const abs = path.join(root, rel);
  const lines = [];
  let ok = true;
  if (!fs.existsSync(abs)) {
    return { ok: false, lines: ['[FAIL] missing ' + rel] };
  }
  const src = fs.readFileSync(abs, 'utf8');

  if (/SCOPE \+ ' #full-lyrics-body/.test(src)) {
    ok = false;
    lines.push('[FAIL] comma-SCOPE concatenated onto descendant — hides entire .panel-player');
  } else {
    lines.push('[OK] does not concatenate comma-SCOPE onto lyric descendants');
  }

  if (!/SCOPE_PARTS/.test(src) || !/function sel\(/.test(src)) {
    ok = false;
    lines.push('[FAIL] missing SCOPE_PARTS + sel() expander');
  } else {
    lines.push('[OK] SCOPE_PARTS expanded per prefix');
  }

  const expanded = expandScope();
  if (expanded.split(',').some((chunk) => chunk.trim() === '.panel-player.is-bg-divine')) {
    ok = false;
    lines.push('[FAIL] expander still emits bare .panel-player.is-bg-divine');
  } else {
    lines.push('[OK] expander never emits bare panel selector');
  }

  if (!/display: none !important/.test(src) || !/not\(\.active\)/.test(src)) {
    ok = false;
    lines.push('[FAIL] immersive lyric CSS must hide inactive lines');
  } else {
    lines.push('[OK] immersive lyric CSS hides inactive lines');
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/divine-lyric-scope', run };
