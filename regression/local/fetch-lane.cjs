'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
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
  const plan = read('docs/鲁班锁-拉取调度分层实施方案.md');
  const abort = read('content/js/tenonrailAbortFetch.js');
  pass('方案禁止通用层写页面名', /禁止 `if \(page === 'home'\)`/.test(plan) && /模块名/.test(plan));
  pass('推荐超时仍是 12000', /12000/.test(abort));
  pass('方案写了三条空文案', /推荐加载失败/.test(plan) && /随机失败/.test(plan) && /还没有可播的随机作品/.test(plan));
  const lane = read('content/js/tenonrailFetchLane.js');
  const leave = read('content/js/tenonrailFetchLaneLeave.js');
  pass('车道文件不写页面名', lane && !/home|recommend|random/.test(lane) && /function run\(/.test(lane) && !/dropUnsent/.test(lane) && /var MAX = 4/.test(lane));
  pass('release 取消该 scope 全部在飞', /function release\(scope\)/.test(lane)
    && /fly\[i\]\.scope === s/.test(leave)
    && !/fly\[i\]\.pri === 0 && fly\[i\]\.ctrl/.test(leave));
  pass('高优先只挤占预取', /function abortForHigh/.test(lane)
    && /function abortForHigh/.test(leave)
    && /return abortOnePrefetch/.test(leave)
    && !/playPri/.test(leave));
  pass('挑选不按页面名', /function pick/.test(read('content/js/tenonrailFetchLanePick.js'))
    && /scopeInFly/.test(read('content/js/tenonrailFetchLanePick.js'))
    && !/if \(page === 'home'\)/.test(read('content/js/tenonrailFetchLanePick.js'))
    && /tenonrailFetchLanePick\.js/.test(read('content/version-lists/js-04-messages.php')));
  pass('关随机调 release', /SdyFetchLane\.release\('random'\)/.test(read('content/js/tenonrailRandomPageLeave.js'))
    || /SdyFetchLane\.release\('random'\)/.test(read('content/js/tenonrailRandomWebFog.js')));
  pass('随机池进车道', /SdyFetchLane\.run\(url, 1, start, 'random'\)/.test(read('content/js/tenonrailRandomPoolFetch.js')));
  pass('get_audio 直取不进坑', /D\.admit/.test(read('content/js/tenonrailAudioAccess.js'))
    && /function run\(url, start\)/.test(read('content/js/tenonrailPlayDirectFetch.js'))
    && !/opts\.laneScope \|\| 'play'/.test(read('content/js/tenonrailAudioAccess.js')));
  const ph = read('content/js/personal-home/personal-home-core.js');
  pass('个人主页请求在 start 里才发', /var start = function \(\) \{[\s\S]{0,500}fetchJson/.test(ph) && !/fetchJson[\s\S]{0,80}var start/.test(ph.slice(ph.indexOf('function phApi'), ph.indexOf('function phApi') + 800)));
  pass('脚本排在动态模块之前', versionJsIndex('js/tenonrailFetchLaneLeave.js') >= 0
    && versionJsIndex('js/tenonrailFetchLane.js') > versionJsIndex('js/tenonrailFetchLaneLeave.js')
    && versionJsIndex('js/momentsModule.js') > versionJsIndex('js/tenonrailFetchLane.js')
    && versionJsIndex('js/momentsModule.js') > versionJsIndex('js/momentsComposerPin.js'));
  pass('动态列表用 window 进车道', /window\.SdyFetchLane\.run\(/.test(read('content/js/tenonrailMomentsList.js')) && !/global\.SdyFetchLane/.test(read('content/js/tenonrailMomentsList.js')));
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const info = read('content/js/tenonrailAppBuildInfo.js');
  pass(
    '快照只在同一首时写入播放地址',
    /String\(payload\.queue\[payload\.index\]\.id\) === String\(core\.track\.id\)/.test(core)
  );
  pass('版本行在有热更号时带上 OTA', /v' \+ n \+ ' \/ ' \+ r/.test(info));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/fetch-lane', run };
