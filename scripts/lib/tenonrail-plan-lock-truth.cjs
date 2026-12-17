'use strict';

/**
 * 防回退/锁现网方案禁止假锁（规范 §4.2-495 · 文档≥2026-10-07g）。
 * 07m+ 加真 L2 / 真 strongForbid / mock / 边界 / 现网原文 / 对照已核（§4.2-496）。
 * 闸仍不理解赋值语义。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsLockTruth(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'g';
}

function needsLockTruthM(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'm';
}

function isZeroProductPlan(md) {
  return /0\s*产品\s*diff|零产品\s*diff|防回退|产品代码\s*0|产品\s*0\s*改动|不改产品|核对现网已有，套件锁上/.test(
    String(md || '')
  );
}

function checkLockTruth(md, fails) {
  if (!needsLockTruth(planDocVer(md))) return;
  const src = String(md || '');

  if (isZeroProductPlan(src)) {
    // 只拦开刀口令；变更日志写「删缺则补 / 禁止缺则补」不算
    if (/缺则补赋值|缺则补现网|缺则补产品|套件锁[^。\n；]{0,40}缺则补|缺则补；/.test(src)) {
      fails.push(
        '定了 0 产品/防回退却仍写「缺则补」开刀口令：删补说法，或改成允许改产品并写清改哪行（规范 §4.2-495）'
      );
    }
  }

  if (/刀\s*\d[\s\S]{0,120}行为表|行为表[\s\S]{0,80}(写入|补合同|写清|刀\s*\d)/.test(src)) {
    if (!/写入原文|开刀时照抄|要写入的文本|照抄；不得另写/.test(src)) {
      fails.push('刀改行为表须贴「写入原文」供开刀照抄（规范 §4.2-495）');
    }
  }

  const bangs = src.match(/!\/[A-Za-z][A-Za-z0-9_]*/g) || [];
  if (bangs.length) {
    if (!/套件标记|不进产品|不要求产品源码|函数体.*同时|同时.*含|双条件/.test(src)) {
      fails.push(
        '自测 `!/` 自定义标记须写明是套件标记、如何在真文件核（禁止当产品字样）（规范 §4.2-495）'
      );
    }
  }

  const kick = extractSection(src, /开工前查漏/) || '';
  const sameNameOn = String(kick).split(/\r?\n/).some(function (ln) {
    return /同名另一调用方/.test(ln) && /触发/.test(ln) && !/未触发/.test(ln);
  });
  if (sameNameOn) {
    if (!/套件锁/.test(kick) || !/content\/js\/[\w./-]+\.js/.test(kick)) {
      fails.push(
        '同名另一调用方触发须写套件锁哪个 `content/js/…` 文件（规范 §4.2-495）'
      );
    }
  }

  if (/不做\s*[A-Za-z\u4e00-\u9fff]/.test(src) || /明确不做/.test(src)) {
    const stubRe =
      /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\w+\s*\)\s*\{\s*return\s+\w+\s*===\s*true\s*;?\s*\}/g;
    let m;
    while ((m = stubRe.exec(src))) {
      const name = m[1];
      // 只拦 noXxx / neverXxx 等「不做」假函数名；勿误伤 packNeEngSkip
      if (!/^(no|never|forbid|ban)[A-Z_]/.test(name) && !/不做|不造/.test(name)) {
        continue;
      }
      if (new RegExp(name + '\\s*\\(\\s*true\\s*\\)\\s*===').test(src)) {
        fails.push(
          '「不做」声明禁止造假函数 `'
            + name
            + '` 只锁接线绿；改真锁缺席字样或删掉该断言（规范 §4.2-495）'
        );
      }
    }
  }

  if (needsLockTruthM(planDocVer(src))) {
    checkLockTruthM(src, fails);
  }
}

/** §4.2-496：两轮审残留（假 !/、自造桩/舞台、边界、现网原文、对照占位） */
function checkLockTruthM(src, fails) {
  const self = extractSection(src, /自测回归/) || '';

  // 只拦反引号内的假标记（如 `!/loadedPush缺eng`）；勿误伤正文「!/ 正则」说明
  if (/`!\/[^`]*[\u4e00-\u9fff][^`]*`/.test(self)) {
    fails.push(
      '自测 `!/` 禁止夹中文标记词（恒绿假反锁；须对产品体正则）（规范 §4.2-496）'
    );
  }

  const bareRe = /`!\/([A-Za-z][A-Za-z0-9_]{2,48})`/g;
  let bm;
  while ((bm = bareRe.exec(self))) {
    const id = bm[1];
    const win = self.slice(Math.max(0, bm.index - 100), bm.index + bm[0].length + 120);
    if (/不进\s*strongForbid|对照名|不冒充|套件标记/.test(win)) continue;
    fails.push(
      '自测裸 `!/'
        + id
        + '` 须写成对产品体的正则，或标明对照名/不进 strongForbid（规范 §4.2-496）'
    );
  }

  if (isZeroProductPlan(src)) {
    if (!/二元抉择|不修新事故/.test(src)) {
      fails.push(
        '0 产品/防回退须写二元抉择（不修新事故或改口径允许改产品）（规范 §4.2-496）'
      );
    }
    if (!/拦截边界|不证明运行时|锁源码/.test(src)) {
      fails.push(
        '0 产品/防回退须写拦截边界（锁源码形状≠证运行时无串曲）（规范 §4.2-496）'
      );
    }
  }

  const wantsTrueL2 =
    /extractFn/.test(src)
    || /产品函数体/.test(src)
    || /真\s*L2/.test(src)
    || (/vm\.runInNewContext/.test(src) && /自测回归|穷扫规则/.test(src));
  if (wantsTrueL2) {
    if (!/产品函数体/.test(src) || !/禁止自造桩/.test(src)) {
      fails.push('真 L2/extractFn 须写产品函数体与禁止自造桩（规范 §4.2-496）');
    }
    if (!/mock\s*依据/.test(src)) {
      fails.push('真 L2/extractFn 须写 mock 依据（禁止自造舞台）（规范 §4.2-496）');
    }
    if (/!\/.+\/|!\\?\//.test(self) && /pushed\s*===|vm\.runInNewContext|错齐/.test(src)) {
      if (!/主反锁|vm\s*是主|正则只锁固定形态|不替代\s*vm/.test(src)) {
        fails.push(
          '真 L2 同时有 vm 与 !/ 时须写明：vm 是主反锁，!/正则只锁固定形态（规范 §4.2-496）'
        );
      }
    }
    if (/holdLivePush/.test(src) && /mock\s*依据/.test(src)) {
      if (!/SdyPlayFirstLane|global\.|独立可跑|闭包|禁止改写成恒真|禁止.*恒真/.test(src)) {
        fails.push(
          'mock 依据含 holdLivePush 须写依赖来源或独立可跑/禁止恒真桩（规范 §4.2-496）'
        );
      }
      if (!/跑不通时的处置|补完仍不通|降级/.test(src)) {
        fails.push(
          'mock 依据含 holdLivePush 须写「跑不通时的处置」（补沙箱→回方案降级→禁恒真）（规范 §4.2-496）'
        );
      }
    }
    if (/extractFn/.test(src) && !/截取口径|顶层\s*`?function|恰好\s*1|不跑\s*minify/.test(src)) {
      fails.push(
        '真 L2/extractFn 须写「extractFn 截取口径」（顶层 function、n=1、不跑 minify）（规范 §4.2-496）'
      );
    }
  }

  const lastChk = extractSection(src, /开刀前最后核对/) || '';
  const selfHit = lastChk.match(/(\d{4}-\d{2}-\d{2}[a-z]?)\s*自检/);
  const docV = planDocVer(src);
  if (selfHit && docV && String(selfHit[1]) < String(docV)) {
    fails.push(
      '开刀前最后核对自检版本须跟上文档版本（现 '
        + selfHit[1]
        + ' < '
        + docV
        + '）（规范 §4.2-496）'
    );
  }
  if (lastChk && /第\s*12\s*条|^\|\s*12\s*\|/m.test(lastChk) && /extractFn|产品函数体/.test(src)) {
    if (!/自检[：:][^\n]*12|1\s*[–-]\s*1[2-9]|1\s*[–-]\s*14/.test(lastChk)) {
      fails.push(
        '开刀前最后核对有第 12 条时，自检须覆盖第 12 条（或写 1–12/1–14 齐）（规范 §4.2-496）'
      );
    }
  }

  if ((/实施预演/.test(src) || /###\s*P1\b/.test(src))
    && !/现网原文|开刀前截取/.test(src)) {
    fails.push('实施预演/P 段须标现网原文或开刀前截取（规范 §4.2-496）');
  }

  const accept = extractSection(src, /验收表/) || '';
  if (accept && /对照/.test(accept)) {
    if (/(待核|占位|\bTBD\b)/.test(accept)) {
      fails.push('验收表对照列禁止待核/占位/TBD（规范 §4.2-496）');
    }
    if (/\|/.test(accept) && !/已核|不适用/.test(accept)) {
      fails.push('验收表对照列须写已核或不适用（规范 §4.2-496）');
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

  const badPatch = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '性质：防回退。0 产品 diff。核对现网已有，套件锁上。',
      '## 分刀',
      '| 1 | 套件锁；缺则补赋值 |',
    ].join('\n'),
    badPatch
  );
  pass(
    '0产品+缺则补红',
    badPatch.some(function (f) {
      return /缺则补/.test(f);
    })
  );

  const allowBan = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '性质：防回退。0 产品 diff。核对现网已有，套件锁上。',
      '禁止「缺则补」产品赋值。',
      '## 刀 3',
      '行为表写入原文（H4）',
      '开刀时照抄；不得另写。',
      '> 合同句',
      '## 自测回归',
      '| 1 | a | `!/cutWantOnlyPush` | suite |',
      '套件标记 `!/cutWantOnlyPush` 不进产品；loadedPush 函数体须同时含双条件。',
      '## 开工前查漏',
      '| 同名另一调用方 | 触发：blankOtherCue；套件锁 NextLane → content/js/tenonrailNextLane.js 第 6 条 |',
    ].join('\n'),
    allowBan
  );
  pass('禁止缺则补+原文+套件标记绿', allowBan.length === 0);

  const badBeh = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '## 分刀',
      '| 3 | 行为表写清合同 |',
      '## 自测回归',
      '| 8 | behaviorStackRow | x | suite |',
    ].join('\n'),
    badBeh
  );
  pass(
    '行为表刀无原文红',
    badBeh.some(function (f) {
      return /写入原文/.test(f);
    })
  );

  const badBang = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '## 自测回归',
      '| 1 | a | `!/cutWantOnlyPush` | suite |',
    ].join('\n'),
    badBang
  );
  pass(
    '!/无说明红',
    badBang.some(function (f) {
      return /套件标记/.test(f);
    })
  );

  const badHom = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '## 开工前查漏',
      '| 同名另一调用方 | 触发：blankOtherCue 两处 |',
    ].join('\n'),
    badHom
  );
  pass(
    '同名无套件锁文件红',
    badHom.some(function (f) {
      return /套件锁哪个/.test(f);
    })
  );

  const notTrig = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '## 开工前查漏',
      '| 同名另一调用方 | 未触发。本方案无第二处 |',
    ].join('\n'),
    notTrig
  );
  pass(
    '未触发不算触发',
    notTrig.every(function (f) {
      return !/套件锁哪个/.test(f);
    })
  );

  const badStub = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07g',
      '## 明确不做',
      '不做 B 单轨',
      '```js',
      'function noSingleTrackNoSecOpen(on) { return on === true; }',
      '```',
      'vm：noSingleTrackNoSecOpen(true)===true',
    ].join('\n'),
    badStub
  );
  pass(
    '不做假函数红',
    badStub.some(function (f) {
      return /假函数/.test(f);
    })
  );

  const old = [];
  checkLockTruth(
    '文档版本：2026-10-07f\n0 产品 diff。缺则补赋值。\n',
    old
  );
  pass('07f 不追溯', old.length === 0);

  const fakeBang = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07m',
      '性质：防回退。0 产品 diff。',
      '二元抉择：不修新事故。',
      '拦截边界：锁源码。',
      '## 自测回归',
      '| 1 | a | `!/loadedPush缺eng` | suite |',
      '说明里写 !/ 正则 不算中文标记。',
    ].join('\n'),
    fakeBang
  );
  pass(
    '中文!/红',
    fakeBang.some(function (f) {
      return /中文标记/.test(f);
    })
  );

  const bareId = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07m',
      '0 产品 diff。二元抉择：不修。拦截边界：锁源码。',
      '## 自测回归',
      '| 1 | a | `!/cutWantOnlyPush` | suite |',
    ].join('\n'),
    bareId
  );
  pass(
    '裸标识!/红',
    bareId.some(function (f) {
      return /裸/.test(f) || /对照名/.test(f);
    })
  );

  const noBound = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07m',
      '性质：防回退。0 产品 diff。',
      '二元抉择：不修新事故。',
      '## 自测回归',
      '| 1 | a | x | suite |',
    ].join('\n'),
    noBound
  );
  pass(
    '无拦截边界红',
    noBound.some(function (f) {
      return /拦截边界/.test(f);
    })
  );

  const noMock = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07m',
      '0 产品 diff。二元抉择：不修。拦截边界：锁源码。',
      '真 L2：extractFn 产品函数体。禁止自造桩。',
      '## 自测回归',
      '| 1 | extractFn | `!/cutWant\\s*===\\s*tid/` | suite |',
    ].join('\n'),
    noMock
  );
  pass(
    '无mock依据红',
    noMock.some(function (f) {
      return /mock/.test(f);
    })
  );

  const noVmPrimary = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07n',
      '0 产品 diff。二元抉择：不修。拦截边界：锁源码。',
      '真 L2：extractFn 产品函数体。禁止自造桩。',
      '## mock 依据',
      'holdLivePush ← extractFn；SdyPlayFirstLane；独立可跑；禁止改写成恒真。',
      '## 自测回归',
      '| 1 | pushed === 0 | `!/cutWant\\s*===\\s*tid\\s*\\)\\s*\\)\\s*return/` | suite |',
      'vm.runInNewContext 错齐',
    ].join('\n'),
    noVmPrimary
  );
  pass(
    '无主反锁说明红',
    noVmPrimary.some(function (f) {
      return /主反锁/.test(f);
    })
  );

  const lagSelf = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07n',
      '0 产品 diff。二元抉择：不修。拦截边界：锁源码。',
      '真 L2：extractFn 产品函数体。禁止自造桩。mock 依据。主反锁。vm 是主。',
      '## mock 依据',
      '| holdLivePush | SdyPlayFirstLane | 独立可跑；禁止改写成恒真 |',
      '## 自测回归',
      '| 1 | a | `!/cutWant\\s*===\\s*tid/` | suite |',
      '## 开刀前最后核对',
      '| 12 | extractFn | 有 |',
      '**2026-10-07k 自检：** 1–11 现网齐',
    ].join('\n'),
    lagSelf
  );
  pass(
    '自检滞后红',
    lagSelf.some(function (f) {
      return /自检版本/.test(f) || /第 12/.test(f);
    })
  );

  const noDisp = [];
  checkLockTruth(
    [
      '文档版本：2026-10-07o',
      '0 产品 diff。二元抉择：不修。拦截边界：锁源码。',
      '真 L2：extractFn 产品函数体。禁止自造桩。主反锁。vm 是主。',
      '## mock 依据',
      '| holdLivePush | SdyPlayFirstLane 独立可跑 禁止恒真 |',
      '## 自测回归',
      '| 1 | a | `!/cutWant\\s*===\\s*tid/` | suite |',
    ].join('\n'),
    noDisp
  );
  pass(
    '无跑不通处置或截取口径红',
    noDisp.some(function (f) {
      return /跑不通|截取口径/.test(f);
    })
  );

  return { ok: ok, lines: lines };
}

module.exports = {
  checkLockTruth: checkLockTruth,
  checkLockTruthM: checkLockTruthM,
  selfCheck: selfCheck,
  needsLockTruth: needsLockTruth,
  needsLockTruthM: needsLockTruthM,
  isZeroProductPlan: isZeroProductPlan,
};
