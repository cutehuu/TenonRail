'use strict';

/**
 * 人审方案：变更日志、禁止项清单、活路落地列（规范 §4.2-416 · 文档≥2026-10-05h）。
 * 闸仍不理解语义：只认节名、版本字母、N- 行、落地格字面。
 * 禁止项正文不锁某几个符号（killVisible 只属于车道方案），以免别的新方案误红。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsReview(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'h';
}

function checkReview(md) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsReview(ver)) return fails;
  const log = extractSection(md, /变更日志/);
  if (!log || log.length < 20) {
    fails.push('文档≥2026-10-05h 必须有独立节「变更日志」，只追加不改旧条（规范 §4.2-416）');
  } else if (log.indexOf(ver) < 0 && log.indexOf('05' + (ver.slice(10) || '')) < 0) {
    fails.push('变更日志必须有当前文档版本的追加条（规范 §4.2-416）');
  }
  const list = extractSection(md, /禁止项清单/);
  if (!list || !/N-0?1/.test(list)) {
    fails.push('文档≥2026-10-05h 必须有独立节「禁止项清单」编号 N-（规范 §4.2-416）');
  } else if (!/\.js:[A-Za-z_]/.test(list)) {
    fails.push('禁止项清单至少一行要锚 `文件:函数`（规范 §4.2-416）');
  }
  const live = extractSection(md, /活路/);
  if (!live || !/落地/.test(live.split('\n').slice(0, 8).join('\n'))) {
    fails.push('活路表必须有「落地」列（已改/待改/不改），与文首状态解耦（规范 §4.2-416）');
  } else if (/状态：[^\n]*已开刀/.test(md)) {
    const rows = String(live).split(/\r?\n/).filter(function (ln) {
      return /^\|\s*\d+\s*\|/.test(ln);
    });
    rows.forEach(function (ln) {
      const cells = ln.split('|').map(function (c) { return c.trim(); });
      const mark = cells[4] || '';
      const land = cells[5] || '';
      if (mark === '改' && land !== '已改') {
        fails.push('已开刀后活路标改必须落地=已改：#' + cells[1] + '（规范 §4.2-416）');
      }
      if (mark === '不改' && land !== '不改') {
        fails.push('活路不改必须落地=不改：#' + cells[1] + '（规范 §4.2-416）');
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
  pass(
    '缺变更日志红',
    checkReview('文档版本：2026-10-05h\n状态：已开刀\n## 分刀\n').some(function (f) {
      return /变更日志/.test(f);
    })
  );
  pass('05g 不追溯', checkReview('文档版本：2026-10-05g\n## 分刀\n').length === 0);
  return { ok: ok, lines: lines };
}

module.exports = { checkReview: checkReview, selfCheck: selfCheck, needsReview: needsReview };
