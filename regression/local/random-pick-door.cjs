'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// 防：!/pick-direct/ 云端、快照、原生仍直接读自选，这刀还没落
// 防：!/"maxScc": 320/ 把剥开之后的环上人数写进新天花板
// 防：!/intra-up/ 域内基线升高即红
// 防：!/release-moved/ 关自选那一行不许挪
// regression/local/random-pick-door.cjs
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
  const cloud = read('content/js/tenonrailRandomPickCloud.js');
  const snap = read('content/js/tenonrailRandomPickSnap.js');
  const native = read('content/js/tenonrailRandomPickNative.js');
  const pick = read('content/js/tenonrailRandomPick.js');
  const apply = read('content/js/tenonrailRandomPickApply.js');
  const base = JSON.parse(read('regression/domains/dep-baseline.json'));
  const intra = JSON.parse(read('regression/domains/intra-domain-baseline.json'));
  const list = read('content/version-lists/js-10-random.php');
  pass('云端改走门牌', cloud.indexOf("SdyRandomPickDoor.get('pick.main')") >= 0
    && cloud.indexOf('var P = global.SdyRandomPick;') < 0);
  pass('快照改走门牌', snap.indexOf("SdyRandomPickDoor.get('pick.main')") >= 0
    && snap.indexOf('var pick = global.SdyRandomPick;') < 0);
  pass('原生改走门牌', native.indexOf("SdyRandomPickDoor.get('pick.main')") >= 0
    && native.indexOf('var Pick = global.SdyRandomPick;') < 0);
  const door = read('content/js/tenonrailRandomPickDoor.js');
  pass('门牌已建且不读自选', door.indexOf('SdyRandomPickDoor') >= 0
    && door.split('SdyRandomPickDoor').join('').indexOf('SdyRandomPick') < 0);
  pass('名单门牌在自选前', list.indexOf('js/tenonrailRandomPickDoor.js') >= 0
    && list.indexOf('js/tenonrailRandomPickDoor.js') < list.indexOf('js/tenonrailRandomPick.js')
    && list.indexOf('js/tenonrailRandomPickPin.js') < list.indexOf('js/tenonrailRandomPick.js'));
  // 原断言把某一时刻的读数（373/379/1484）钉进判据：基线合法收紧（棘轮只许降）时它必红。
  // 它要防的是「门刀夹带改基线」——改成与现读比对：偷偷改基线时现读不会跟着动，照样红。
  const nowG = JSON.parse(require('child_process').execFileSync(process.execPath,
    ['scripts/tenonrail-dep-graph.cjs', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  /* 五格判据只此一处：dep-graph 套件调 dep-ratchet.judge（带宽内绿、超带宽红并点名）。
     门套件只管「门在哪个房间」，不再各抄一遍基线数字——2026-11-20h 减重（同一条断言抄 7 遍）。 */
  pass('域内基线仍是 2、6、4', intra.intraDomainSccCount === 2 && intra.intraDomainSccNodes === 6 && intra.intraDomainMaxScc === 4);
  pass('关自选那一行还在', native.indexOf('if (global.SdyRandomPickApply) global.SdyRandomPickApply.run();') >= 0
    && pick.indexOf('SdyRandomPickCloud.save') >= 0
    && pick.indexOf('SdyRandomPickNative.releaseSheet') >= 0
    && apply.indexOf('SdyRandomPickSnap.takeChanged()') >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/random-pick-door', run };
if (require.main === module) {
  run().then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
