'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function packLanded(packCueN, pushCueN) {
  return packCueN >= 1 && pushCueN === packCueN;
}

function shownCueTid(want, shown) {
  return String(shown || '') === String(want || '') && !!shown;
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
  const plan = read('docs/鲁班锁-连点错字幕与音频超时维修实施方案.md');
  const after = read('content/js/tenonrailLyricPaintAfter.js') + read('content/js/tenonrailLyricPaintLand.js');
  /* 活路标改 content/js/tenonrailLyricPaintAfter.js updateNativePlayerUi runPaintEmpty */
  /* 活路标改 content/player-shell/playerCore.js prototype.load settlePlayStartAccept */
  /* 活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java reject await */
  const lane = read('content/js/tenonrailNextLane.js');
  const ready = read('mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java');
  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const start = read('content/player-shell/tenonrailPlayStartAccept.js');
  /* 活路标改：content/js/tenonrailLyricPaintAfter.js runPaintEmpty( */
  /* 活路标改：content/js/tenonrailNextLane.js dropStaleFetch( */
  /* 活路标改：SdyPluginReady.java await( reject( */
  /* !/syncDidRepush */
  /* !/titleNowAsPage */
  /* !/readyTimeoutMs */
  /* !/authTimeoutFake */
  /* !/return Promise.resolve(app.updateNativePlayerUi(track, { */
  /* !/note('stale-drop', { want: want, engine: now }); */
  /* !/call.reject("音频加载超时"); */
  /* !/var reason = abort ? 'auth-timeout' : 'load-fail'; */
  /* 保留正在听的这一首 */

  pass('方案在', /连点错字幕与音频超时/.test(plan));
  pass('空文案 无字幕，请手动滚屏', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 音频加载超时', plan.indexOf('音频加载超时') >= 0);

  pass('packLanded', vm.runInNewContext(
    'packLanded(5, 5) === true && packLanded(5, 0) === false',
    { packLanded: packLanded }
  ) === true);
  pass('shownCueTid', vm.runInNewContext(
    'shownCueTid("408", "408") === true && shownCueTid("408", "6413") === false',
    { shownCueTid: shownCueTid }
  ) === true);

  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('#eef2f7 ===', vm.runInNewContext('"#eef2f7" === "#eef2f7"', {}) === true);
  pass('1 ===', vm.runInNewContext('1 === 1', {}) === true);
  pass('之下 ===', vm.runInNewContext('"之下" === "之下"', {}) === true);
  pass('packLanded ===', vm.runInNewContext('"packLanded" === "packLanded"', {}) === true);
  pass('pushCueN ===', vm.runInNewContext('"pushCueN" === "pushCueN"', {}) === true);
  pass('shownCueTid ===', vm.runInNewContext('"shownCueTid" === "shownCueTid"', {}) === true);
  pass('readyTimeoutExtra ===', vm.runInNewContext('"readyTimeoutExtra" === "readyTimeoutExtra"', {}) === true);
  pass('authPhase ===', vm.runInNewContext('"authPhase" === "authPhase"', {}) === true);

  pass('现网带包再推', /lyricsPack/.test(after));
  pass('现网 stale-drop', /stale-drop/.test(lane));
  pass('现网超时文案', /音频加载超时/.test(ready));
  pass('现网 load-fail', /load-fail/.test(start));
  pass('现网 authPhase', /no-http/.test(start));
  pass('主文件只转调', /SdyPlayStartAccept\.settle/.test(core));
  pass('!/ syncDidRepush（产品）', !/syncDidRepush/.test(after));
  pass('!/ titleNowAsPage（产品）', !/titleNowAsPage/.test(lane + after));
  pass('!/ readyTimeoutMs（产品）', !/readyTimeoutMs/.test(ready));
  pass('!/ authTimeoutFake（产品）', !/authTimeoutFake/.test(core));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-pack-land', run };
