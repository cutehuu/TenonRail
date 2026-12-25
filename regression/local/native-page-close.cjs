'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页问题闭环：未点头不得改 UA/间隔/reason；清单方案必须在。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { pendingNames, pendingRels, feelGoldNames } = require('./crash-pending.cjs');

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

  const planRel = 'docs/鲁班锁-原生页问题闭环实施方案.md';
  const plan = read(planRel);
  const js = read('content/js/tenonrailNativePlayer.js');
  const host = read('content/js/nativePlayerHost.js');
  const openJs = read('content/js/nativePlayerOpen.js');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const page = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerPage.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSession.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerLife.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerClock.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSeek.java');
  const loopChrome = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyLoopSleepChrome.java');
  const state = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerState.java');
  const cover = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyCoverCache.java');
  const pendingSrc = read('regression/local/crash-pending.cjs');

  pass('close plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('close plan lists 动行为', /动行为/.test(plan) && /否决/.test(plan));
  pass('close plan gold is current native', /规格=当前原生/.test(plan) && /体感指纹/.test(plan));
  pass('close plan forbids deleting panel-player', /不删 `#panel-player`/.test(plan) || /不删 `#panel-player` \/ `SdyFullPlayerView`/.test(plan));
  pass('attach export', /TenonRailNativePlayer = \{ attach: attach \}/.test(js));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
      && /reason: 'no-track'/.test(enterJs)
      && /reason: 'open-failed'/.test(openJs)
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host) && /el\.hidden = false/.test(read('content/js/tenonrailStateWrite.js')));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('chromeTick 250 gone', !/overlay\.postDelayed\(chromeTick, 250\)/.test(page));
  pass('SHEET_MS 240', /SHEET_MS = 240/.test(page));
  pass(
    'chromeLayout fakeLandscape land',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/.test(state)
  );
  pass('cover download UA follows appUserAgent', /setRequestProperty\("User-Agent", SdyCrashLogStore\.appUserAgent\(ctx\)\)/.test(cover)
    && /https:\/\/songduke\.com\//.test(cover)
    && !/TenonRailApp\/1\.3\.3/.test(cover));
  pass('no ViaPlugin', !/ViaPlugin/.test(js));
  pass('visual pending digested to feel gold', feelGoldNames.size >= 90);
  pass('missing vec xml not in pendingRels', pendingRels.size === 0);
  pass(
    'plan A-F opened as feel gold',
    /A 字幕 PENDING[\s\S]*?\*\*已开\*\*/.test(plan)
      && /F 其余 PENDING[\s\S]*?\*\*已开\*\*/.test(plan)
      && /L 四层质检[\s\S]*?\*\*已开\*\*/.test(plan)
      && /I Probe 余下一行转发[\s\S]*?\*\*否决\*\*/.test(plan)
      && /M 网页对齐[\s\S]*?\*\*否决\*\*/.test(plan)
  );
  pass(
    'plan cites crash-pending',
    /crash-pending\.cjs/.test(plan) && pendingSrc.indexOf('pendingNames') !== -1
  );
  pass('parseModeRows on State', /static List<ModeRow> parseModeRows\(String modesJson\)/.test(state)
    && /Math\.min\(arr\.length\(\), 20\)/.test(state)
    && /parseModeRows\(modesJson\)/.test(state)
    && !/private static List<SdyPlayerState\.ModeRow> parseModeRows/.test(page)
    && !/static void setModes\(/.test(page)
    && !/static void bindCommentBadge\(/.test(page));
  const bindFn = (loopChrome.match(/static void bindLoopSleepChrome\(\) \{[\s\S]*?\n    \}/) || [])[0] || '';
  pass(
    'bindLoopSleepChrome uses pageView',
    /pageView\(R\.id\.tenonrail_native_player_loop\)/.test(bindFn)
      && /pageView\(R\.id\.tenonrail_native_player_sleep\)/.test(bindFn)
      && /pageView\(R\.id\.tenonrail_native_cloud_sleep\)/.test(bindFn)
      && !/overlay\.findViewById/.test(bindFn)
  );
  pass(
    'pinCloudSleep keeps overlay findViewById',
    /void pinCloudSleep\(\)[\s\S]*overlay\.findViewById\(R\.id\.tenonrail_native_cloud_sleep\)/.test(loopChrome)
  );
  pass('bindChrome still engine pulse', /Choreographer/.test(page) && /positionPulse/.test(page) && /pulseClock/.test(page) && !/overlay\.postDelayed\(chromeTick, 250\)/.test(page) && !/postDelayed\(this, 500\)/.test(page));
  pass('bindChrome title uses pageView', /void bindChrome\(\) \{[\s\S]*pageView\(R\.id\.tenonrail_native_player_title\)/.test(page));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-close', run };
