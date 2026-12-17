#!/usr/bin/env node
/* 鲁班锁 · 中控请求规范化（2026-12-09 主人令：0学习成本，喂什么都从正路走）
 *
 * 病：中控把 --ask 文本原样透传给写稿机，写稿机 detect() 用子串正则认动作词，
 *     正常技术叙述里的"写稿/重写"就被误认成口令（"仅写稿不落刀"→needRootCause、
 *     "不重写播放器"→new），agent 按错误指路绕出黑箱。
 * 治：中控派发 draft 前先过本件——识别祈使口令保留，过滤正文噪音触发词，
 *     只把有效需求叙述交下去。打地鼠式改动作词库不可取，此处一处收口。
 *
 * 边界：只规范"喂进中控的 --ask 文本"；不改仓库、不改稿、不碰写稿机内部。
 *     真祈使口令（句首独立动作词）一律保留，不误伤撤稿/接续等语义。
 */
'use strict';

/** 祈使口令：位于句首或独立成句的动作词（写稿机真意图，必须保留） */
const IMPERATIVE = [
  /^\s*(?:请\s*|帮我\s*)?查根因[，,]\s*写稿/,
  /^\s*(?:请\s*|帮我\s*)?(?:先查根因再写稿|查根因写稿)/,
  /^\s*(?:请\s*|帮我\s*)?(?:撤(?:原稿|旧稿)|删(?:旧稿|稿))(?:[，,]\s*写新稿)?/,
  /^\s*(?:请\s*|帮我\s*)?(?:写新稿|起新稿|修旧稿|改旧稿)/,
];

/** 正文噪音：命中这些短语里的动作词是描述，不是口令 */
const NOISE_PHRASES = [
  /仅写稿不落刀/g,
  /不重写(?:播放器|[^\s，,。；;]{1,12})/g,
  /(?:只|仅|不)写稿(?:不|，|,)/g,
  /写稿机(?:内部|自己|自动)/g,
];

function isImperative(text) {
  const t = String(text || '').trim();
  return IMPERATIVE.some(function (r) { return r.test(t); });
}

/** 纯函数：过滤正文里的噪音触发词，保留有效需求。返回 {text, filtered, changed} */
function normalize(text) {
  const raw = String(text || '');
  if (isImperative(raw)) return { text: raw, filtered: [], changed: false };
  let out = raw;
  const filtered = [];
  NOISE_PHRASES.forEach(function (r) {
    r.lastIndex = 0;
    out = out.replace(r, function (m) {
      filtered.push(m);
      /* 用中性描述替换，不删语义：让 detect 看不到触发词，但需求仍完整 */
      if (/不重写/.test(m)) return m.replace('不重写', '不改动');
      if (/写稿/.test(m)) return m.replace('写稿', '起稿');
      return m;
    });
  });
  return { text: out, filtered: filtered, changed: out !== raw };
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  const detect = require('../tenonrail-draft-intent.cjs').detect;

  /* 变异自证：打之前这两条会误判 */
  const a = normalize('根因已印证：小米卡开屏。修法：Java兜底。仅写稿不落刀。');
  ck('噪音"仅写稿不落刀"被过滤', a.changed && detect(a.text).action === 'none');
  const b = normalize('产品件只改 MainActivity，不重写播放器。');
  ck('噪音"不重写播放器"被过滤', b.changed && detect(b.text).action === 'none');

  /* 真口令不误伤 */
  ['查根因，写稿', '撤原稿，写新稿', '修旧稿', '起新稿'].forEach(function (cmd) {
    const n = normalize(cmd);
    ck('口令保留：' + cmd, !n.changed && detect(n.text).action !== 'none');
  });

  /* 正文需求不误改 */
  const c = normalize('修复 api/video-cover.php 黑屏：守卫判定过早。只改该文件。');
  ck('干净需求原样通过', !c.changed && c.text.indexOf('api/video-cover.php') >= 0);

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[请求规范化] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--self-check（中控内部纯函数调用，无 CLI 入参）');
  process.exit(2);
}

module.exports = { normalize: normalize, isImperative: isImperative, selfCheck: selfCheck, NOISE_PHRASES: NOISE_PHRASES };
