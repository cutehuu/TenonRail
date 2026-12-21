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
  const slots = read('content/js/tenonrailPlaySlots.js');
  const start = read('content/js/tenonrailRandomOpen.js');
  const warm = read('content/js/tenonrailHomeWarm.js') + read('content/js/tenonrailHomeWarmPull.js');
  const open = require('../lib/full-player-src.cjs').bundle();
  const syncUi = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  pass('L2 slotPlay slotRandom', /slotPlay/.test(slots) && /slotRandom/.test(slots));
  pass('L2 commit 切入随机前可回写空的播放格', /SdyPlaySlotsPark\.snapshot/.test(slots) && /function snapshot/.test(read('content/js/tenonrailPlaySlotsPark.js')));
  pass('L2 播放格空则清掉随机曲', /empty-play/.test(read('content/js/tenonrailPlaySlotsPark.js')) && /c\.track = null/.test(read('content/js/tenonrailPlaySlotsPark.js')));
  pass('L2 随机 commit 后才 setQueue', /\.commit\(player/.test(start)
    && !/player\.setQueue\(items/.test(start));
  pass('L2 禁止启动 n=100', /pool\.php\?n=' \+ n \+ '&exclude=/.test(warm) && !/pool\.php\?n=100/.test(warm));
  pass('L2 不足 5 首才补 10', /left >= 5/.test(read('content/js/tenonrailRandomRefill.js')) && /Math\.min\(10/.test(read('content/js/tenonrailRandomRefill.js')) && !/poolUrl\(3/.test(read('content/js/tenonrailRandomSkip.js').split('function fetchSkip')[0]));
  pass('L2 空随机格不带着播放格开页', (/allowEmptyOpen/.test(open) || /allowEmptyOpen/.test(syncUi))
    && /finishOpen\(null/.test(start)
    && !/function open\(allowEmpty\)/.test(open));
  pass('L2 离开还原播放格', /resumePlaySlot/.test(read('content/js/tenonrailRandomPageLeave.js'))
    && !/slotPlay\.items = \[\]/.test(read('content/js/tenonrailRandomPageLeave.js')));
  pass('L2 关页丢掉已播的那首', /slotRandom\.items\.slice/.test(read('content/js/tenonrailPlaySlotsPark.js')) && /seed\(list\)/.test(warm));
  pass('L2 开页前抽封面色', !/paintTrack/.test(read('content/js/tenonrailRandomOpen.js'))
    && /beforeQueue\(player, items\)/.test(read('content/js/tenonrailActCommit.js'))
    && !/beforeQueue\(player, items\)/.test(read('content/js/tenonrailRandomOpen.js'))
    && /paintFogHex/.test(read('content/js/tenonrailActCommit.js'))
    && !/api\/random\/pool\.php\?n=100&exclude=/.test(warm));
  pass('L2 引擎经 gate', /SdyPlaySlots\.gate\(items, index\)/.test(core)
    && !/this\.queue = items \|\| \[\]/.test(core));
  // 原文：SdyPlaySlots.gate(items, index) PlayerCore.prototype.playAt = function (index, opts) allowEmptyOpen() SdyPlaySlots.commit(player pool.php?n=1&exclude= c.setQueue([track], 0); SdyCoverColorExtractor.noteTrack if (/abort/i.test(msg)) return null; player.setQueue(items this.queue playAt slotRandom n=100 this.track slotPlay resumePlaySlot noteTrack fetchPool 上一手 队列 同一 保留
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-slots', run };
