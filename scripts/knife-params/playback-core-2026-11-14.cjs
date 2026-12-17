'use strict';

/**
 * 播放核这一批的临时参数。抽掉本文件，开刀机器就不再附带路线反证和这批锚。
 * 普适组件不在这里。
 */

const fs = require('fs');
const path = require('path');

function playbackSuites(root) {
  const abs = path.join(root, 'regression', 'run.cjs');
  if (!fs.existsSync(abs)) return [];
  const src = fs.readFileSync(abs, 'utf8');
  const start = src.indexOf('// playback-core paper knives 2026-11-14');
  if (start < 0) return [];
  const rels = [];
  const re = /require\('\.\/local\/([^']+\.cjs)'\)/g;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(src))) {
    if (!/^(playback-route-hold|p[1-5]-)/.test(m[1])) break;
    rels.push('regression/local/' + m[1]);
  }
  return rels;
}

module.exports = {
  id: 'playback-core-2026-11-14',
  match: function (ctx) {
    const block = playbackSuites(ctx.root);
    return (ctx.suites || []).some(function (rel) {
      return block.indexOf(rel) >= 0 && rel.indexOf('playback-route-hold') < 0;
    });
  },
  anchors: {
    '播放钮登记后面': {
      file: 'content/player-shell/tenonrailPlayerSyncUi.js',
      anchor: "file: 'player-island.js'",
      through: '})(global);'
    },
    'aria-label 那一行': {
      file: 'content/player-shell/tenonrailPlayerSyncUi.js',
      anchor: "els.btnLoop.setAttribute('aria-label', meta.label);"
    },
    '挂出 SdyMiniSyncTrack 之前': {
      file: 'content/player-shell/tenonrailMiniSyncTrack.js',
      anchor: 'global.SdyMiniSyncTrack =',
      before: true
    }
  },
  check: function (ctx, fails) {
    const abs = path.join(ctx.root, 'regression', 'local', 'playback-route-hold.cjs');
    if (!fs.existsSync(abs)) {
      fails.push('参数 playback-core：没有路线反证套件');
      return;
    }
    delete require.cache[abs];
    const result = require(abs).run();
    if (!result || !result.ok) {
      const bad = (result && result.lines || []).filter(function (ln) { return /\[FAIL\]/.test(ln); });
      fails.push('参数 playback-core：路线反证红。' + bad.slice(0, 4).join(' | '));
    }
  }
};
