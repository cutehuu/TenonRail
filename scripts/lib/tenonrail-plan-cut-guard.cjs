'use strict';

/**
 * 鲁班锁 · 开刀守卫（§4.2-575）
 *
 * 主人写「开」/「开工」且状态已开刀之后、commit / ota 之前跑：
 *   node scripts/tenonrail-plan-gate.cjs --cut-guard docs/…实施方案.md
 *
 * 三核（闸不理解业务语义 §4.3）：
 * 1. 本轮 git 改动的产品路径 ⊆ 方案「本刀产品文件清单」
 * 2. 「精确实现」每一行：目标正锁字面在文件；「不得再有」负锁字面不在约定范围
 * 3. 本轮改到的 api|includes PHP 同时在 DEPLOY_FILES 与 web-hotfiles
 * 4. 播放核纸面刀：换后 pass 必须已在套件里。路线反证不写死在本文件，
 *    由 scripts/knife-params/ 里匹配上的参数在开刀机器里跑。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const reviewDiff = require('./tenonrail-plan-review-diff.cjs');

const ROOT = path.join(__dirname, '..', '..');

function needsCutGuard(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-12') return true;
  return day === '2026-10-12' && letter >= 'j';
}

function isOpened(md) {
  return /状态：\s*已开刀/.test(String(md || '')) || /状态:\s*已开刀/.test(String(md || ''));
}

const planProductExtensions = 'js|php|java|css|cjs|html|xml|gradle';
const planProductSuffix = new RegExp('\\.(' + planProductExtensions + ')$', 'i');

function isPlanProductPath(s) {
  return require('./tenonrail-product-surface.cjs').isDraftProductPath(s)
    && planProductSuffix.test(s);
}

function parseProductList(md) {
  const text = String(md || '');
  const keep = isPlanProductPath;
  const m = text.match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
  if (m) {
    return m[1]
      .split(/[、,，]/)
      .map(function (s) { return s.trim().replace(/[。．.]+$/, ''); })
      .filter(keep);
  }
  /* 项目符号体例：`## 本刀产品文件清单` 下每行 `- \`path\`` */
  const sec = text.split(/##\s*本刀产品文件清单/)[1] || '';
  const out = [];
  sec.split(/\r?\n/).forEach(function (ln) {
    const b = ln.match(/^\s*[-*]\s+`([^`]+)`/);
    if (b && keep(b[1])) out.push(b[1]);
  });
  return out;
}

function ticks(s) {
  const out = [];
  const re = /`([^`]{2,120})`/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function readRel(rel) {
  return reviewDiff.workTree(rel, ROOT);
}

function gitChangedProduct(root, refA, refB) {
  const cwd = root || ROOT;
  if (refA && refB) {
    const ranged = spawnSync('git', ['diff', '--name-only', refA, refB], { cwd: cwd, encoding: 'utf8' });
    const set = {};
    String(ranged.stdout || '')
      .split(/\r?\n/)
      .map(function (n) { return n.trim().replace(/\\/g, '/'); })
      .filter(Boolean)
      .forEach(function (n) {
        if (isPlanProductPath(n)) set[n] = 1;
      });
    return Object.keys(set);
  }
  const argsList = [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--name-only', '--cached'],
    ['diff', '--name-only'],
  ];
  const set = {};
  argsList.forEach(function (args) {
    const r = spawnSync('git', args, { cwd: cwd, encoding: 'utf8' });
    String(r.stdout || '')
      .split(/\r?\n/)
      .map(function (n) { return n.trim().replace(/\\/g, '/'); })
      .filter(Boolean)
      .forEach(function (n) {
        if (isPlanProductPath(n)) set[n] = 1;
      });
  });
  return Object.keys(set);
}

function exactRows(md, ver) {
  const sec = extractSection(md, /精确实现/) || '';
  const rows = [];
  const prefixes = reviewDiff.diffPrefixes(ver).all;
  String(sec).split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln) || /现网|唯一目标|文件:行号/.test(ln)) return;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    // 两列：| 现网 | 目标 |  → cells[1] 现网 cells[2] 目标
    // 四列：| # | 路径 | 现网 | 目标 | → cells[2] 路径 cells[3] 现网 cells[4] 目标
    let now = '';
    let goal = '';
    if (cells.length >= 5 && new RegExp('(?:' + prefixes + ')/').test(cells[2] || '')) {
      now = (cells[2] || '') + ' ' + (cells[3] || '');
      goal = cells[4] || '';
    } else {
      now = cells[1] || '';
      goal = cells[2] || '';
    }
    const fileM = now.match(reviewDiff.rowPathRe(ver));
    if (!fileM) return;
    rows.push({ kind: 'table', file: fileM[1], now: now, goal: goal, line: ln });
  });
  reviewDiff.parseReviewBlocks(String(sec)).forEach(function (b) {
    const h = reviewDiff.blockHeader(b.text);
    if (!reviewDiff.isAllPath(h.file, ver)) return;
    rows.push({ kind: 'hunk', file: h.file, now: b.text, goal: '', line: 'diff#' + b.startLine, header: h });
  });
  return rows;
}

function extractNamedFn(src, name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

function forbidTokens(goal) {
  const out = [];
  const re = /不得再有\s*`?([^`，。；;\s][^`，。；;]{0,80})`?/g;
  let m;
  while ((m = re.exec(String(goal || '')))) {
    const t = m[1].replace(/[）\)]+$/, '').trim();
    if (t) out.push(t);
  }
  return out;
}

function positiveTokens(goal) {
  const forbid = forbidTokens(goal);
  return ticks(goal).filter(function (t) {
    return !forbid.some(function (f) { return t.indexOf(f) >= 0 || f.indexOf(t) >= 0; });
  });
}

/** 整句字面，或句中的 'CODE' / "CODE" 已出现（允许 err.code = timeoutCode 这种拆开写） */
function tokenInSrc(src, tok) {
  if (!tok) return true;
  if (String(src).indexOf(tok) >= 0) return true;
  const q = String(tok).match(/'([^']{2,80})'|"([^"]{2,80})"/);
  if (q) {
    const lit = q[1] || q[2];
    if (src.indexOf("'" + lit + "'") >= 0 || src.indexOf('"' + lit + '"') >= 0) return true;
  }
  return false;
}

function checkExactApplied(md, fails) {
  const ver = planDocVer(md);
  const cutCommitted = /开刀 commit：\s*`[0-9a-f]{7,40}`/.test(String(md || ''));
  exactRows(md, ver).forEach(function (row) {
    if (row.kind === 'hunk') {
      if (reviewDiff.isDocPath(row.file)) return;
      row.compareWork = !cutCommitted;
      checkHunkApplied(row, fails, md);
      return;
    }
    const src = readRel(row.file);
    if (!src) {
      fails.push('开刀守卫：精确实现文件读不到 ' + row.file + '（规范 §4.2-575）');
      return;
    }
    const forbids = forbidTokens(row.goal);
    forbids.forEach(function (tok) {
      let hay = src;
      if (/Pick|tenonrailHomeAuthorPick/i.test(row.goal + row.now)) {
        const pick = extractNamedFn(src, 'tenonrailHomeAuthorPick');
        if (pick) hay = pick;
      }
      if (tokenInSrc(hay, tok) || hay.indexOf(tok) >= 0) {
        fails.push(
          '开刀守卫：精确实现仍含禁止字面 `' + tok + '` @ ' + row.file + '（规范 §4.2-575）'
        );
      }
    });
    if (/同时在飞|不超过\s*2|flying\s*<\s*2/.test(row.goal) && !/flying\s*<\s*2/.test(src)) {
      fails.push('开刀守卫：精确实现缺少 `flying < 2` @ ' + row.file + '（规范 §4.2-575）');
    }
    const pos = positiveTokens(row.goal);
    if (!pos.length && !forbids.length) {
      // 目标只有「可选第四参 timeoutMs」这类无反引号 → 用裸词
      const bare = String(row.goal).match(/\b(timeoutMs|after_id|LIST_TIMEOUT)\b/);
      if (bare && src.indexOf(bare[1]) < 0) {
        fails.push(
          '开刀守卫：精确实现缺少目标 `' + bare[1] + '` @ ' + row.file + '（规范 §4.2-575）'
        );
      }
    }
    pos.forEach(function (tok) {
      if (/仍是该行|保持/.test(row.goal) && ticks(row.now).indexOf(tok) >= 0) {
        /* 目标复述现网保持字面，下面 keep 核 */
        return;
      }
      if (!tokenInSrc(src, tok)) {
        fails.push(
          '开刀守卫：精确实现缺少目标 `' + tok.slice(0, 60) + '` @ ' + row.file + '（规范 §4.2-575）'
        );
      }
    });
    if (/仍是该行|保持|不传/.test(row.goal)) {
      ticks(row.now).forEach(function (tok) {
        if (!tokenInSrc(src, tok)) {
          fails.push(
            '开刀守卫：精确实现要求保持的现网字面丢失 `' + tok.slice(0, 60) + '` @ ' +
              row.file + '（规范 §4.2-575）'
          );
        }
      });
    }
  });
}

/** 审核对照块的真落地核：块能打进开刀父 ⇒ 重放结果须与工作区逐字节相同（行尾先归一）。
 *  比对只属「已落盘、未 commit」窗口：`开刀 commit` 一钉上，工作区与开刀父重放必然同值，
 *  再比就是自己撞自己——那时只留可打性判据。 */
function checkHunkApplied(row, fails, md) {
  const rel = row.file;
  const work = reviewDiff.workTree(rel, ROOT);
  const ref = reviewDiff.planRef(md);
  if (row.header.kind === 'unified') {
    const rp = reviewDiff.replayBlockToHead(row.now, ROOT, ref);
    if (!rp.ok) {
      fails.push('开刀守卫：审核对照块对开刀父不可 apply（' + rp.why + '）' + rel + '（规范 §4.2-694）');
    } else if (row.compareWork !== false && rp.result !== work) {
      fails.push('开刀守卫：重放结果与工作区不一致，落刀自由发挥了 ' + rel + '（规范 §4.2-694）');
    }
    return;
  }
  if (!work) {
    fails.push('开刀守卫：审核对照块目标文件工作区缺席 ' + rel + '（规范 §4.2-694）');
    return;
  }
  const miss = reviewDiff.addedLines(row.now).filter(function (l) {
    return work.indexOf(l) < 0;
  });
  if (miss.length) {
    fails.push('开刀守卫：' + row.line + ' 块有 ' + miss.length + ' 行未进工作区 ' + rel + ' 首行=' + miss[0].slice(0, 48) + '（规范 §4.2-694）');
  }
}

function planPhpPaths(md) {
  const text = String(md || '').replace(/\r/g, '');
  const face = [];
  function add(raw) {
    let p = String(raw || '').trim();
    if (p.charAt(0) === '`') p = p.slice(1);
    if (p.charAt(p.length - 1) === '`') p = p.slice(0, -1);
    if (p.indexOf('a/') === 0 || p.indexOf('b/') === 0) p = p.slice(2);
    if (!/\.php$/i.test(p) || /\.local\.php$/i.test(p)) return;
    if (!/^(api|includes|pay)\//.test(p)) return;
    if (face.indexOf(p) < 0) face.push(p);
  }
  let inDiff = false;
  const fence = '`' + '`' + '`';
  text.split('\n').forEach(function (line) {
    if (line.indexOf(fence + 'diff') === 0) { inDiff = true; return; }
    if (inDiff && line.indexOf(fence) === 0) { inDiff = false; return; }
    if (inDiff) {
      const m = /^(?:---|\+\+\+)\s+(\S+)/.exec(line);
      if (m) add(m[1]);
    }
    const list = /^本刀产品文件清单：\s*(.*)$/.exec(line);
    if (list) String(list[1] || '').split(/[\s,，、]+/).forEach(add);
  });
  return face;
}
function phpListMiss(paths, deploySrc, hotSrc) {
  const miss = [];
  (paths || []).forEach(function (n) {
    if (!/\.php$/i.test(n) || /\.local\.php$/i.test(n)) return;
    if (!/^(api|includes|pay)\//.test(n)) return;
    const deployHit = String(deploySrc || '').indexOf(n) >= 0;
    const hotHit = String(hotSrc || '').indexOf(n) >= 0;
    if (!deployHit || !hotHit) miss.push(n);
  });
  return miss;
}
function checkPhpLists(changed, fails) {
  const miss = phpListMiss(
    changed,
    readRel('scripts/deploy-native-app-server.cjs'),
    readRel('regression/manifests/web-hotfiles.cjs')
  );
  if (miss.length) {
    fails.push(
      '开刀守卫：改到的 PHP 须同时在 DEPLOY_FILES 与 web-hotfiles：' +
        miss.join(',') + '（规范 §4.2-575）'
    );
  }
}

/**
 * §4.2-629：纯闸刀（零产品码）也要能登记与对账。
 * 判据形状与产品枝一致：改动 ⊆ 清单；但**对账口径必须是提交区间**——
 * 工作区 vs HEAD 会把并发窗口尚未提交的同一目录文件算到本刀头上（实测他窗在途 123 项），
 * 既误红又逼作者冒领别人的改动。开刀 commit 未钉时不查 extra，只查有没有登记清单。
 */
function parseGateList(md) {
  const m = String(md || '').match(/本刀闸\/规范文件清单[：:]\s*([^\n]+)/);
  if (!m) return [];
  return m[1]
    .split(/[、,，]/)
    .map(function (s) { return s.trim().replace(/[。．.]+$/, ''); })
    .filter(function (s) {
      return /^(scripts|regression|docs)\//.test(s);
    });
}

function judgeFileList(o) {
  o = o || {};
  const productList = o.productList || [];
  const gateList = o.gateList || [];
  const productChanged = o.productChanged || [];
  const gateChanged = o.gateChanged || [];
  if (productList.length) {
    const allow = {};
    productList.forEach(function (f) { allow[f] = 1; });
    return productChanged.some(function (f) { return !allow[f]; }) ? 'product-extra' : 'product-ok';
  }
  if (productChanged.length) return 'need-product-list';
  if (!gateList.length) return 'gate-list-missing';
  const allowG = {};
  gateList.forEach(function (f) { allowG[f] = 1; });
  return gateChanged.some(function (f) { return !allowG[f]; }) ? 'gate-extra' : 'gate-only-ok';
}

function gitChangedGateFiles(root, refA, refB) {
  const args = refA && refB
    ? ['diff', '--name-only', refA, refB]
    : ['diff', '--name-only', 'HEAD'];
  const r = spawnSync('git', args, { cwd: root || ROOT, encoding: 'utf8' });
  const set = {};
  String(r.stdout || '')
    .split(/\r?\n/)
    .map(function (n) { return n.trim().replace(/\\/g, '/'); })
    .filter(Boolean)
    .forEach(function (n) {
      if (/^(scripts|regression)\//.test(n) && /\.(js|cjs|json|md|php)$/i.test(n)) set[n] = 1;
    });
  return Object.keys(set);
}

function checkFileList(md, fails) {
  const list = parseProductList(md);
  const gates = parseGateList(md);
  let refs = null;
  try {
    refs = require('./tenonrail-plan-review-copy.cjs').resolveSnapshotRefs(md);
  } catch (eRc) { /* 夹具可无 */ }
  /* 未钉开刀笔：不读工作区。工作区 vs HEAD 会把别的窗口尚未提交的壳号文件算到本刀头上。 */
  const changed = refs ? gitChangedProduct(ROOT, refs.before, refs.after) : [];
  const changedGates = refs ? gitChangedGateFiles(ROOT, refs.before, refs.after) : [];
  const verdict = judgeFileList({
    productList: list,
    gateList: gates,
    productChanged: changed,
    gateChanged: changedGates,
  });
  if (verdict === 'need-product-list') {
    fails.push('开刀守卫：已开刀须有「本刀产品文件清单」；纯闸刀请写「无（纯闸刀）」并列「本刀闸/规范文件清单」（规范 §4.2-575 / §4.2-629）');
    return list;
  }
  if (verdict === 'gate-list-missing') {
    fails.push('开刀守卫：产品零改动的纯闸刀须有「本刀闸/规范文件清单」（规范 §4.2-629）');
    return { list: [], changed: changed };
  }
  if (verdict === 'product-extra') {
    const allow = {};
    list.forEach(function (f) { allow[f] = 1; });
    const extra = changed.filter(function (f) { return !allow[f]; });
    fails.push(
      '开刀守卫：git 改了清单外产品文件：' + extra.slice(0, 8).join(',') +
        '（须 ⊆ 本刀产品文件清单）（规范 §4.2-575）'
    );
    return list;
  }
  if (verdict === 'gate-extra') {
    const allowG = {};
    gates.forEach(function (f) { allowG[f] = 1; });
    const extraG = changedGates.filter(function (f) { return !allowG[f]; });
    fails.push(
      '开刀守卫：开刀笔改了清单外闸文件：' + extraG.slice(0, 8).join(',') +
        '（须 ⊆ 本刀闸/规范文件清单；按提交区间对账）（规范 §4.2-629）'
    );
  }
  return { list: list, changed: changed };
}

function needsReadback(ver) {
  const day = String(ver || '').slice(0, 10);
  return day >= '2026-10-16';
}

/** 只数「同一行既含回读动词、又带 `路径.ext:数字`」的引用，避免把落地清单表里的 `categories.php:60`（TTL 参数）当回读凑数。 */
function countPathLineCites(md, opts) {
  const parts = [extractSection(md, /执行记录/) || ''];
  if (opts && opts.execBody) parts.push(String(opts.execBody));
  else if (opts && opts.planRel) {
    const rel = require('./tenonrail-plan-exec-log.cjs').execLogRel(opts.planRel);
    const abs = path.join(opts.root || ROOT, String(rel || '').replace(/\//g, path.sep));
    if (fs.existsSync(abs)) parts.push(fs.readFileSync(abs, 'utf8'));
  }
  // 产品后缀与清单共用，独立统计仍保留原先能读的脚本类型。
  const re = new RegExp(String.raw`(?<![\w./-])([\w.-]+(?:\/[\w.-]+)*\.(?:${planProductExtensions}|inc|sh|ts|py)):\d+`, 'gi');
  const verb = /(回读|现网|逐字|已核|核对|按 ?diff|diff ?逐字|\bRead\b)/i;
  const expected = opts?.files ? new Set(opts.files) : null;
  const seen = new Set();
  for (const line of parts.join('\n').split(/\r?\n/)) {
    if (!verb.test(line)) continue;
    for (const match of line.matchAll(re)) {
      if (!expected || expected.has(match[1])) seen.add(match[1]);
    }
  }
  return seen.size;
}

/** §4.2-625：已开刀且文档≥2026-10-16 → 执行记录须逐文件回读现网，「路径:行号 + 回读动词」引用处数 ≥ 标改文件数。 */
function checkReadbackPresent(md, fails, opts) {
  if (!needsReadback(planDocVer(md)) || !isOpened(md)) return;
  const files = parseProductList(md);
  if (!files.length) return; // 清单缺失由 checkFileList 已拦
  const cites = countPathLineCites(md, {...opts,files});
  if (cites < files.length) {
    fails.push(
      '开刀守卫：已开刀执行记录须逐文件回读现网——「回读动词 + `路径:行号`」引用 ' + cites +
        ' 处 < 标改文件数 ' + files.length +
        '（「无漂移」不许只写三字；须如「已 Read `content/js/a.js:20-30`、`b.js:50-60`… 与方案 diff 逐字一致」；落地清单表里的 `path.php:60` 参数不计；规范 §4.2-625）'
    );
  }
}


function checkSuiteOpenMode(md, fails) {
  const ver = planDocVer(md);
  if (!ver || ver < '2026-10-29') return;
  const sec = extractSection(md, /自测回归/);
  const ownSec = String(sec).split(/\r?\n/).filter(function (ln) { return !/邻居|复跑/.test(ln); }).join('\n');
  const suites = ownSec.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  const seen = {};
  suites.forEach(function (rel) {
    if (seen[rel]) return;
    seen[rel] = 1;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    const src = fs.readFileSync(abs, 'utf8');
    if (/OPENED\s*=\s*false/.test(src)) {
      fails.push('开刀守卫：点名套件仍是预锁态 ' + rel + '（OPENED=false），开刀同轮须翻 true 并跑绿（规范 §4.2-712）');
    }
  });
}


function checkSuiteRegistered(md, fails) {
  const sec = extractSection(md, /自测回归/);
  const suites = sec.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  const runSrc = readRel('regression/run.cjs');
  const seen = {};
  suites.forEach(function (rel) {
    if (seen[rel]) return;
    seen[rel] = 1;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) { fails.push('开刀守卫：点名套件文件不存在 ' + rel + '（规范 §4.2-127）'); return; }
    const base = path.basename(rel);
    if (runSrc.indexOf("'./local/" + base + "'") < 0) {
      fails.push('开刀守卫：点名套件未注册进 regression/run.cjs ' + rel + '（规范 §4.2-127）');
    }
  });
}

/**
 * N5 审查分档：快档 = 单文件/单域 ＋ 不碰契约/壳/api/版本清单；否则全档；拿不准全档。
 * changed 为方案产品文件清单或实际改动文件相对路径数组。
 */
function reviewTier(md, changed) {
  const observed = Array.isArray(changed) ? changed : [];
  const list = Array.from(new Set(parseProductList(md).concat(observed)
    .map(rel => String(rel || '').replace(/\\/g, '/')).filter(Boolean)));
  const risky = list.filter(function (p) {
    return /^includes\/.*contract/i.test(p) || /^mobile\/android\//.test(p) || /^api\//.test(p)
      || /^content\/version-lists\//.test(p) || /^includes\/.*_contract/i.test(p);
  });
  if (risky.length) return { tier: 'full', reason: '动契约/壳/api/版本清单：' + risky.join(',') };
  if (list.length <= 1) return { tier: 'fast', reason: '产品文件 ≤1' };
  const domains = {};
  list.forEach(function (p) {
    const m = p.match(/^([^/]+\/[^/]+)/);
    domains[m ? m[1] : p] = 1;
  });
  if (Object.keys(domains).length > 1) {
    return { tier: 'full', reason: '跨域：' + Object.keys(domains).join(',') };
  }
  return { tier: 'fast', reason: '单域 ' + Object.keys(domains)[0] };
}

/** run.cjs 里播放核纸面刀那一段。下一段不是 p1–p5 / route-hold 就停。 */
function playbackKnifeSuites() {
  const src = readRel('regression/run.cjs');
  const start = src.indexOf('// playback-core paper knives 2026-11-14');
  if (start < 0) return [];
  const rels = [];
  const re = /require\('\.\/local\/([^']+\.cjs)'\)/g;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(src))) {
    if (!/^(playback-route-hold|p[1-5]-)/.test(m[1])) break;
    rels.push('regression/local/' + m[1]);
  }
  return rels;
}

/** 落刀正文里「同一提交换套件」之后的围栏单行 pass。产品替换围栏里没有这种行。 */
function postPassCalls(md) {
  const src = String(md || '');
  const at = src.search(/同一提交[\s\S]{0,160}?套件/);
  if (at < 0) return [];
  const calls = [];
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  const rest = src.slice(at);
  let block;
  while ((block = fence.exec(rest))) {
    block[1].split(/\r?\n/).forEach(function (line) {
      const m = line.match(/pass\(\s*(['"])([^'"]+)\1\s*,\s*(.+)\)\s*;\s*$/);
      if (m) calls.push({ name: m[2], cond: m[3].trim() });
    });
  }
  return calls;
}

function suiteHasPass(suiteSrc, call) {
  const src = String(suiteSrc || '');
  const named = src.indexOf("pass('" + call.name + "'") >= 0 || src.indexOf('pass("' + call.name + '"') >= 0;
  return named && src.indexOf(call.cond) >= 0;
}

function runLocalSuite(rel) {
  const abs = path.join(ROOT, rel);
  delete require.cache[abs];
  const mod = require(abs);
  if (!mod || typeof mod.run !== 'function') return { ok: false, lines: ['[FAIL] no run'] };
  return mod.run();
}

/**
 * 播放核刀入库前的硬条件。闸面刀没有换后 pass，只要求原套件和路线反证仍绿。
 * 产品刀写了「同一提交换套件」却没把那一行换进套件，直接红。
 */
function checkPlaybackLanding(md, fails) {
  const block = playbackKnifeSuites();
  if (!block.length) return;
  const named = {};
  parseGateList(md).forEach(function (rel) { named[rel] = 1; });
  const sec = extractSection(md, /自测回归/);
  (String(sec).match(/regression\/local\/[\w.-]+\.cjs/g) || []).forEach(function (rel) { named[rel] = 1; });
  const mine = Object.keys(named).filter(function (rel) {
    return block.indexOf(rel) >= 0 && rel.indexOf('playback-route-hold') < 0;
  });
  if (!mine.length) return;
  const wantsSwap = /同一提交[\s\S]{0,160}?套件/.test(String(md || ''));
  if (wantsSwap) {
    const calls = postPassCalls(md);
    if (!calls.length) {
      fails.push('开刀守卫：写了同一提交换套件，落刀正文里却没有单行 pass(...)。换后断言对不上，不准入库');
    }
    calls.forEach(function (call) {
      const hit = mine.some(function (rel) { return suiteHasPass(readRel(rel), call); });
      if (!hit) {
        fails.push(
          '开刀守卫：换后断言 pass(\'' + call.name + '\') 还不在该刀套件里。同一提交必须把落刀正文那一行换进回归，不准带着开刀前的断言入库'
        );
      }
    });
  }
  function noteRed(rel, result) {
    const bad = (result && result.lines || []).filter(function (ln) { return /\[FAIL\]/.test(ln); });
    fails.push('开刀守卫：' + rel + ' 红，落刀偏离。' + bad.slice(0, 6).join(' | '));
  }
  mine.forEach(function (rel) {
    try {
      const result = runLocalSuite(rel);
      if (!result || !result.ok) noteRed(rel, result);
    } catch (eSuite) {
      fails.push('开刀守卫：' + rel + ' 没跑成（' + String((eSuite && eSuite.message) || eSuite).slice(0, 90) + '）');
    }
  });
  try {
    require('./tenonrail-knife-machine.cjs').assertApplied(md, fails);
  } catch (eMachine) {
    fails.push('开刀守卫：开刀机器没跑成（' + String((eMachine && eMachine.message) || eMachine).slice(0, 90) + '）');
  }
}

function checkCutGuard(md, fails, planRel) {
  const ver = planDocVer(md);
  if (!needsCutGuard(ver) && !isOpened(md)) return;
  if (!isOpened(md)) {
    fails.push('开刀守卫：状态不是已开刀，不要跑 --cut-guard（规范 §4.2-575）');
    return;
  }
  const info = checkFileList(md, fails);
  const tier = reviewTier(md, (info && info.changed) || gitChangedProduct());
  process.stdout.write('[tier] ' + tier.tier + '（' + tier.reason + '）\n');
  checkExactApplied(md, fails);
  const changed = (info && info.changed) || gitChangedProduct();
  checkPhpLists(changed, fails);
  checkReadbackPresent(md, fails, { planRel: planRel, root: ROOT });
  checkSuiteOpenMode(md, fails);
  checkSuiteRegistered(md, fails);
  checkPlaybackLanding(md, fails);
}

function runCutGuard(mdPath) {
  const abs = path.isAbsolute(mdPath) ? mdPath : path.join(ROOT, mdPath.replace(/\//g, path.sep));
  const md = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  const fails = [];
  if (!md) {
    fails.push('开刀守卫：读不到方案 ' + mdPath);
    return { ok: false, fails: fails };
  }
  if (!isOpened(md)) {
    return { ok: true, fails: [], skipped: true, reason: '未开刀，跳过' };
  }
  let planRelForGuard = String(mdPath || '').replace(/\\/g, '/');
  if (path.isAbsolute(mdPath)) {
    planRelForGuard = path.relative(ROOT, mdPath).replace(/\\/g, '/');
  }
  checkCutGuard(md, fails, planRelForGuard);
  try {
    let planRelKp = String(mdPath || '').replace(/\\/g, '/');
    if (path.isAbsolute(mdPath)) {
      planRelKp = path.relative(ROOT, mdPath).replace(/\\/g, '/');
    }
    require('./tenonrail-knife-process.cjs').checkPlan(ROOT, planRelKp, md).forEach(function (f) {
      fails.push(f);
    });
  } catch (eKp) {
    fails.push('开刀守卫：三审三核核对没跑成（' + String((eKp && eKp.message) || eKp).slice(0, 90)
      + '）——判据挂载断了不得当作已核（规范 §4.2-712）');
  }
  try {
    const rc = require('./tenonrail-plan-review-copy.cjs');
    if (rc.needsReviewCopy(planDocVer(md))) {
      let planRel = String(mdPath || '').replace(/\\/g, '/');
      if (path.isAbsolute(mdPath)) {
        planRel = path.relative(ROOT, mdPath).replace(/\\/g, '/');
      }
      rc.ensureReviewCopies(md, planRel, ROOT);
      rc.checkReviewCopy(md, planRel, ROOT, fails);
      if (rc.isLastKnifeLanded(md)) {
        try {
          const vc = require('../tenonrail-virus-clock.cjs');
          if (!vc.virusFresh(ROOT).ok) {
            fails.push(
              '最后一刀发版前产品提交晚于病毒库。先 node scripts/tenonrail-virus-clock.cjs --bump 并入库，禁止带红时钟启动 ota（规范 §4.2-64 / §4.2-618）'
            );
          }
        } catch (e2) { /* */ }
      }
    }
  } catch (e) { /* 夹具可无 */ }
  try {
    let planRel = String(mdPath || '').replace(/\\/g, '/');
    if (path.isAbsolute(mdPath)) {
      planRel = path.relative(ROOT, mdPath).replace(/\\/g, '/');
    }
    // CLI 住 scripts/，本文件住 scripts/lib/ ⇒ 必须 `../`；写 `./` 会 MODULE_NOT_FOUND 被下面
    // 归档那个空 catch 一起吞掉，翻面门看着绿其实整枝没跑（落刀轮实测抓到的形状）。
    try {
      require('../tenonrail-plan-retro.cjs').retroArtifact(md, planRel, ROOT, fails);
    } catch (eRetro) {
      fails.push('开刀守卫：复盘核对没跑成（' + String((eRetro && eRetro.message) || eRetro).slice(0, 90)
        + '）——判据挂载断了不得当作已核（规范 §4.2-638）');
    }
    // 顺序锁：先写方案复盘、再落刀成本、最后归档（预写闸按三个 indexOf 反锁）
    try {
      require('../tenonrail-cut-retro.cjs').cutRetroArtifact(md, planRel, ROOT, fails);
    } catch (eCut) {
      fails.push('开刀守卫：落刀成本核对没跑成（' + String((eCut && eCut.message) || eCut).slice(0, 90)
        + '）——判据挂载断了不得当作已核（规范 §4.2-639）');
    }
    require('./tenonrail-plan-archive.cjs').archiveIfLastKnife(md, planRel, ROOT);
  } catch (eArch) { /* */ }
  return { ok: fails.length === 0, fails: fails };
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
  pass('needsCutGuard 12i 否', needsCutGuard('2026-10-12i') === false);
  pass('needsCutGuard 12j 是', needsCutGuard('2026-10-12j') === true);
  pass('isOpened', isOpened('状态：已开刀\n') === true);
  pass('恢复时实际改件列表为空也按批准的两件跨域施工量判全档',
    reviewTier('本刀产品文件清单：includes/a.php、includes/b.php', []).tier === 'full');
  pass('parseProductList', parseProductList(
    '本刀产品文件清单：content/js/a.js、api/b.php。\n'
  ).join(',') === 'content/js/a.js,api/b.php');
  /* 2026-11-24（口径纠正）：产品清单**不认** scripts/ —— 闸面件走「闸/规范文件清单」。
     原断言（54a9ab2b9 加的）要求 scripts/… 也算产品件，与 AGENTS §④ 与 deep-root:310 冲突，
     并且让单元测试 plan-cut-guard 三条判红（产品清单里 .md/.json 也被当产品件）。 */
  pass('parseProductList 不认 scripts 面（闸面件有自己那份清单）', parseProductList(
    '本刀产品文件清单：scripts/content-export-html.cjs\n'
  ).join(',') === '');
  pass('发布根入口与下载 HTML 进入点名施工清单', parseProductList(
    '本刀产品文件清单：version_tenonrail.php、download/index.html、content/x.md、includes/y.json、../index.php、arbitrary.php'
  ).join(',') === 'version_tenonrail.php,download/index.html');
  pass('回读认 HTML 和根入口，重复引用或同名仓外引用不补缺件', (function () {
    const files = ['download/index.html','version_tenonrail.php'];
    const one = '已 Read ' + files[0] + ':1-9；回读 '+files[0]+':4、foo/version_tenonrail.php:1';
    return countPathLineCites('',{files,execBody:one}) === 1
      && countPathLineCites('',{files,execBody:one+'\n已核 '+files[1]+':1-8'}) === 2;
  })());
  pass('forbidTokens', forbidTokens('不得再有 Promise.all(KINDS.map').indexOf('Promise.all(KINDS.map') >= 0);
  pass('extractNamedFn', extractNamedFn(
    'function tenonrailHomeAuthorPick(){ return 1; }\nfunction other(){ DELETE; }',
    'tenonrailHomeAuthorPick'
  ).indexOf('DELETE') < 0);
  pass('tokenInSrc lit', tokenInSrc("err.code = timeoutCode; var x = 'LIST_TIMEOUT';", "err.code = 'LIST_TIMEOUT'"));
  const mdNoRead = '文档版本：2026-10-16a\n状态：已开刀\n## 本刀产品文件清单\n本刀产品文件清单：content/js/a.js、content/js/b.js\n## 执行记录\n开刀 commit：`1111111`。无漂移。\n';
  const fNo = []; checkReadbackPresent(mdNoRead, fNo);
  pass('625 无回读列表红', fNo.some(function (x) { return /路径:行号|标改文件数|回读现网/.test(x); }));
  const mdWithRead = '文档版本：2026-10-16a\n状态：已开刀\n## 本刀产品文件清单\n本刀产品文件清单：content/js/a.js、content/js/b.js\n## 执行记录\n已 Read content/js/a.js:20-30、content/js/b.js:50-60 与方案 diff 逐字一致。开刀 commit：`1111111`。\n';
  const fYes = []; checkReadbackPresent(mdWithRead, fYes);
  pass('625 回读列表足不红', fYes.length === 0);
  const mdTableOnly = '文档版本：2026-10-16a\n状态：已开刀\n## 本刀产品文件清单\n本刀产品文件清单：content/js/a.js、content/js/b.js\n## 执行记录\n| 刀 | 文件 | TTL |\n|---|---|---|\n| A | content/js/a.js:60 | 60 |\n| B | content/js/b.js:60 | 60 |\n';
  const resPath = 'mobile/android/app/src/main/res/';
  const theme = resPath + 'values/styles.xml', variant = resPath + 'values-v31/styles.xml';
  const themes = mdWithRead.replaceAll('content/js/a.js',theme).replaceAll('content/js/b.js',variant);
  const readOk = text => {const fail=[]; checkReadbackPresent(text,fail); return !fail.length;};
  pass('625 两份同名主题须各有本路径回读，重复、漏项、换目录和无回读动词均拒绝',
    parseProductList(themes).length===2 && readOk(themes) &&
    !readOk(themes.replace(variant+':50',theme+':50')) && !readOk(themes.replace(variant+':50','')) &&
    !readOk(themes.replace(variant+':50',resPath+'values-night/styles.xml:50')) &&
    !readOk(themes.split('## 执行记录')[0]+'## 执行记录\n'+theme+':20 '+variant+':50'));
  const fTable = []; checkReadbackPresent(mdTableOnly, fTable);
  pass('625 落地清单表凑数仍红', fTable.length > 0);
  const mdOld = '文档版本：2026-10-15y\n状态：已开刀\n## 本刀产品文件清单\n本刀产品文件清单：content/js/a.js、content/js/b.js\n## 执行记录\n无漂移。\n';
  const fOld = []; checkReadbackPresent(mdOld, fOld);
  pass('625 旧文档不追溯', fOld.length === 0);
  const fSide = [];
  checkReadbackPresent(mdNoRead, fSide, {
    execBody: '已 Read content/js/a.js:20-30、content/js/b.js:50-60 与方案 diff 逐字一致。'
  });
  pass('625 旁路执行记录也算回读', fSide.length === 0);
  pass('629 纯闸刀：产品零改动 + 闸清单齐备 ⇒ gate-only-ok', judgeFileList({
    productList: [], gateList: ['scripts/lib/x.cjs'], productChanged: [], gateChanged: ['scripts/lib/x.cjs'],
  }) === 'gate-only-ok');
  pass('629 纯闸刀：改了清单外闸文件 ⇒ gate-extra', judgeFileList({
    productList: [], gateList: ['scripts/lib/x.cjs'], productChanged: [], gateChanged: ['scripts/lib/y.cjs'],
  }) === 'gate-extra');
  pass('629 纯闸刀：没登记闸清单 ⇒ gate-list-missing', judgeFileList({
    productList: [], gateList: [], productChanged: [], gateChanged: ['scripts/lib/y.cjs'],
  }) === 'gate-list-missing');
  pass('629 不弱化 §4.2-575：改了产品却不登记 ⇒ need-product-list', judgeFileList({
    productList: [], gateList: ['scripts/lib/x.cjs'], productChanged: ['content/js/a.js'], gateChanged: [],
  }) === 'need-product-list');
  pass('629 不弱化 §4.2-575：产品枝超清单仍 product-extra', judgeFileList({
    productList: ['content/js/a.js'], gateList: [], productChanged: ['content/js/b.js'], gateChanged: [],
  }) === 'product-extra');
  pass('未钉开刀笔不读工作区产品文件', /未钉开刀笔/.test(fs.readFileSync(__filename, 'utf8'))
    && /gitChangedProduct\(ROOT, refs\.before, refs\.after\)/.test(fs.readFileSync(__filename, 'utf8')));
  const block = playbackKnifeSuites();
  pass('播放核刀段含反证', block.indexOf('regression/local/playback-route-hold.cjs') >= 0);
  pass('播放核刀段不含下一段', block.indexOf('regression/local/n1-single-fallback.cjs') < 0);
  const swapped = '同一提交把套件换成：\n\n```\n  pass(\'door-art\', src.indexOf("part(\'shell.playerCore\')") >= 0);\n```\n';
  const calls = postPassCalls(swapped);
  pass('换后 pass 能抽出', calls.length === 1 && calls[0].name === 'door-art');
  pass('套件里有换后那一行才算换过', suiteHasPass("pass('door-art', src.indexOf(\"part('shell.playerCore')\") >= 0);", calls[0]));
  pass('还停在开刀前断言不算换过', !suiteHasPass("pass('anchor-held', src.indexOf('old') >= 0);", calls[0]));
  pass('没写换套件就不抽 pass', postPassCalls('状态：已开刀\npass(\'x\', true);').length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  reviewTier: reviewTier,
  needsCutGuard: needsCutGuard,
  isOpened: isOpened,
  isPlanProductPath: isPlanProductPath,
  parseProductList: parseProductList,
  parseGateList: parseGateList,
  judgeFileList: judgeFileList,
  gitChangedGateFiles: gitChangedGateFiles,
  checkFileList: checkFileList,
  exactRows: exactRows,
  checkCutGuard: checkCutGuard,
  checkPlaybackLanding: checkPlaybackLanding,
  postPassCalls: postPassCalls,
  checkReadbackPresent: checkReadbackPresent,
  countPathLineCites: countPathLineCites,
  runCutGuard: runCutGuard,
  selfCheck: selfCheck,
  gitChangedProduct: gitChangedProduct,
  checkHunkApplied: checkHunkApplied,
  planPhpPaths: planPhpPaths,
  phpListMiss: phpListMiss,
  checkPhpLists: checkPhpLists,
};
