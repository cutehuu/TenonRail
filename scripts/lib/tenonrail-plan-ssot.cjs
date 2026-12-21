'use strict';

/**
 * 写方案先认唯一真相源（规范 §4.2-501 · 文档≥2026-10-08a）。
 * 不给方案加新节。旧方案不追溯。
 * 屏上同一状态的目标列只许留下一个写入。已经有两个的，方案里必须删掉其中一个。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const ENG_WRITE = /_loadWantId = eng0|blankOtherCue\(player, eng, eng, null\)|engTid\.equals\(openTid\.trim\(\)\)|跟引擎/;
const CLICK_WRITE = /_cutNextId|blankOtherCue\(player, eng, want, null\)|跟要点/;
const SCREEN_WRITE = /_loadWantId|openTrackId|blankOtherCue|inkAtCue|syncFromTrack|engTid\.equals/;

function needsSsot(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10);
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'a';
}

function needsSsotField(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10);
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'b';
}

function needsSsotModule(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10);
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'c';
}

function columnJoin(sec, headerRe) {
  const lines = String(sec || '').split(/\r?\n/).filter(function (ln) {
    return /^\|/.test(ln) && !/\|\s*-+\s*\|/.test(ln);
  });
  if (!lines.length) return '';
  const head = lines[0].split('|');
  let idx = -1;
  head.forEach(function (cell, i) {
    if (headerRe.test(cell)) idx = i;
  });
  if (idx < 0) return '';
  return lines.slice(1).map(function (ln) {
    return ln.split('|')[idx] || '';
  }).join('\n');
}

function goalText(md) {
  const exact = extractSection(md, /精确实现/) || '';
  const how = extractSection(md, /实现细节/) || '';
  return columnJoin(exact, /目标/) + '\n' + columnJoin(how, /要改/);
}

function checkSsot(md, fails) {
  if (!needsSsot(planDocVer(md))) return;
  const src = String(md || '');
  if (!/唯一真相源/.test(src)) {
    fails.push('写方案必须先识别是否涉及唯一真相源；不涉及也要写「不涉及唯一真相源」（规范 §4.2-501）');
    return;
  }
  const goal = goalText(src);
  if (/不涉及唯一真相源/.test(src)) {
    if (SCREEN_WRITE.test(goal)) {
      fails.push('方案在改屏上曲目归属，不能写不涉及唯一真相源（规范 §4.2-501）');
    }
    return;
  }
  if (!/唯一写入/.test(src)) {
    fails.push('涉及唯一真相源必须写明唯一写入是哪一次赋值（规范 §4.2-501）');
  }
  if (ENG_WRITE.test(goal) && CLICK_WRITE.test(goal)) {
    fails.push('屏上同一状态的目标列留下两个写入，必须删掉其中一个（规范 §4.2-501）');
  }
  if (needsSsotField(planDocVer(src))) {
    if (!/唯一真相字段/.test(src)) {
      fails.push('涉及唯一真相源必须点名唯一真相字段（规范 §4.2-501）');
    }
    if (!/lyric-display-ssot/.test(src)) {
      fails.push('涉及唯一真相源必须写上 L3 套件 lyric-display-ssot（规范 §4.2-501）');
    }
  }
  if (needsSsotModule(planDocVer(src)) && !/不新开模块|新开模块/.test(src)) {
    fails.push('涉及唯一真相源必须写「不新开模块」并点名复用字段，或写明新开的那一个模块（规范 §4.2-501）');
  }
}

function selfTest() {
  const out = [];
  function one(name, md, pred) {
    const fails = [];
    checkSsot(md, fails);
    if (!pred(fails)) out.push(name + '：' + fails.join(' | '));
  }
  one('旧方案不追溯', '文档版本：2026-10-07zf\n只改字号\n', function (f) { return f.length === 0; });
  one('新方案缺识别', '文档版本：2026-10-08b\n只改字号\n', function (f) {
    return f.some(function (x) { return /唯一真相源/.test(x); });
  });
  one('不涉及且不改归属', '文档版本：2026-10-08b\n不涉及唯一真相源。只改字号。\n', function (f) {
    return f.length === 0;
  });
  one('假称不涉及', '文档版本：2026-10-08b\n不涉及唯一真相源。\n## 精确实现\n| 目标 |\n|---|---|\n| `blankOtherCue(player, eng, want, null)` |\n', function (f) {
    return f.some(function (x) { return /不能写不涉及/.test(x); });
  });
  one('没写唯一写入', '文档版本：2026-10-08b\n唯一真相源是点击。\n', function (f) {
    return f.some(function (x) { return /唯一写入/.test(x); });
  });
  one('两个写入都留在目标', '文档版本：2026-10-08b\n唯一真相源。唯一写入 content/js/tenonrailLoadCut.js:23。\n## 精确实现\n| 目标 |\n|---|---|\n| `_loadWantId = eng0` 与 `blankOtherCue(player, eng, want, null)` |\n', function (f) {
    return f.some(function (x) { return /两个写入/.test(x); });
  });
  one('08a 只留一个写入', '文档版本：2026-10-08a\n唯一真相源。唯一写入 content/js/tenonrailLoadCut.js:23。\n## 精确实现\n| 目标 |\n|---|---|\n| `blankOtherCue(player, eng, want, null)` |\n', function (f) {
    return f.length === 0;
  });
  one('08b 没点名字段', '文档版本：2026-10-08b\n唯一真相源。唯一写入 content/js/tenonrailLoadCut.js:23。\n', function (f) {
    return f.some(function (x) { return /唯一真相字段/.test(x); });
  });
  one('08b 点名了字段和套件', '文档版本：2026-10-08b\n唯一真相源。唯一真相字段 `_loadWantId`。唯一写入 content/js/tenonrailLoadCut.js:23。lyric-display-ssot。\n## 精确实现\n| 目标 |\n|---|---|\n| `blankOtherCue(player, eng, want, null)` |\n', function (f) {
    return f.length === 0;
  });
  one('08c 没写模块', '文档版本：2026-10-08c\n唯一真相源。唯一真相字段 `_loadWantId`。唯一写入 content/js/tenonrailLoadCut.js:23。lyric-display-ssot。\n', function (f) {
    return f.some(function (x) { return /不新开模块/.test(x); });
  });
  one('08c 写了不新开模块', '文档版本：2026-10-08c\n唯一真相源。不新开模块。唯一真相字段 `_loadWantId`。唯一写入 content/js/tenonrailLoadCut.js:23。lyric-display-ssot。\n## 精确实现\n| 目标 |\n|---|---|\n| `blankOtherCue(player, eng, want, null)` |\n', function (f) {
    return f.length === 0;
  });
  return out;
}

module.exports = {
  needsSsot: needsSsot,
  needsSsotField: needsSsotField,
  needsSsotModule: needsSsotModule,
  checkSsot: checkSsot,
  selfTest: selfTest
};
