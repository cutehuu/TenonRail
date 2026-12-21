'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
  const runSrc = read('regression/emu/run.cjs');
  const goldenSrc = read('regression/emu/suites/golden.cjs');
  const measureSrc = read('regression/emu/lib/measure.cjs');
  const playerSrc = read('regression/emu/suites/player.cjs');
  const regSrc = read('regression/run.cjs');
  const act = "require('./suites/stress.cjs'),";
  const nxt = "require('./suites/golden.cjs'),";
  pass('金路径登记在 stress 下面', runSrc.indexOf(act) >= 0 && runSrc.indexOf(nxt) > runSrc.indexOf(act));
  pass('防：每天列表不收金路径', runSrc.indexOf("const DAILY = ['ready', 'home', 'player', 'playlist', 'random', 'follow', 'social'];") >= 0 && !/const DAILY = \[[^\]]*golden/.test(runSrc));
  pass('防：共享出声线不改', measureSrc.indexOf('const FAST = { soundMs: 800, openMs: 800, lyricMs: 800 };') >= 0 && !/const FAST = \{[^}]*soundMs: (?!800)/.test(measureSrc));
  pass('防：冷档下一首线不改', measureSrc.indexOf('const OK = { soundMs: 3000, openMs: 1800, lyricMs: 2200, nextMs: 3000, srtMs: { cold: 3500, warm: 1500 } };') >= 0);
  pass('防：冷档不预热', goldenSrc.indexOf("if (tier === 'warm') await preheat(ctx, 2);") >= 0 && !/tier === 'cold'\)[^\n]*preheat/.test(goldenSrc));
  pass('暖档出声线落在套件', goldenSrc.indexOf('warm-over-fast') >= 0 && goldenSrc.indexOf('M.FAST.soundMs') >= 0);
  pass('下一首必须换 id', goldenSrc.indexOf('cut-same-id') >= 0 && goldenSrc.indexOf('nx.st.id') >= 0);
  pass('防：字幕空不算跳过', goldenSrc.indexOf('lyric-empty') >= 0 && !/skip: true/.test(goldenSrc) && playerSrc.indexOf("if (r.skip) return { ok: true, skip: true, reason: 'no-lyrics' };") >= 0);
  pass('登录与点格读数不改', runSrc.indexOf('D.emu.ensureLogin(ws)') >= 0 && measureSrc.indexOf('async function tapAndSound(ws, selectorExpr, opts)') >= 0);
  pass('点名套件已注册', regSrc.indexOf("require('./local/emu-golden.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/emu-golden', run: run };
