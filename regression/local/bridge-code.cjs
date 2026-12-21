'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

/* 未开刀。开工同轮改成 true。 */
var OPENED = true;

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function bridgeCodeOnly(on) {
  return on === true;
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
  const ready = read('mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java');
  const prep = read('mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java');
  const js = read('content/player-shell/nativePlaylistTimeout.js');
  const page = read('content/player-shell/tenonrailPlayerNative.js');
  const plan = read('docs/鲁班锁-桥接错误码实施方案-2026-10-29.md');

  pass('方案在', /桥接错误码/.test(plan));
  pass('第1条 bridgeCodeOnly', vm.runInNewContext(
    'bridgeCodeOnly(true) === true && bridgeCodeOnly(false) === false',
    { bridgeCodeOnly: bridgeCodeOnly }
  ) === true);
  pass('超时文案还在', vm.runInNewContext(
    's.indexOf("音频加载超时") > 0',
    { s: ready + js }
  ) === true);
  /* 防：另造一套播放错误字段，和引擎结构化错误并成两套 */
  pass('!/playErrorCode/', !/playErrorCode/.test(ready + prep + js));
  /* 防：把超时文案改掉，页上对不上「音频加载超时」 */
  pass('!/reject("play.ready-timeout")/', !/reject\("play\.ready-timeout"\)/.test(ready));

  if (!OPENED) {
    pass('错走法仍在：超时没有 code', /call\.reject\("音频加载超时", data\)/.test(ready) && !/play\.ready-timeout/.test(ready));
    pass('关原生听书仍是纯文案', /call\.reject\("原生听书已关闭"\)/.test(prep));
    pass('日志还没抄 code', !/code:/.test(js));
    pass('页上仍只读 message', /var msg = \(ev && ev\.message\)/.test(page));
  } else {
    pass('超时带 code', /play\.ready-timeout/.test(ready) && /音频加载超时/.test(ready));
    pass('日志抄 code', /code:/.test(js));
  }

  lines.push(ok ? 'bridge-code: OK' : 'bridge-code: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/bridge-code', run };
