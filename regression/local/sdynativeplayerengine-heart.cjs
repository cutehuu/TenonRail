#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-20T09:16:28.497Z */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function run() {
  const lines = [];
  const results = [];
  function pass(name, ok) {
    results.push({ name: name, ok: !!ok });
  }
  let n = 0;
  const eng = fs.readFileSync(
    path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'),
    'utf8'
  );
  pass(
    'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java:196 仍有现网原文（负锁）',
    eng.indexOf('public void onMediaItemTransition(MediaItem mediaItem, int reason) {') >= 0,
  );
  pass('动作 onMediaItemTransition', eng.indexOf('onMediaItemTransition') >= 0);
  pass('动作 seekToMediaId(String trackId)', eng.indexOf('void seekToMediaId(String trackId)') >= 0);
  pass('seekToMediaId 未命中 pause', /player\.pause\(\);\s*\n\s*}\s*\n\s*void setArtworkBytes/.test(eng));
  pass('切曲清 cue clearOnTrackId', eng.indexOf('SdyNativeTrackCueGate.clearOnTrackId') >= 0);
  n += 1;

  const pn = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerNative.js'), 'content/player-shell/tenonrailPlayerNative.js'), 'utf8');
  pass(
    'content/player-shell/tenonrailPlayerNative.js:855 仍有现网原文（负锁）',
    pn.indexOf('PlayerCore.prototype._noteEngineTrack = function (tid) {') >= 0,
  );
  pass('动作 prototype._noteEngineTrack', pn.indexOf('prototype._noteEngineTrack') >= 0);
  n += 1;

  const pc = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/playerCore.js'), 'content/player-shell/playerCore.js'), 'utf8');
  pass(
    'content/player-shell/playerCore.js:187 仍有现网原文（负锁）',
    pc.indexOf('if (qGen !== selfQ._queueGen || selfQ._cutPending || !selfQ._usingNative || !sel') >= 0,
  );
  pass('动作 selfQ._queueGen', pc.indexOf('selfQ._queueGen') >= 0);
  pass('预挂认 _wantOpen/_loadWantId', /selfQ\._wantOpen \|\| selfQ\._loadWantId/.test(pc));
  n += 1;

  const qa = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailQueueActivate.js'), 'content/js/tenonrailQueueActivate.js'), 'utf8');
  pass('动作 fromHomePlay(track, player, source)', qa.indexOf('fromHomePlay(track, player, source)') >= 0);
  pass('动作 seedItems(skipId)', qa.indexOf('seedItems(skipId)') >= 0);
  pass('seedItems 不拉 random/pool', !/random\/pool\.php/.test(qa));
  n += 1;

  // 防：!/不把 onMediaItemTransition 留给邻居/
  // 防：!/不把 seedItems(skipId) 留给邻居/
  // 防：!/不把 fromHomePlay(track, player, source) 留给邻居/
  // 防：!/不把 selfQ._queueGen 留给邻居/
  // 防：!/不把 seekToMediaId(String trackId) 留给邻居/

  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/sdynativeplayerengine-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}