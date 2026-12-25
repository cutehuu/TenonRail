'use strict';
const cssRules = require('../lib/css-rules.cjs');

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
  const plan = read('docs/鲁班锁-五处微调实施方案.md');
  const contracts = read('regression/domains/five-tweaks/contracts.json');
  pass('方案已开刀', /状态：已开刀/.test(plan));
  pass('滚动根找不到不瞎滚', /滚动根找不到不瞎滚/.test(plan) && /滚动根找不到不瞎滚/.test(contracts));
  pass('体裁空则古籍', /体裁空则古籍/.test(plan) && /体裁空则古籍/.test(contracts));
  pass('古籍空则作者', /古籍空则作者/.test(plan) && /古籍空则作者/.test(contracts));
  pass('作者空则种子', /作者空则种子/.test(plan) && /作者空则种子/.test(contracts));
  pass('永远有下一首', /永远有下一首/.test(plan) && /永远有下一首/.test(contracts));
  pass('图标缺回退列表环', /图标缺回退列表环/.test(plan) && /图标缺回退列表环/.test(contracts));
  pass('对照标准行', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('开刀后有 scroll hold', /stash/.test(read('content/js/tenonrailScrollHold.js')) && /SdyScrollHold\.stash/.test(read('content/js/nativePlayerHost.js')));
  pass('开刀后闪顶：揭前 pin，禁止 sheet-out 里 restore 清 held', /function pin\(/.test(read('content/js/tenonrailScrollHold.js'))
    && /pin: pin/.test(read('content/js/tenonrailScrollHold.js'))
    && /settlePin/.test(read('content/js/tenonrailScrollHold.js'))
    && /tag: 'win'/.test(read('content/js/tenonrailScrollHoldIo.js'))
    && (/SdyScrollHold\.settlePin/.test(require('../lib/full-player-src.cjs').bundle())
      || /SdyScrollHold\.settlePin/.test(read('content/player-shell/tenonrailPlayerOpenClose.js')))
    && /SdyScrollHold\.pin/.test(read('content/js/nativePlayerHost.js'))
    && /SdyScrollHold\.pin/.test(read('content/js/nativePlayerCloseChrome.js'))
    && !/SdyScrollHold\.restore/.test(read('content/js/nativePlayerCloseChrome.js'))
    && /reason: 'flashed'/.test(read('content/js/tenonrailScrollHoldRestore.js'))
    && /tabName\(\) === 'home'/.test(read('content/js/tenonrailScrollHold.js')));
  pass('开刀后 keep 进 setLoopChrome（禁止只收 list/single/once）', /"keep"\.equals\(mode\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'))
    && /"single"\.equals\(mode\) \|\| "once"\.equals\(mode\) \|\| "list"\.equals\(mode\) \|\| "keep"\.equals\(mode\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'))
    && /sdy_btn_loop_keep/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java'))
    && (/loopKeep/.test(require('../lib/full-player-src.cjs').bundle())
      || /loopKeep/.test(read('content/player-shell/tenonrailPlayerSyncUi.js')))
    && (/loop_keep/.test(require('../lib/full-player-src.cjs').bundle())
      || /loop_keep/.test(read('content/player-shell/tenonrailPlayerSyncUi.js'))));
  const books=cssRules(read('content/css/content-app.css'));
  pass('开刀后古籍左右 padding 对称（禁止 0 3px）', books.has('.tenonrail-guji-book .name-box',{padding:'0 0 15px 0'},'')
    && books.has('.tenonrail-guji-book .home-guji-names',{'justify-content':'center'},'')
    && !books.any(cssRules.scope('.tenonrail-guji-book .name-box'),'padding','0 3px 15px 3px'));
  pass('开刀后学习钉只改水平（禁止 overlayH-queueBottom）', /transport_queue/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java'))
    && /bottom = aulp\.bottomMargin/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java'))
    && !/overlayH - queueBottom/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java')));
  function stripJsComments(s) {
    return String(s||'').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  }
  function fromHomeBody(src) {
    var m = /function\s+fromHomePlay\s*\([^)]*\)\s*\{/.exec(src);
    if (!m) return '';
    var i = m.index + m[0].length - 1, d = 0;
    for (var k = i; k < src.length; k++) {
      if (src[k] === '{') d++;
      else if (src[k] === '}') { d--; if (d === 0) return src.slice(i, k + 1); }
    }
    return '';
  }
  var act = stripJsComments(fromHomeBody(read('content/js/tenonrailQueueActivate.js')));
  pass('点播接回 fromHomePlay 体裁链',
    /SdyQueueActivate\.fromHomePlay/.test(read('content/js/tenonrailContentPlay.js'))
    && /tryStep\s*\(\s*pickChain/.test(act)
    && /applyList\(pend\.tab,\s*pend\.items,\s*pend\.track,\s*player,\s*pend\.activateTok\)/.test(read('content/js/tenonrailQueueActivate.js')));
  pass('激活链过期不写回旧曲', /reason: 'stale'/.test(read('content/js/tenonrailQueueActivate.js'))
    && /livePlayId/.test(read('content/js/tenonrailQueueActivate.js'))
    && /live !== cur/.test(read('content/js/tenonrailQueueActivate.js'))
    && /activate-stale-tok/.test(read('content/js/tenonrailQueueActivate.js'))
    && /_homeActivateTok/.test(read('content/js/tenonrailContentPlay.js')));
  pass('首页角标跟事件 track', /notifyHomePlaying\(!!box\.player\._wantPlaying, track\)/.test(read('content/js/tenonrailContentPlayer.js'))
    && /arguments\.length > 1 \? track/.test(read('content/js/tenonrailContentPlayer.js')));
  /* 2026-10-24：D 刀主人已开，releaseCut 退出口调 flushPending 是被批准的目标；
     本锁仍要求切曲对齐走 flushAfterAlign、不得把整条激活链搬进 cutAlign */
  pass('切曲中激活已拆 flush', /flushPending/.test(read('content/js/tenonrailQueueActivate.js'))
    && /flushAfterAlign/.test(read('content/js/tenonrailCutAlign.js'))
    && !/SdyQueueActivate\.fromHomePlay/.test(read('content/js/tenonrailCutAlign.js')));
  pass('loadCut 写 _cutNextId', /_cutNextId/.test(read('content/js/tenonrailLoadCut.js')));
  pass('引擎已是 cutWant 则采纳再 release', /_cutNextId \|\| self\._loadWantId/.test(read('content/player-shell/tenonrailPlayerNative.js'))
    && /self\.track = adopted/.test(read('content/player-shell/tenonrailPlayerNative.js')));
  pass('同槽 playAt 也 fillTrackLyrics', /sameSlot/.test(read('content/js/tenonrailContentPlay.js'))
    && /fillTrackLyrics\(w, index\)/.test(read('content/js/tenonrailContentPlay.js')));
  pass('切曲窗按当前作品推；release 强推', /cutWant && tid && cutWant === tid/.test(read('content/js/tenonrailLyricRetry.js'))
    && !/eng && eng === tid/.test(read('content/js/tenonrailLyricRetry.js'))
    && /forceRepush: true/.test(read('content/js/tenonrailCutAlign.js'))
    && /!box\.player \|\| !box\.player\._cutPending/.test(read('content/js/tenonrailContentPlayer.js')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/five-tweaks', run };
