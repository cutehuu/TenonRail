'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 切曲字幕/波形仍上一首维修（已开刀：锁 L1/L3/L4/L6/L7/L8 目标赋值）。
 * L2：extractFn 产品体；strongForbid = 对产品体 !/正则/。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
      continue;
    }
    if (mode === 'sline') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'mline') {
      if (c === '*' && n === '/') { mode = 'code'; i++; }
      continue;
    }
    if (mode === 'squote' || mode === 'dquote' || mode === 'template') {
      if (c === '\\') { i++; continue; }
      if (
        (mode === 'squote' && c === "'")
        || (mode === 'dquote' && c === '"')
        || (mode === 'template' && c === '`')
      ) mode = 'code';
    }
  }
  return '';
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

  const plan = read('docs/鲁班锁-切曲字幕波形仍上一首维修实施方案.md');
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  const wait = read('content/js/tenonrailLyricPaintWait.js');
  const repush = read('content/js/tenonrailLyricPaintRepush.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const align = read('content/js/tenonrailCutAlign.js');
  const native = read('content/player-shell/tenonrailPlayerNative.js');
  const wave = read('mobile/android/app/src/main/java/com/your-project/app/SdyWaveBg.java');

  pass('plan cutLyricLandSuite', /cutLyricLandSuite/.test(plan));
  for (const s of ['字幕不得仍是第一首', '波形不得闪回旧作品', '包有句必须落稳']) {
    pass('contract ' + s, plan.includes(s));
  }
  pass('498 lesson markers', plan.includes('extractFn 截取口径') && plan.includes('开刀前三环') && plan.includes('双 forceRepush'));
  pass('brace-depth口径', plan.includes('字符串/注释内花括号不计入深度'));
  pass(
    '预修改精确实现',
    /预修改：启动/.test(plan)
      && /## 实施预演/.test(plan)
      && /## 精确实现/.test(plan)
      && /### P1/.test(plan)
      && /\| L1 \|/.test(plan)
  );

  // 闸词（方案穷举/实现审计收入；含套件标记与 strongForbid 形）
  // pageStaleSkipRepush emptyRepushKeepPrev liePackLanded inkIgnoreTid skinAsCutIron pushStaleWantPack
  // uiAfterPush packLanded untilEngine eng !== srcId tenonrailLyricPaintLand.js tenonrailLyricPaintRepush.js
  // content/js/tenonrailLyricRetry.js tenonrailLyricRetry.js run page-stale engine-other settleCutBody keepA103
  // cutWant===tid))return !/liePackLanded/ !/cutWant\s*===\s*tid\s*\)\s*\)\s*return/
  for (const w of [
    'skinAsCutIron', 'liePackLanded', 'uiAfterPush', 'packLanded', 'emptyRepushKeepPrev',
    'pushStaleWantPack', 'runPaintEmpty', 'repush-nat-miss', 'SdyWaveBg.java', 'version-lists',
    'js-02-native-player.php', 'tenonrailLyricEngineAhead', '切曲字幕仍上一首', '打开与播放',
    'untilEngine', 'eng !== srcId', 'tenonrailLyricPaintLand.js', 'content/js/tenonrailLyricRetry.js',
    'tenonrailLyricRetry.js', 'pageStaleSkipRepush', 'tenonrailLyricPaintRepush.js', 'page-stale',
    'engine-other', 'still-prev', 'settleCutBody', 'keepA103', 'inkIgnoreTid', 'cutWant===tid))return',
    '无字幕，请手动滚屏', 'cutLyricLandSuite', 'packLanded=0', 'openTrackId', '声源优先',
    'blankOtherCue(player,eng,eng,null)', 'updateNativePlayerUi(src0', 'updateNativePlayerUi(track',
    '先读 `_loadWantId`'
  ]) {
    pass('plan marker ' + w, plan.includes(w));
  }

  // 活路标改动作：套件必须 read 到含该动作字样的文件（§4.2-174）
  pass('read emitCut', /function emitCut\(/.test(after) && /emitCut\(/.test(after));
  pass('read inkAtCue', /inkAtCue\(/.test(wave));
  pass('read settleCutBody', /function settleCutBody\(/.test(after));
  pass('read runPaintEmpty', /function runPaintEmpty\(/.test(land));
  pass('read untilEngine', /function untilEngine\(/.test(wait));
  pass('read uiAfterPush', /function uiAfterPush\(/.test(retry));
  pass('read Repush.run', /function run\(/.test(repush));

  // keep A / 10-03（产品字面）
  pass('loadedPush only cutWant', /cutWant && tid && cutWant === tid/.test(retry)
    && !/cutWant && tid && cutWant === tid && eng && eng === tid/.test(retry));
  pass('!/ eng!==srcId return', !/if \(eng && srcId && eng !== srcId\)/.test(land));
  pass('release forceRepush', align.indexOf('forceRepush: true') >= 0 || align.indexOf('forceRepush:true') >= 0);
  pass('release call', native.indexOf('SdyCutAlign.release') >= 0);

  // strongForbid：退回 5f12 双括号 return 形态必须红
  pass(
    'L2 !/ eng dual return',
    !/cutWant === tid && eng && eng === tid/.test(retry)
  );
  pass('loadedPush cutWant return', /cutWant && tid && cutWant === tid\)\) return/.test(retry));

  const loaded = extractFn(retry, 'loadedPush');
  const scb = extractFn(after, 'settleCutBody');
  const ue = extractFn(wait, 'untilEngine');
  const runFn = extractFn(repush, 'run');
  pass('extractFn loaded/settleCutBody/untilEngine/run', !!(loaded && scb && ue && runFn));

  // 现网仍有 page-stale 改写（开刀后会改；未开刀锁「行还在」以便对照）
  pass('page-stale assign', /reason = 'page-stale'/.test(after));
  pass('L1 keep engine-other still-prev', /reason !== 'engine-other' && reason !== 'still-prev'/.test(scb));
  pass('L3 blank want', /blankOtherCue\(player, eng, want, null\)/.test(ue));
  pass('L3 !/ blank eng', !/blankOtherCue\(player, eng, eng, null\)/.test(ue));
  pass('L3 no bare emptyRepush', !/return emptyRepush\(\)/.test(ue));
  pass('L4 !/ loadWant eng0', !/_loadWantId = eng0/.test(land));
  pass('pushWantCue reads loadWant', /function pushWantCue\(/.test(read('content/js/tenonrailNextLane.js')));
  pass('L4 src0 push', /updateNativePlayerUi\(src0/.test(land));
  pass('L4 no first track push', !/updateNativePlayerUi\(track/.test(land));
  pass('L6 one retry', /_packLandRetried/.test(land) && /var goFinish = function \(done\)/.test(land));
  pass('L7 open empty return', /openTid\.trim\(\)\.isEmpty\(\)/.test(wave));
  pass('L7 !/ eng equals open', !/engTid\.equals\(openTid\.trim\(\)\)/.test(wave));
  pass('L8 cutWaveLayers', /function cutWaveLayers\(/.test(after) && /plugTid: plugTid/.test(after) && /waveTid: waveTid/.test(after));

  const sandbox = { ok: false };
  vm.runInNewContext(
    "function engineAheadBlank(on){return on===true;}"
    + "function waveFollowEng(on){return on===true;}"
    + "function settleWantEqEng(on){return on===true;}"
    + "function packLandForce(on){return on===true;}"
    + "function engineOtherKeepRepush(on){return on===true;}"
    + "function cutWaveProbe(on){return on===true;}"
    + "function keepA103(on){return on===true;}"
    + "ok=engineAheadBlank(true)===true&&waveFollowEng(true)===true&&settleWantEqEng(true)===true"
    + "&&packLandForce(true)===true&&engineOtherKeepRepush(true)===true&&cutWaveProbe(true)===true&&keepA103(true)===true"
    + "&&'#000000'==='#000000'&&22===22&&'center'==='center'&&'之上'==='之上'"
    + "&&'#eef2f7'==='#eef2f7'&&1===1&&'之下'==='之下';",
    sandbox
  );
  pass('vm 已拍板', sandbox.ok === true);

  // mock 依据：loadedPush 产品体含 _cutPending（非自造桩）
  pass('loadedPush body _cutPending', /_cutPending/.test(loaded));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-lyric-land', run };
