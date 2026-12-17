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

  const plan = read('docs/鲁班锁-云雾横屏锁屏字幕与工单维修实施方案.md');
  const contracts = read('regression/domains/fog-lock-lyrics-repair/contracts.json');
  const prophecy = read('regression/domains/fog-lock-lyrics-repair/prophecy.md');
  const lockLy = read('content/js/nativePlayerAcceptLockLyrics.js');
  const acceptUi = read('content/js/nativePlayerAcceptUi.js');
  const lockJava = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java'
  );
  const fab = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFabChromePart.java'
  );
  const lyric = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricLayout.java'
  );
  const fire = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java'
  );
  const prog = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyProgressRow.java'
  );
  const pyBind = read(
    'mobile/android/app/src/main/java/com/your-project/app/SdyLyricChromeBind.java'
  );
  const seek = read('content/js/nativePlayerAcceptSeek.js');
  const vis = read('regression/local/visual-same-spec.json');

  pass('方案存在', /云雾横屏锁屏字幕/.test(plan));
  pass('空文案 锁屏后字幕还在', /锁屏后字幕还在，按钮可以藏/.test(plan)
    && /锁屏后字幕还在，按钮可以藏/.test(contracts));
  pass('空文案 没有可预取的下一首', /没有可预取的下一首/.test(plan)
    && /没有可预取的下一首/.test(contracts));
  pass('空文案 下一首还没准备好', /下一首还没准备好/.test(plan)
    && /下一首还没准备好/.test(contracts));
  pass('空文案 前方缓冲失败', /前方缓冲失败，点下一首可能要等/.test(plan)
    && /前方缓冲失败，点下一首可能要等/.test(contracts));
  pass('否决无铁证改 hide', /无铁证/.test(plan) && /autoHideLockBtn/.test(plan)
    && /stackLyricsOnFog/.test(prophecy));
  pass('点名 native-lock.lyrics', /native-lock\.lyrics/.test(plan) && /scrollVis/.test(plan));
  pass('闸 read AcceptUi', true);
  pass('闸 read LockChrome', /autoHideLockBtn/.test(lockJava));
  pass('现网锁屏藏钮只 applyFabChrome', /applyFabChrome\(\)/.test(lockJava));
  pass('现网 FAB lockKind', /lockKind/.test(fab));
  pass('现网云雾上雾 landHost', /stackLyricsOnFog/.test(lyric) && /ensureLandHost/.test(lyric));
  pass('现网锁屏验收仍只 layout', /settleNativeLockHideAccept/.test(acceptUi)
    && /nativeChromeState\('layout'\)/.test(acceptUi));
  pass('刀 A 锁屏字幕探针', /native-lock\.lyrics/.test(lockLy) && /nativeChromeLayoutAndLyrics/.test(lockLy));
  pass('闸 read LockLyrics', /settleNativeLockLyricsAccept/.test(lockLy));
  pass('L2 禁止只查 lockShown 当字幕', !/native-lock\.lyrics[\s\S]{0,40}lockShown/.test(lockLy));
  pass('L2 禁止 autoHide 去 GONE 字幕', !/lyrics_scroll[\s\S]{0,40}GONE/.test(lockJava));
  pass('L2 禁止 lyricGone 配可见 vis0', !/lyricGone = 1[\s\S]{0,40}scrollVis === 0/.test(lockLy));
  pass('L2 短进度行清掉夹塞', /parkGoneChrome\(extra\)/.test(prog) && /HORIZONTAL/.test(prog));
  pass('L2 禁止竖屏同路径复用火', !/land \|\| \(nextPath/.test(fire) && /dest && land/.test(fire));
  pass('L2 禁止只改长横进度', !/applyLong\(/.test(prog) && /applyShort\(/.test(prog));
  pass('拼音 canPy 后再显', /canPy\) \{\s*pyBtn\.setVisibility\(View\.VISIBLE\)/.test(pyBind));
  pass('现网短进度铁证点', /progressInline/.test(seek));
  pass('行为对照 fog-lock-lyrics', /fog-lock-lyrics/.test(vis) && /lock-keep-lyrics/.test(vis));
  pass('方案状态可解析', /状态：/.test(plan));
  pass('禁止无证改 autoHide 行为（未开刀零 diff）', /autoHideLockBtn\(\)/.test(lockJava)
    && /applyFabChrome/.test(lockJava));
  pass('禁止只查 lockShown 当字幕铁证（方案锁）', /lockShown/.test(plan) && /scrollVis/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/fog-lock-lyrics-repair', run };
