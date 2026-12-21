'use strict';

/**
 * 文首开刀状态与执行记录/实现审计/变更日志不得打架（规范 §4.2-535 · ≥2026-10-09av）。
 * 漏因：合订方案把邻居「已开刀」模板粘进未开刀 md → 假开工。
 * 闸不打开产品函数：只认字样。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsOpenState(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'av';
}

function headerState(md) {
  const head = String(md || '').slice(0, 800);
  const line = (head.match(/状态：[^\n]+/) || [])[0] || '';
  if (/未开刀/.test(line)) return 'closed';
  if (/已开刀/.test(line)) return 'open';
  return '';
}

function checkPlanOpenState(md) {
  const fails = [];
  if (!needsOpenState(planDocVer(md))) return fails;
  const st = headerState(md);
  if (!st) {
    fails.push('文首须写「状态：未开刀」或「状态：已开刀」（规范 §4.2-535）');
    return fails;
  }
  const audit = extractSection(md, /实现审计/) || '';
  const exec = extractSection(md, /执行记录/) || '';
  const log = extractSection(md, /变更日志/) || '';

  if (st === 'closed') {
    if (audit.length && !/未开刀/.test(audit.slice(0, 240))) {
      fails.push('文首未开刀时「实现审计」须写未开刀（规范 §4.2-535）');
    }
    if (/^已开刀[。.]/.test(audit.trim()) || /\n已开刀[。.]/.test(audit.slice(0, 80))) {
      fails.push('文首未开刀时「实现审计」禁止以已开刀起句（规范 §4.2-535）');
    }
    if (exec.length && !/尚未开刀|未开刀/.test(exec.slice(0, 400))) {
      fails.push('文首未开刀时「执行记录」须写尚未开刀/未开刀（规范 §4.2-535）');
    }
    String(log)
      .split(/\r?\n/)
      .forEach(function (ln) {
        // 只拦宣称已开工（「开工：」），不拦「不开工/待开工/开工前」等子串
        if (!/开工[：:]/.test(ln) && !/主人写「开」[^」]*。/.test(ln)) return;
        if (/误写入|不算开工|证伪|假开工|未发生|先不开工|仍未开刀/.test(ln)) return;
        fails.push('文首未开刀时变更日志禁止未证伪的开工句（规范 §4.2-535）：' + ln.slice(0, 60));
      });
  }
  if (st === 'open') {
    if (/本方案尚未开刀/.test(exec.slice(0, 200))) {
      fails.push('文首已开刀时「执行记录」不得写本方案尚未开刀（规范 §4.2-535）');
    }
  }

  // aw：本刀点名的新闸/§号须进闸清单（防只写变更日志）
  const day = String(planDocVer(md) || '').slice(0, 10);
  const letter = String(planDocVer(md) || '').slice(10) || '';
  const needsList = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'aw');
  if (needsList) {
    const list = extractSection(md, /本刀闸\/规范文件清单/) || '';
    if (/checkPlanOpenState|tenonrail-plan-open-state/.test(md) && list) {
      if (!/tenonrail-plan-open-state\.cjs|checkPlanOpenState/.test(list)) {
        fails.push('点名 checkPlanOpenState 须进「本刀闸/规范文件清单」（规范 §4.2-535 aw）');
      }
    }
    if (/§4\.2-535|4\.2-535/.test(md) && list) {
      if (!/535/.test(list)) {
        fails.push('点名 §4.2-535 须进「本刀闸/规范文件清单」（规范 §4.2-535 aw）');
      }
    }
  }
  if (st === 'open' && needsLedger(planDocVer(md))) {
    checkOpenedLedger(md).forEach(function (f) { fails.push(f); });
  }
  return fails;
}

function needsLedger(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-16') return true;
  return day === '2026-10-16' && letter >= 'f';
}

/** 已开刀后，自述节仍留翻面前的句子（规范 §4.2-636）。 */
function checkOpenedLedger(md) {
  const fails = [];
  const text = String(md || '');
  const heads = extractSection(text, /节清单对照/) || '';
  if (/未开刀态/.test(heads)) {
    fails.push('已开刀时「节清单对照」不得再写未开刀态（规范 §4.2-636）');
  }
  const head = text.slice(0, 1200);
  const cut = (head.match(/开刀 commit：`([0-9a-f]{7,40})`/) || [])[1] || '';
  const shaSec = extractSection(text, /SHA 关系/) || '';
  if (cut && shaSec && shaSec.indexOf(cut) < 0) {
    fails.push('已开刀时「SHA 关系」须含开刀 commit ' + cut + '（规范 §4.2-636）');
  }
  const gaps = extractSection(text, /现网缺口清单/) || '';
  const marks = [];
  const circ = '①②③④⑤⑥⑦⑧⑨⑩';
  gaps.split(/\r?\n/).forEach(function (ln) {
    const m = ln.match(/^\|\s*([①②③④⑤⑥⑦⑧⑨⑩])/);
    if (m) marks.push(circ.indexOf(m[1]));
  });
  for (let i = 1; i < marks.length; i++) {
    if (marks[i] <= marks[i - 1]) {
      fails.push('「现网缺口清单」编号必须递增（规范 §4.2-636）');
      break;
    }
  }
  const scan = extractSection(text, /回归先扫/) || '';
  const locks = extractSection(text, /现网锁/) || '';
  if (locks && /打架/.test(scan)) {
    const near = scan.split('打架').slice(1).join('打架').slice(0, 700);
    const names = near.match(/regression\/(?:local|locks)\/([A-Za-z0-9_.-]+\.cjs)/g) || [];
    names.forEach(function (name) {
      const base = name.replace(/^.*\//, '');
      if (locks.indexOf(base) < 0) {
        fails.push('打架点名的 ' + base + ' 须写入「现网锁」（规范 §4.2-636）');
      }
    });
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
  const bad = [
    '文档版本：2026-10-09av',
    '状态：未开刀。',
    '## 变更日志',
    '- 2026-10-09ar 开工：主人写「开」。产品落地。',
    '## 实现审计',
    '',
    '已开刀。逐环点名。',
    '## 执行记录',
    '',
    '完整 diff 见 commit abc。'
  ].join('\n');
  const badFails = checkPlanOpenState(bad);
  pass('假已开刀红', badFails.length >= 2);
  const good = [
    '文档版本：2026-10-09av',
    '状态：未开刀。',
    '## 变更日志',
    '- 2026-10-09ar：误写入「开工」已删证伪——不算开工。仍未开刀。',
    '## 实现审计',
    '',
    '**未开刀（预修改审计）。**',
    '## 执行记录',
    '',
    '**本方案尚未开刀，无本方案产品 SHA。**'
  ].join('\n');
  pass('对齐绿', checkPlanOpenState(good).length === 0);
  pass('旧文档不追溯', checkPlanOpenState('文档版本：2026-10-09au\n状态：未开刀\n## 实现审计\n\n已开刀。\n').length === 0);
  const missList = [
    '文档版本：2026-10-09aw',
    '状态：未开刀。',
    'checkPlanOpenState',
    '§4.2-535',
    '## 变更日志',
    '- x：仍未开刀。',
    '## 本刀闸/规范文件清单',
    '',
    '| `scripts/lib/tenonrail-plan-triad-close.cjs` | ar | 不改 |',
    '## 实现审计',
    '',
    '**未开刀（预修改审计）。**',
    '## 执行记录',
    '',
    '**本方案尚未开刀，无本方案产品 SHA。**'
  ].join('\n');
  pass('新闸未进清单红', /须进「本刀闸/.test(checkPlanOpenState(missList).join(';')));
  const staleHead = [
    '文档版本：2026-10-16f',
    '状态：已开刀',
    '开刀 commit：`9e88ea82`',
    '## 节清单对照',
    '执行记录 ✓（未开刀态，无产品 SHA）',
    '## SHA 关系',
    '仍待开工轮回填',
    '## 现网缺口清单',
    '| ⑥ | a |',
    '| ⑧ | b |',
    '| ⑦ | c |',
    '## 回归先扫',
    '打架取舍：`regression/local/iron-rules.cjs` 把旧号写成字面',
    '## 现网锁',
    '| 雾 | pause |'
  ].join('\n');
  const staleFails = checkPlanOpenState(staleHead).join(';');
  pass('翻面旧句红', /未开刀态/.test(staleFails) && /9e88ea82/.test(staleFails) && /编号必须递增/.test(staleFails) && /iron-rules\.cjs/.test(staleFails));
  const fresh = staleHead
    .replace('未开刀态，无产品 SHA', '已开刀态，开刀 `9e88ea82`')
    .replace('仍待开工轮回填', '开刀笔 `9e88ea82`')
    .replace('| ⑧ | b |\n| ⑦ | c |', '| ⑦ | b |\n| ⑧ | c |')
    .replace('| 雾 | pause |', '| 壳号 | `iron-rules.cjs` |');
  pass('账平则绿', checkPlanOpenState(fresh).length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsOpenState: needsOpenState,
  checkPlanOpenState: checkPlanOpenState,
  selfCheck: selfCheck
};
