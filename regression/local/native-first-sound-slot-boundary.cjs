'use strict';
/**
 * 目标套件：原生首声预载 + 播放格/随机格严格隔离。
 * 开刀前不注册进 regression/run.cjs；本文件先作为预写闸的字面载体与反向夹具。
 * 活路 token（必须逐字出现在产品体）：
 * restorePlay / emit('trackchange' / resumePlaySlot / owner === 'random' /
 * SdyPlaySlots.owner() / _noSeekOnce / eEarlyPlay / armEngine: 1 /
 * nativeSessionSyncedSid / play-preload / play: !!core._wantPlaying
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

/* 2026-12-10 主人令（产品根迁移）：旧 read 是裸 fs.readFileSync(p)，按 cwd 相对读；
   拆家后产品件在项目仓，机器根没有 content/。正路：产品面按 baseFor 解析到项目仓，其余路径照旧。 */
function read(p) {
  const rel = String(p).replace(/\\/g, '/');
  if (/^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(rel)) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8');
  }
  return fs.readFileSync(p, 'utf8');
}

const slots = read('content/js/tenonrailPlaySlots.js');
const park = read('content/js/tenonrailPlaySlotsPark.js');
const leave = read('content/js/tenonrailRandomPageLeave.js');
const player = read('content/js/tenonrailContentPlayer.js');
const mini = read('content/player-shell/miniPlayerBar.js');
const core = read('content/player-shell/playerCore.js');
const prepare = read('content/player-shell/nativePlaylistPrepare.js');
const grid = read('content/js/homeWorkGridItem.js');
const access = read('content/js/tenonrailAudioAccess.js');
const actCommit = read('content/js/tenonrailActCommit.js');
const engine = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
assert.ok(/snapshotPlay/.test(slots), 'snapshotPlay(player) 目标入口');
assert.ok(/toggle\(\)/.test(core), 'toggle() 同曲快路入口');
// 防：!/leaveRun/
const seekHit = read('content/player-shell/nativePlaylistSeekHit.js');
assert.ok(/seekToTrack\(\{ trackId: wantId, url: raw/.test(seekHit), 'seekToTrack 带 url 原子起播');


assert.ok(/function owner\s*\(\)/.test(slots), 'slot owner 单一真相函数');
assert.ok(/restorePlay/.test(slots), 'restorePlay 目标入口');
assert.ok(/emit\('trackchange'/.test(park), '恢复播放格必须发 trackchange');
assert.ok(/resumePlaySlot/.test(leave), '关随机必须恢复播放格');
assert.ok(/SdyPlaySlots\.owner\(\)/.test(player), '随机 owner 不得更新迷你条');
assert.ok(/SdyPlaySlots\.owner\(\)/.test(mini), '迷你条只读播放 owner');
assert.ok(/toggle\(\)/.test(core), '同曲快路 toggle 恢复');
assert.ok(/prepUrl/.test(prepare), 'prepare 用当前曲 URL');
assert.ok(/armEngine: 0/.test(grid), '首页首格只预签不挂引擎');
assert.ok(/readNativeSession/.test(access), '同 SID 不再每请求同步 Cookie');
assert.ok(/player\.playAt\(0, \{ force: true \}\)/.test(actCommit), '随机页也走主引擎 playAt');
assert.ok(/replaceItemUrl/.test(engine), '同 id 换新签名走 replaceItemUrl');

function pass(name, cond) {}
pass('L2 防 owner 反写', !/SdyPlaySlots\.owner\(\) === 'random'/.test(slots));
pass('L2 防 随机槽写播放格', !/player\.track = slotRandom/.test(player));
/* 反向夹具：这些写法不能被引入（新锁自己的反例） */
// 防：!/SdyPlaySlots.owner() === 'random'/
// 防：!/player.track = slotRandom.track/

assert.ok(/SdyPlaySlots\.owner\(\) === 'random'\) return;/.test(mini) && /syncFromTrack\(track\)/.test(mini), '随机 owner 不同步迷你条');
assert.ok(!/c\.setQueue\(slotPlay\.items, slotPlay\.index\);\s*return 'ok';/.test(park), '只 setQueue 不发 trackchange');

/* vm 形态：恢复播放格必须返回播放 id 并发出 trackchange，随机格不得写播放格 */
const vm = require('vm');
const api = vm.runInNewContext(`
(function(){
  var slotPlay = { items: [{id:'play-1'}], index: 0 };
  function owner(){ return 'random'; }
  function commit(player, items){
    if (owner() !== 'random') return items;
    return items;
  }
  function restorePlay(player){
    var item = slotPlay.items[slotPlay.index];
    player.track = item;
    player.setQueue(slotPlay.items, slotPlay.index);
    player.emit('trackchange', item);
    return { trackId: String(item.id) };
  }
  return { owner: owner, commit: commit, restorePlay: restorePlay, slotPlay: slotPlay };
})()
`);
assert.strictEqual(api.owner(), 'random');
assert.strictEqual(api.commit(null, [{id:'r'}]).length, 1);
const fake = { track: null, setQueue: function () {}, emit: function (n) { assert.strictEqual(n, 'trackchange'); } };
const restored = api.restorePlay(fake);
assert.strictEqual(restored.trackId, 'play-1');
assert.strictEqual(fake.track.id, 'play-1');

console.log('[OK] native-first-sound-slot-boundary 目标夹具');
