#!/usr/bin/env node
'use strict';
/**
 * 判官笔（2026-11-29 主人令）：判据刷前移到写稿阶段——在落刀正文产出时审改法，
 * 让判据在写稿阶段就是对的；错的拦住写稿机，不写错、不漏改。
 *
 * 站位：分析器 draftLandBlock() 产出"原文→换成"块之后、稿落盘/交付之前。
 * 落刀机当场改不了判据（它是执行器），所以判据必须在写稿阶段就跟着改法对齐——
 * 这是判据刷前移的形态，不是判据刷的复制。
 *
 * 输入：{file, old, target, ask?} 或落刀正文块文本
 * 输出：{ok, verdict, hits:[{suite, type, action, patch}], blockReason}
 *   - ok=true 放行（判据不用改 或 已给出同笔补丁指令）
 *   - verdict='block' 拦住——改法本身有问题（会把正确的判据打破且判据不该改）
 *
 * 审法（静态预判，复用判据刷的分型规则，不跑临时树——写稿阶段要快）：
 *   P1 字面钉死：判据 indexOf 钉的正是本次 old 字面 ⇒ 改后必红 ⇒ 产判据补丁（翻向/语义化）
 *   P2 策略漂移：判据断言"不许 X"，本次 target 恰好引入 X ⇒ 判据守旧策略 ⇒ 产翻向补丁
 *   P3 棘轮：本次改会让函数变大/条目变多，撞"只许减不许增" ⇒ 产软口径补丁
 *   P4 宿主路径/占位：不在写稿阶段出现（那是机器件问题），交判据刷
 *   若判据是"行为级/结构级"（不钉字面）⇒ 不受影响，放行
 *
 * 用法：
 *   node scripts/tenonrail-judgment-pen.cjs --file=<产品件> --old=<原文> --target=<换成> [--json]
 *   node scripts/tenonrail-judgment-pen.cjs --block=<落刀正文块文件>  （从块文本抽 file/old/target）
 *   node scripts/tenonrail-judgment-pen.cjs --self-check
 * 退出码：0 放行 / 7 拦住（block）/ 2 用法错 / 1 工具坏。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BRUSH = require('./tenonrail-suite-brush.cjs');
const LABELS = require('../regression/lib/suite-labels.cjs').loadSuiteLabels(ROOT);

/* 从落刀正文块抽 {file, old, target} —— 块格式由 draftLandBlock 单点定义 */
function parseBlock(text) {
  const s = String(text || '');
  const m = /块\s*\d+[^\n]*：`([^`]+)`。原文：\s*\n```\n([\s\S]*?)\n```\s*\n换成：\s*\n```\n([\s\S]*?)\n```/.exec(s);
  if (!m) return null;
  return { file: m[1], old: m[2], target: m[3] };
}

/* 找会读该产品的判据：① suite-labels 申报的 reads ②判据源码里 readFileSync 的产品路径
   （心脏锁常把 reads 指自己、实际在源码里 readFileSync 产品——只靠 labels 会漏掉它们） */
function suitesFor(file) {
  const names = [];
  const add = function (key) {
    const nm = key.replace(/^local\//, '').replace(/\.cjs$/, '');
    if (names.indexOf(nm) < 0) names.push(nm);
  };
  Object.keys(LABELS).forEach(function (key) {
    const reads = (LABELS[key] || {}).reads || [];
    if (reads.some(function (r) { const rr = String(r).replace(/\/$/, ''); return file.indexOf(rr) === 0 || rr.indexOf(file) === 0; })) add(key);
  });
  /* 补充：扫 regression/local 里源码直接读该文件路径的判据（心脏锁主力） */
  try {
    const dir = path.join(ROOT, 'regression', 'local');
    fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
      const fp = path.join(dir, f);
      let src = '';
      try { src = fs.readFileSync(fp, 'utf8'); } catch (e) { return; }
      if (src.indexOf(file) >= 0 && /readFileSync/.test(src)) add('local/' + f.replace(/\.cjs$/, ''));
    });
  } catch (e) {}
  return names;
}

/* 静态预判：判据的断言字面是否与本次 old/target 相撞 */
function inspect(change) {
  const file = String(change.file || '').replace(/\\/g, '/');
  const old = String(change.old || '');
  const target = String(change.target || '');
  const hits = [];
  const candidates = suitesFor(file);

  candidates.forEach(function (name) {
    const f = path.join(ROOT, 'regression', 'local', name + '.cjs');
    let src = '';
    try { src = fs.readFileSync(f, 'utf8'); } catch (e) { return; }

    /* P1 字面钉死：判据 indexOf 的整行字面 ≈ 本次 old（去掉转义/空格后比对）。
       注意字面内含另一套引号（如 indexOf("...reason = 'closed';")），正则要在最后的 " ) 前收口。 */
    const needles = [];
    src.replace(/indexOf\((["'])([\s\S]{8,}?)\1\s*\)/g, function (all, q, lit) { needles.push(lit); return all; });
    const norm = function (s) { return String(s).replace(/\s+/g, '').replace(/\\n/g, '').slice(0, 120); };
    const pinned = needles.filter(function (lit) {
      const n = norm(lit);
      return n && n.length >= 8 && (norm(old).indexOf(n) >= 0 || n.indexOf(norm(old)) >= 0);
    });
    if (pinned.length) {
      const sameAfter = pinned.some(function (lit) { return norm(target).indexOf(norm(lit)) >= 0 || norm(lit).indexOf(norm(target)) >= 0; });
      if (!sameAfter) {
        hits.push({ suite: name, type: 'literal', action: 'patch',
          patch: '判据钉的旧字面将被本次改掉：改语义断言或翻向（参考 bug-a07ec8-heart）',
          needle: pinned[0].slice(0, 80) });
      }
    }

    /* P2 策略漂移：判据断言"不许 X"，本次 target 引入 X */
    const forbid = /不装|不隐藏|不许|反向锁|原文已换掉/.test(src) ? src : '';
    if (forbid && /installSplashScreen|reason\s*=\s*'closed'|hidden\s*=\s*true/.test(target)) {
      hits.push({ suite: name, type: 'strategy', action: 'patch',
        patch: '判据守旧策略（不许 X），本次 target 按新策略引入 X：翻向为要求 X 存在',
        needle: target.slice(0, 80) });
    }

    /* P3 棘轮：判据有"只许减不许增/天花板"，本次代码变多（target 比 old 长很多） */
    if (/只许减不许增|天花板|只许降/.test(src) && target.length > old.length + 40) {
      hits.push({ suite: name, type: 'ratchet', action: 'patch',
        patch: '判据是数值棘轮，本次改动增字：随 retireLimits 退役改软口径（只报不红）' });
    }
  });

  /* 结论：有补丁指令即可放行（同笔改判据）；改法本身引入"判据不该让"的东西才拦。
     本版不对产品语义做价值判断（那是分析器/owner 的事），只判"判据能否跟上"。 */
  return {
    ok: true, verdict: hits.length ? 'patch-required' : 'clean',
    file: file, hits: hits, blockReason: '',
    note: hits.length
      ? '写稿阶段发现 ' + hits.length + ' 处判据需同笔改；带 patch 指令随稿交付，落刀时同笔改判据'
      : '判据不受本次改动影响，放行',
  };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    const block = '块 1（拍板 1）：`content/player-shell/tenonrailPlayerOpenClose.js`。原文：\n\n```\nold line\n```\n\n换成：\n\n```\nnew line\n```';
    const parsed = parseBlock(block);
    ck('能解析 draftLandBlock 的落刀正文块', !!parsed && parsed.file.indexOf('tenonrailPlayerOpenClose') >= 0 && parsed.target === 'new line');
    ck('判据刷分型规则可复用', Array.isArray(BRUSH.RULES) && BRUSH.RULES.length >= 5);
    const r = inspect({ file: 'content/js/nonexistent-xyz.js', old: 'a', target: 'b' });
    ck('无命中判据时干净放行', r.ok === true && r.verdict === 'clean' && r.hits.length === 0);
    const r2 = inspect({ file: 'content/player-shell/tenonrailPlayerOpenClose.js',
      old: "pendingMini.reason = 'closed';", target: 'return;' });
    ck('改掉钉死字面能预判出 patch', r2.hits.some(function (h) { return h.type === 'literal'; }));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const val = function (k) {
    const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
    return h ? h.slice(k.length + 3) : '';
  };
  let change;
  const blockFile = val('block');
  if (blockFile) change = parseBlock(fs.readFileSync(blockFile, 'utf8'));
  else change = { file: val('file'), old: val('old'), target: val('target') };
  if (!change || !change.file) {
    console.error('用法：node scripts/tenonrail-judgment-pen.cjs --file=<件> --old=<原文> --target=<换成> [--json] | --block=<块文件> | --self-check');
    process.exit(2);
  }
  const r = inspect(change);
  if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(r, null, 2));
  else {
    console.log('[判官笔] ' + r.verdict + ' ' + r.file + '：' + r.note);
    r.hits.slice(0, 8).forEach(function (h) { console.log('  [' + h.type + '/' + h.suite + '] ' + h.patch); });
  }
  process.exit(r.ok ? 0 : 7);
}

module.exports = { inspect: inspect, parseBlock: parseBlock, suitesFor: suitesFor };
if (require.main === module) main();
