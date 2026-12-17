'use strict';
/**
 * 判据：快稿通道必须写「行业最优解」（2026-11-24 主人问出来的洞）
 *
 * 事故链：函数超长只能拆分、修法要对照行业最优——这两条判据只挂在**方案面**
 * （`tenonrail-plan-audio-best.cjs` 由 `tenonrail-plan-gate` 调），快稿通道一路免检。
 * 于是同一件事（选什么修法）在方案刀上必须写对照，在小改上零对照也能过——
 * 我这个会话里就用快稿连落了好几刀，一次行业对照都没写。
 *
 * 本判据把口子钉住：快稿的 `## 已拍板` 里必须有 `行业最优解` 字样；
 * 若写的是「不选行业最优解」，必须跟理由（≥4 字）。
 * 并且带负向夹具：删掉那行必须红——否则这条会像今天这样形同不存在。
 */
const fs = require('fs');
const path = require('path');
const fl = require('../../scripts/lib/tenonrail-plan-fast-lane.cjs');

const ROOT = path.join(__dirname, '..', '..');

const MARK = '快稿：小改';

function draft(body) {
  return [
    '# 夹具',
    '',
    '文档版本：2026-11-24',
    '体裁：快稿',
    MARK,
    '',
    '## 已拍板',
    '',
    body,
    '',
    '## 产品文件清单',
    '',
    '- content/js/x.js',
    '',
    '## 落刀正文',
    '',
    '块 1：`content/js/x.js`。原文：',
    '',
    '```js',
    'var a = 1;',
    '```',
    '',
    '换成：',
    '',
    '```js',
    'var a = 2;',
    '```',
    '',
    '套件：regression/local/apk-download-channel.cjs',
  ].join('\n');
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  /* ① 没写行业最优解 ⇒ 必须红 */
  const missFails = fl.checkSmallSubstance(draft('1. 主人：把这个改掉。'), ROOT);
  pass('① 快稿不写行业最优解 ⇒ 红（负向夹具）',
    missFails.some(function (f) { return /行业最优解/.test(f); }),
    missFails.filter(function (f) { return /行业最优解/.test(f); })[0] || '没红＝口子还开着');

  /* ② 写了「不选行业最优解：理由」⇒ 不因这条红 */
  const okFails = fl.checkSmallSubstance(draft('1. 主人：不选行业最优解：属视觉档位，按现网风格走。'), ROOT);
  pass('② 写了「不选行业最优解 + 理由」⇒ 这条不红',
    !okFails.some(function (f) { return /行业最优解/.test(f); }),
    okFails.filter(function (f) { return /行业最优解/.test(f); })[0] || '');

  /* ②b 2026-11-27 零学习成本：任何自然语言格式都该过（不卡标点/空格/冒号），
     只要理由有实义内容；光秃秃一句「不选行业最优解」仍须红（防假绿）。 */
  const naturalForms = [
    '不选行业最优解：明确 bug 修复',
    '不选行业最优解。理由＝这是明确bug修复',
    '不选行业最优解因为这是明确bug修复',
    '不选行业最优解，理由为主人明确要修',
  ];
  const naturalBad = naturalForms.filter(function (f) {
    return fl.checkSmallSubstance(draft('1. 主人：' + f + '。'), ROOT)
      .some(function (x) { return /行业最优解/.test(x); });
  });
  pass('②b 任意自然语言格式都不卡标点/空格', naturalBad.length === 0,
    naturalBad.join(' | ') || '四种写法全过');
  const bare = fl.checkSmallSubstance(draft('1. 主人：不选行业最优解'), ROOT);
  pass('②c 光秃秃不选行业最优解仍红（防假绿）',
    bare.some(function (x) { return /没给理由/.test(x); }));

  /* ③ 写了但不给理由 ⇒ 红 */
  const noWhy = fl.checkSmallSubstance(draft('1. 主人：不选行业最优解：'), ROOT);
  pass('③ 写「不选」却没理由 ⇒ 红',
    noWhy.some(function (f) { return /没给理由/.test(f); }),
    noWhy.filter(function (f) { return /没给理由/.test(f); })[0] || '没红');

  /* ④ 产品清单改成列表也算可解析（今晚落刀时踩过：只认单行会把合法稿判红） */
  const bulletMd = draft('1. 主人：行业最优解：按网易云那套先淡入再升起。')
    .replace('## 产品文件清单\n\n- content/js/x.js', '## 产品文件清单\n\n- content/js/x.js');
  const bulletFails = fl.checkSmallSubstance(bulletMd, ROOT);
  pass('④ 产品文件清单以列表给出也算可解析',
    !bulletFails.some(function (f) { return /产品文件清单/.test(f); }),
    bulletFails.filter(function (f) { return /产品文件清单/.test(f); })[0] || '');

  /* L2 两条 ASCII 真禁形（锚行首，避免匹配到本文件自身）：判据件里不许出现绕过开关。 */
  const libSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-fast-lane.cjs'), 'utf8');
  pass('L2 判据件不许有跳过行业对照的开关', !/^\s*SKIP-INDUSTRY-BEST/m.test(libSrc));
  pass('L2 判据件不许有「放行一切快稿」的开关', !/^\s*ALLOW-ANY-FAST-LANE/m.test(libSrc));

  return { name: 'local/fast-lane-industry-best', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/fast-lane-industry-best', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
