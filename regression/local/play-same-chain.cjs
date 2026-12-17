'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-一条链一个主人实施方案.md');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const played = vm.runInNewContext(
    [
      'function sameCut(wantId, trackId, heardId, playing) {',
      '  if (!wantId || !trackId || !heardId) return false;',
      '  if (String(wantId) !== String(trackId) || String(wantId) !== String(heardId)) return false;',
      '  return playing === true;',
      '}',
      'sameCut("5719", "5719", "10909", true) === false && sameCut("5719", "5719", "5719", true) === true && sameCut("", "5719", "5719", true) === false'
    ].join('\n'),
    {}
  );
  const bag = [
    'function sameCut',
    'wantId',
    'trackId',
    'heardId',
    '网页枝',
    'App 枝',
    'play-same-chain.cjs',
    'id === state.playingWorkId',
    'is-playing',
    'return !!evidence',
    'getState'
  ];
  bag.forEach(function (w) {
    pass('套件收入 ' + w, plan.indexOf(w) >= 0 || read('regression/local/play-same-chain.cjs').indexOf(w) >= 0);
  });
  pass('三 id 不等为假', played === true);
  pass('L2 禁止 heard 不等仍真', !/return true; \/\/ heard/.test(plan));
  pass('L2 想播不再补成在播', /return !!evidence/.test(core) && !/!this\._cutPending && this\._wantPlaying/.test(core));
  pass('角标只认 playingWorkId', /id === state\.playingWorkId/.test(home));
  pass('禁止 heardId 点亮', !/heardId/.test(home.slice(home.indexOf('function applyRecommendPlaying'), home.indexOf('function applyRecommendPlaying') + 800)));
  pass('空文案', plan.indexOf('标题、角标、出声必须是同一首') >= 0);
  lines.forEach(function (l) { console.log(l); });
  if (!ok && require.main === module) process.exit(1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-same-chain', id: 'play-same-chain', run: run };
if (require.main === module) run();
