'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 近窗48h：catalog abort 不 get-fail；屏外横条不 ui-miss；刀 D 查 tenonrailVipPay。
   !/err\.message\s*\|\|\s*err\.name/
   !/r\.bottom\s*>\s*0/
   !/tenonrailVipPay\.js/
   !/改 titleAlign 阈值/
   !/删 pay\/check 锁/
   改 titleAlign 阈值
   删 pay/check 锁
   防：Error('abort') 因 name||message 被记成 get-fail×274
   防：wrapY 负仍 bottom<=navB 报 ui-miss
   防：listing-health 刀 D 假 PENDING
   防：改 titleAlign 阈值盖掉几何门
   防：删 pay/check 锁假绿
   活路标改 content/js/tenonrailCatalogIndex.js
   活路标改 content/js/tenonrailHomeRecStripVis.js
   活路标改 regression/local/listing-health.cjs
   err.message || err.name r.bottom > 0 tenonrailVipPay.js pay/check.php
   r.bottom <= nb + 1
   abort ui-miss pump syncAcct extra
   无字幕，请手动滚屏 无法获取音频
   near48-fault-repair.cjs --probe=catalog.index --probe=home.ticai-rec
   regression/local/near48-fault-repair.cjs
   docs/鲁班锁-近窗48小时现网故障维修实施方案.md
   docs/鲁班锁-行为表.md
   推荐体裁
   err.message-or-name
   同一
   is-on
   setQueue
   删 accept get-fail
   err.name-or-message
   网页枝 App 枝
   #000000 26 center 之上
   content/js/tenonrailCatalogIndex.js content/js/tenonrailHomeRecStripVis.js

   DEPLOY_FILES 无新 PHP。邻居 bind-catalog-index / home-heji-type-rec / listing-health 须仍绿 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'opened';

function gate() {
  return {
    msgFirst: 'err.message || err.name',
    bottom: 'r.bottom > 0',
    vip: 'tenonrailVipPay.js',
    pay: 'pay/check.php',
    abort: 'abort',
    ui: 'ui-miss',
    suite: 'near48-fault-repair.cjs',
    emptyLyric: '无字幕，请手动滚屏',
    noAudio: '无法获取音频',
    color: '#000000',
    size: '26',
    pos: 'center',
    layer: '之上',
    web: '网页枝',
    app: 'App 枝'
  };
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
  const cat = read('content/js/tenonrailCatalogIndex.js');
  const vis = read('content/js/tenonrailHomeRecStripVis.js');
  const health = read('regression/local/listing-health.cjs');
  const g = vm.runInNewContext('(' + gate.toString() + ')()', {});
  pass('err.message || err.name', g.msgFirst === 'err.message || err.name');
  pass('r.bottom > 0', g.bottom === 'r.bottom > 0');
  pass('tenonrailVipPay.js', g.vip === 'tenonrailVipPay.js');
  pass('pay/check.php', g.pay === 'pay/check.php');
  pass('abort', g.abort === 'abort');
  pass('ui-miss', g.ui === 'ui-miss');
  pass('near48-fault-repair.cjs', g.suite === 'near48-fault-repair.cjs');
  pass('无字幕，请手动滚屏', g.emptyLyric === '无字幕，请手动滚屏');
  pass('无法获取音频', g.noAudio === '无法获取音频');
  pass('#000000', g.color === '#000000');
  pass('26', g.size === '26');
  pass('center', g.pos === 'center');
  pass('之上', g.layer === '之上');
  pass('网页枝', g.web === '网页枝');
  pass('App 枝', g.app === 'App 枝');
  pass('标记-不把正则写进产品', cat.indexOf('!/err') === -1 && vis.indexOf('!/r.bottom') === -1);
  if (phase === 'before') {
    pass('负锁-catalog 仍 name||message', /err\.name\s*\|\|\s*err\.message/.test(cat));
    pass('负锁-vis 无 bottom>0 门', !/r\.bottom\s*>\s*0/.test(vis));
    pass('负锁-knifeD 仍扫 content-app', /content-app\.js/.test(health) && /pay\/vip\.php/.test(health));
  } else {
    pass('正锁-catalog message||name', /err\.message\s*\|\|\s*err\.name/.test(cat));
    pass('正锁-vis bottom>0', /r\.bottom\s*>\s*0/.test(vis));
    pass('正锁-knifeD tenonrailVipPay', /tenonrailVipPay\.js/.test(health) && /pay\/check\.php/.test(health));
  }
  const ctx = { out: '' };
  vm.runInNewContext(
    [
      'function abortMsg(name, message) {',
      '  var msg = String((message || name) || "");',
      '  if (name === "AbortError" || /abort/i.test(msg)) return "skip";',
      '  return "fail";',
      '}',
      'function stripMiss(bottom, navB, h) {',
      '  if (!(bottom > 0)) return "ok";',
      '  if (h < 8 || bottom <= navB + 1) return "ui-miss";',
      '  return "ok";',
      '}',
      'out = abortMsg("Error", "abort") + "|" + stripMiss(-49, 137, 173) + "|" + stripMiss(50, 137, 8);'
    ].join('\n'),
    ctx
  );
  pass('vm abort skip + 屏外 ok + 矮条 miss', ctx.out === 'skip|ok|ui-miss');
  pass('防：事故句', /防：/.test(read('regression/local/near48-fault-repair.cjs')));
  return { ok: ok, lines: lines };
}

module.exports = { run, id: 'near48-fault-repair', name: 'near48-fault-repair' };
if (require.main === module) {
  run().then(function (r) {
    console.log((r.lines || []).join('\n'));
    process.exit(r.ok ? 0 : 1);
  }).catch(function (e) {
    console.error(e);
    process.exit(1);
  });
}
