'use strict';

/**
 * 铁闸硬锚：禁止只写空字样仍绿（规范 §4.2-530 · 文档≥2026-10-09aq）。
 * 漏因：诚实边界「闸认字样不审语义 / 写了空话仍绿 / 不强制 gate 行号」未落地 → 装配闸形同虚设。
 * 本闸仍不打开产品函数、不理解赋值对错（§4.3）；只逼硬锚：路径:行号 / 命令 / 正则 / 表行 / git 恢复句。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsHardAnchor(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'aq';
}

function hitsProductKnife(src) {
  return /允许改产品|预修改：启动/.test(src)
    && /content\/js\/|content\/player-shell\//.test(src)
    && /精确实现|活路|本刀产品文件清单/.test(src);
}

function countRe(src, re) {
  return (String(src || '').match(re) || []).length;
}

function checkHardAnchor(md) {
  const fails = [];
  if (!needsHardAnchor(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsProductKnife(src) && !/为何漏|为何还能被挑|checkPlanAssembly|checkProbeCallee|checkReviewAbsorb/.test(src)) {
    return fails;
  }

  // 1) 点名闸函数 → 必须贴现网挂口 tenonrail-plan-gate.cjs:行号（堵「不强制 gate 行号」）
  const namedGates = [];
  if (/checkProbeCallee/.test(src)) namedGates.push('checkProbeCallee');
  if (/checkReviewAbsorb/.test(src)) namedGates.push('checkReviewAbsorb');
  if (/checkPlanAssembly/.test(src)) namedGates.push('checkPlanAssembly');
  if (/checkHardAnchor/.test(src)) namedGates.push('checkHardAnchor');
  if (/checkTriadClose/.test(src)) namedGates.push('checkTriadClose');
  if (namedGates.length) {
    if (!/tenonrail-plan-gate\.cjs:\d+/.test(src) && !/tenonrail-plan-gate\.cjs`?:\d+/.test(src)) {
      fails.push('点名闸函数须贴现网挂口 tenonrail-plan-gate.cjs:行号（规范 §4.2-530）');
    }
  }

  // 2) 人审吸纳：为何漏须带 → 后果（堵「只写漏因两字」）
  if (/为何漏|为何还能被挑/.test(src)) {
    const zone = (extractSection(src, /变更日志/) || '') + '\n' + (extractSection(src, /论证/) || '');
    const bag = zone.length > 80 ? zone : src.slice(0, 5000);
    if (!/→/.test(bag)) {
      fails.push('为何漏/为何还能被挑须写「根因 → 后果」（规范 §4.2-530）');
    }
    if (!/§4\.2-\d{3}/.test(bag)) {
      fails.push('人审吸纳硬锚须含规范 §4.2-号（规范 §4.2-530）');
    }
    if (!/check[A-Z][A-Za-z]+/.test(bag)) {
      fails.push('人审吸纳硬锚须点名 checkXxx 闸（规范 §4.2-530）');
    }
  }

  if (!hitsProductKnife(src)) return fails;

  // 3) 产品清单硬锚：≥3 个 content 路径（堵「有清单」空话）
  const prodPaths = countRe(src, /content\/(?:js|player-shell)\/[A-Za-z0-9_.-]+\.js/g);
  if (/本刀产品文件清单|产品文件清单/.test(src) && prodPaths < 3) {
    fails.push('产品文件清单须≥3 个 content/…/*.js 路径硬锚（规范 §4.2-530）');
  }

  // 4) 开刀顺序硬锚：≥3 个编号步（堵「有顺序」空话）
  if (/开刀顺序|依赖图/.test(src)) {
    const steps = countRe(src, /(?:^|\n)\s*\d+[\.、\)]\s+\S/g);
    if (steps < 3) {
      fails.push('开刀顺序须≥3 个编号步骤硬锚（规范 §4.2-530）');
    }
  }

  // 5) 回滚硬锚：git + (revert|checkout)（堵「去掉字面」空话）
  if (/回滚/.test(src)) {
    if (!/git\s+(revert|checkout)/.test(src) && !/git revert|git checkout/.test(src)) {
      fails.push('回滚须含 git revert 或 git checkout 硬锚（规范 §4.2-530）');
    }
  }

  // 6) cut-stuck：query-crash-logs + --probe=（堵「可观测」空话）
  if (/cut-stuck|cutPMs/.test(src)) {
    if (!/query-crash-logs/.test(src) || !/--probe=/.test(src)) {
      fails.push('cut-stuck 观测须含 query-crash-logs 与 --probe= 硬锚（规范 §4.2-530）');
    }
  }

  // 7) 手测判据：表或绝对/不得闪 + 多行（堵「金路径手测」空话）
  if (/金路径|手测判据/.test(src)) {
    const hasTable = /金路径手测判据[\s\S]{0,80}\|/.test(src) || /手测判据[\s\S]{0,200}\|/.test(src);
    const hasAbs = /绝对不|不得闪|0 帧/.test(src);
    if (!hasTable && !hasAbs) {
      fails.push('手测判据须表行或「绝对不/不得闪」硬锚（规范 §4.2-530）');
    }
  }

  // 8) 环境验证：manifest + ota（堵「对上解压号」空话）
  if (/环境验证|解压号/.test(src)) {
    if (!/native-ota-manifest/.test(src) || !/\bota\b|ota_revision|__TENONRAIL_OTA/.test(src)) {
      fails.push('环境验证须含 native-ota-manifest 与 ota 硬锚（规范 §4.2-530）');
    }
  }

  // 9) 翻正锁：opened + 已开刀（堵「翻正锁」空话）
  if (/翻正锁/.test(src)) {
    if (!/opened/.test(src) || !/已开刀/.test(src)) {
      fails.push('翻正锁须含 opened 与「已开刀」硬锚（规范 §4.2-530）');
    }
  }

  // 10) 行为表单段：正则草稿反引号或 /引擎超前[^。]/
  if (/引擎超前/.test(src) && /行为表|单段/.test(src)) {
    if (!/引擎超前\[\^。\]|\/引擎超前\[\^。\]/.test(src) && !/`\/引擎超前/.test(src)) {
      fails.push('引擎超前单段须贴正则草稿硬锚（规范 §4.2-530）');
    }
  }

  // 11) 禁止宣称闸已理解语义（堵用 §4.3 口号顶硬锚）；剥掉「禁/禁止宣称…」合同句
  const semZone = src
    .replace(/禁止宣称闸理解语义[^。\n]*/g, '')
    .replace(/禁宣称闸理解语义[^。\n]*/g, '')
    .replace(/仍不打开产品函数[^。\n]*/g, '')
    .replace(/本闸仍不打开产品函数[^。\n]*/g, '');
  if (/闸理解语义|闸已审语义|闸确保没有漏洞|闸能读懂赋值/.test(semZone)) {
    fails.push('禁止宣称闸理解语义/确保无漏洞；须改硬锚（规范 §4.2-530 / §4.3）');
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
    '文档版本：2026-10-09aq',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    '## 本刀产品文件清单',
    '有几个文件',
    '开刀顺序：先改再测',
    '回滚：去掉目标字面',
    'cut-stuck 可观测',
    '金路径手测',
    '环境验证：对上解压号',
    '翻正锁',
    'checkPlanAssembly',
    '为何漏：缺装配',
  ].join('\n');
  pass('空清单红', checkHardAnchor(hollow).some(function (f) { return /≥3 个 content/.test(f); }));
  pass('空回滚红', checkHardAnchor(hollow).some(function (f) { return /git revert|git checkout/.test(f); }));
  pass('缺 gate 行号红', checkHardAnchor(hollow).some(function (f) { return /tenonrail-plan-gate\.cjs:行号/.test(f); }));

  const full = [
    '文档版本：2026-10-09aq',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    'content/js/tenonrailLyricRetry.js',
    'content/js/tenonrailNextLaneClear.js',
    'content/player-shell/tenonrailPlayerNative.js',
    '## 本刀产品文件清单',
    '1. content/js/a.js',
    '2. content/js/b.js',
    '3. content/js/c.js',
    '开刀顺序',
    '1. 先 Clear',
    '2. 再 loadCut',
    '3. 再四门',
    '回滚：git revert 开刀前 SHA',
    'cut-stuck 怎么观测：query-crash-logs --probe=native-play.cut',
    '## 金路径手测判据',
    '| 判据 | 过 |',
    '| 无关字 | 绝对不出现 |',
    '不得闪',
    '环境验证：native-ota-manifest；页上 ota',
    '翻正锁时机：状态：已开刀；opened',
    '引擎超前 单段 `/引擎超前[^。]*字幕[^。]*跟正在响(?![^。]*对齐)/`',
    'checkPlanAssembly 挂 tenonrail-plan-gate.cjs:1006',
    '## 变更日志',
    '- 人贴。为何漏：只认空字样 → 装配虚设。写回规范 §4.2-530。闸：`checkHardAnchor`。',
  ].join('\n');
  pass('全齐绿', checkHardAnchor(full).length === 0);
  pass('旧文档不追溯', checkHardAnchor('文档版本：2026-10-09ap\n允许改产品\ncontent/js/x.js\n精确实现\ncheckPlanAssembly\n').length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsHardAnchor: needsHardAnchor,
  checkHardAnchor: checkHardAnchor,
  selfCheck: selfCheck,
};
