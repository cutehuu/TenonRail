#!/usr/bin/env node
'use strict';
/**
 * 提问逐字分析纪律（2026-12-03 主人令；ask 收到需求时自动附）
 * 收到任何需求时自动附的提示——主人原话逐字，不改写。
 * 治的病：看要求只看半截（写稿用法只看 --help 半截、排障漏查日志、把口令拆 A/B）。
 */
const DISCIPLINE = '【ask纪律】接受到要求的时候，必须逐字分析，拆解要求。不要漏看。';

/** 是否该附纪律：收到自然语言需求（有文字、非纯管理开关）就附。 */
function shouldAttach(requestText) {
  const t = String(requestText || '').trim();
  if (!t) return false;
  /* 纯管理/查询开关不是"需求"，不附（防噪音） */
  if (/^--(?:self-check|status|list-intents|guide|help|ack-result)\b/.test(t)) return false;
  return true;
}

/** 纯函数：给需求原文附上纪律提示（可测、无副作用）。 */
function withDiscipline(requestText) {
  if (!shouldAttach(requestText)) return '';
  return DISCIPLINE + '\n  收到：' + String(requestText).slice(0, 200);
}

function discipline() { return DISCIPLINE; }

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('纪律含主人原话逐字', DISCIPLINE === '【ask纪律】接受到要求的时候，必须逐字分析，拆解要求。不要漏看。');
  ck('普通需求附纪律', /逐字分析/.test(withDiscipline('修复 api/x.php 黑屏')));
  ck('带上需求原文可回读', /修复 api\/x\.php/.test(withDiscipline('修复 api/x.php 黑屏')));
  ck('空需求不附（非恒绿）', withDiscipline('') === '');
  ck('纯管理flag不附（防噪音）', withDiscipline('--self-check') === '');
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[ask纪律] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  process.stdout.write(DISCIPLINE + '\n');
}
module.exports = { discipline: discipline, shouldAttach: shouldAttach, withDiscipline: withDiscipline, DISCIPLINE: DISCIPLINE, selfCheck: selfCheck };
if (require.main === module) main();
