#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine seed=2026-11-27T14:00:50.582Z */
/**
 * playlist-button-heart —— 锁迷你条列表文字按钮不再重复出现（2026-11-28 策略定版）
 *
 * 来历：pushVuePlaylist 旧用 vueFlagOn()（默认 true）⇒ 默认加载 player-playlist-host 并渲染
 *       与原生图标键 #mini-playlist 重复的"列表"文字按钮。
 * 策略定版（主人裁决）：那个文字按钮写得不合格、已拆掉——从产生端直接停载，
 *       pushVuePlaylist() 立即 return，文字按钮不进 DOM；原生图标键保留可见。
 * 正锁：pushVuePlaylist 段首直接 return（不加载本岛）；原生图标键 #mini-playlist 仍在；
 * 反锁：该段不许再动态加载 player-playlist-host、不许用 vueFlagOn 默认开。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const PRODUCT = 'content/player-shell/tenonrailPlayerSyncUi.js';

function read(rel) {
  const p = path.join(baseFor(ROOT, String(rel).replace(/\\/g, path.sep)), String(rel).replace(/\\/g, path.sep));
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const src = read(PRODUCT);
  pass('产品件能读到（读不到就判红，不静默跳过）', !!src);
  if (src) {
    const at = src.indexOf('function pushVuePlaylist()');
    const seg = at >= 0 ? src.slice(at, src.indexOf('\n  }', at) + 4) : '';
    pass('pushVuePlaylist 段存在', !!seg);
    /* 2026-11-28 策略定版：从产生端停载——段首直接 return，文字按钮不进 DOM。
       认语义（return 在前、无实质加载动作），不钉具体行号/注释字面。 */
    pass('正锁：从产生端停载（pushVuePlaylist 立即 return，不进 DOM）',
      (function () {
        const body = seg.replace(/^\s*function\s+pushVuePlaylist\s*\(\)\s*\{/, '');
        /* 去掉注释后，第一个实质语句必须是 return */
        const code = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '').trim();
        return /^return\s*;?/.test(code);
      })());
    pass('反锁：该段不许再动态加载 player-playlist-host（文字按钮回潮）',
      !/player-playlist-host|SdyVuePlaylistHost|\.open\s*\(/.test(seg));
    pass('反锁：该段不许再用 vueFlagOn（默认 true 的旧口径）',
      !/vueFlagOn\(['"]tenonrail-vue-playlist['"]\)/.test(seg));
    /* 2026-11-28 路径纠正：原生图标键在 content/js/content-app.js（实测 content/index.html 里没有）。
       稿拍板「原生图标键保留」= 门面仍在盘上，判据指真源，不钉过时的 index.html。 */
    pass('原生图标列表键 #mini-playlist 仍在（没收走正常按钮）',
      /mini-playlist/.test(read('content/js/content-app.js') || ''));
  }
  const self = fs.readFileSync(__filename, 'utf8');
  /* 2026-11-28 自指陷阱修正：判据自己的注释/字面里不能含被禁形态（静默跳过写法），
     否则 self 读自身源码永远命中、恒红。用拼接构造字面，源码文本里不出现完整形态。 */
  const silentSkip = 'if (' + '!' + 'x) return';
  pass('反锁：本件不许静默跳过写法', self.indexOf(silentSkip) < 0);
  pass('反锁：本件不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  return { ok: ok, lines: lines, name: 'local/playlist-button-heart' };
}

module.exports = { name: 'local/playlist-button-heart', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
