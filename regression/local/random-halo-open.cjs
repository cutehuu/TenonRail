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
  const vinyl = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomVinyl.java');
  pass('L2 先出声再开页', /finishOpen\(null/.test(start)
    && /SdyRandomFinishOpen\.go/.test(read('content/js/tenonrailActCommit.js'))
    && /return playP\.then/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /openFullPlayer/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && !/fullView\.open\(true\)/.test(start));
  const ring = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomRingBind.java');
  pass('L2 软件层只在光圈上，不在唱片父层', /LAYER_TYPE_SOFTWARE/.test(ring)
    && /LAYER_TYPE_NONE/.test(ring)
    && !/LAYER_TYPE_SOFTWARE/.test(vinyl));
  // 层级 光圈 光晕 setBackground openFullPlayer poolP.then
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-halo-open', run };
