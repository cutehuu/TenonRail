'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/_snapPosAt[\s\S]{0,200}U\.writeQueueSnapshot\(self\);/；防：!/this\._nativeQueueLocked && !submit\) \{[\s\S]{0,300}U\.writeQueueSnapshot/；防：!/_usingNative = true/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const native = read('content/player-shell/tenonrailPlayerNative.js');
  const core = read('content/player-shell/playerCore.js');
  const util = read('content/player-shell/tenonrailPlayerUtils.js');
  const keep = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  const state = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java');
  const timeline = read('mobile/android/app/src/main/java/com/your-project/app/SdySnapshotTimeline.java');
  const base = JSON.parse(read('regression/domains/n1-single-fallback.json'));
  pass('S1 _snapPosAt 定时写点整体删除', !/_snapPosAt/.test(native));
  pass('S2 W25 submitQueue 在', core.indexOf('PlayerCore.prototype.submitQueue') >= 0);
  pass('S3 镜像分支不写快照', !/this\._nativeQueueLocked && !submit\) \{[\s\S]{0,300}U\.writeQueueSnapshot/.test(core));
  pass('S4 网页回落仍 false', core.indexOf('this._usingNative = false') >= 0 && !/_usingNative = true/.test(core));
  pass('S5 submitQueue 接线在', util.indexOf('plug.submitQueue') >= 0);
  pass('S6 W25 锁/timeline 保持', keep.indexOf('SdyPlayerState.queueLocked = true') >= 0 && state.indexOf('queueLocked') >= 0 && timeline.indexOf('getWindowCount') >= 0);
  pass('S7 knownRed 3 条', base.knownRed && base.knownRed.length === 3);
  pass('S8 注册', read('regression/run.cjs').indexOf("require('./local/n1-single-fallback.cjs'),") >= 0);
  pass('L2 禁重复写点', !/_snapPosAt[\s\S]{0,200}U\.writeQueueSnapshot\(self\);/.test(native));
  pass('L2 禁镜像写快照', !/this\._nativeQueueLocked && !submit\) \{[\s\S]{0,300}U\.writeQueueSnapshot/.test(core));
  pass('L2 禁回落 true', !/_usingNative = true/.test(core));
  pass('L2 禁旧 submit 直连', !/plug\.setQueueSnapshot\(\{ json: JSON\.stringify\(payload\) \}\)/.test(util));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n1-single-fallback', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
