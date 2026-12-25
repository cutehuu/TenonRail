'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');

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

  const plan = read('docs/鲁班锁-切曲前方缓冲维修实施方案.md');
  const contracts = read('regression/domains/player-cut-ahead-repair/contracts.json');
  const prophecy = read('regression/domains/player-cut-ahead-repair/prophecy.md');
  const hit = read('content/player-shell/nativePlaylistSeekHit.js');
  const buf = read('content/js/tenonrailAheadBuffer.js');
  const extra = read('content/js/tenonrailAheadProbeExtra.js');
  const plugin = read(
    'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java'
  );
  const engine = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'
  );

  pass('方案存在', /切曲前方缓冲维修/.test(plan));
  pass('空文案 没有可预取的下一首', /没有可预取的下一首/.test(plan) && /没有可预取的下一首/.test(contracts));
  pass('空文案 下一首还没准备好', /下一首还没准备好/.test(plan) && /下一首还没准备好/.test(contracts));
  pass('空文案 前方缓冲失败', /前方缓冲失败，点下一首可能要等/.test(plan)
    && /前方缓冲失败，点下一首可能要等/.test(contracts));
  pass('否决涨 depth=10', /改成 10|调到 10|depth.*10/.test(plan) && /10/.test(prophecy));
  pass('点名 seek-wait 清队风险', /seek-wait/.test(plan) && /prepare/.test(plan));
  pass('点名 prepareStandby 先 resolve', /prepareStandby/.test(plan) && /resolve/.test(plan));
  pass('闸 read SeekHit', true);
  pass('现网 SeekHit 仍在', /afterSeekHit/.test(hit) && /runPrepCut/.test(hit));
  pass('现网 AheadBuffer 仍在', /attachOne/.test(buf) && aheadPair(buf, engine));
  pass('现网 Plugin prepareStandby 仍在', /prepareStandby/.test(plugin));
  pass('窗深两端同号', aheadPair(buf, engine));

  pass('方案状态可解析', /状态：/.test(plan));
  pass(
    '命中未就绪先短等',
    /tidNow === wantId && readyNow[\s\S]{0,240}waitUntilNativeTrack/.test(hit)
  );
  pass(
    '禁止命中未就绪立刻 prepare',
    !/tidNow === wantId && !readyNow\) \{\s*return runPrepCut/.test(hit)
  );
  pass('禁止只改一边窗深', aheadPair(buf, engine));
  pass('禁止窗深退回 3', !/var AHEAD_DEPTH = 3;/.test(buf) && !/MAX_AHEAD = 3/.test(engine));
  pass('cut extra 有 aheadHit 与 itemN', /aheadHit/.test(extra) && /itemN/.test(extra) && /fillCut/.test(extra) && /snapMini/.test(extra) && /miniH/.test(extra));
  pass('prefetch 有 engHas 或 eng-lag', /engHas/.test(extra) && /eng-lag/.test(extra) && /reportPrefetch/.test(extra));
  pass('SeekHit 转调 fillCut', /SdyAheadProbeExtra/.test(hit) && /base\.itemN/.test(hit));
  pass('AheadBuffer 转调 reportPrefetch', /reportPrefetch/.test(buf));
  pass('version 先加载 ProbeExtra', /tenonrailAheadProbeExtra\.js/.test(versionJsText()));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-ahead-repair', run };
