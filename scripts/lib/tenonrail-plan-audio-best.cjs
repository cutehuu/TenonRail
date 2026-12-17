/**
 * §4.2-568 / §4.2-606：写方案时分析比较后选最优。
 * 闸只核「修法对照」表每刀有对照/行业/比较/选用/更合适，两边字面不得相同。
 * 不审哪一边更好（§4.3）。外厂不是现网。不追溯早于 2026-10-12d；逐刀表不追溯 2026-10-14 及更早。
 */
'use strict';

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function planDay(md) {
  return planDocVer(md);
}

function needsAudioBest(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-12') return true;
  if (day === '2026-10-12' && letter >= 'd') return true;
  return false;
}

function needsBestNotHemo(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-13') return true;
  if (day === '2026-10-13' && letter >= 't') return true;
  return false;
}

function needsBestNotFloor(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'r';
}

function needsPerKnifeBest(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  if (day > '2026-10-14') return true;
  return false;
}

/** 文档≥2026-10-21a：修法对照须「选中的证伪条件：」（规范 §4.2-687） */
function needsFalsifyChosen(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'a';
}

/** 文档≥2026-10-21b：证伪条件须现网观测（规范 §4.2-687 补） */
function needsFalsifyLive(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'b';
}

function between(ln, startLabel, stopLabels) {
  const i = String(ln || '').indexOf(startLabel);
  if (i < 0) return '';
  let rest = ln.slice(i + startLabel.length);
  (stopLabels || []).forEach(function (lab) {
    const j = rest.indexOf(lab);
    if (j >= 0) rest = rest.slice(0, j);
  });
  return rest.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
}

function knifeIdsFromSplit(md) {
  const sec = extractSection(md, /分刀/) || '';
  const ids = [];
  String(sec).split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    let k = cells[1] || '';
    if (/^刀[A-Z]$/.test(k)) k = k.slice(1);
    if (/^[A-Z]$/.test(k) && k !== '刀') ids.push(k);
  });
  const seen = {};
  return ids.filter(function (k) {
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}

function knifeRow(sec, id) {
  const want = [id, '刀' + id];
  let hit = '';
  String(sec || '').split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    if (want.indexOf(cells[1] || '') >= 0) hit = ln;
  });
  return hit;
}

function checkPerKnife(md, fails) {
  const ver = planDay(md);
  if (!needsPerKnifeBest(ver)) return;
  const ids = knifeIdsFromSplit(md);
  if (!ids.length) return;
  const sec = extractSection(md, /修法对照/) || '';
  if (!sec || !/^#{1,3}\s+修法对照/m.test(sec)) {
    fails.push('文档≥2026-10-15 须独立节「修法对照」：每刀对照/行业/比较/选用（规范 §4.2-606）');
    return;
  }
  ids.forEach(function (id) {
    const ln = knifeRow(sec, id);
    if (!ln) {
      fails.push('修法对照缺刀' + id + '行（规范 §4.2-606）');
      return;
    }
    if (!/对照主流音频APP：/.test(ln)) {
      fails.push('刀' + id + '须同行写对照主流音频APP：（规范 §4.2-606）');
    }
    if (!/行业最优解：/.test(ln)) {
      fails.push('刀' + id + '须同行写行业最优解：（规范 §4.2-606）');
    }
    if (!/比较：/.test(ln)) {
      fails.push('刀' + id + '须同行写比较：（规范 §4.2-606）');
    }
    if (!/选用：主流音频APP/.test(ln) && !/选用：行业最优解/.test(ln)) {
      fails.push('刀' + id + '须同行写选用：主流音频APP或选用：行业最优解（规范 §4.2-606）');
    }
    if (!/更合适：/.test(ln)) {
      fails.push('刀' + id + '须同行写更合适：（规范 §4.2-606）');
    }
    const app = between(ln, '对照主流音频APP：', ['行业最优解：', '比较：', '选用：', '更合适：', '选中的证伪条件：']);
    const ind = between(ln, '行业最优解：', ['比较：', '选用：', '更合适：', '对照主流音频APP：', '选中的证伪条件：']);
    if (!app || !ind) {
      fails.push('刀' + id + '对照主流与行业最优解不得空（规范 §4.2-606）');
    } else if (app === ind) {
      fails.push('刀' + id + '对照主流与行业最优解字面不得相同（规范 §4.2-606）');
    }
    if (/权宜|止血/.test(ln) && !/不选：/.test(ln)) {
      fails.push('刀' + id + '写了权宜/止血须同行不选：（规范 §4.2-592）');
    }
    if (needsBestNotFloor(ver) && /选用：行业最优解/.test(ln)) {
      const claim = String(ind || '') + ln;
      if (!/骨架|分层超时|重试|缓存|stale|句读|排印/.test(claim)) {
        fails.push('刀' + id + '选用行业最优解不得只写超时关圈（规范 §4.2-621）');
      }
    }
    if (needsFalsifyChosen(ver) && !/选中的证伪条件：/.test(ln)) {
      fails.push('刀' + id + '须同行写选中的证伪条件：（规范 §4.2-687）');
    }
    if (needsFalsifyLive(ver) && /选中的证伪条件：/.test(ln)) {
      const cell = between(ln, '选中的证伪条件：', []);
      if (/下一份方案/.test(cell) && !/query-crash-logs|extra\.|dump |:\d+|`[^`]+\.(?:md|js|cjs|java)/.test(cell)) {
        fails.push('刀' + id + '选中的证伪条件须现网观测，禁止只写下一份方案（规范 §4.2-687）');
      }
    }
  });
}

function checkAudioBest(md, fails) {
  const ver = planDay(md);
  if (!needsAudioBest(ver)) return;
  const text = String(md || '');
  if (!/对照主流音频APP/.test(text)) {
    fails.push('文档≥2026-10-12d 修法须写对照主流音频APP（规范 §4.2-568）');
  }
  if (!/行业最优解/.test(text)) {
    fails.push('文档≥2026-10-12d 修法须写行业最优解（规范 §4.2-568）');
  }
  if (!/选用：主流音频APP/.test(text) && !/选用：行业最优解/.test(text)) {
    fails.push('文档≥2026-10-12d 每条修法须写选用：主流音频APP或选用：行业最优解（规范 §4.2-568）');
  }
  if (!/更合适：/.test(text)) {
    fails.push('文档≥2026-10-12d 须写更合适：说明为何选这一边（规范 §4.2-568）');
  }
  if (!/外厂不是现网/.test(text)) {
    fails.push('文档≥2026-10-12d 须写外厂不是现网（规范 §4.2-568）');
  }
  if (needsBestNotHemo(ver) && /权宜|止血/.test(text) && !/不选：/.test(text)) {
    fails.push('文档≥2026-10-13t 写了权宜/止血须同行「不选：」行业最优那句（规范 §4.2-592）');
  }
  checkPerKnife(md, fails);
}

function selfCheck() {
  const fails = [];
  checkAudioBest('文档版本：2026-10-12c\n', fails);
  const oldOk = fails.length === 0;
  fails.length = 0;
  checkAudioBest('文档版本：2026-10-12d\n', fails);
  const newRed = fails.length === 5;
  fails.length = 0;
  checkAudioBest(
    '文档版本：2026-10-12d\n对照主流音频APP\n行业最优解\n选用：主流音频APP\n更合适：先画本地。\n外厂不是现网\n',
    fails
  );
  const green12d = fails.length === 0;
  fails.length = 0;
  checkAudioBest(
    '文档版本：2026-10-13t\n对照主流音频APP\n行业最优解\n选用：主流音频APP\n更合适：x。\n外厂不是现网\n止血\n',
    fails
  );
  const hemoRed = fails.some(function (x) { return /§4\.2-592/.test(x); });
  fails.length = 0;
  checkAudioBest(
    '文档版本：2026-10-13t\n对照主流音频APP\n行业最优解\n选用：行业最优解\n更合适：x。\n外厂不是现网\n止血\n不选：盲推第三次\n',
    fails
  );
  const hemoOk = fails.length === 0;
  fails.length = 0;
  const splitA = '文档版本：2026-10-15\n对照主流音频APP\n行业最优解\n选用：主流音频APP\n更合适：x\n外厂不是现网\n## 分刀\n| 刀 | 做什么 |\n| A | x |\n';
  checkAudioBest(splitA, fails);
  const missSec = fails.some(function (x) { return /§4\.2-606/.test(x); });
  fails.length = 0;
  const tableOk = splitA + '## 修法对照\n| 刀 | x |\n| A | 对照主流音频APP：当前屏点哪首切哪首 | 行业最优解：世代号作废旧 seek | 比较：两边不同 | 选用：主流音频APP | 更合适：听书当前屏 |\n';
  checkAudioBest(tableOk, fails);
  const perGreen = fails.length === 0;
  fails.length = 0;
  const same = splitA + '## 修法对照\n| 刀 | x |\n| A | 对照主流音频APP：同一句 | 行业最优解：同一句 | 比较：无差 | 选用：主流音频APP | 更合适：x |\n';
  checkAudioBest(same, fails);
  const sameRed = fails.some(function (x) { return /不得相同/.test(x); });
  fails.length = 0;
  const floorBad = '文档版本：2026-10-15r\n对照主流音频APP\n行业最优解\n选用：行业最优解\n更合适：x\n外厂不是现网\n## 分刀\n| 刀 | 做什么 |\n| A | 超时 |\n## 修法对照\n| 刀 | x |\n| A | 对照主流音频APP：先出壳 | 行业最优解：超时关圈 toast | 比较：两边不同 | 选用：行业最优解 | 更合适：本刀只能超时 |\n';
  checkAudioBest(floorBad, fails);
  const floorRed = fails.some(function (x) { return /621/.test(x); });
  fails.length = 0;
  const floorOk = '文档版本：2026-10-15r\n对照主流音频APP\n行业最优解\n选用：行业最优解\n更合适：x\n外厂不是现网\n## 分刀\n| 刀 | 做什么 |\n| B | 骨架 |\n## 修法对照\n| 刀 | x |\n| B | 对照主流音频APP：先出壳 | 行业最优解：骨架屏占位 | 比较：两边不同 | 选用：行业最优解 | 更合适：听书详情先骨架 |\n';
  checkAudioBest(floorOk, fails);
  const floorGreen = fails.length === 0;
  fails.length = 0;
  const noFalsify = '文档版本：2026-10-21a\n对照主流音频APP\n行业最优解\n选用：主流音频APP\n更合适：x\n外厂不是现网\n## 分刀\n| 刀 | 做什么 |\n| A | x |\n## 修法对照\n| 刀 | x |\n| A | 对照主流音频APP：当前屏 | 行业最优解：世代号作废 | 比较：两边不同 | 选用：主流音频APP | 更合适：听书 |\n';
  checkAudioBest(noFalsify, fails);
  const falsifyRed = fails.some(function (x) { return /687/.test(x); });
  fails.length = 0;
  checkAudioBest(noFalsify.replace('更合适：听书', '更合适：听书 | 选中的证伪条件：切走后列表仍 abort'), fails);
  const falsifyGreen = fails.length === 0;
  fails.length = 0;
  const old21 = noFalsify.replace('2026-10-21a', '2026-10-21');
  checkAudioBest(old21, fails);
  const falsifySkip = fails.every(function (x) { return !/687/.test(x); });
  fails.length = 0;
  const nextOnly = noFalsify.replace('2026-10-21a', '2026-10-21b').replace(
    '更合适：听书',
    '更合适：听书 | 选中的证伪条件：下一份方案再写 abortScope'
  );
  checkAudioBest(nextOnly, fails);
  const liveRed = fails.some(function (x) { return /现网观测/.test(x); });
  fails.length = 0;
  checkAudioBest(
    nextOnly.replace(
      '下一份方案再写 abortScope',
      'rg 车道说明仍含 `abortScope(prev)` docs/鲁班锁-全站车道说明.md:20'
    ),
    fails
  );
  const liveGreen = fails.every(function (x) { return !/现网观测/.test(x); });
  return {
    ok: oldOk && newRed && green12d && hemoRed && hemoOk && missSec && perGreen && sameRed && floorRed && floorGreen
      && falsifyRed && falsifyGreen && falsifySkip && liveRed && liveGreen
  };
}

module.exports = {
  checkAudioBest,
  checkPerKnife,
  needsAudioBest,
  needsBestNotHemo,
  needsPerKnifeBest,
  needsBestNotFloor,
  needsFalsifyChosen,
  needsFalsifyLive,
  selfCheck
};
