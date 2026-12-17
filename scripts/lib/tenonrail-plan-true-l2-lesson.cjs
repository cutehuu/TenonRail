'use strict';

/**
 * 防回退 / 真 L2 写作教训清单（规范 §4.2-498 · 文档≥2026-10-07o；硬口径≥07p）。
 * 来自切曲 A 闸叠 10-03 方案 k→p 复审：假桩、假!/、自造舞台、无边界、
 * holdLive 跑不通、extractFn 假绿、自检滞后、无执行记录、
 * 「改回声明」破 0 产品、第 3 环无失败处置。
 * --text 打印；--check 对命中方案红。不给每份方案加必读新节模板。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsLesson(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'o';
}

/** R1/R2 硬口径：文档≥2026-10-07p */
function needsHardCaliber(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'p';
}

/** 放行收口：文档≥2026-10-07q */
function needsReleaseCaliber(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'q';
}

function isZeroProductPlan(md) {
  return /0\s*产品\s*diff|零产品\s*diff|防回退|产品代码\s*0|产品\s*0\s*改动|不改产品|核对现网已有，套件锁上/.test(
    String(md || '')
  );
}

function wantsTrueL2(src) {
  return (
    /extractFn/.test(src)
    || /产品函数体/.test(src)
    || /真\s*L2/.test(src)
    || (/vm\.runInNewContext/.test(src) && /自测回归|穷扫规则/.test(src))
  );
}

/** --text 常驻提醒（写方案时看见） */
const TEXT_BLOCK = [
  '【防回退/真 L2 必写清单 · §4.2-498 · 切曲方案 k→p 教训】命中 0 产品/防回退/extractFn/真 L2 时缺一项 --check 红：',
  '  1) 真 L2：extractFn 产品函数体进 vm；禁止自造桩；禁止 return on===true 假绿',
  '  2) mock 依据表：每项对产品行号；须「跑不通时的处置」（补沙箱→回方案降级→禁恒真；不改产品）',
  '  3) extractFn 截取口径：顶层 function、同名恰好 1、仓内源码不跑 minify；空串须红；',
  '     不认赋值式/方法简写时只准「人工改截取」（套件侧）；禁止「改回声明」破 0 产品（≥07p）；',
  '     字符串/注释内花括号不计入深度（≥07q）',
  '  4) 真 strongForbid：对产品体正则（可被回退违反）；禁中文/裸标识 !/ 冒充；套件 realStrongForbid≥2',
  '  5) vm 是主反锁；!/正则 只锁固定形态，不替代 vm（须写明）',
  '  6) 0 产品：二元抉择 + 拦截边界（锁源码≠证运行时）；禁缺则补开刀',
  '  7) 实施预演/P 段=现网原文；验收对照=已核/不适用',
  '  8) 开刀前三环：截取体独立可跑 / extractFn 唯一 / 内存模拟回退须红；自检版本跟文档版本；',
  '     第 3 环不红（模拟后仍绿）→ 停，回方案查 extractFn 或 vm mock（≥07p）；',
  '     mock 降级须人批，不能自动继续开刀（≥07q）',
  '  9) 已开刀：执行记录 docs/plan-exec/（SHA+路径+diff；不用 GIF）§4.2-497',
  ' 10) 逻辑链必改写产品字面（文件里真有的赋值），禁止只锁方案语义名',
].join('\n');

function checkTrueL2Lesson(md, fails) {
  const ver = planDocVer(md);
  if (!needsLesson(ver)) return;
  const src = String(md || '');
  const hit = isZeroProductPlan(src) || wantsTrueL2(src);
  if (!hit) return;

  if (wantsTrueL2(src)) {
    if (!/开刀前三环|环\s*1[\s\S]{0,40}环\s*2|三环实测/.test(src)) {
      fails.push(
        '真 L2 须写「开刀前三环」（独立可跑 / extractFn 唯一 / 模拟回退须红）（规范 §4.2-498）'
      );
    }
    if (/mock\s*依据/.test(src) && /extractFn/.test(src)) {
      if (!/跑不通时的处置/.test(src)) {
        fails.push(
          '有 mock 依据+extractFn 须有「跑不通时的处置」列/节（规范 §4.2-498）'
        );
      }
    }
    if (/forceRepush/.test(src) && /loadedPush/.test(src) && /release/.test(src)) {
      if (!/双\s*forceRepush|forceRepush.*时序|时序与去重/.test(src)) {
        fails.push(
          '同时点名 loadedPush+release+forceRepush 须写双 forceRepush 时序/去重（规范 §4.2-498）'
        );
      }
    }
  }

  if (isZeroProductPlan(src) && wantsTrueL2(src)) {
    const chain = extractSection(src, /逻辑链/) || '';
    if (chain && /必改/.test(chain)) {
      if (!/content\/js\/|includes\/|api\//.test(chain)) {
        fails.push(
          '防回退真 L2 的逻辑链必改列须点名产品路径（content/js/…）（规范 §4.2-498）'
        );
      }
    }
  }

  if (!needsHardCaliber(ver)) return;

  // R1：0 产品 + 截取口径提到不认写法时，禁止「改回声明」当出路；须「人工改截取」
  if (isZeroProductPlan(src) && /截取口径|extractFn/.test(src)) {
    if (/改回声明/.test(src) && !/禁止.*改回声明|不准.*改回声明|不得.*改回声明/.test(src)) {
      fails.push(
        '0 产品+extractFn：禁止把「改回声明」写成出路；只准「人工改截取」（规范 §4.2-498 · 07p）'
      );
    }
    if (
      /var\s+name\s*=\s*function|不认[\s\S]{0,80}function|Object\.defineProperty/.test(src)
      && !/人工改截取/.test(src)
    ) {
      fails.push(
        '0 产品+截取不认赋值式挂载时须写「人工改截取」（只改套件侧）（规范 §4.2-498 · 07p）'
      );
    }
  }

  // R2：开刀前三环且点名模拟/5f12 回退时，须写第 3 环失败处置
  if (wantsTrueL2(src) && /开刀前三环/.test(src) && /模拟|5f12|内存.*回退/.test(src)) {
    if (
      !/第\s*3\s*环不红|若不红|模拟[\s\S]{0,40}仍绿|仍绿[\s\S]{0,20}停|回方案查\s*extractFn|vm\s*反锁没生效/.test(
        src
      )
    ) {
      fails.push(
        '开刀前三环第 3 环须写失败处置：不红/仍绿→停，回方案查 extractFn 或 vm mock（规范 §4.2-498 · 07p）'
      );
    }
  }

  if (!needsReleaseCaliber(ver)) return;

  // 07q：降级须人批；截取深度不计字符串/注释花括号
  if (wantsTrueL2(src) && /降级/.test(src) && /跑不通|holdLive/.test(src)) {
    if (!/降级须人批/.test(src)) {
      fails.push(
        'mock 降级预案须写「降级须人批」（不能自动继续开刀）（规范 §4.2-498 · 07q）'
      );
    }
  }
  if (wantsTrueL2(src) && /截取口径|extractFn/.test(src)) {
    if (!/字符串\s*\/\s*注释|注释内花括号|不计.*深度/.test(src)) {
      fails.push(
        'extractFn 截取口径须写「字符串/注释内花括号不计入深度」（规范 §4.2-498 · 07q）'
      );
    }
  }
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

  const bad = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07o',
      '性质：防回退。0 产品 diff。',
      '二元抉择：不修。拦截边界：锁源码。',
      '真 L2：extractFn 产品函数体。禁止自造桩。mock 依据。',
      '## 自测回归',
      '| 1 | extractFn | x | suite |',
    ].join('\n'),
    bad
  );
  pass(
    '缺三环红',
    bad.some(function (f) {
      return /开刀前三环/.test(f);
    })
  );

  const good = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07o',
      '0 产品 diff。二元抉择。拦截边界。',
      '真 L2 extractFn 产品函数体 禁止自造桩',
      '## mock 依据',
      '| a | extractFn | 跑不通时的处置 |',
      '## extractFn 截取口径',
      '顶层 function n=1',
      '## 开刀前三环',
      '环1 环2 环3',
      '## 双 forceRepush（时序与去重）',
      'loadedPush release forceRepush',
      '## 逻辑链',
      '| 1 | content/js/tenonrailLyricRetry.js | `eng && eng === tid` |',
    ].join('\n'),
    good
  );
  pass('清单齐绿', good.length === 0);

  const skip = [];
  checkTrueL2Lesson('文档版本：2026-10-07n\n真 L2 extractFn\n', skip);
  pass('07n 不追溯 498', skip.length === 0);

  const r1bad = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07p',
      '0 产品 diff。真 L2 extractFn 产品函数体',
      '## mock 依据',
      '| a | 跑不通时的处置 |',
      '## extractFn 截取口径',
      '不认 var name = function → 停，人工改截取或改回声明',
      '## 开刀前三环',
      '环1 环2 模拟 5f12 回退须红',
      '## 逻辑链',
      '| 1 | content/js/x.js | `a` |',
    ].join('\n'),
    r1bad
  );
  pass(
    '07p 改回声明出路红',
    r1bad.some(function (f) {
      return /改回声明/.test(f);
    })
  );
  pass(
    '07p 第3环无处置红',
    r1bad.some(function (f) {
      return /第 3 环|失败处置/.test(f);
    })
  );

  const r1good = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07p',
      '0 产品 diff。真 L2 extractFn 产品函数体 禁止自造桩',
      '## mock 依据',
      '| a | 跑不通时的处置 |',
      '## extractFn 截取口径',
      '不认 var name = function → 停，人工改截取；禁止改回声明',
      '## 开刀前三环',
      '环1 环2 模拟 5f12。若第 3 环不红（模拟后套件仍绿）→ 停，回方案查 extractFn 或 vm mock',
      '## 逻辑链',
      '| 1 | content/js/x.js | `a` |',
    ].join('\n'),
    r1good
  );
  pass('07p 硬口径齐绿', r1good.length === 0);

  const qbad = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07q',
      '0 产品 diff。真 L2 extractFn 产品函数体 禁止自造桩',
      '## mock 依据',
      '| holdLive | 跑不通时的处置 | 降级为只锁错齐 |',
      '## extractFn 截取口径',
      '不认 var name = function → 停，人工改截取；禁止改回声明',
      '## 开刀前三环',
      '环1 环2 模拟 5f12。若第 3 环不红（模拟后套件仍绿）→ 停，回方案查 extractFn',
      '## 逻辑链',
      '| 1 | content/js/x.js | `a` |',
    ].join('\n'),
    qbad
  );
  pass(
    '07q 缺降级须人批红',
    qbad.some(function (f) {
      return /降级须人批/.test(f);
    })
  );
  pass(
    '07q 缺字符串花括号口径红',
    qbad.some(function (f) {
      return /字符串|不计.*深度/.test(f);
    })
  );

  const qgood = [];
  checkTrueL2Lesson(
    [
      '文档版本：2026-10-07q',
      '0 产品 diff。真 L2 extractFn 产品函数体 禁止自造桩',
      '## mock 依据',
      '| holdLive | 跑不通时的处置 | 降级须人批 |',
      '## extractFn 截取口径',
      '不认 var name = function → 人工改截取；禁止改回声明；字符串/注释内花括号不计入深度',
      '## 开刀前三环',
      '环1 环2 模拟 5f12。若第 3 环不红（模拟后套件仍绿）→ 停，回方案查 extractFn',
      '## 逻辑链',
      '| 1 | content/js/x.js | `a` |',
    ].join('\n'),
    qgood
  );
  pass('07q 放行口径齐绿', qgood.length === 0);

  pass(
    'TEXT_BLOCK 有教训',
    /跑不通时的处置/.test(TEXT_BLOCK)
      && /realStrongForbid/.test(TEXT_BLOCK)
      && /人工改截取/.test(TEXT_BLOCK)
      && /第 3 环不红/.test(TEXT_BLOCK)
      && /降级须人批/.test(TEXT_BLOCK)
      && /字符串\/注释/.test(TEXT_BLOCK)
  );

  return { ok: ok, lines: lines };
}

module.exports = {
  needsLesson: needsLesson,
  needsHardCaliber: needsHardCaliber,
  needsReleaseCaliber: needsReleaseCaliber,
  wantsTrueL2: wantsTrueL2,
  TEXT_BLOCK: TEXT_BLOCK,
  checkTrueL2Lesson: checkTrueL2Lesson,
  selfCheck: selfCheck,
};
