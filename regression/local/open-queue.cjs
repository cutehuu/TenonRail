const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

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
  const plan = read('docs/鲁班锁-连点播放页排队实施方案.md');
  const reg = read('content/player-shell/mode/playerModeRegistry.js');
  const lane = read('content/js/tenonrailFetchLane.js');
  const leave = read('content/js/tenonrailFetchLaneLeave.js');
  const defer = read('content/js/tenonrailOpenSheetDefer.js');
  const push = read('content/js/nativePlayerPush.js');
  const colorLate = read('content/js/tenonrailNativeColorLate.js');
  const lyrics = lyricsPanelSrc.bundle();
  pass('方案已落地', /刀 A–D 已落地/.test(plan));
  pass('不露出灰底', /不露出灰底/.test(plan) && /不露出灰底/.test(read('regression/domains/open-queue/contracts.json')));
  pass('页已关不记空白', /页已关不记空白/.test(plan));
  pass('不新写一句打开失败', /不新写一句打开失败/.test(plan));
  pass('歌词停在最后一首', /歌词停在最后一首/.test(plan) && /lyricPaintJob/.test(lyrics));
  pass('离开页取消本 scope 在飞', /离开页时取消本 scope|离开页取消本 scope 在飞/.test(plan)
    && /function release\(scope\)/.test(lane)
    && /fly\[i\]\.scope === s/.test(leave)
    && /ctrl\.abort/.test(leave)
    && !/fly\[i\]\.pri === 0 && fly\[i\]\.ctrl/.test(leave));
  pass('揭页仍在模式之后', /先排模式再揭页/.test(defer) && /onOpen\(\)/.test(defer));
  pass('连点不再追加切换', /if \(switchBusy\) return switchQueue/.test(reg) && /var target = desiredId/.test(reg));
  pass('页已关提前返回', /stillOpen/.test(defer));
  pass('取色成功不记 fail', /reason: \(Date\.now\(\) - colorAt\) >= 2000 \? 'slow' : 'ok'/.test(colorLate));
  pass('纯色晚到取色仍走 push', /SdyNativeColorLate/.test(push) && /schedule\(env, plug, fields\)/.test(push));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/open-queue', run };
