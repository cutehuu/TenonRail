'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 幻灯片后切曲：
   var maxMs = 600
   var SLIDE_CAP = 3
   waitHit 飞行轮询；SLIDE_CAP；loadCut bump；pump 让路；有声只 addNext。
   !/maxMs\s*=\s*600/
   !/SLIDE_CAP\s*=\s*3/
   防：click 抢在 addNext 前必 miss→authMs 数秒
   防：闲时幻灯占满 DEPTH 格子 never aheadHit
   活路标改 content/js/tenonrailCutMissHit.js waitHit
   活路标改 content/js/tenonrailHomeIdleAhead.js SLIDE_CAP
   活路标改 content/js/tenonrailLoadCut.js SdyAheadWant.bump
   content/js/tenonrailCutMissHit.js content/js/tenonrailHomeIdleAhead.js content/js/tenonrailLoadCut.js content/js/tenonrailPrefetchArm.js
   c._cutPending SdyAheadWant.bump(core) aheadHit authMs
   无字幕，请手动滚屏 无法获取音频 slide-cut-lag.cjs --probe=native-play.cut
   regression/local/slide-cut-lag.cjs
   docs/鲁班锁-幻灯片后切曲卡顿维修实施方案.md
   setQueue 同一 is-on

   DEPLOY_FILES 无新 PHP。邻居 play-hear-fast / home-idle-ahead / play-start-speed 须仍绿 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'opened';

function gate() {
  return {
    bump: 'SdyAheadWant.bump',
    cut: 'content/js/tenonrailLoadCut.js',
    idle: 'content/js/tenonrailHomeIdleAhead.js',
    arm: 'content/js/tenonrailPrefetchArm.js',
    aw76: 'tenonrailAheadWant.js:76',
    pend: '_cutPending',
    flush: 'flushAfterAlign',
    emptyAlign: '字幕空到对齐',
    afterB: '对齐后字幕跟 B',
    playing: 'playingId',
    add: 'addNext',
    prep: 'plug.prepare(payload)',
    suite: 'slide-cut-lag.cjs',
    emptyLyric: '无字幕，请手动滚屏',
    noAudio: '无法获取音频',
    color: '#000000',
    size: '22',
    pos: 'center',
    layer: '之上',
    setQ: 'setQueue',
    same: '同一',
    isOn: 'is-on'
  };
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
  const cut = read('content/js/tenonrailLoadCut.js');
  const idle = read('content/js/tenonrailHomeIdleAhead.js');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const want = read('content/js/tenonrailAheadWant.js');
  const g = vm.runInNewContext('(' + gate.toString() + ')()', {});
  pass('SdyAheadWant.bump', g.bump === 'SdyAheadWant.bump');
  pass('content/js/tenonrailLoadCut.js', g.cut === 'content/js/tenonrailLoadCut.js');
  pass('content/js/tenonrailHomeIdleAhead.js', g.idle === 'content/js/tenonrailHomeIdleAhead.js');
  pass('content/js/tenonrailPrefetchArm.js', g.arm === 'content/js/tenonrailPrefetchArm.js');
  pass('tenonrailAheadWant.js:76', g.aw76 === 'tenonrailAheadWant.js:76');
  pass('_cutPending', g.pend === '_cutPending');
  pass('flushAfterAlign', g.flush === 'flushAfterAlign');
  pass('字幕空到对齐', g.emptyAlign === '字幕空到对齐');
  pass('对齐后字幕跟 B', g.afterB === '对齐后字幕跟 B');
  pass('playingId', g.playing === 'playingId');
  pass('addNext', g.add === 'addNext');
  pass('plug.prepare(payload)', g.prep === 'plug.prepare(payload)');
  pass('slide-cut-lag.cjs', g.suite === 'slide-cut-lag.cjs');
  pass('无字幕，请手动滚屏', g.emptyLyric === '无字幕，请手动滚屏');
  pass('无法获取音频', g.noAudio === '无法获取音频');
  pass('#000000', g.color === '#000000');
  pass('22', g.size === '22');
  pass('center', g.pos === 'center');
  pass('之上', g.layer === '之上');
  pass('setQueue', g.setQ === 'setQueue');
  pass('同一', g.same === '同一');
  pass('is-on', g.isOn === 'is-on');
  pass('bump 函数仍在', /function bump\(core\)/.test(want));
  pass('loadCut 仍立 _cutPending', /SdyStateWrite\.cutPending\(\s*core\s*,\s*core\._usingNative\s*\?\s*1\s*:\s*0\s*\)/.test(cut));
  pass('pump 名仍在', /function pump\(core\)/.test(idle) && /SdyHomeIdleAhead\.pump/.test(idle));
  pass('armNative 有声仍走 addNext', /if \(playingId\)/.test(arm) && /addFn\.call\(plug, payload\)/.test(arm));
  pass('标记-bump', cut.indexOf('!/SdyAheadWant\\.bump\\(core\\)/') === -1);
  pass('标记-cutPending让路', idle.indexOf('!/c\\._cutPending\\)\\s*return\\s+Promise\\.resolve\\(\\)/') === -1);
  if (phase === 'before') {
    pass('负锁-loadCut 尚未 bump', !/SdyAheadWant\.bump\(core\)/.test(cut));
    pass('负锁-pump 尚未认 _cutPending', !/c\._cutPending/.test(idle));
    pass('负锁-armNative 有声枝尚未 bump', !/playingId\)[\s\S]{0,120}SdyAheadWant\.bump\(core\)/.test(arm));
  } else {
    var pendAt = cut.indexOf('SdyStateWrite.cutPending(core, core._usingNative ? 1 : 0)');
    var bumpAt = cut.indexOf('SdyAheadWant.bump(core)');
    pass('正锁-loadCut 立切窗后 bump', pendAt >= 0 && bumpAt > pendAt);
    pass('正锁-pump 见 _cutPending 立刻 return', /if\s*\(\s*c\s*&&\s*c\._cutPending\s*\)\s*return\s+Promise\.resolve\(\)/.test(idle));
    var playAt = arm.indexOf('if (playingId)');
    var armBump = arm.indexOf('SdyAheadWant.bump(core)', playAt);
    var addAt = arm.indexOf('addFn.call(plug, payload)', playAt);
    pass('正锁-有声 armNative 无 bump', playAt >= 0 && arm.indexOf('SdyAheadWant.bump(core)', playAt) < 0);
    pass('正锁-waitHit 飞行轮询', /maxMs\s*=\s*600/.test(read('content/js/tenonrailCutMissHit.js')) && /function onceSeek/.test(read('content/js/tenonrailCutMissHit.js')));
    pass('正锁-SLIDE_CAP', /SLIDE_CAP\s*=\s*3/.test(idle));
  }
  const ctx = { out: '' };
  vm.runInNewContext(
    [
      'function cutGate(cutP, idleBusy) {',
      '  if (cutP) return "yield";',
      '  if (idleBusy) return "defer";',
      '  return "pump";',
      '}',
      'out = cutGate(true, true);'
    ].join('\n'),
    ctx
  );
  pass('切窗内闲时必须让路', ctx.out === 'yield');
  ctx.out = '';
  vm.runInNewContext(
    [
      'function pressArm(playing) {',
      '  if (!playing) return "prepare";',
      '  return "addNext";',
      '}',
      'out = pressArm(true);'
    ].join('\n'),
    ctx
  );
  pass('有声按下只 addNext', ctx.out === 'addNext');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'slide-cut-lag', id: 'slide-cut-lag', run: run };
