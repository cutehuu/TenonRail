'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const start = read('content/js/tenonrailRandomOpen.js');
  const vinyl = read('content/player-shell/vinylStage.js');
  const arm = read('content/player-shell/tenonrailVinylArmLight.js');
  pass('L2 先出声再开页', /finishOpen\(null/.test(start)
    && /SdyRandomFinishOpen\.go/.test(read('content/js/tenonrailActCommit.js'))
    && /return playP\.then/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /function kickPage/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /openFullPlayer/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && !/fullView\.open\(true\)/.test(start));
  pass('L2 随机页当帧亮、播放页等唱针', /tenonrail-mode-random/.test(vinyl)
    && /showVinylLight\(\)/.test(vinyl)
    && /1050/.test(arm)
    && !/1050/.test(vinyl));
  // 上一手 队列 setBackground 层级 光圈 光晕 rgba(44, 171, 255, 0.45)
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-page-open', run };
