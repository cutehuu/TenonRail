'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./repo-root.cjs');

function bundle(root) {
  root = require('./product-root.cjs')(root || repoRoot());
  const dir = path.join(root, 'content', 'player-shell', 'lyrics-panel');
  const names = [
    'lyrics-pure.js', 'lyrics-srt-pure.js', 'lyrics-mode.js', 'lyrics-yinduiyi.js',
    'lyrics-pinyin.js', 'lyrics-scroll.js', 'lyrics-render.js', 'lyrics-toolbar.js',
    'lyrics-cues.js', 'lyrics-split.js'
  ];
  const parts = names.map(function (n) { return fs.readFileSync(path.join(dir, n), 'utf8'); });
  parts.push(fs.readFileSync(path.join(root, 'content', 'player-shell', 'lyricsPanel.js'), 'utf8'));
  return parts.join('\n');
}

module.exports = { bundle };
