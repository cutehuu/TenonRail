'use strict';

/**
 * 探针/记账合同须打开 callee 全链（规范 §4.2-526 · 文档≥2026-10-09an）。
 * 漏因：只开 accept 半截、不写双枝、行号无现网原文、行为表禁止无正锁字面。
 * 闸不理解语义：只认字样与路径。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsProbeCallee(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'an';
}

function needsProbeCalleeAo(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ao';
}

function hitsProbeContract(src) {
  return /TenonRailCrashLog\.accept|persist:\s*false|cut-stuck|clear-no-title|_slotClearedFor|_cutStuckNoted/.test(
    src
  );
}

function checkProbeCallee(md) {
  const fails = [];
  if (!needsProbeCallee(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsProbeContract(src)) return fails;

  if (/TenonRailCrashLog\.accept|persist:\s*false|cut-stuck|clear-no-title/.test(src)) {
    if (!/tenonrailCrashLog\.js:678|function accept\(probe/.test(src)) {
      fails.push('探针合同须打开 accept 体并写路径（规范 §4.2-526）');
    }
    if (
      !/tenonrailCrashLog\.js:419|function persist\(|source\s*!==\s*['"]accept['"]|row\.source\s*!==\s*['"]accept['"]/.test(
        src
      )
    ) {
      fails.push('探针合同须打开 persist 层并写出去重边界（accept 免去重）（规范 §4.2-526）');
    }
    if (!/acceptIsFailReason|acceptLevel/.test(src)) {
      fails.push('探针合同须写 accept 失败判定（acceptIsFailReason/acceptLevel）（规范 §4.2-526）');
    }
  }

  if (/_slotClearedFor|clear-no-title|setTrack/.test(src) && /Clear|清槽/.test(src)) {
    if (!/网页枝/.test(src) || !/(App 枝|App枝|原生枝)/.test(src)) {
      fails.push('清槽/记账字段须写清网页枝与 App 枝语义（规范 §4.2-526）');
    }
    if (/clear-no-title/.test(src) && !/只在 App|仅 App|App 原生枝/.test(src)) {
      fails.push('clear-no-title 须写明只在 App 原生枝触发（规范 §4.2-526）');
    }
  }

  if (/nativePlaylistSeek\.js:45/.test(src)) {
    if (!/`core\._cutPending\s*=\s*0;`/.test(src)) {
      fails.push('点名 nativePlaylistSeek.js:45 须贴现网反引号原文（规范 §4.2-526）');
    }
  }

  if (/引擎超前|行为表/.test(src) && /打开与播放|进页字幕正文/.test(src)) {
    const self = extractSection(src, /自测回归/) || '';
    if (!/`字幕空到对齐`/.test(self) || !/`对齐后字幕跟 B`/.test(self)) {
      fails.push('行为表引擎超前改写须在自测目标列正锁 `字幕空到对齐` 与 `对齐后字幕跟 B`（规范 §4.2-526）');
    }
  }

  if (needsProbeCalleeAo(planDocVer(md))) {
    if (!/tenonrail-plan-probe-callee\.cjs|scripts\/lib\/tenonrail-plan-probe-callee/.test(src)) {
      fails.push('点名 checkProbeCallee 须写现网路径 scripts/lib/tenonrail-plan-probe-callee.cjs（规范 §4.2-526）');
    }
    if (!/鲁班锁-实施方案标准规范\.md/.test(src) || !/§4\.2-526/.test(src)) {
      fails.push('漏因回写须点名 docs/鲁班锁-实施方案标准规范.md §4.2-526（规范 §4.2-526）');
    }
    if (/setTrack|lyrics-render/.test(src) && !/覆盖式|无累积副作用|lyricHeavyGen/.test(src)) {
      fails.push('setTrack 重复安全须写覆盖式/无累积副作用推理（规范 §4.2-526）');
    }
    if (/_slotClearedFor/.test(src) && !/只对 App|仅对 App|App 原生空包幂等/.test(src)) {
      fails.push('_slotClearedFor 须写明只对 App 原生空包幂等（规范 §4.2-526）');
    }
    if (/cut-stuck|cutPMs/.test(src) && !/overlay|tenonrail-native-player-ui|每 8 拍|ticks % 8/.test(src)) {
      fails.push('cutPMs/cut-stuck 须写 overlay 打开时仍走 _pullNativeState（每 8 拍）（规范 §4.2-526）');
    }
    if (/引擎超前/.test(src) && !/同段\s*=|句号|引擎超前\[\^。\]/.test(src)) {
      fails.push('行为表禁止「同段」须界定句号段或给出正则草稿（规范 §4.2-526）');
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
  const half = [
    '文档版本：2026-10-09an',
    '## 探针',
    'TenonRailCrashLog.accept cut-stuck persist:false',
    'tenonrailCrashLog.js:678 function accept(probe',
  ].join('\n');
  pass('无 persist 层红', checkProbeCallee(half).some(function (f) { return /persist 层/.test(f); }));

  const full = [
    '文档版本：2026-10-09an',
    '碰哪一行：打开与播放 进页字幕正文 引擎超前',
    '## App 无 title 清槽',
    'Clear 清槽 网页枝 setTrack 始终；App 枝原生空包；clear-no-title 只在 App 原生枝触发',
    '## 精确实现',
    'content/player-shell/nativePlaylistSeek.js:45 `core._cutPending = 0;`',
    '## 探针',
    'TenonRailCrashLog.accept cut-stuck',
    'tenonrailCrashLog.js:678 function accept(probe',
    'tenonrailCrashLog.js:419 function persist(',
    "row.source !== 'accept'",
    'acceptIsFailReason acceptLevel',
    '## 自测回归',
    '| 17 | `字幕空到对齐` `对齐后字幕跟 B` | 删 | slim |',
  ].join('\n');
  pass('全齐绿', checkProbeCallee(full).length === 0);
  pass('旧文档不追溯', checkProbeCallee('文档版本：2026-10-09am\nTenonRailCrashLog.accept\n').length === 0);

  const aoHalf = [
    '文档版本：2026-10-09ao',
    '## 探针',
    'TenonRailCrashLog.accept cut-stuck',
    'tenonrailCrashLog.js:678 function accept(probe',
    'tenonrailCrashLog.js:419 function persist(',
    "row.source !== 'accept'",
    'acceptIsFailReason',
    'Clear 清槽 网页枝 setTrack；App 枝；clear-no-title 只在 App 原生枝触发',
    'nativePlaylistSeek.js:45 `core._cutPending = 0;`',
    '引擎超前 打开与播放',
    '## 自测回归',
    '| 17 | `字幕空到对齐` `对齐后字幕跟 B` | x | slim |',
  ].join('\n');
  pass('ao 缺闸路径红', checkProbeCallee(aoHalf).some(function (f) { return /tenonrail-plan-probe-callee/.test(f); }));

  return { ok: ok, lines: lines };
}

module.exports = {
  needsProbeCallee: needsProbeCallee,
  needsProbeCalleeAo: needsProbeCalleeAo,
  checkProbeCallee: checkProbeCallee,
  selfCheck: selfCheck,
};
