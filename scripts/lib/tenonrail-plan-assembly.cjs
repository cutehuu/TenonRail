'use strict';

/**
 * 开刀装配：文件清单 / 顺序 / 回滚 / 手测判据 / 写入原文（规范 §4.2-528 · 文档≥2026-10-09ap）。
 * 漏因：主体赋值钉死仍缺装配图与验收尺 → 开刀踩坑。
 * 闸不理解语义：只认字样。
 */

const { planDocVer } = require('./tenonrail-impl-audit.cjs');

function needsPlanAssembly(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ap';
}

function needsShipRunbook(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'f';
}

function hitsProductKnife(src) {
  return /允许改产品|预修改：启动/.test(src)
    && /content\/js\/|content\/player-shell\//.test(src)
    && /精确实现|活路/.test(src);
}

function checkPlanAssembly(md) {
  const fails = [];
  if (!needsPlanAssembly(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsProductKnife(src)) return fails;

  if (!/本刀产品文件清单|产品文件清单/.test(src)) {
    fails.push('产品刀须有「本刀产品文件清单」（规范 §4.2-528）');
  }
  if (!/本刀闸|闸\/规范|闸规范文件清单|已落地.*不开工改/.test(src)) {
    fails.push('产品刀须写闸/规范清单或「已落地，开工不改」（规范 §4.2-528）');
  }
  if (!/开刀顺序|开发顺序|依赖图/.test(src)) {
    fails.push('产品刀须写开刀顺序或依赖图（规范 §4.2-528）');
  }
  if (!/回滚：/.test(src) || !/恢复|git|revert|去掉目标/.test(src)) {
    fails.push('产品刀回滚须写清恢复哪些文件到何态（规范 §4.2-528）');
  }
  if (/cut-stuck|cutPMs/.test(src) && !/query-crash-logs|怎[么么]观测|查库/.test(src)) {
    fails.push('cut-stuck 可观测须写查库/观测法（规范 §4.2-528）');
  }
  if (/金路径/.test(src) && !/手测判据|绝对不|不得闪|空窗/.test(src)) {
    fails.push('金路径须写手测判据（空窗/闪字/无关字边界）（规范 §4.2-528）');
  }
  if (/进页字幕正文/.test(src) && /行为表/.test(src)) {
    // extractSection 在 ### 处截断；认写入原文下的 ### 进页 或草稿锚「切曲展示身份」
    if (!(/写入原文/.test(src) && (/###\s*进页字幕正文/.test(src) || /切曲展示身份/.test(src)))) {
      fails.push('点名进页字幕正文须在「写入原文」给草稿（规范 §4.2-528）');
    }
  }
  if (/翻正锁/.test(src) && !/opened|待开工|L2 |翻正锁时机|开工后/.test(src)) {
    fails.push('点名翻正锁须写时机与锁哪些字面（规范 §4.2-528）');
  }
  if (/解压号|ota/.test(src) && !/环境验证|对上解压|native-ota-manifest|页上 ota/.test(src)) {
    fails.push('金路径前须写环境验证（解压号怎么对）（规范 §4.2-528）');
  }
  if (/引擎超前/.test(src) && /行为表/.test(src) && !/单段|同一段|禁止句号|句号段内/.test(src)) {
    fails.push('行为表引擎超前写回须钉单段/句号边界（规范 §4.2-528）');
  }
  if (needsShipRunbook(planDocVer(md)) && /ota-only|deploy:fast/.test(src)) {
    if (!/`[^`]*deploy:ota-only`/.test(src) && !/`[^`]*deploy:fast`/.test(src)) {
      fails.push('发版刀须 runbook 反引号路径（规范 §4.2-688）');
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
  const bare = [
    '文档版本：2026-10-09ap',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    '## 活路',
    '金路径：连点',
    'cut-stuck',
    '翻正锁',
    '进页字幕正文',
    '行为表',
    '解压号',
    '引擎超前',
  ].join('\n');
  pass('缺清单红', checkPlanAssembly(bare).some(function (f) { return /产品文件清单/.test(f); }));
  pass('缺顺序红', checkPlanAssembly(bare).some(function (f) { return /开刀顺序/.test(f); }));

  const full = [
    '文档版本：2026-10-09ap',
    '预修改：启动',
    '允许改产品',
    '## 精确实现',
    'content/js/tenonrailLoadCut.js',
    '## 活路',
    '## 本刀产品文件清单',
    '## 本刀闸/规范文件清单（已落地，开工不改）',
    '开刀顺序：1→2',
    '依赖图：Clear 先于',
    '回滚：git revert 恢复 content/ 与行为表到开刀前 SHA',
    'cut-stuck 怎么观测：query-crash-logs --probe=native-play.cut',
    '手测判据：无关作品字绝对不出现；不得闪 A/B 字',
    '空窗尽量短',
    '## 写入原文（行为表）',
    '### 进页字幕正文',
    '切曲展示身份：…',
    '翻正锁时机：开工后；opened 枝 L2 字面',
    '环境验证：页上 ota 对上解压号 native-ota-manifest',
    '引擎超前写回单段；句号段内须含对齐',
  ].join('\n');
  pass('全齐绿', checkPlanAssembly(full).length === 0);
  pass('旧文档不追溯', checkPlanAssembly('文档版本：2026-10-09ao\n允许改产品\ncontent/js/\n精确实现\n').length === 0);
  const rbMiss = full.replace('2026-10-09ap', '2026-10-21f') + '\nota-only\n';
  pass('21f ota 无 runbook 红', checkPlanAssembly(rbMiss).some(function (f) { return /688/.test(f) && /runbook/.test(f); }));
  const rbOk = rbMiss + '\n`npm run deploy:ota-only`\n';
  pass('21f ota 有 runbook 绿', !checkPlanAssembly(rbOk).some(function (f) { return /688/.test(f) && /runbook/.test(f); }));
  return { ok: ok, lines: lines };
}

module.exports = {
  needsPlanAssembly: needsPlanAssembly,
  checkPlanAssembly: checkPlanAssembly,
  selfCheck: selfCheck,
};
