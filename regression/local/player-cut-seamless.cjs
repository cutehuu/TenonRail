'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 切曲无缝 A/B/C（半截：D/E/F 见 player-cut-window）。
 * 已开刀：L2 须含 !/ 禁止错赋值；半截由状态行挂账，hardening 不强制 strongForbid。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { analyzeSuiteL2 } = require('../../scripts/lib/tenonrail-plan-l2.cjs');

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

  const plan = read('docs/历史方案/鲁班锁-切曲无缝实施方案.md');
  const contracts = read('regression/domains/player-cut-seamless/contracts.json');
  const list = read('content/player-shell/nativePlaylist.js')
    + read('content/player-shell/nativePlaylistPrepare.js');
  const seek = read('content/player-shell/nativePlaylistSeek.js')
    + read('content/player-shell/nativePlaylistSeekHit.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const plug = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  const engQ = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineQueue.java');
  const engSeek = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineSeek.java');
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const suiteSelf = read('regression/local/player-cut-seamless.cjs');
  const opened = /状态：已开刀/.test(plan);
  const half = /半截/.test(plan.split(/\r?\n/).slice(0, 12).join('\n'));

  pass('对照标准行', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('自测回归节', /自测回归/.test(plan) && /目标赋值/.test(plan) && /禁止的错赋值/.test(plan));
  pass('主方案 seek 副方案进度 0', /seekToMediaId/.test(plan) && /切曲窗口进度不露旧秒/.test(plan));
  pass('否决听书双 Exo standby', /恢复听书双 Exo standby/.test(plan) || /禁止恢复听书/.test(plan));
  pass('空文案：邻居未预签仍整首 prepare', /邻居未预签仍整首 prepare/.test(plan) && /邻居未预签仍整首 prepare/.test(contracts));
  pass('空文案：切曲窗口进度不露旧秒', /切曲窗口进度不露旧秒/.test(plan) && /切曲窗口进度不露旧秒/.test(contracts));
  pass('空文案：旧壳无 seekToTrack 回 prepare', /旧壳无 seekToTrack 回 prepare/.test(plan) && /旧壳无 seekToTrack 回 prepare/.test(contracts));
  pass('引擎仍有 seekToMediaId', /void seekToMediaId\(/.test(eng));
  pass('听书无第二 Exo standby 函数', !/prepareStandby\(/.test(eng) && !/takeStandby\(/.test(eng));
  pass('半截须后续见列表窗方案', !half || /切曲无缝与列表窗实施方案\.md/.test(plan));
  pass('方案自测写出 !/ 或禁止列', /!\//.test(plan) || /禁止的错赋值/.test(plan));
  pass('套件已备 A/B/C 禁止断言', analyzeSuiteL2(suiteSelf).strongForbid >= 3);

  if (!opened) {
    pass('方案未开刀', /状态：未开刀/.test(plan));
    pass('现网页内尚未接 seekToTrack（债务）', !/seekToTrack/.test(list) && !/seekToTrack/.test(plug));
  } else {
    pass('L2 A：prepareOrSkip/afterSeekHit 调用 seekToTrack', /seekToTrack/.test(list) || /afterSeekHit/.test(seek));
    pass('L2 A：Plugin 有 seekToTrack', /public void seekToTrack\(PluginCall/.test(plug));
    pass('L2 A：EngineSeek seekToTrack→hasMediaId', /seekToTrack[\s\S]*hasMediaId/.test(engSeek) || /static void seekToTrack[\s\S]*hasMediaId/.test(engQ));
    pass('L2 A：trySeekHit + finishSeekHit/loadCut', /trySeekHit/.test(seek) && (/finishSeekHit/.test(seek) || /loadCut/.test(seek)));
    pass('L2 A：seek 等待失败回退 prepare', /reason: 'seek-wait'/.test(seek) || /reason: 'seek-wait'/.test(list));
    pass('L2 A：seek 命中 didPrepare=0 枝', /seekHit:\s*1[\s\S]{0,40}didPrepare:\s*0/.test(seek)
      || /seekHit:\s*1[\s\S]{0,40}didPrepare:\s*0/.test(list));
    pass('L2 A：禁止无 seekToTrack 只 prepare 冒充无缝', !/function prepareOrSkip[\s\S]{0,800}plug\.prepare\(/.test(list + seek)
      || /seekToTrack/.test(seek) || /seekToTrack/.test(list));
    pass('L2 A：禁止去掉 seek-prep-both 互斥', /seek-prep-both/.test(list) || /seek-prep-both/.test(seek));
    pass('L2 A：禁止恢复第二 Exo prepareStandby', !/prepareStandby\(/.test(eng));
    pass('L2 A：禁止 takeStandby', !/takeStandby\(/.test(eng));

    pass('L2 B：切曲窗 _cutPending', /_cutPending/.test(core) || /_cutPending/.test(seek));
    pass('L2 B：mismatch 切窗强制 _nativeTime=0', /if \(self\._cutPending\)[\s\S]{0,2000}_nativeTime = 0/.test(core)
      || /SdyStateWrite\.cutPending[\s\S]{0,2000}_nativeTime\s*=\s*0/.test(core)
      || /_cutPending[\s\S]{0,2000}_nativeTime\s*=\s*0/.test(core)
      || /_cutPending[\s\S]{0,800}_nativeTime\s*=\s*0/.test(seek));
    pass('L2 B：禁止无 _cutPending 冒充进度归零', /_cutPending/.test(core + seek));

    pass('L2 C：顺序 earlySeq 预签', /earlySeq/.test(seek) || /earlySeq/.test(list));
    pass('L2 C：禁止 myRead 进 prefetch/addNext', /playbackSource[\s\S]{0,40}myRead[\s\S]{0,80}return/.test(seek)
      || /playbackSource[\s\S]{0,40}myRead[\s\S]{0,120}return/.test(list)
      || /myRead[\s\S]{0,60}return/.test(seek));
    pass('L2 C：禁止随机盲目 index+1 无 kind', !/index\s*\+\s*1[\s\S]{0,80}addNext/.test(seek)
      || /prefetchKind/.test(seek) || /pf\.kind/.test(seek));

    pass('开刀后仍无听书第二 Exo', !/prepareStandby\(/.test(eng));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-seamless', run };
