'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/if (this._nativeQueueLocked) return;/；防：!/_nativeQueueLocked && !owner/；防：!/submitQueue/；防：!/getWindowCount() { return items.isEmpty() ? 0 : 1; }/；防：!/SdyPlayerState\.setQueue\([\s\S]{0,140}payload\.optInt\("index", -1\)\)/；防：!/queue\.length\(\) == 0[\s\S]{0,40}return want;/；防：!/return snapshotTimeline\(\)\.currentIndex\(\);/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const BASE = 'regression/domains/n1-native-queue.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function judge(src, base) {
  const f = [];
  if (!src.keep.includes('SdyPlayerState.queueLocked = true')) f.push('native-lock');
  if (!src.keep.includes('payload.optJSONArray("queue")')) f.push('queue-payload');
  if (!src.keep.includes('public void submitQueue')) f.push('submit-entry');
  if (!src.util.includes('plug.submitQueue')) f.push('submit-wired');
  if (!src.state.includes('queueLocked')) f.push('state-lock');
  if (!src.js.includes('this._nativeQueueLocked && !submit')) f.push('js-submit-entry');
  if (!src.js.includes('PlayerCore.prototype.submitQueue')) f.push('submit-method');
  if (!src.native.includes('self._nativeQueueLocked = true')) f.push('js-lock');
  if (!src.session.includes('SdySnapshotTimeline')) f.push('session-native');
  if (!src.timeline.includes('getWindowCount() { return items.size(); }')) f.push('timeline-windows');
  if (!src.timeline.includes('w.set(i, item')) f.push('timeline-window-set');
  if (!src.session.includes('snap < super.getMediaItemCount()')) f.push('index-clamp');
  if (!src.keep.includes('safeQueueIndex(queue,')) f.push('index-guard');
  if (!src.util.includes('trackId: core.track && core.track.id')) f.push('track-id-payload');
  if (!base || base.version !== 1 || !Array.isArray(base.knownRed) || base.knownRed.length !== 3) f.push('known-red');
  return f;
}
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const base = JSON.parse(read(BASE));
  const src = {
    keep: read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java'),
    state: read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java'),
    session: read('mobile/android/app/src/main/java/com/your-project/app/SdySessionPlayer.java'),
    timeline: read('mobile/android/app/src/main/java/com/your-project/app/SdySnapshotTimeline.java'),
    js: read('content/player-shell/playerCore.js'),
    native: read('content/player-shell/tenonrailPlayerNative.js'),
    util: read('content/player-shell/tenonrailPlayerUtils.js'),
  };
  const f = judge(src, base);
  pass('N1 原生锁+快照形状', f.indexOf('native-lock') < 0 && f.indexOf('queue-payload') < 0 && f.indexOf('state-lock') < 0);
  pass('N2 JS 新队列入口', f.indexOf('js-submit-entry') < 0 && f.indexOf('submit-method') < 0 && f.indexOf('js-lock') < 0 && f.indexOf('submit-entry') < 0 && f.indexOf('submit-wired') < 0);
  pass('N3 会话读原生一窗一项', f.indexOf('session-native') < 0 && f.indexOf('timeline-windows') < 0 && f.indexOf('timeline-window-set') < 0);
  pass('N4 A14a 不回退', src.keep.indexOf('ackSkip') >= 0 && src.keep.indexOf('scheduleSkipFallback') >= 0);
  pass('L2 禁绝对早退', !/if \(this\._nativeQueueLocked\) return;/.test(src.js));
  pass('L2 禁 owner 死条件', !/if \(this\._nativeQueueLocked && !owner\) return;/.test(src.js));
  pass('L2 禁先锁后写快照', !/self\._nativeQueueLocked\s*=\s*true;[\s\S]{0,200}U\.writeQueueSnapshot\(self\);/.test(src.native));
  pass('L2 禁单窗 timeline', !/getWindowCount\(\) \{ return items\.isEmpty\(\) \? 0 : 1; \}/.test(src.timeline));
  pass('L2 禁会话回落 super', !/super\.getCurrentTimeline\s*\(/.test(src.session));
  pass('L2 禁旧 submit 直连', !/plug\.setQueueSnapshot\(\{ json: JSON\.stringify\(payload\) \}\)/.test(src.util));
  pass('N5 knownRed 3 条未过期', f.indexOf('known-red') < 0 && base.knownRed.every(function (r) { return Date.parse(r.expires) >= Date.now(); }));
  pass('N6 套件已注册', read('regression/run.cjs').indexOf("require('./local/n1-native-queue.cjs'),") >= 0);
  pass('N7 负向：缺锁红', judge(Object.assign({}, src, { keep: '' }), base).length > 0);
  pass('N8 负向：knownRed 缺失红', judge(src, { version: 1, knownRed: [] }).length > 0);
  const callers = {
    queueManager: read('content/player-shell/queueManager.js'),
    discover: read('content/js/tenonrailDiscoverWorkList.js'),
    homeWarm: read('content/js/tenonrailHomeWarm.js'),
    playlistPick: read('content/js/tenonrailPlaylistPickCut.js'),
    slots: read('content/js/tenonrailPlaySlots.js'),
    slotsPark: read('content/js/tenonrailPlaySlotsPark.js'),
    playWork: read('content/js/tenonrailPlayWork.js'),
    queueActivate: read('content/js/tenonrailQueueActivate.js'),
    randomOpen: read('content/js/tenonrailRandomOpen.js'),
    randomRefill: read('content/js/tenonrailRandomRefill.js'),
    randomSkip: read('content/js/tenonrailRandomSkip.js'),
  };
  pass('N10 提交路由', Object.keys(callers).every(function (k) { return callers[k].indexOf('.submitQueue(') >= 0; }) && callers.slotsPark.indexOf('.setQueue([], -1,') >= 0);
  pass('N11 只读镜像', /this\._nativeQueueLocked && !submit\) \{[\s\S]{0,400}emit\('queue'[\s\S]{0,200}return;/.test(src.js) && !/this\._nativeQueueLocked && !submit\) \{[\s\S]{0,400}writeQueueSnapshot/.test(src.js));
  pass('N12 timeline 缓存', (src.session.match(/new SdySnapshotTimeline\(\)/g) || []).length === 1 && src.session.indexOf('snapshotTimeline()') >= 0);
  pass('N13 越界抛', src.session.indexOf('throw new IndexOutOfBoundsException') >= 0 && src.timeline.indexOf('throw new IndexOutOfBoundsException') >= 0);
  const keepMethod = src.keep.slice(src.keep.indexOf('public void setQueueSnapshot'), src.keep.indexOf('public void submitQueue'));
  const parseAt = keepMethod.indexOf('JSONObject(json)');
  const snapAt = keepMethod.indexOf('SdyPlayQueue.setSnap(json)');
  pass('N14 坏 JSON 不覆盖', parseAt >= 0 && parseAt < snapAt && keepMethod.indexOf('call.reject("bad queue snapshot")') >= 0 && keepMethod.indexOf('MediaPlaybackService.onQueueLiveChanged()') > keepMethod.indexOf('public void setQueueSnapshot'));
  pass('N15 会话索引按引擎条目数收口', f.indexOf('index-clamp') < 0 && src.session.indexOf('snap < super.getMediaItemCount()') >= 0 && src.session.indexOf('super.getCurrentMediaItemIndex()') >= 0);
  pass('N16 快照写表投主线程（读侧同线程）', keepMethod.indexOf('getMainLooper()') >= 0 && keepMethod.indexOf('new Handler(Looper.getMainLooper()).post(') < keepMethod.indexOf('SdyPlayerState.setQueue(queueJson, index)'));
  pass('N17 索引校验先于投递', keepMethod.indexOf('safeQueueIndex(queue,') >= 0 && keepMethod.indexOf('safeQueueIndex(queue,') < keepMethod.indexOf('new Handler(Looper.getMainLooper()).post(') && f.indexOf('track-id-payload') < 0);
  pass('N18 负向：剥掉夹取红', judge(Object.assign({}, src, { session: src.session.replace('snap < super.getMediaItemCount()', 'snap >= 0') }), base).indexOf('index-clamp') >= 0);
  pass('N19 负向：索引原样透传红', judge(Object.assign({}, src, { keep: src.keep.replace('safeQueueIndex(queue,', 'noop(') }), base).indexOf('index-guard') >= 0);
  pass('L2 禁索引原样透传', !/SdyPlayerState\.setQueue\([\s\S]{0,140}payload\.optInt\("index", -1\)\)/.test(src.keep));
  pass('L2 禁空队列带位序', !/queue\.length\(\) == 0[\s\S]{0,40}return want;/.test(src.keep));
  pass('L2 禁会话裸报快照索引', !/return snapshotTimeline\(\)\.currentIndex\(\);/.test(src.session));
  pass('N9 逻辑链字面', src.keep.indexOf('submitQueue') >= 0 && src.state.indexOf('queueLocked') >= 0 && src.native.indexOf('_nativeQueueLocked') >= 0 && read('regression/run.cjs').indexOf("require('./local/n1-native-queue.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n1-native-queue', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
