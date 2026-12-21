#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 写稿机动作词库（2026-11-27 主人令：自然语言口令直接驱动写稿机）
 *
 * 主人不必学任何命令格式，说人话就行：
 *   「撤原稿」「撤稿」「删旧稿」      → rollback（自动撤稿）
 *   「撤原稿，写新稿」「撤稿重写」    → rollbackThenNew（撤后写新稿）
 *   「修旧稿」「改旧稿」            → revise（在既有稿上改）
 *   「查根因，写稿」                → needRootCause（先查根因，再把根因喂给写稿机）
 *   「写新稿」「起新稿」            → new
 *
 * 本件只做**意图识别**（纯函数），不执行；执行由 tenonrail-draft-ask.cjs 的 run() 分派。
 *
 * 用法：
 *   node scripts/tenonrail-draft-intent.cjs --text="<自然语言>"
 *   node scripts/tenonrail-draft-intent.cjs --self-check
 */
'use strict';

/** 识别动作意图（纯函数） */
function detect(text) {
  const t = String(text || '');
  const hasRollback = /^(?:请\s*|帮我\s*)?(?:(?:撤回?|删(?:除)?)(?:原稿|旧稿|这份稿|那份稿|该稿|稿)(?=$|[\s，,。；;：:]|重写|重新写)|把(?:原稿|旧稿|这份稿|那份稿|该稿)(?:撤了|撤回|撤掉|删掉)(?=$|[\s，,。；;：:]|重写|重新写))/.test(t.trim());
  // 动作必须在命令开头。产品说明、代码引文及否定句中的“重写”没有操作稿件的权限。
  const head = t.trim().replace(/^(?:请(?:帮我)?|帮我)\s*/u, '');
  const hasNew = /^(?:写新稿|起新稿|新写一稿|(?:重写|重新写)(?:一份|这份|这篇|原|旧|新)?稿?)(?=$|[\s，,。；;：:！!])/u.test(head)
    || (hasRollback && /(?:写新稿|起新稿|新写一稿|重写|重新写)(?:一份|这份|原|新)?稿?(?=$|[\s，,。；;：:！!])/u.test(head));
  const hasRevise = /^(?:修旧稿|改旧稿|修稿|改稿|在(?:原|旧|这份|已有)?稿上改)(?=$|[\s，,。；;：:！!])/u.test(head);
  /* 2026-12-09 修："根因已印证/根因是X + 修法 + 产品路径"是**已给结论的正常写稿需求**，
     不是"请主会话去查根因"的口令。原判据 /根因.*写稿/ 把"根因已印证：…。仅写稿不落刀"
     误判成 needRootCause，写稿机直接返回指路不起稿，agent 被迫绕出去查格式查清单——黑箱被拆。
     收窄为：只有明确请求调查的祈使/疑问才触发；已有结论（印证/已查明/根因是/根因：）排除。 */
  const asksInvestigation = /查根因|先查.*再写|根因.{0,8}(?:是什么|待查|不明|还需查)|请.{0,6}查.{0,6}根因/.test(t);
  const hasConclusion = /根因(?:已印证|已查明|已确认|是|：|:)|已印证.{0,12}根因|根因.{0,80}(?:修法|产品文件只改|只改)/.test(t);
  const hasRootCause = asksInvestigation && !hasConclusion;
  /* 复合口令优先：「撤原稿，写新稿」= 撤后写；「查根因，写稿」= 先查根因 */
  if (hasRootCause && (hasNew || /写稿/.test(t))) {
    return { action: 'needRootCause', confidence: 'high',
      why: '「查根因，写稿」＝主会话先查根因，再把根因喂给写稿机产稿' };
  }
  if (hasRollback && hasNew) {
    return { action: 'rollbackThenNew', confidence: 'high',
      why: '「撤原稿，写新稿」＝先撤旧稿，再按根因/诉求写新稿' };
  }
  if (hasRollback) {
    return { action: 'rollback', confidence: 'high', why: '撤稿口令：自动撤回旧稿' };
  }
  if (hasRevise) {
    return { action: 'revise', confidence: 'high', why: '修稿口令：在既有稿上改' };
  }
  if (hasNew) {
    return { action: 'new', confidence: 'medium', why: '写新稿口令' };
  }
  return { action: 'none', confidence: 'low', why: '未命中动作词，按普通 --ask 处理' };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('撤原稿→rollback', detect('撤原稿').action === 'rollback');
  ck('撤稿/删旧稿→rollback', detect('把旧稿撤了').action === 'rollback'
    && detect('删旧稿').action === 'rollback');
  ck('撤原稿写新稿→rollbackThenNew', detect('撤原稿，写新稿').action === 'rollbackThenNew'
    && detect('撤稿重写').action === 'rollbackThenNew');
  ck('查根因写稿→needRootCause', detect('查根因，写稿').action === 'needRootCause'
    && detect('先查根因再写稿').action === 'needRootCause');
  /* 2026-12-09 变异自证：已给结论的写稿需求不得误判成"先查根因"，否则黑箱被拆、agent 被迫查格式。 */
  ck('已给结论的写稿需求不误判为查根因',
    detect('根因已印证：小米卡开屏。修法：Java兜底。仅写稿不落刀。').action === 'none'
    && detect('根因已确认：performCreate 499ms。产品文件只改 MainActivity。').action === 'none');
  ck('明确请求调查仍触发查根因', detect('先查根因，再写稿').action === 'needRootCause');
  ck('修旧稿→revise', detect('修旧稿').action === 'revise');
  ck('写新稿→new', detect('写新稿').action === 'new'
    && detect('请帮我重写这份稿。').action === 'new');
  ck('产品重写器、编辑功能、否定与引文都不派发稿件动作',
    ['修复 content/js/tenonrailCoverLocal.js：封面重写器漏掉本地重写。', '修复网页修改稿件后的图片', '不要重写', '重写器丢失前缀', '原文中有“写新稿”'].every(s => detect(s).action === 'none'));
  ck('普通ask不误命中', detect('修 content/js/a.js 的连点漂移').action === 'none');
  ck('普通产品说明里撤掉清单行不触发撤稿',
    detect('快稿小改。修复冻结树构建，只改 content/version-lists/js-13-probe.php。仅撤掉 slow-fetch.js 的装配行。').action === 'none');
  ck('引用和否定撤稿口令也不执行',
    detect('文档里写「撤稿」说明').action === 'none' && detect('不要撤旧稿').action === 'none');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log([
      '写稿机动作词库（自然语言口令）',
      '  --text="<自然语言>"  识别动作：rollback/rollbackThenNew/revise/needRootCause/new',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  const tf = a.find(function (x) { return x.indexOf('--text=') === 0; });
  if (!tf) { console.error('用法：--text="<自然语言>"'); return 2; }
  console.log(JSON.stringify(detect(tf.slice('--text='.length)), null, 2));
  return 0;
}
module.exports = { detect: detect, selfCheck: selfCheck };
if (require.main === module) process.exit(main());
