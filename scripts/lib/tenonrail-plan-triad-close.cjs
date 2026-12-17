'use strict';

/**
 * 三件闭环：产品树穷扫 × 精确实现对套件 × 手测可实测（规范 §4.2-531 · 文档≥2026-10-09ar）。
 * 漏因：人审已列未穷扫符号 / 精确实现无专门套件条 / 手测无观测尺 → 方案自洽仍可开刀漏旁路。
 * 本闸仍不打开产品函数、不理解赋值对错（§4.3）；只逼方案硬锚字样与套件条编号。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsTriadClose(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ar';
}

function hitsProductKnife(src) {
  return /允许改产品|预修改：启动/.test(src)
    && /content\/js\/|content\/player-shell\//.test(src)
    && /精确实现|本刀产品文件清单/.test(src);
}

function checkTriadClose(md) {
  const fails = [];
  if (!needsTriadClose(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsProductKnife(src)) return fails;

  // 1) 产品树穷扫：核心推屏/清窗符号须贴现网调用方（堵「只扫四门、漏旁路」）
  if (/_cutPending|切窗|clearNative|字幕展示收束/.test(src)) {
    if (!/产品树穷扫|仓内.*grep|content\/\*\*\/\*\.js/.test(src)) {
      fails.push('切窗产品刀须写「产品树穷扫」或仓内 grep 硬锚（规范 §4.2-531）');
    }
    if (!/updateNativePlayerUi/.test(src) || !/tenonrailContentPlayer\.js:\d+/.test(src)) {
      fails.push('须穷扫 updateNativePlayerUi 并贴≥1 调用方 tenonrailContentPlayer.js:行号（规范 §4.2-531）');
    }
    // 现网 release 调用在 :459（:431 是 cut-stuck accept，禁止当 release）
    if (!/SdyCutAlign\.release|tenonrailCutAlign\.js/.test(src) || !/tenonrailPlayerNative\.js:459/.test(src)) {
      fails.push('须穷扫 SdyCutAlign.release 并贴 tenonrailPlayerNative.js:459（现网 release 调用方；规范 §4.2-531）');
    }
    if (/tenonrailPlayerNative\.js:431/.test(src) && /SdyCutAlign\.release/.test(src) && !/tenonrailPlayerNative\.js:459/.test(src)) {
      fails.push('禁止把 tenonrailPlayerNative.js:431（cut-stuck）当成 release 调用方；须 :459（规范 §4.2-531）');
    }
    if (!/lyrics\.setTrack|setTrack/.test(src) || !/tenonrailPlayerSyncLyrics\.js:\d+/.test(src)) {
      fails.push('须穷扫 lyrics.setTrack 并贴 tenonrailPlayerSyncLyrics.js:行号（规范 §4.2-531）');
    }
    if (!/_pullNativeState|_startNativePoll/.test(src) || !/每 8 拍|250ms/.test(src)) {
      fails.push('须穷扫 _pullNativeState/_startNativePoll 节拍（规范 §4.2-531）');
    }
    if (!/pullOne/.test(src) || !/tenonrailLyricNextPrefetch\.js:\d+/.test(src)) {
      fails.push('须穷扫 pullOne 并贴 tenonrailLyricNextPrefetch.js:行号（规范 §4.2-531）');
    }
  }

  // 2) 精确实现 × 套件：四处缺口须有自测回归编号条（堵「精确实现有、套件无」）
  const selfSec = extractSection(src, /自测回归/) || '';
  const bag = selfSec.length > 40 ? selfSec : src;
  if (/nativePlaylistSeek\.js:45/.test(src)) {
    if (!/第\s*22|seek 兼清|兼清记账/.test(bag) && !/第\s*22|seek 兼清|兼清记账/.test(src)) {
      fails.push('nativePlaylistSeek:45 兼清记账须有自测回归专门条（规范 §4.2-531）');
    }
  }
  if (/tenonrailCutAlign\.js:8/.test(src) || /release.*_cutPendingSince|_cutPendingSince.*release/.test(src)) {
    if (!/第\s*23|release 记账|清记账字段/.test(bag) && !/第\s*23|release 记账|清记账字段/.test(src)) {
      fails.push('tenonrailCutAlign release 清记账字段须有自测回归专门条（规范 §4.2-531）');
    }
  }
  if (/cutPMs/.test(src) && /tenonrailPlayerNative\.js:398/.test(src)) {
    if (!/第\s*24|cutPMs 位置|early return 之前/.test(bag) && !/第\s*24|cutPMs 位置|early return 之前/.test(src)) {
      fails.push('cutPMs 计算位置（early return 前）须有自测回归专门条（规范 §4.2-531）');
    }
  }
  if (/_slotClearedFor/.test(src) && /tenonrailLoadCut\.js/.test(src)) {
    if (!/第\s*25|每窗重置|_slotClearedFor.*loadCut|loadCut.*_slotClearedFor/.test(bag)
      && !/第\s*25|每窗重置/.test(src)) {
      fails.push('_slotClearedFor 每窗重置位置须有自测回归专门条（规范 §4.2-531）');
    }
  }

  // 3) 手测可实测：观测尺 + 判据5 可测改写 + query-crash-logs 现网确认
  if (/金路径手测判据|手测判据/.test(src)) {
    if (!/怎么观测|60fps|抽帧|ffmpeg/.test(src)) {
      fails.push('手测判据须含怎么观测/60fps/抽帧硬锚（规范 §4.2-531）');
    }
    if (!/探针时间戳|query-crash-logs\.cjs/.test(src)) {
      fails.push('手测对齐出字须探针时间戳或 query-crash-logs.cjs（规范 §4.2-531）');
    }
    if (/空窗尽量短/.test(src) && !/(poll\s*≤\s*250|≤250ms|无额外延时|无人为延时)/.test(src)) {
      fails.push('判据「空窗尽量短」须改写成 poll≤250ms + 无额外延时可测尺（规范 §4.2-531）');
    }
    if (!/query-crash-logs\.cjs 现网确认|现网确认.*query-crash-logs|scripts\/query-crash-logs\.cjs/.test(src)
      || !/--probe=/.test(src)) {
      fails.push('cut-stuck 须确认 scripts/query-crash-logs.cjs 现网存在并带 --probe=（规范 §4.2-531）');
    }
  }

  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const hollow = [
    '文档版本：2026-10-09ar',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    '_cutPending',
    'clearNative',
    'updateNativePlayerUi',
    'nativePlaylistSeek.js:45',
    'tenonrailCutAlign.js:8',
    'cutPMs',
    'tenonrailPlayerNative.js:398',
    '_slotClearedFor',
    '## 金路径手测判据',
    '空窗尽量短',
    'cut-stuck',
  ].join('\n');
  pass('缺产品树穷扫红', checkTriadClose(hollow).some(function (f) { return /产品树穷扫|updateNativePlayerUi/.test(f); }));
  pass('缺套件条红', checkTriadClose(hollow).some(function (f) { return /自测回归专门条/.test(f); }));
  pass('缺手测尺红', checkTriadClose(hollow).some(function (f) { return /怎么观测|poll≤250|query-crash-logs/.test(f); }));

  const full = [
    '文档版本：2026-10-09ar',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    'content/js/tenonrailLyricRetry.js',
    '_cutPending 切窗 clearNative',
    '## 产品树穷扫',
    '仓内 content/**/*.js grep',
    'updateNativePlayerUi 调用方 tenonrailContentPlayer.js:104',
    'SdyCutAlign.release 仅 tenonrailPlayerNative.js:459 无第二调用方',
    'lyrics.setTrack 经 tenonrailPlayerSyncLyrics.js:30',
    '_pullNativeState 每 8 拍 250ms',
    '_startNativePoll',
    'pullOne 仅 tenonrailLyricNextPrefetch.js:51',
    'nativePlaylistSeek.js:45',
    'tenonrailCutAlign.js:8 release 清 _cutPendingSince',
    'cutPMs tenonrailPlayerNative.js:398',
    '_slotClearedFor',
    '## 自测回归',
    '| 22 | seek 兼清记账 |',
    '| 23 | release 记账 清记账字段 |',
    '| 24 | cutPMs 位置 early return 之前 |',
    '| 25 | 每窗重置 _slotClearedFor loadCut |',
    '## 金路径手测判据',
    '怎么观测：60fps 抽帧 ffmpeg',
    '空窗尽量短：对齐后出字时间差=引擎对齐+poll≤250ms，无额外延时、无人为延时',
    '探针时间戳',
    'query-crash-logs.cjs 现网确认 scripts/query-crash-logs.cjs --probe=native-play.cut',
  ].join('\n');
  pass('全齐绿', checkTriadClose(full).length === 0);
  pass('旧文档不追溯', checkTriadClose('文档版本：2026-10-09aq\n允许改产品\ncontent/js/x.js\n精确实现\n_cutPending\n').length === 0);
  const wrong431 = full.replace(/tenonrailPlayerNative\.js:459/g, 'tenonrailPlayerNative.js:431');
  pass('反向：仅:431当release红', checkTriadClose(wrong431).some(function (f) {
    return /:459|cut-stuck|:431/.test(f);
  }));
  return { ok: ok, lines: lines };
}

module.exports = {
  needsTriadClose: needsTriadClose,
  checkTriadClose: checkTriadClose,
  selfCheck: selfCheck,
};
