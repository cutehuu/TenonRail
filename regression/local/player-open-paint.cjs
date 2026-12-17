'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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
  const plan = read('docs/鲁班锁-播放页打开底色维修实施方案.md');
  pass('方案写了沿用上一屏底色', /沿用上一屏底色/.test(plan));
  pass('方案点名揭页后再 onOpen', /onOpen\(\)\.then\(afterOpenMode\)/.test(plan) && /先揭页再/.test(plan));
  pass('方案禁止无着色器仍当雾已画出', /no-shader/.test(plan) && /fogShown/.test(plan));
  const open = read('content/player-shell/tenonrailPlayerOpenClose.js')
    || require('../lib/full-player-src.cjs').bundle();
  pass('打开仍经过 onOpen', /modeRegistry\.onOpen\(\)/.test(open));
  const cloud = read('content/js/nativePlayerAcceptCloud.js');
  pass('无着色器记 no-shader', /reason = 'no-shader'/.test(cloud));
  const color = read('content/js/tenonrailNativeEnterColor.js');
  pass('播放键高度为 0 记 play-hidden', /playVisH > 0/.test(color) && /play-hidden/.test(color));
  const colorBg = read('mobile/android/app/src/main/java/com/your-project/app/SdyColorBg.java');
  pass('铺色不再等播放键高度', !/chromePlayVisH/.test(colorBg));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-open-paint', run };
