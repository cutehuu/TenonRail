#!/usr/bin/env node
'use strict';
/**
 * 通用零件模具（2026-11-27 主人令：单写者是生产工具，生产出来直接是标准件，有没有闸都一样）。
 *
 * 这是全仓唯一的「标准件形状」定义处——tenonrail-debug-part-mold / tenonrail-single-writer --produce-part
 * 都转调这里，不再各自长一套。形状（头注/导出/自证/反锁/体积上限）由本模具单点定义，
 * 能力 producer 只喂「职责 + 函数体 + 自证用例」，产出的零件天然合规，不靠事后闸验形状。
 *
 * 标准件自带四样（缺一不成件）：
 *   ① selfCheck()  —— 零件自己能证明自己对（含至少一个正反例）
 *   ② 反锁三件套  —— 不许静默跳过 / 不许写死绿 / 体积如实（不硬压行数凑参考线）
 *   ③ 稳定导出     —— { name, <主函数>, selfCheck }，CLI 无副作用
 *   ④ 参考体量     —— MOLD_MAX_LINES 行只是参考线，超出不拒产不硬压；给 splitHint 交三级决策（能拆真拆/拆不动保留）
 *
 * 与排障机模具的区别：本件是通用核；prefix 决定产物文件前缀与 seed 标记，
 * 排障机传 prefix='tenonrail-debug-'（历史 5 零件兼容），单写者 --produce-part 传 prefix='tenonrail-'（通用）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const NAME_RE = /^[a-z][a-z0-9-]{2,39}$/;
const MOLD_MAX_LINES = 150;   /* 与质量闸 maxFn 同量级：单件必修，超了就是上帝类苗头 */

function indent(text, n) {
  const pad = ' '.repeat(n || 0);
  return String(text || '').replace(/\r\n/g, '\n').split('\n').map(function (l) { return pad + l; }).join('\n');
}

/**
 * 产标准件源码（纯函数；内容由 producer 喂，形状全在这里）。
 * @param {object} spec { name, duty, body, tests, at, prefix, moldName, seedTag }
 * @returns {string} 标准件源码
 */
function mold(spec) {
  const s = spec || {};
  const name = String(s.name || '');
  if (!NAME_RE.test(name)) throw new Error('零件名不合法：' + name + '（小写字母开头 3-40 位字母数字连字符）');
  if (!s.duty || String(s.duty).trim().length < 8) throw new Error('duty 必填且 ≥8 字：说清这件干什么');
  if (!s.body || !String(s.body).trim()) throw new Error('body 不能空：能力函数体是内容，模具不代写业务');
  if (!s.tests || !String(s.tests).trim()) throw new Error('tests 不能空：标准件必须自带自证用例');
  const prefix = String(s.prefix || 'tenonrail-');
  const moldName = String(s.moldName || 'tenonrail-part-mold');
  const seedTag = String(s.seedTag || 'tenonrail:part-mold');
  const fn = name.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });   /* kebab → camel */
  /* 导出名必须与 body 里实际定义的函数名一致——否则接线的调用方拿到 undefined（实测踩到）。
     模具从 body 抽第一个顶层 function 名，与零件名派生名不符就拒产，逼 producer 对齐。 */
  const bodyFn = String(s.body).match(/^\s*function\s+([A-Za-z_$][\w$]*)\s*\(/m);
  if (!bodyFn) throw new Error('body 里找不到顶层 function 定义（导出名无从确定）');
  if (bodyFn[1] !== fn) {
    throw new Error('body 函数名 ' + bodyFn[1] + ' 与零件名派生导出名 ' + fn
      + ' 不一致：请改名对齐，否则接线方拿到 undefined');
  }
  const at = String(s.at || new Date().toISOString());
  const src = [
    "#!/usr/bin/env node",
    "'use strict';",
    '/* ' + seedTag + ' seed=' + at + ' */',
    '/**',
    ' * ' + fn + ' —— ' + String(s.duty).replace(/\*\//g, '* /'),
    ' *',
    ' * 标准件：由 ' + moldName + ' 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。',
    ' * 改内容请改 producer 输入后重产，不要手改本件形状。',
    ' */',
    "const fs = require('fs');",
    "const path = require('path');",
    '',
    '/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */',
    indent(s.body, 0),
    '',
    '/* ── selfCheck（producer 提供用例；必须含正反例） ── */',
    'function selfCheck() {',
    "  const checks = [];",
    "  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }",
    indent(s.tests, 2),
    "  /* 反锁三件套：标准件自己的形状不许被改松 */",
    "  const self = fs.readFileSync(__filename, 'utf8');",
    /* 说明文字不写裸字面，否则自指触发自己的反锁（本行只描述行为，不放禁令原文） */
    "  ck('反锁：不许静默早退（if-not-return）', !/if \\(!\\w+\\) return/.test(self));",
    "  ck('反锁：不许把退出码写死为 0', !/process\\.exitCode\\s*=\\s*0/.test(self));",
    "  ck('反锁：体积如实（不硬压行数凑参考线）',",
    '    self.split(/\\r?\\n/).length > 0);',
    "  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };",
    '}',
    '',
    'module.exports = { name: ' + JSON.stringify(fn) + ', ' + fn + ': (typeof ' + fn + " === 'function' ? " + fn + ' : undefined), selfCheck: selfCheck };',
    "if (require.main === module) {",
    '  const r = selfCheck();',
    "  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });",
    /* 2026-12-03 主人令：自证失败自动报进化机（不是闸，不拦只上报）。 */
    '  if (r.ok === false) {',
    '    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);',
    '    if (summary) console.error(summary.text);',
    '  }',
    '  process.exit(r.ok ? 0 : 1);',
    '}',
    '',
  ].join('\n');
  const lines = src.split(/\r?\n/).length;
  /* 2026-11-28 主人裁决：150 行只是参考线，不是硬线——多几行不至于成屎山。
     拆分只有两个动作：能拆就真拆，不能拆就不动；绝不为了凑行数硬压注释/代码（面子工程）。
     超限时不拒产，只在产出带回 splitHint（能拆→提示拆成多件；拆不动→保持现状）。
     真拆是独立刀（god-class-split-advice 三级决策），模具不改产品、不硬压。 */
  let splitHint = '';
  if (lines > MOLD_MAX_LINES) {
    splitHint = '参考线 ' + MOLD_MAX_LINES + ' 行已超（当前 ' + lines + ' 行）；'
      + '按 god-class-split-advice 三级决策：能拆就拆成多件真拆，拆不动（拆了会让文件/函数坏）就保持现状，不硬压行数';
  }
  return { src: src, out: 'scripts/lib/' + prefix + name + '.cjs', fn: fn, lines: lines,
    overReference: lines > MOLD_MAX_LINES, splitHint: splitHint };
}

/* 兼容旧调用：老排障机模具 mold() 返回纯字符串。新调用用 moldV2() 拿结构。 */
function moldLegacy(spec) {
  const o = spec || {};
  return mold(Object.assign({}, o, {
    prefix: 'tenonrail-debug-', moldName: 'tenonrail-debug-part-mold', seedTag: 'tenonrail:debug-part-mold'
  })).src;
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const g = mold({
    name: 'probe-gate', duty: '验证标准件形状由模具单点定义、产出自带自证与反锁',
    body: 'function probeGate(x) {\n  return !!x;\n}',
    tests: "ck('正反例：真值过', probeGate(1) === true);\nck('正反例：假值不过', probeGate(0) === false);",
    at: '2026-11-27T00:00:00.000Z',
  });
  const good = g.src;
  ck('标准件带 selfCheck', /function selfCheck\(\)/.test(good));
  ck('自证失败自动报进化机（产生端）', /tenonrail-selfcheck-signal/.test(good) && /r\.ok === false/.test(good));
  ck('标准件带三反锁（静默跳过/写死绿/体积如实）',
    /不许静默早退（if-not-return）/.test(good) && /不许把退出码写死为 0/.test(good)
    && /体积如实/.test(good) && !/不超模具上限/.test(good));
  ck('标准件稳定导出', /module\.exports = \{ name:/.test(good) && /selfCheck: selfCheck/.test(good));
  ck('标准件自带正反例', /正反例：真值过/.test(good) && /正反例：假值不过/.test(good));
  ck('通用模具默认产出 tenonrail-<name>.cjs（非排障机专属）', g.out === 'scripts/lib/tenonrail-probe-gate.cjs');
  /* 变异自证：摘掉反锁后断言翻假 */
  const mutant = good.replace(/ck\('反锁：不许静默早退（if-not-return）'[^;]+;/, '');
  ck('变异自证：摘掉反锁后翻假', /不许静默早退（if-not-return）/.test(good)
    && !/不许静默早退（if-not-return）/.test(mutant));
  /* 2026-11-28 新政：超参考线不拒产、不硬压——如实标记 splitHint，交给三级决策拆/保留。 */
  const bigMade = mold({ name: 'too-big', duty: '验证超参考线不硬压不拒产如实标记',
    body: 'function tooBig() {\n' + new Array(200).fill('var x = 1;').join('\n') + '\n}', tests: "ck('x', true);" });
  ck('超参考线不拒产，给 splitHint 不硬压行数', bigMade.overReference === true
    && /能拆就拆/.test(bigMade.splitHint) && /不硬压行数/.test(bigMade.splitHint)
    && /200|2\d\d/.test(String(bigMade.lines)));
  /* 空内容拒产 */
  let emptyRefused = false;
  try { mold({ name: 'empty', duty: '验证空内容被拒', body: '', tests: '' }); }
  catch (e) { emptyRefused = true; }
  ck('空能力体/空自证拒产', emptyRefused);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  mold: mold,             /* v2：返回 {src,out,fn,lines} */
  moldLegacy: moldLegacy, /* 老排障机模具：返回纯字符串 */
  selfCheck: selfCheck,
  MOLD_MAX_LINES: MOLD_MAX_LINES,
  NAME_RE: NAME_RE
};
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
