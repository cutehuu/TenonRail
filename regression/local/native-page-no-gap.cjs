'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页无短板：未点头不得改 reason/hidden/指纹/掏空 pendingNames。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { pendingNames, feelGoldNames } = require('./crash-pending.cjs');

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

  const planRel = 'docs/鲁班锁-原生页无短板实施方案.md';
  const plan = read(planRel);
  const js = read('content/js/tenonrailNativePlayer.js');
  const host = read('content/js/nativePlayerHost.js');
  const openJs = read('content/js/nativePlayerOpen.js');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java');
  const session = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
  const overlayJava = page + '\n' + session;
  const followChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java');
  const state = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java');
  const probe = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeCore.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLayout.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeFog.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java');
  const pendingSrc = read('regression/local/crash-pending.cjs');
  const allow = JSON.parse(read('regression/local/native-page-probe-page-allow.json') || '{}');

  function uniqSorted(arr) {
    return [...new Set(arr)].sort();
  }
  function sameList(a, b) {
    const x = uniqSorted(a || []);
    const y = uniqSorted(b || []);
    return x.length === y.length && x.every(function (n, i) { return n === y[i]; });
  }
  const liveProbePage = uniqSorted(
    [...probe.matchAll(/SdyNativePlayerPage\.([A-Za-z0-9]+)\(/g)].map(function (m) { return m[1]; })
  );
  const liveOneLiners = [];
  const oneRe =
    /static (?:final )?(?:int|boolean|String|float|long|double) chrome([A-Za-z0-9]+)\s*\([^)]*\)\s*\{\s*return [^;]+;\s*\}/g;
  let oneM;
  while ((oneM = oneRe.exec(page))) {
    liveOneLiners.push('chrome' + oneM[1]);
  }

  pass('no-gap plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('no-gap plan knife A open', /\*\*刀 A 已开\*\*/.test(plan));
  pass('no-gap plan knife B open', /\*\*刀 B 已开\*\*/.test(plan));
  pass('no-gap plan knife C open', /\*\*刀 C 已开\*\*/.test(plan));
  pass('no-gap plan knife D open', /\*\*刀 D 已开\*\*/.test(plan));
  pass('no-gap plan knife E open', /\*\*刀 E 已开\*\*/.test(plan));
  const PAGE_STATIC_METHOD_MAX = 5;
  const pageStaticMethods = (page.match(/^\s+(?:private |public |protected )?static (?:synchronized )?(?:<[^>]+> )?[\w.<>,\[\]]+\s+\w+\s*\(/gm) || []).length;
  pass(
    'page static method count is knife K live max',
    pageStaticMethods > 0
      && pageStaticMethods === PAGE_STATIC_METHOD_MAX
      && /PAGE_STATIC_METHOD_MAX = 5/.test(plan)
  );
  pass(
    'open close live on nativePlayerOpen',
    /function openNativePlayerUi\(/.test(openJs)
      && /function closeNativePlayerUi\(/.test(openJs)
      && /keepWeb/.test(openJs)
      && !/function openNativePlayerUi\(/.test(js)
      && !/function closeNativePlayerUi\(/.test(js)
  );
  pass(
    'probe Page calls frozen',
    Array.isArray(allow.probePageFns) && sameList(liveProbePage, allow.probePageFns)
  );
  pass(
    'page chrome one-liners frozen',
    Array.isArray(allow.pageChromeOneLiners)
      && allow.pageChromeOneLiners.length >= 0
      && allow.pageChromeOneLiners.every(function (n) { return liveOneLiners.indexOf(n) >= 0; })
  );
  pass(
    'follow pulse lives on SdyFollowReadChrome',
    /followReadPulse\.setDuration\(3000\)/.test(followChrome)
      && !/void stopFollowReadPulse\(/.test(overlayJava)
      && /void startFollowReadPulse\(/.test(followChrome)
      && /请点击播放，开始跟读/.test(followChrome)
      && /SdyFollowReadChrome\.applyFollowReadHint\(/.test(overlayJava)
  );
  pass(
    'overlay findViewById only inside pageView',
    /T found = overlay\.findViewById\(id\);/.test(overlayJava)
      && (overlayJava.match(/overlay\.findViewById\(/g) || []).length === 1
  );
  pass('no-gap forbids deleting panel', /不删 `#panel-player`/.test(plan));
  pass('attach export', /TenonRailNativePlayer = \{ attach: attach \}/.test(js));
  pass(
    'enter reasons unchanged',
    /reason: !spec\.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
  );
  pass('reveal hidden false', /SdyStateWrite\.reveal\(panel\)/.test(host));
  pass('conceal hidden true', /panel\.hidden = true/.test(host));
  pass('pageView caches SparseArray', /pageViews\.get\(id\)/.test(overlayJava) && /overlay\.findViewById\(id\)/.test(overlayJava));
  pass('chromeTick 250 gone', !/overlay\.postDelayed\(chromeTick, 250\)/.test(overlayJava));
  pass('follow pulse 3000', /followReadPulse\.setDuration\(3000\)/.test(followChrome));
  pass(
    'chromeLayout fakeLandscape land',
    /static String chromeLayout\(\) \{\s*if \(fakeLandscape\) \{\s*return "land";/.test(state)
  );
  pass('probe fill kinds', /"layout"\.equals\(k\)/.test(probe) && /"fog"\.equals\(k\)/.test(probe));
  pass('no ViaPlugin', !/ViaPlugin/.test(js) && !/ViaPlugin/.test(openJs));
  pass(
    'pendingNames aliases feelGold',
    pendingNames === feelGoldNames || (pendingNames.size === feelGoldNames.size && pendingNames.size >= 90)
  );
  pass('crash-pending alias in source', /const pendingNames = feelGoldNames/.test(pendingSrc));
  pass('plan empty copy', /停在网页全屏播放页，不揭空原生层/.test(plan) && /揭 `#panel-player`/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-no-gap', run };
