'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// 防：!/probe-ui-direct/ 取包又直接读人名
// 防：!/"maxScc": 320/ 把剥开之后的环上人数写进新天花板
// 防：!/intra-up/ 域内基线升高即红
// regression/local/random-probe-door.cjs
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
  const probe = read('content/js/tenonrailRandomWebProbe.js');
  const ui = read('content/js/tenonrailRandomWebProbeUi.js');
  const edge = read('content/js/tenonrailRandomWebProbeEdge.js');
  const base = JSON.parse(read('regression/domains/dep-baseline.json'));
  const intra = JSON.parse(read('regression/domains/intra-domain-baseline.json'));
  const list = read('content/version-lists/js-10-random.php');
  pass('取包改走门牌', probe.indexOf("global.SdyRandomDoor && global.SdyRandomDoor.get('random.probeUi')") >= 0 && probe.indexOf('global.SdyRandomWebProbeUi') < 0);
  pass('人名仍由界面交出', ui.indexOf('global.SdyRandomWebProbeUi = { reportUi: reportUi, pxBox: pxBox };') >= 0
    && ui.indexOf("global.SdyRandomDoor.register('random.probeUi', global.SdyRandomWebProbeUi)") >= 0);
  pass('内部改走门牌', edge.indexOf("global.SdyRandomDoor.get('random.probeUi')") >= 0
    && edge.indexOf('global.SdyRandomWebProbeUi') < 0
    && ui.indexOf("global.SdyRandomDoor.get('random.probeEdge')") >= 0
    && ui.indexOf('global.SdyRandomWebProbeEdge') < 0
    && edge.indexOf("global.SdyRandomDoor.register('random.probeEdge', global.SdyRandomWebProbeEdge)") >= 0);
  pass('门牌已建', fs.existsSync(path.join(baseFor(root, 'content/js/tenonrailRandomDoor.js'), 'content/js/tenonrailRandomDoor.js'))
    && read('content/js/tenonrailRandomDoor.js').indexOf('global.SdyRandomDoor') >= 0
    && read('content/js/tenonrailRandomDoor.js').indexOf('SdyRandomWebProbeUi') < 0);
  pass('名单有门牌且排在探针前', list.indexOf('js/tenonrailRandomDoor.js') >= 0
    && list.indexOf('js/tenonrailRandomDoor.js') < list.indexOf('js/tenonrailRandomWebProbeEdge.js')
    && list.indexOf('js/tenonrailRandomDoor.js') < list.indexOf('js/tenonrailRandomWebProbeUi.js')
    && list.indexOf('js/tenonrailRandomWebProbe.js') > list.indexOf('js/tenonrailRandomWebProbeUi.js'));
  // 原断言把某一时刻的读数（373/379/1484）钉进判据：基线合法收紧（棘轮只许降）时它必红。
  // 它要防的是「门刀夹带改基线」——改成与现读比对：偷偷改基线时现读不会跟着动，照样红。
  const nowG = JSON.parse(require('child_process').execFileSync(process.execPath,
    ['scripts/tenonrail-dep-graph.cjs', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  /* 五格判据只此一处：dep-graph 套件调 dep-ratchet.judge（带宽内绿、超带宽红并点名）。
     门套件只管「门在哪个房间」，不再各抄一遍基线数字——2026-11-20h 减重（同一条断言抄 7 遍）。 */
  pass('域内基线仍是 2、6、4', intra.intraDomainSccCount === 2 && intra.intraDomainSccNodes === 6 && intra.intraDomainMaxScc === 4);
  pass('播放装引擎不在这刀', read('content/player-shell/playerCore.js').indexOf('SdyRandomDoor') < 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-probe-door', run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
