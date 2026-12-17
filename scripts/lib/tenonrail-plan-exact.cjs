'use strict';

/**
 * 鲁班锁 · 产品刀须精细实现（2026-10-07u / §4.2-499）
 *
 * 活路标「改」且落在 content/api/includes/mobile 时，开刀前必须有：
 * 预修改：启动 + 实施预演（现网原文代码块）+（精确实现现网→目标 或 落刀正文可拆步）。
 * 落刀正文可拆步且无 diff 时不强制精确实现表。实现细节「要改」禁止「或/或者」。
 */

const { planDocVer } = require('./tenonrail-impl-audit.cjs');
const reviewDiff = require('./tenonrail-plan-review-diff.cjs');

/** 只在同级或更高等级标题处截断（### 子节留在段内） */
/* 2026-12-07：取「实施预演」节时按二级标题截断。
   共享的 extractSection 在 ^#{1,3} 处截断，会把 ### P1/### P2 连同其代码块切掉，
   导致本文件「至少两段现网截取（P1/P2 或两个代码块）」这条永远数不到、金样必假红。 */
function extractPreviewSection(md) {
  const src = String(md || '').replace(/\r\n/g, '\n');
  const m = src.match(/^#{1,2}\s*实施预演.*$/m);
  if (!m || m.index == null) return '';
  const rest = src.slice(m.index + m[0].length);
  const next = rest.search(/^#{1,2}\s+/m);
  return src.slice(m.index, next < 0 ? src.length : m.index + m[0].length + next);
}

function extractSection(md, titleRe) {
  /* 标准化：节提取收拢到 tenonrail-plan-section.extractSection（含标题行），不再自带副本 */
  return require('./tenonrail-plan-section.cjs').extractSection(md, titleRe);
}

function needsExact(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'u';
}

function liveRows(md) {
  const sec = extractSection(md, /活路/) || '';
  return String(sec).split(/\r?\n/).filter(function (ln) {
    return /^\|/.test(ln) && !/\|\s*-+\s*\|/.test(ln) && !/路径:行号|动作|标记/.test(ln);
  });
}

/** 活路标改且路径在取数面（≥2026-10-21h 起含 scripts/regression/docs，旧稿不追溯） */
function productChangeRows(md, ver) {
  const out = [];
  liveRows(md).forEach(function (ln) {
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const spec = cells[2] || '';
    const mark = cells[4] || '';
    if (mark !== '改') return;
    const cited = spec.match(reviewDiff.rowPathRe(ver));
    if (!cited) return;
    out.push({ file: cited[1], line: ln });
  });
  return out;
}

function hasProductKnives(md, ver) {
  return productChangeRows(md, ver).length > 0;
}

/** 落刀正文能拆出步且无认不出＝架构机施工语言已齐（不强制第二套精确实现 diff）。 */
function landExec(md) {
  const km = require('./tenonrail-knife-machine.cjs');
  const parsed = km.parseLand(String(md || ''), []);
  const sec = extractSection(md, /落刀正文/) || '';
  return {
    ok: !!(parsed.steps && parsed.steps.length >= 1 && !(parsed.problems || []).length),
    steps: parsed.steps || [],
    sec: sec
  };
}

function hasApplyDiffs(exact) {
  return reviewDiff.parseReviewBlocks(String(exact || '')).length > 0;
}

function needsKnifeOrFence(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'f';
}

function knifeDoHasOr(md) {
  const bad = [];
  function scan(sec, col, skipRe) {
    String(sec || '').split(/\r?\n/).forEach(function (ln) {
      if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln) || skipRe.test(ln)) return;
      const cells = ln.split('|');
      const cell = cells[col] || '';
      if (/或|或者/.test(cell)) bad.push(cell.replace(/^\s+|\s+$/g, '').slice(0, 40));
    });
  }
  scan(extractSection(md, /分刀/) || '', 2, /做什么/);
  scan(extractSection(md, /开刀清单/) || '', 4, /要改|文件:行号|签名/);
  return bad;
}

function howTodoHasOr(md) {
  const how = extractSection(md, /实现细节/) || '';
  const bad = [];
  String(how).split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln) || /主人原句|人原句|要改的赋值/.test(ln)) return;
    const cells = ln.split('|');
    const todo = cells[3] || '';
    if (/或|或者/.test(todo)) bad.push(todo.slice(0, 40));
  });
  return bad;
}

function needsLiveActionCol(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-17') return true;
  return day === '2026-10-17' && letter >= 'p';
}

function checkLiveActionCol(md, fails) {
  if (!needsLiveActionCol(planDocVer(md))) return;
  const live = extractSection(md, /活路/) || '';
  live.split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    if (cells.length < 6) return;
    if (/不改/.test(cells[5] || '') && cells[4] === '改') {
      fails.push('旁边的解释写了不改，要执行的那一格仍是改（规范 §4.2-643）');
    }
  });
}

function checkExact(md, fails) {
  const ver = planDocVer(md);
  if (!needsExact(ver)) return;
  checkLiveActionCol(md, fails);
  const exactEarly = extractSection(md, /精确实现/) || '';
  if (needsKeepFailBranch(ver)) {
    checkKeepFailBranch(md, fails, exactEarly);
    checkCutLineRole(md, fails);
    checkPageFailToast(md, fails, exactEarly);
  }
  if (needsShowHideCache(ver)) {
    checkOverlayHide(md, fails, exactEarly);
    checkCacheWrite(md, fails, exactEarly);
  }
  if (needsOverlayIdent(ver)) {
    checkOverlayIdent(md, fails, exactEarly);
  }
  if (!hasProductKnives(md, ver)) return;
  const exact = extractSection(md, /精确实现/) || '';
  const land = landExec(md);
  const useLandOnly = land.ok && !hasApplyDiffs(exactEarly) && !hasApplyDiffs(exact);
  if (reviewDiff.needsHunkLine(ver) && !useLandOnly) {
    checkReviewBlocksReplay(md, exactEarly, fails);
  }

  if (!/预修改：启动|预修改启动/.test(md)) {
    fails.push('产品刀须「预修改：启动」（规范 §4.2-499）');
  }
  const preview = extractPreviewSection(md) || extractSection(md, /实施预演/) || '';
  if (preview.length < 80) {
    fails.push('产品刀须独立节「实施预演」（规范 §4.2-499）');
  } else {
    if (!/现网原文|开刀前截取/.test(preview)) {
      fails.push('实施预演须标现网原文或开刀前截取（规范 §4.2-499）');
    }
    if (!/```/.test(preview)) {
      fails.push('实施预演须有代码块贴现网原文（规范 §4.2-499）');
    }
    const pN = (preview.match(/###\s*P\d+/g) || []).length;
    const fenceN = (preview.match(/```/g) || []).length / 2;
    if (pN < 2 && fenceN < 2) {
      fails.push('实施预演至少两段现网截取（P1/P2 或两个代码块）（规范 §4.2-499）');
    }
  }

  if (!useLandOnly) {
    if (exact.length < 80) {
      fails.push('产品刀须独立节「精确实现」（规范 §4.2-499）');
    } else {
      if (!/现网/.test(exact) || !/目标/.test(exact)) {
        fails.push('精确实现表须有「现网」与「目标」列（规范 §4.2-499）');
      }
      const pathHits = String(exact).match(reviewDiff.pathHitRe(ver)) || [];
      if (pathHits.length < 1) {
        fails.push('精确实现须有 路径:行号（规范 §4.2-499）');
      }
      if (!/`[^`]{4,}`/.test(exact)) {
        fails.push('精确实现目标须有反引号字面（规范 §4.2-499）');
      }
      String(exact).split(/\r?\n/).forEach(function (ln) {
        if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln) || /文件:行号|现网|目标/.test(ln)) return;
        const cells = ln.split('|');
        const goal = cells[4] || '';
        if (/或|或者/.test(goal)) {
          fails.push('精确实现目标禁止「或」分叉（须唯一赋值）（规范 §4.2-499）');
        }
      });
    }
  }

  const ors = howTodoHasOr(md);
  if (ors.length) {
    fails.push('实现细节要改禁止「或/或者」（须唯一赋值）（规范 §4.2-499）：' + ors[0]);
  }

  if (needsKnifeOrFence(ver)) {
    const knifeOrs = knifeDoHasOr(md);
    if (knifeOrs.length) {
      fails.push('分刀做什么/开刀清单要改禁止「或」分叉（规范 §4.2-499）：' + knifeOrs[0]);
    }
    if (/pending\s*\?\s*waitHit/.test(exact) && /Promise\.resolve\(false\)/.test(exact)) {
      fails.push('无排队不得跳过一次探测（规范 §4.2-499）');
    }
  }

  const knives = productChangeRows(md, ver);
  const hay = (preview || '') + '\n' + (useLandOnly ? land.sec : exact);
  const missing = [];
  knives.forEach(function (k) {
    const base = k.file.split('/').pop();
    if (hay.indexOf(k.file) < 0 && hay.indexOf(base) < 0) {
      missing.push(base);
    }
  });
  if (missing.length) {
    fails.push(
      (useLandOnly ? '落刀正文/实施预演' : '精确实现/实施预演')
        + '未覆盖活路标改文件：' + missing.slice(0, 5).join(',') + '（规范 §4.2-499）'
    );
  }

  if (!/同义句与文件登记|穷扫规则/.test(md)) {
    fails.push('产品刀预修改须有「同义句与文件登记」或「穷扫规则」（规范 §4.2-499）');
  }

  if (!useLandOnly) checkReviewHunks(md, fails, exact);
  checkCutSheet(md, fails);
}

function needsCutSheet(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'a';
}

function needsKeepFailBranch(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'q';
}

function checkKeepFailBranch(md, fails, exact) {
  if (!needsKeepFailBranch(planDocVer(md))) return;
  const preview = extractPreviewSection(md) || extractSection(md, /实施预演/) || '';
  if (!/fetch\(url/.test(preview)) return;
  reviewDiff.parseReviewBlocks(String(exact || '')).forEach(function (blk) {
    const p = blk.text;
      const body = p;
      if (!/fetch\(url/.test(body)) return;
      const plusOrCtx = body.split('\n').some(function (ln) {
        return (/^\+/.test(ln) || /^ /.test(ln)) && /fetch\(url/.test(ln);
      });
      const minus = body.split('\n').some(function (ln) {
        return /^-/.test(ln) && /fetch\(url/.test(ln);
      });
      if (minus && !plusOrCtx) {
        fails.push('精确实现不得删现网并列失败枝（规范 §4.2-620）');
      }
    });
}

function checkCutLineRole(md, fails) {
  if (!needsKeepFailBranch(planDocVer(md))) return;
  const sheet = extractSection(md, /开刀清单/) || '';
  if (sheet.length < 24) return;
  if (!/签名/.test(sheet) || !/要改/.test(sheet)) {
    fails.push('开刀清单须标清签名行与要改赋值行（规范 §4.2-620）');
  }
}

function needsShowHideCache(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 's';
}

function checkOverlayHide(md, fails, exact) {
  if (!needsShowHideCache(planDocVer(md))) return;
  const ex = String(exact || '');
  if (!/home-catalog-retry/.test(ex) && !/home-catalog-slow/.test(ex)) return;
  if (!/hidden = true/.test(ex)) {
    fails.push('失败显层须写成功/重试时藏（规范 §4.2-622）');
  }
}

function needsOverlayIdent(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 't';
}

function checkOverlayIdent(md, fails, exact) {
  if (!needsOverlayIdent(planDocVer(md))) return;
  const ex = String(exact || '');
  function namesFor(id) {
    const re = new RegExp("var\\s+(\\w+)\\s*=\\s*\\$\\('" + id + "'\\)", 'g');
    const s = {};
    let m;
    while ((m = re.exec(ex))) s[m[1]] = 1;
    return Object.keys(s);
  }
  if (namesFor('home-catalog-slow').length > 1 || namesFor('home-catalog-retry').length > 1) {
    fails.push('同一显层控件须同一标识符（规范 §4.2-623）');
  }
  if (/home-catalog-slow/.test(ex) && /home-catalog-retry/.test(ex)) {
    if (!/slowEl\.hidden = true/.test(ex) || !/retryEl\.hidden = true/.test(ex)) {
      fails.push('成功藏层须 slowEl 与 retryEl 都 hidden = true（规范 §4.2-623）');
    }
  }
}

function checkCacheWrite(md, fails, exact) {
  if (!needsShowHideCache(planDocVer(md))) return;
  const ex = String(exact || '');
  if (!/function writeCatalogCache/.test(ex) && !/writeCatalogCache/.test(ex)) return;
  if (!/writeCatalogCache\(kind,\s*id,\s*data\);/.test(ex)) {
    fails.push('缓存函数须写成功路径调用点（规范 §4.2-622）');
  }
}

function checkPageFailToast(md, fails, exact) {
  if (!needsKeepFailBranch(planDocVer(md))) return;
  if (!/听单/.test(md)) return;
  if (!/详情加载失败/.test(String(exact || '') + md)) return;
  if (!/\+\s*state\.ctx\.toast\('听单加载失败'\)/.test(String(exact || ''))) {
    fails.push('共享 throw 文案须调用方映射页文案（规范 §4.2-620）');
  }
}

function checkCutSheet(md, fails) {
  if (!needsCutSheet(planDocVer(md))) return;
  const sheet = extractSection(md, /开刀清单/) || '';
  if (sheet.length < 24) {
    fails.push('产品刀须独立节「开刀清单」（规范 §4.2-594）');
  }
  if (!/开刀父提交\s*=\s*HEAD/.test(md)) {
    fails.push('须写「开刀父提交 = HEAD」（规范 §4.2-594）');
  }
}

function needsReviewHunk(ver) {
  if (!ver) return false;
  return String(ver).slice(0, 10) >= '2026-10-14';
}

function hunkDeclaredFiles(exact) {
  const files = [];
  String(exact || '').split(/```diff/).slice(1).forEach(function (p) {
    const m = String(p).match(/---\s+(\S+)/);
    if (m) files.push(reviewDiff.stripAb(m[1].replace(/\\/g, '/')));
  });
  return files;
}

function checkReviewHunks(md, fails, exact) {
  const ver = planDocVer(md);
  if (!needsReviewHunk(ver)) return;
  if (!/审核对照/.test(exact || '')) {
    fails.push('精确实现须「审核对照」完整 diff（规范 §4.2-593）');
  }
  const declared = hunkDeclaredFiles(exact);
  if (declared.length < 1) {
    fails.push('精确实现每个活路标改文件须有 ```diff --- 路径（规范 §4.2-593）');
    return;
  }
  reviewDiff.parseReviewBlocks(String(exact || '')).forEach(function (b) {
    const h = reviewDiff.blockHeader(b.text);
    if (!reviewDiff.isAllPath(h.file, ver)) return;
    if (h.kind === 'unified' && !h.countsOk) {
      fails.push('精确实现 diff 块 @@ 行数与实际不符：' + h.file + '（规范 §4.2-694）');
    }
    if (reviewDiff.needsHunkLine(ver) && !h.hasAt && !reviewDiff.anchorCiteRe().test(b.anchorLine)) {
      const bareAt = reviewDiff.hasBareAt(b.text);
      fails.push(bareAt
        ? '精确实现 diff 块无行锚：裸 @@ 不算，须 @@ -起始,行数 +起始,行数 @@（规范 §4.2-694）'
        : '精确实现每个 diff 块须块内 @@ -起始,行数 +起始,行数 @@（规范 §4.2-694）');
    }
  });
  const seen = {};
  declared.forEach(function (f) { seen[f] = true; });
  const missing = [];
  productChangeRows(md, ver).forEach(function (k) {
    if (seen[k.file]) return;
    missing.push(k.file);
  });
  if (missing.length) {
    fails.push('精确实现缺审核对照 diff：' + missing.slice(0, 8).join(',') + '（规范 §4.2-593）');
  }
}

function checkReviewBlocksReplay(md, exact, fails) {
  reviewDiff.checkReviewBlocks(reviewDiff.parseReviewBlocks(String(exact || '')), {
    root: require('path').join(__dirname, '..', '..'),
    ver: planDocVer(md),
    needLine: true,
    replay: true,
    ref: reviewDiff.planRef(md),
    docsCarveOut: true,
  }).forEach(function (t) { fails.push('精确实现 ' + t + '（规范 §4.2-694）'); });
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
  const gold = [
    '文档版本：2026-10-07u',
    '预修改：启动',
    '## 活路',
    '| x | content/js/foo.js:1 `aaaaaa` | `act` | 改 | 待改 |',
    '## 实施预演',
    '现网原文',
    '### P1 foo',
    '```js',
    'function a(){}',
    '```',
    '### P2 bar',
    '```js',
    'function b(){}',
    '```',
    '## 精确实现',
    '| # | 文件:行号 | 现网 | 目标 |',
    '|---|---|---|---|',
    '| 1 | content/js/foo.js:1 | `oldFn` | `newFn` |',
    '## 实现细节',
    '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |',
    '|---|---|---|---|',
    '| t | content/js/foo.js:1 `aaaaaa` | `唯一改` | `bad` |',
    '## 同义句与文件登记',
    '登记 foo.js'
  ].join('\n');
  const fails = [];
  checkExact(gold, fails);
  pass('金样绿', fails.length === 0);
  if (fails.length) fails.forEach(function (f) { lines.push('  gold-fail: ' + f); });

  const noPreview = gold.replace(/## 实施预演[\s\S]*?## 精确实现/, '## 精确实现');
  const f2 = [];
  checkExact(noPreview, f2);
  pass('缺预演红', f2.some(function (f) { return /实施预演/.test(f); }));

  const withOr = gold.replace('`唯一改`', '`A 或 B`');
  const f3 = [];
  checkExact(withOr, f3);
  pass('要改含或红', f3.some(function (f) { return /或/.test(f); }));

  const old = gold.replace('2026-10-07u', '2026-10-07t');
  const f4 = [];
  checkExact(old, f4);
  pass('07t 不追溯', f4.length === 0);

  const gold14 = gold
    .replace('文档版本：2026-10-07u', '文档版本：2026-10-14')
    .replace(
      '| 1 | content/js/foo.js:1 | `oldFn` | `newFn` |',
      [
        '| 1 | content/js/foo.js:1 | `oldFn` | `newFn` |',
        '',
        '审核对照',
        '```diff',
        '--- content/js/foo.js',
        '-oldFn',
        '+newFn',
        '```'
      ].join('\n')
    );
  const f5 = [];
  checkExact(gold14, f5);
  pass('14 有 diff 绿', f5.length === 0);
  if (f5.length) f5.forEach(function (f) { lines.push('  gold14-fail: ' + f); });
  const noDiff = gold.replace('文档版本：2026-10-07u', '文档版本：2026-10-14');
  const f6 = [];
  checkExact(noDiff, f6);
  pass('14 无 diff 红', f6.some(function (f) { return /593|审核对照|diff/.test(f); }));

  const gold14a = gold14.replace('文档版本：2026-10-14', '文档版本：2026-10-14a')
    + '\n## 开刀清单\n开刀父提交 = HEAD\n| 刀 | 文件 |\n';
  const f7 = [];
  checkExact(gold14a, f7);
  pass('14a 有开刀清单绿', f7.length === 0);
  if (f7.length) f7.forEach(function (f) { lines.push('  gold14a-fail: ' + f); });
  const noSheet = gold14.replace('文档版本：2026-10-14', '文档版本：2026-10-14a');
  const f8 = [];
  checkExact(noSheet, f8);
  pass('14a 无开刀清单红', f8.some(function (f) { return /594|开刀清单|开刀父提交/.test(f); }));

  const gold15q = '文档版本：2026-10-15q\n## 实施预演\n```js\nfetch(url, { credentials: \'include\' })\n```\n## 精确实现\n```diff\n--- x.js\n-    return fetch(url, { credentials: \'include\' }).then(function (r) {\n```\n## 开刀清单\n开刀父提交 = HEAD\n| 刀 | 文件 |\n| A | x:1 |\n';
  const f9 = [];
  checkExact(gold15q, f9);
  pass('15q 删失败枝且清单无名红', f9.some(function (f) { return /620/.test(f); }));
  const gold15qOk = gold14a.replace('文档版本：2026-10-14a', '文档版本：2026-10-15q')
    + '签名行 要改赋值\n## 实施预演\n```js\nfetch(url)\n```\n## 精确实现\n```diff\n--- x.js\n function catalogGet(url) {\n     if (state.ctx.fetchJson) {\n+        var D = global.SdyPageDirectFetch;\n     }\n     return fetch(url, { credentials: \'include\' }).then(function (r) {\n```\n';
  const f10 = [];
  checkExact(gold15qOk, f10);
  pass('15q 保留失败枝绿', !f10.some(function (f) { return /620/.test(f); }));
  if (f10.some(function (f) { return /620/.test(f); })) f10.forEach(function (f) { lines.push('  gold15q-fail: ' + f); });

  const gold15s = '文档版本：2026-10-15s\n## 精确实现\n```diff\n+id="home-catalog-retry"\n+function writeCatalogCache(kind, id, data) {\n```\n## 开刀清单\n签名 要改\n';
  const f11 = [];
  checkExact(gold15s, f11);
  pass('15s 无藏无调用红', f11.some(function (f) { return /622/.test(f); }));
  const gold15sOk = '文档版本：2026-10-15s\n## 精确实现\n```diff\n+id="home-catalog-retry"\n+if (retryOk) retryOk.hidden = true;\n+function writeCatalogCache(kind, id, data) {\n+if (!append) writeCatalogCache(kind, id, data);\n```\n## 开刀清单\n签名 要改\n';
  const f12 = [];
  checkExact(gold15sOk, f12);
  pass('15s 有藏有调用绿', !f12.some(function (f) { return /622/.test(f); }));
  if (f12.some(function (f) { return /622/.test(f); })) f12.forEach(function (f) { lines.push('  gold15s-fail: ' + f); });

  const gold15t = '文档版本：2026-10-15t\n## 精确实现\n```diff\n+id="home-catalog-retry"\n+id="home-catalog-slow"\n+var slowOk = $(\'home-catalog-slow\');\n+var slow = $(\'home-catalog-slow\');\n+if (retryOk) retryOk.hidden = true;\n+function writeCatalogCache(kind, id, data) {\n+if (!append) writeCatalogCache(kind, id, data);\n```\n## 开刀清单\n签名 要改\n';
  const f13 = [];
  checkExact(gold15t, f13);
  pass('15t 双名无 slowEl 红', f13.some(function (f) { return /623/.test(f); }));
  const gold15tOk = '文档版本：2026-10-15t\n## 精确实现\n```diff\n+id="home-catalog-retry"\n+id="home-catalog-slow"\n+var slowEl = $(\'home-catalog-slow\');\n+var retryEl = $(\'home-catalog-retry\');\n+if (slowEl) slowEl.hidden = true;\n+if (retryEl) retryEl.hidden = true;\n+function writeCatalogCache(kind, id, data) {\n+if (!append) writeCatalogCache(kind, id, data);\n```\n## 开刀清单\n签名 要改\n';
  const f14 = [];
  checkExact(gold15tOk, f14);
  pass('15t 同名双藏绿', !f14.some(function (f) { return /623/.test(f); }));
  if (f14.some(function (f) { return /623/.test(f); })) f14.forEach(function (f) { lines.push('  gold15t-fail: ' + f); });

  const liveBad = [
    '文档版本：2026-10-17p',
    '## 活路',
    '| 站 | 活路 | 目标动作 | 改 | 说明 |',
    '| C | x | y | 改 | 本行不改，之后加 |',
    '## 论证',
    '双形并写只写在这里。',
  ].join('\n');
  const fb = [];
  checkLiveActionCol(liveBad, fb);
  pass('17p 解释写不改、执行格仍是改则红', fb.some(function (f) { return /要执行的那一格仍是改/.test(f); }));
  const liveOk = liveBad.replace('| 改 | 本行不改', '| 不改 | 本行不改');
  const fg = [];
  checkLiveActionCol(liveOk, fg);
  pass('17p 执行格写成不改则绿', fg.length === 0);

  const orKnife = gold.replace('文档版本：2026-10-07u', '文档版本：2026-10-21f')
    + '\n## 分刀\n| 刀 | 做什么 | 风险 |\n|---|---|---|\n| F | 恒假，或删一句 | x |\n';
  const fOr = [];
  checkExact(orKnife, fOr);
  pass('21f 分刀或红', fOr.some(function (f) { return /或/.test(f); }));
  const skipSeek = gold.replace('文档版本：2026-10-07u', '文档版本：2026-10-21f')
    .replace('`newFn` |', '`newFn` |\npending ? waitHit : Promise.resolve(false)');
  const fSeek = [];
  checkExact(skipSeek, fSeek);
  pass('21f 无飞直接 false 红', fSeek.some(function (f) { return /499/.test(f) && /探测/.test(f); }));

  const goldLand = [
    '文档版本：2026-11-18b',
    '预修改：启动',
    '## 活路',
    '| x | content/js/foo.js:1 `aaaaaa` | `act` | 改 | 待改 |',
    '## 实施预演',
    '现网原文',
    '### P1 foo',
    '```js',
    'function a(){}',
    '```',
    '### P2 bar',
    '```js',
    'function b(){}',
    '```',
    '## 落刀正文',
    'content/js/foo.js 里把 `aaaaaa` 换成：',
    '```',
    'bbbbbb',
    '```',
    '## 实现细节',
    '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |',
    '|---|---|---|---|',
    '| t | content/js/foo.js:1 `aaaaaa` | `唯一改` | `bad` |',
    '## 同义句与文件登记',
    '登记 foo.js',
    '## 开刀清单',
    '开刀父提交 = HEAD',
    '签名 要改'
  ].join('\n');
  const fLand = [];
  checkExact(goldLand, fLand);
  pass('落刀正文可拆步不强制精确实现 diff', !fLand.some(function (f) {
    return /精确实现|593|审核对照|```diff/.test(f);
  }));
  if (fLand.length) fLand.forEach(function (f) { lines.push('  goldLand-fail: ' + f); });

  return { ok: ok, lines: lines };
}

module.exports = {
  needsExact: needsExact,
  needsReviewHunk: needsReviewHunk,
  needsCutSheet: needsCutSheet,
  hasProductKnives: hasProductKnives,
  productChangeRows: productChangeRows,
  landExec: landExec,
  hasApplyDiffs: hasApplyDiffs,
  checkExact: checkExact,
  selfCheck: selfCheck
};
