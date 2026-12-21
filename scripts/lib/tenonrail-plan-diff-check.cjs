'use strict';

/**
 * 方案 diff 预检：把“稿子里的 diff 落不下去”变成写作期红。
 * 只读；不进 --check 判定枝，由 tenonrail-plan-preflight 调用。
 */

const fs = require('fs');
const path = require('path');

const DIFF_RE = /```diff[ \t]*\r?\n([\s\S]*?)```/g;
const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function blocks(md) {
  const out = [];
  const src = String(md || '').replace(/\r/g, '');
  let m;
  while ((m = DIFF_RE.exec(src))) {
    const body = m[1];
    const lines = body.split('\n');
    let i = 0;
    while (i < lines.length && lines[i].trim() === '') i += 1;
    if (i >= lines.length || lines[i].indexOf('--- ') !== 0) continue;
    const oldPath = lines[i].slice(4).trim();
    i += 1;
    if (i >= lines.length || lines[i].indexOf('+++ ') !== 0) continue;
    const newPath = lines[i].slice(4).trim();
    out.push({ body: body, oldPath: oldPath, newPath: newPath, isNew: oldPath === '/dev/null' });
  }
  return out;
}

function hunks(body) {
  const lines = String(body || '').replace(/\r/g, '').split('\n');
  const out = [];
  let cur = null;
  lines.forEach(function (line) {
    const h = HUNK_RE.exec(line);
    if (h) {
      cur = {
        header: line,
        oldStart: Number(h[1]),
        oldCount: h[2] == null ? 1 : Number(h[2]),
        newStart: Number(h[3]),
        newCount: h[4] == null ? 1 : Number(h[4]),
        lines: [],
      };
      out.push(cur);
      return;
    }
    if (!cur) return;
    if (line.indexOf('\\') === 0) return;
    const t = line.charAt(0);
    if (t === ' ' || t === '-' || t === '+') cur.lines.push({ type: t, text: line.slice(1) });
  });
  return out;
}

function countOf(h) {
  let oldN = 0;
  let newN = 0;
  let ctx = 0;
  (h.lines || []).forEach(function (l) {
    if (l.type === ' ') { oldN += 1; newN += 1; ctx += 1; }
    else if (l.type === '-') oldN += 1;
    else if (l.type === '+') newN += 1;
  });
  return { oldN: oldN, newN: newN, ctx: ctx };
}

function readJsonText(root, rel) {
  try {
    return fs.readFileSync(path.join(root, rel.replace(/^\//, '').replace(/\//g, path.sep)), 'utf8');
  } catch (e) {
    return '';
  }
}

/** 相对路径归一（去掉 `a/`、`b/`、`./` 前缀，反斜杠换正斜杠）。 */
function relOf(p) {
  return String(p || '').replace(/^a\//, '').replace(/^b\//, '').replace(/^\.\//, '').replace(/\\/g, '/');
}

/** 读一件＝优先读**打过本稿块之后的状态**（ctx.post），没有才读盘（＝同一把尺只作用在"块已在盘"的那几件上）。 */
function fileText(root, rel, ctx) {
  const key = relOf(rel);
  if (ctx && ctx.post && ctx.post[key] != null) return ctx.post[key];
  try {
    return fs.readFileSync(path.join(root, key.replace(/\//g, path.sep)), 'utf8');
  } catch (e) {
    return '';
  }
}

function baselineFails(root, block, jsonTexts) {
  const fails = [];
  (block.body || '').split('\n').forEach(function (line) {
    if (line.charAt(0) !== '+' || line.indexOf('+++ ') === 0) return;
    const jm = /([\w./-]+\.json)/.exec(line);
    if (!jm) return;
    const lm = /(?:indexOf|includes)\(\s*['"]([^'"]+)['"]\s*\)/.exec(line);
    if (!lm) return;
    const rel = jm[1].replace(/^b\//, '');
    const text = jsonTexts && jsonTexts[rel] != null ? jsonTexts[rel] : readJsonText(root, rel);
    if (!text || text.indexOf(lm[1]) < 0) {
      fails.push('基线键不存在：' + jm[1] + ' 无 `' + lm[1] + '`（新增行引用）');
    }
  });
  return fails;
}

function jsonTextsOf(root, list, ctx) {
  const out = Object.create(null);
  list.forEach(function (b) {
    const rel = b.newPath.replace(/^b\//, '');
    if (!/\.json$/.test(rel)) return;
    /* 基线 json 的"打块后状态"由 ctx.post 给（＝逐块重放的结果）；重放取不到才回落到 盘＋本块新增行 */
    if (ctx && ctx.post && ctx.post[relOf(rel)] != null) { out[rel] = ctx.post[relOf(rel)]; return; }
    let base = readJsonText(root, rel);
    const added = (b.body || '').split('\n').filter(function (l) {
      return l.charAt(0) === '+' && l.indexOf('+++ ') !== 0;
    }).map(function (l) { return l.slice(1); }).join('\n');
    out[rel] = base + '\n' + added;
  });
  return out;
}

function globalObjectText(root, name, ctx) {
  if (ctx.objCache[name] != null) return ctx.objCache[name];
  const dirs = ['content', 'scripts'];
  const found = [];
  function walk(dir, relDir) {
    if (found.length) return;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    names.forEach(function (n) {
      if (found.length) return;
      if (n === 'node_modules' || n === 'vendor' || n === '.git' || n === 'build' || n === 'intermediates') return;
      const abs = path.join(dir, n);
      const rel = relDir ? relDir + '/' + n : n;
      let st;
      try { st = fs.statSync(abs); } catch (e) { return; }
      if (st.isDirectory()) { walk(abs, rel); return; }
      if (!/\.(?:js|cjs|mjs)$/.test(n)) return;
      const src = fileText(root, rel, ctx);
      const re = new RegExp('(?:global|window)\\.' + name + '\\s*=\\s*\\{');
      const m = re.exec(src);
      if (m) found.push(src.slice(m.index, m.index + 8000));
    });
  }
  dirs.forEach(function (d) { walk(path.join(root, d), d); });
  ctx.objCache[name] = found.length ? found[0] : '';
  return ctx.objCache[name];
}

function methodFails(root, block, ctx) {
  const fails = [];
  const aliases = Object.create(null);
  const added = (block.body || '').split('\n').filter(function (l) {
    return l.charAt(0) === '+' && l.indexOf('+++ ') !== 0;
  });
  added.forEach(function (line) {
    const am = /(?:var|let|const)\s+(\w+)\s*=\s*(?:global|window)\.(\w+)/.exec(line);
    if (am) aliases[am[1]] = am[2];
    const dm = /(?:global|window)\.(\w+)\.(\w+)\s*\(/.exec(line);
    if (dm) {
      const text = globalObjectText(root, dm[1], ctx);
      if (text && !new RegExp('\\b' + dm[2] + '\\s*:').test(text)) {
        fails.push('全局方法不存在：global.' + dm[1] + '.' + dm[2] + '（新增行调用；本稿件面的块里也没有 `global.' + dm[1] + '` 的 `' + dm[2] + ':` 定义＝要么在本块补定义、要么改成函数引用形，不许两头空）');
      }
    }
  });
  added.forEach(function (line) {
    const cm = /\b(\w+)\.(\w+)\s*\(/.exec(line);
    if (!cm || !aliases[cm[1]]) return;
    const obj = aliases[cm[1]];
    const text = globalObjectText(root, obj, ctx);
    if (text && !new RegExp('\\b' + cm[2] + '\\s*:').test(text)) {
      fails.push('全局方法不存在：' + cm[1] + '（global.' + obj + '）.' + cm[2] + '（新增行调用；本稿件面的块里也没有 `' + cm[2] + ':` 定义＝要么在本块补定义、要么改成函数引用形，不许两头空）');
    }
  });
  return fails;
}

function suiteL2Fails(block) {
  const rel = block.newPath.replace(/^b\//, '');
  if (!/^regression\/local\/[\w.-]+\.cjs$/.test(rel) || !block.isNew) return [];
  const newSrc = (block.body || '').split('\n').filter(function (l) {
    return l.charAt(0) === '+' && l.indexOf('+++ ') !== 0;
  }).map(function (l) { return l.slice(1); }).join('\n');
  const l2 = require('./tenonrail-plan-l2.cjs');
  const r = l2.analyzeSuiteL2(newSrc);
  if (r.strongForbid >= 2) return [];
  return ['新套件 L2 反锁不足 2：' + rel + '（实得 ' + r.strongForbid + '；须 pass(\'L2...\', !/.../.test(...))）'];
}

function suiteProductFails(block) {
  const rel = block.newPath.replace(/^b\//, '');
  if (!/^regression\/local\/[\w.-]+\.cjs$/.test(rel) || !block.isNew) return [];
  const newSrc = (block.body || '').split('\n').filter(function (l) {
    return l.charAt(0) === '+' && l.indexOf('+++ ') !== 0;
  }).map(function (l) { return l.slice(1); }).join('\n');
  if (/(?:content|api|includes|mobile\/android\/app\/src)\//.test(newSrc)) return [];
  return ['新套件未读产品文件：' + rel + '（疑似只测自身/工具，防 A3 假绿）'];
}

/**
 * 逐块对开刀父重放＝拿「打过本稿块之后的状态」当判据面（DIFFCHECK-POSTTREE）。旧形拿**未打补丁的工作区**
 * 当预像，两形假红都从这一处出：① 已打过块的树里那一发工作区判定必报 patch does not apply；② 块里先给全局
 * 对象加成员、紧接着调用它，也被未打的盘读成"方法不存在"。replayBlockToHead 只在 os.tmpdir() 的隔离目录里
 * 动字节、带 GIT_CEILING_DIRECTORIES，不碰真实树；取不到重放结果一律显形成红，不静默。判据松紧一字不动：
 * 真打不进仍然红。
 */
function replayAll(root, list, ref) {
  /* 转调件顶 require 会把 `DIFF_RE` 那行带进同一枚 hunk 的上下文，而那一行的字面三反引号会截断方案里的 diff 围栏
     （§4.2-694 同一枚坑）；写在用点＝导出约束，不是判据约束。Node 对同一模块只加载一次，语义不变。 */
  const reviewDiff = require('./tenonrail-plan-review-diff.cjs');
  const out = [];
  list.forEach(function (b) {
    let rp = null;
    try {
      rp = reviewDiff.replayBlockToHead(b.body, root, ref);
    } catch (e) {
      rp = { ok: false, why: '重放枝抛错：' + String((e && e.message) || e).slice(0, 140) };
    }
    out.push({ block: b, rp: rp });
  });
  return out;
}

/** 打不进就红：红语点名到件，并带上重放自己的诊断（件／hunk 枚数／净增删／声明计数／ref）。 */
function applyFails(reps) {
  const fails = [];
  reps.forEach(function (r) {
    if (r.rp && r.rp.ok) return;
    const why = (r.rp && r.rp.why) ? r.rp.why : '重放无结果（＝没判成，不算过）';
    fails.push('diff 打不进（逐块对开刀父重放判，不拿工作区当预像）：' + relOf(r.block.newPath) + '—' + why);
  });
  return fails;
}

/** 打块后的件面文本（同件多块＝并起来；成员是否存在这类"有没有"的判据只需要见过即可）。 */
function postMapOf(reps) {
  const post = Object.create(null);
  reps.forEach(function (r) {
    if (!r.rp || !r.rp.ok || typeof r.rp.result !== 'string') return;
    const key = relOf(r.block.newPath);
    post[key] = post[key] != null ? post[key] + '\n' + r.rp.result : r.rp.result;
  });
  return post;
}

function checkPlanDiff(md, opts) {
  opts = opts || {};
  if (/状态：\s*已开刀/.test(String(md || ''))) return [];
  const root = opts.root || path.join(__dirname, '..', '..');
  const list = blocks(md);
  if (!list.length) return [];
  const skip = !!opts.skipApply;
  const reviewDiff = require('./tenonrail-plan-review-diff.cjs');
  const ref = reviewDiff.planRef(md);
  const reps = skip ? [] : replayAll(root, list, ref);
  const ctx = { post: skip ? Object.create(null) : postMapOf(reps), objCache: Object.create(null), ref: ref };
  const fails = [];
  const jsonTexts = jsonTextsOf(root, list, ctx);
  list.forEach(function (b) {
    const hs = hunks(b.body);
    if (!hs.length) { fails.push('diff 无 hunk：' + b.newPath); return; }
    hs.forEach(function (h, i) {
      const c = countOf(h);
      if (c.oldN !== h.oldCount || c.newN !== h.newCount) {
        fails.push('diff hunk 行数不符：' + b.newPath + ' 第 ' + (i + 1) + ' 段（old 期望 ' + h.oldCount + ' 实得 ' + c.oldN + '，new 期望 ' + h.newCount + ' 实得 ' + c.newN + '）');
      }
      if (!b.isNew && (h.oldCount === 0 || h.newCount === 0 || c.ctx === 0)) {
        fails.push('diff 缺上下文：' + b.newPath + ' 第 ' + (i + 1) + ' 段（禁止零上下文 hunk）');
      }
    });
    fails.push.apply(fails, baselineFails(root, b, jsonTexts));
    fails.push.apply(fails, methodFails(root, b, ctx));
    fails.push.apply(fails, suiteL2Fails(b));
    fails.push.apply(fails, suiteProductFails(b));
  });
  if (!skip) fails.push.apply(fails, applyFails(reps));
  return fails;
}

module.exports = {
  checkPlanDiff: checkPlanDiff,
  blocks: blocks,
  hunks: hunks,
  countOf: countOf,
  replayAll: replayAll,
  applyFails: applyFails,
  postMapOf: postMapOf,
  relOf: relOf,
};
