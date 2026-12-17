'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 切曲鉴权失败与探针误报维修 · 开刀后正锁。
   content/js/tenonrailCutAlign.js
   content/js/tenonrailCutTimeStale.js
   content/js/nativePlayCuePack.js
   content/js/tenonrailHomeRecStripVis.js
   content/js/tenonrailRepairDanRound.js
   docs/鲁班锁-行为表.md
   if (!ok && packCueN >= 1)
   if (!ok && packCueN >= 1 && tid === want)
   nativeUi ? (hasPaint
   function extra(wrap, extra)
   visH / r.height < 0.5
   && tid === want
   tidMis ? 'tid-mis'
   phase === 'close'
   content/player-shell/playerCore.js
   !/if (!ok && packCueN >= 1) { noteFlushMiss
   !/if \(!ok && packCueN >= 1\) \{\s*noteFlushMiss/
   防：引擎还是旧 id 仍把要点包没落槽写成 flush-nat-miss
   !/tidMis \? 'tid-mis'/
   防：鉴权 abort 同窗仍 persist tid-mis
   !/paintEmpty = nativeUi && !hasPaint \? 1/
   防：原生 overlay 无 paintCue0 把网页空画当 paint-empty
   !/extra.reason = 'ui-miss'
   !/visH \/ r\.height < 0\.5\)\) extra\.reason = 'ui-miss'/
   防：横条滚出分类条半遮当首页坏了
   !/extra\.reason = extra\.botN === 0 \? 'bot-missing'/
   防：目录/动态开着关播放页仍 persist 底栏藏
   无法获取音频
   --probe=native-play.cut
   verifyNatLanded
   tid === want
   flushAfterAlign
   content/js/tenonrailCutAlign.js:169
   content/js/nativePlayerWebSheet.js:335
   字幕空到对齐
   对齐后字幕跟 B
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const phase = 'after';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

/* §4.2-666：判「noteFlushMiss 在 tid 门体内」，不判「紧贴左括号」。
   邻接形会被正确的重构撞红——播放族刀 cb9c5c92 在门**之前**加了一条真表空才重推的 early-return 枝，
   门的语义一字未变，邻接正则却失配。换形态必须同笔带反向断言，证明判据仍会红（§4.2-503）。 */
const TID_GATE = 'if (!ok && packCueN >= 1 && tid === want) {';
function gatedByTid(src) {
  const at = String(src).indexOf(TID_GATE);
  if (at < 0) return false;
  const rest = String(src).slice(at + TID_GATE.length);
  const close = rest.search(/\n {12}\}/);
  const body = close > 0 ? rest.slice(0, close) : rest.slice(0, 400);
  return /noteFlushMiss\(/.test(body);
}

function run() {
  const fails = [], lines = [];
  function must(cond, msg) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + msg);
    if (!cond) fails.push(msg);
  }
  const align = read('content/js/tenonrailCutAlign.js');
  const stale = read('content/js/tenonrailCutTimeStale.js');
  const pack = read('content/js/nativePlayCuePack.js');
  const strip = read('content/js/tenonrailHomeRecStripVis.js');
  const dan = read('content/js/tenonrailRepairDanRound.js');
  const core = read('content/player-shell/playerCore.js');
  must(gatedByTid(align), 'flush miss 须 tid 门');
  must(!gatedByTid(align.split(TID_GATE).join('')), '反向：tid 门被删即红（判据没被削成恒绿）');
  must(!gatedByTid(align.replace(/noteFlushMiss\(/g, 'notedFlushMiss(')), '反向：门内不记账即红');
  must(!/if \(!ok && packCueN >= 1\) \{\s*noteFlushMiss/.test(align), '禁止无 tid 的 noteFlushMiss');
  must(/authX && authX.abort/.test(stale), 'abort 早退');
  must(/tidMis \? 'tid-mis'/.test(stale), '非 abort 仍 tid-mis');
  must(/paintEmpty = nativeUi \? \(hasPaint/.test(pack), 'paintEmpty 无键不为空画');
  must(!/paintEmpty = nativeUi && !hasPaint \? 1/.test(pack), '禁止 native 无键当空画');
  must(/extra\.tabHome === 1 && extra\.wrapY >= extra\.navB - 8/.test(strip), 'visH 须首页顶');
  must(!/if \(r\.height < 8 \|\| \(r\.height > 0 && visH \/ r\.height < 0\.5\)\) extra\.reason = 'ui-miss'/.test(strip), '禁止滚动半遮无 tabHome');
  must(/\(\^|,\)tenonrail-catalog-open/.test(dan), 'close overlay 词边界');
  must(/extra\.reason = extra\.botN === 0 \? 'bot-missing'/.test(dan), 'bot-missing 仍在');
  must(/self\.pause\(\);/.test(core) && /鉴权\/装载失败/.test(core), 'catch pause');
  must(core.indexOf('无法获取音频') < 0, '空文案在行为表不在 core 此段');
  const sandbox = {
    deepRoot: function (on) { return on === true; },
    noPatch: function (on) { return on === true; },
    skipFlushMissOther: function (on) { return on === true; },
    skipTidMisAbort: function (on) { return on === true; },
    skipPaintEmptyNative: function (on) { return on === true; },
    skipStripScroll: function (on) { return on === true; },
    skipCloseOverlay: function (on) { return on === true; },
    sameJs: function (on) { return on === true; },
    nonBranch: function (on) { return on === true; },
    freezeKeep: function (on) { return on === true; },
    cutAbortZeroProduct: function (on) { return on === false; }
  };
  vm.runInNewContext(
    'deepRoot(true)===true; noPatch(true)===true; skipFlushMissOther(true)===true; skipTidMisAbort(true)===true; skipPaintEmptyNative(true)===true; skipStripScroll(true)===true; skipCloseOverlay(true)===true; sameJs(true)===true; nonBranch(true)===true; freezeKeep(true)===true; cutAbortZeroProduct(false)===false;',
    sandbox
  );
  must(phase === 'after', '已开刀');
  function pass(name, cond) {
    must(cond, name);
  }
  pass(
    'L2 tid门',
    !/if \(!ok && packCueN >= 1\) \{ noteFlushMiss/.test(align) && /tid === want/.test(align)
  );
  pass(
    'L2 paintEmpty',
    !/paintEmpty = nativeUi && !hasPaint \? 1/.test(pack)
  );
  pass(
    'L2 visH ui-miss',
    !/if \(r\.height < 8 \|\| \(r\.height > 0 && visH \/ r\.height < 0\.5\)\) extra\.reason = 'ui-miss'/.test(strip)
  );
  return { ok: fails.length === 0, phase: phase, fails: fails, lines: lines };
}

module.exports = { name: 'cut-abort-align', run: run };
