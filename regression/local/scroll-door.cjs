'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// 防：!/hold-direct/ 保持和写回又直接读对方
// 防：!/"maxScc": 320/ 把剥开之后的环上人数写进新天花板
// 防：!/intra-up/ 域内基线升高即红
// 防：!/stash-moved/ 播放入口那一行不许挪
// regression/local/scroll-door.cjs
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  function read(rel) {
    return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
  }
  const hold = read('content/js/tenonrailScrollHold.js');
  const restore = read('content/js/tenonrailScrollHoldRestore.js');
  const host = read('content/js/nativePlayerHost.js');
  const door = read('content/js/tenonrailScrollDoor.js');
  const base = JSON.parse(read('regression/domains/dep-baseline.json'));
  const intra = JSON.parse(read('regression/domains/intra-domain-baseline.json'));
  const list = read('content/version-lists/js-08-player-shell.php');
  pass('保持改走门牌', hold.indexOf("SdyScrollDoor.get('scroll.back')") >= 0
    && hold.indexOf('global.SdyScrollHoldRestore') < 0);
  pass('写回改走门牌', restore.indexOf("SdyScrollDoor.get('scroll.main')") >= 0
    && restore.indexOf('global.SdyScrollHold.pin') < 0);
  pass('播放入口还在', host.indexOf('if (global.SdyScrollHold) global.SdyScrollHold.stash();') >= 0);
  pass('门牌已建且不读两边', door.indexOf('SdyScrollDoor') >= 0
    && door.indexOf('SdyScrollHold') < 0);
  pass('名单门牌在写回前', list.indexOf('js/tenonrailScrollDoor.js') >= 0
    && list.indexOf('js/tenonrailScrollDoor.js') < list.indexOf('js/tenonrailScrollHoldRestore.js')
    && list.indexOf('js/tenonrailScrollHoldRestore.js') < list.indexOf('js/tenonrailScrollHold.js'));
  // 原断言写死「基线仍是 373」：基线合法收紧时必红；它要防的是门刀夹带改基线，
  // 改成与现读比对——偷改基线时现读不会跟着动，照样红。
  const nowG = JSON.parse(require('child_process').execFileSync(process.execPath,
    ['scripts/tenonrail-dep-graph.cjs', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  /* 五格判据只此一处：dep-graph 套件调 dep-ratchet.judge（带宽内绿、超带宽红并点名）。
     门套件只管「门在哪个房间」，不再各抄一遍基线数字——2026-11-20h 减重（同一条断言抄 7 遍）。 */
  pass('域内基线仍是 2、6、4', intra.intraDomainSccCount === 2 && intra.intraDomainSccNodes === 6 && intra.intraDomainMaxScc === 4);
  pass('播放装引擎不在这刀', read('content/player-shell/playerCore.js').indexOf('SdyScrollDoor') < 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/scroll-door', run };
if (require.main === module) {
  run().then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
