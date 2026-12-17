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
  const play = read('content/js/tenonrailRandomOpen.js');
  const abort = read('content/js/tenonrailAbortFetch.js');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const plan = read('docs/鲁班锁-随机页打开延迟维修实施方案.md');
  pass('随机池失败带 url、ms、homeAbort', /reason:\s*'fetch-fail'/.test(play) && /\/api\/random\/pool\.php/.test(play) && /ms:\s*Date\.now\(\)\s*-\s*t0/.test(play) && /homeAbort:/.test(play));
  pass('进页在出声之后', /finishOpen\(null/.test(play)
    && (/SdyRandomFinishOpen\.go/.test(read('content/js/tenonrailActCommit.js')) || /part\('rand\.finishOpen'\)\.go/.test(read('content/js/tenonrailActCommit.js')))
    && /return playP\.then/.test(read('content/js/tenonrailRandomFinishOpen.js')));
  pass('推荐超时仍是 12000', /12000/.test(abort));
  const rand = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java');
  const sized = rand.indexOf('play.setLayoutParams');
  const painted = rand.indexOf('SdyCloudIcons.paintCloudIcons');
  pass('圆圈定尺寸后再画播放标', sized >= 0 && painted > sized);
  pass('首页推荐失败带 ms 与 abort', /home\.recommend/.test(read('content/js/tenonrailHomeRecommendApply.js')) && /abort:\s*recAcc\.abort/.test(read('content/js/tenonrailHomeRecommendApply.js')));
  pass(
    '方案在且写了空文案',
    /还没有可播的随机作品/.test(plan) && /随机失败/.test(plan) && /推荐加载失败/.test(plan)
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-open-delay', run };
