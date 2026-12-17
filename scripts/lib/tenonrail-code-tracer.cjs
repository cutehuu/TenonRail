#!/usr/bin/env node
'use strict';
/**
 * 代码追踪器（2026-11-26）——把"打开代码文件逐枝走到赋值"变成机器动作。
 *
 * 不是答案表。给症状/探针词，它自己：
 *   ① open()   在 content/ 下 grep 候选文件+行（我实战第一步"打开第一文件"）；
 *   ② assign() 打开候选文件、在命中行附近找决定现象的赋值/return（"走到那一次赋值"）；
 *   ③ gitTrace() git blame 追那一行是谁哪个 commit 改的（"追 git 历史"）；
 *   ④ trace()  串起来产出 `路径:行号 \`原文\`` 候选，交 claim/内驱动。
 *
 * 边界：只读（fs + git blame），不写盘、不改产品、不落刀、不判根因——
 *       "是不是根因"仍由 Agent 按手册 §4.2-650 五句自审；本件只把代码证据摆到眼前。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
/* 2026-12-08（拆耦合）：CONTENT 原来锚在机器仓（TenonRail/content 不存在），产品在项目仓。
   改读项目配置；解析不到退回旧行为。 */
let PROJECT_HOME = '';
try {
  PROJECT_HOME = String(require('./tenonrail-project-config.cjs').project().projectHome || '').replace(/\\/g, '/');
} catch (e) { PROJECT_HOME = ''; }
const _BASE = PROJECT_HOME || ROOT;
const CONTENT = path.join(_BASE, 'content');

/** 通用噪声词：这些词单独出现说明不了落点（reason 常是它们）。 */
const NOISE = /^(fail|net|http|go|ok|error|timeout|miss|unknown|stuck|dry|no|not|is|on|off|dot|plain|plainly|push|tag|pin|halted|same|arm|stop|start|work|play|load|stats|bg|intro|reload|cache|sched|gate|heartbeat|contract|refuse|window|script|keep|last)$/i;

/* 中文用户词汇 → 代码里常见的英文标识符。映射的是语言，不是答案——不指向任何文件。
   2026-12-07：没有这张桥时，症状「横版黑屏」在英文代码库上必然全盲（实测播放器 0 命中）。 */
const CONCEPT_BRIDGE = [
  [['横版', '横屏', '横向'], ['landscape', 'horizontal']],
  [['竖版', '竖屏', '竖向'], ['portrait', 'vertical']],
  [['黑屏'], ['black', 'blank', 'surface']],
  [['视频'], ['video']],
  [['播放'], ['play', 'playback']],
  [['原生', '插件'], ['native', 'plug', 'plugin']],
  [['封面'], ['cover', 'poster']],
  [['遮罩', '蒙层'], ['mask', 'overlay']],
  [['缓存', '预载'], ['cache', 'preload']],
  [['旋转', '朝向'], ['rotate', 'orient']],
  [['尺寸', '宽高'], ['width', 'height', 'size', 'layout']],
];

function keywords(input) {
  const o = input || {};
  const raw = [o.probe || '', o.reason || '', o.symptom || '', o.text || ''].join(' ');
  const parts = String(raw).split(/[^\u4e00-\u9fffA-Za-z0-9_]+/).filter(Boolean);
  const words = [];
  parts.forEach(function (w) {
    if (w.length < 2 || NOISE.test(w)) return;
    /* 中文无空格：按 2~4 字滑窗自切（通用算法，不靠人给词表）。
       "迷你条多出文字按钮畸形" → 迷你/迷你条/文字/字按/按钮/按钮畸… 其中真实词自然命中代码注释。 */
    if (/[\u4e00-\u9fff]/.test(w)) {
      for (let n = 2; n <= Math.min(4, w.length); n += 1) {
        for (let i = 0; i + n <= w.length; i += 1) {
          const seg = w.slice(i, i + n);
          if (words.indexOf(seg) < 0) words.push(seg);
        }
      }
    } else if (words.indexOf(w.toLowerCase()) < 0) words.push(w.toLowerCase());
  });
  /* 点分探针名（page.last）拆出的单段可能被 NOISE 吃掉，保留原词做兜底 */
  if (o.probe && words.length === 0) words.push(String(o.probe).toLowerCase());
  /* 2026-12-07 修截断：原来「按长度降序 + 只留 10 个」会让长症状只剩 4 字窗、把 2 字真词全砍
     （实测 37 窗留 10 个，命中文件数从 5 掉到 1）。改为**按长度分层取样**，每层各留若干，
     保证短词不被长词挤出局。 */
  const merged = [];
  words.forEach(function (w) {
    if (merged.indexOf(w) < 0) merged.push(w);
  });
  /* 概念桥：任一中文窗里含桥键，就把对应英文标识符单独收进 bridgeOnly。
     2026-12-07 二次修：上一版把英文词也塞进长度桶，被 CAP[4] 挤掉 ⇒ 桥等于没建（实测 words 无英文）。
     现在英文词单独成组、不参与中文配额。 */
  const bridgeOnly = [];
  CONCEPT_BRIDGE.forEach(function (pair) {
    const hit = merged.some(function (w) {
      return pair[0].some(function (zh) { return w.indexOf(zh) >= 0; });
    });
    if (hit) pair[1].forEach(function (en) {
      if (merged.indexOf(en) < 0 && bridgeOnly.indexOf(en) < 0) bridgeOnly.push(en);
    });
  });
  const byLen = { 1: [], 2: [], 3: [], 4: [] };
  merged.forEach(function (w) {
    const k = w.length >= 4 ? 4 : w.length;
    (byLen[k] || byLen[4]).push(w);
  });
  /* 每层配额：短词留多一点（它才是能命中注释/英文标识符的那批），长词留少一点（它更具体但更脆）。 */
  const CAP = { 1: 6, 2: 14, 3: 8, 4: 8 };
  const out = [];
  [4, 3, 2, 1].forEach(function (k) {
    byLen[k].slice(0, CAP[k]).forEach(function (w) { if (out.indexOf(w) < 0) out.push(w); });
  });
  return out.slice(0, 36).concat(bridgeOnly);
}

/** 递归列 content/ 下的 .js（只读）。 */
function jsFiles() {
  const out = [];
  (function walk(dir) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.js$/.test(e.name)) out.push(path.relative(_BASE, p).replace(/\\/g, '/'));
    });
  })(CONTENT);
  return out;
}

/** ① 打开文件：grep 关键词，返回候选 {file,line,text,score}（score=命中词数）。 */
function open(input, opts) {
  const o = opts || {};
  const words = keywords(input);
  if (!words.length) return { ok: false, why: '提取不到关键词（症状太泛，先给更具体原句）', hits: [], words: [] };
  const files = Array.isArray(o.files) ? o.files : jsFiles();
  const hits = [];
  files.forEach(function (rel) {
    /* 绝对路径直接用（跨项目/夹具可移植）；相对路径才拼仓库根 */
    const abs = path.isAbsolute(rel) ? rel : path.join(_BASE, rel);
    let lines;
    try { lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch (e) { return; }
    lines.forEach(function (ln, i) {
      const low = ln.toLowerCase();
      const matched = words.filter(function (w) { return low.indexOf(w) >= 0; });
      if (!matched.length) return;
      /* 只要含标识符或赋值的行（过滤纯注释噪声） */
      if (!/[=({]|\bvar\b|\blet\b|\bconst\b/.test(ln) && !/^[\s]*\/\//.test(ln)) return;
      /* 文件名相关度加权：教它优先打开"名字就像在说这件事"的文件（mini→player-mini-host.js），
         不是我预先指定答案——它仍需自己打开、自己追赋值。 */
      const base = path.basename(rel, '.js').toLowerCase();
      const nameBonus = words.filter(function (w) { return base.indexOf(w) >= 0; }).length * 2;
      hits.push({ file: rel, line: i + 1, text: ln.trim().slice(0, 200),
        score: matched.length + nameBonus, matched: matched, nameBonus: nameBonus });
    });
  });
  hits.sort(function (a, b) { return b.score - a.score; });
  /* 2026-12-07：1 行命中不算证据。给一个显式置信判据，供导航仪决定要不要说「证据最密」。 */
  const filesHit = new Set(hits.map(function (h) { return h.file; })).size;
  const topScore = hits.length ? hits[0].score : 0;
  const confident = hits.length >= 3 && filesHit >= 2 && topScore >= 3;
  return { ok: hits.length > 0, confident: confident, filesHit: filesHit, topScore: topScore,
    words: words, hits: hits.slice(0, Number(o.limit) || 20),
    why: hits.length ? '打开 ' + files.length + ' 个文件，命中 ' + hits.length + ' 行（按命中词数排序）' : '无命中：症状词不在代码里，可能要换词或查资源/发布链' };
}

/** ② 走到那一次赋值：从命中行附近找 `=` / `return` / 可见性控制（hidden/style.display）。 */
const ASSIGN_RE = /(=|return|hidden|style\.display|src\s*=|\.push\(|\.classList|setAttribute)/;
function assign(hit, opts) {
  const o = opts || {};
  const rel = hit.file;
  const abs = path.isAbsolute(rel) ? rel : path.join(_BASE, rel);
  let lines;
  try { lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch (e) { return []; }
  const pad = Number(o.pad) || 6;
  const center = Number(hit.line) - 1;
  const out = [];
  for (let i = Math.max(0, center - pad); i <= Math.min(lines.length - 1, center + pad); i += 1) {
    const ln = lines[i];
    if (!ASSIGN_RE.test(ln)) continue;
    out.push({ file: rel, line: i + 1, text: ln.trim().slice(0, 200), distance: Math.abs(i - center) });
  }
  out.sort(function (a, b) { return a.distance - b.distance; });
  return out.slice(0, Number(o.limit) || 4);
}

/** ③ 追 git：blame 那一行（只读，超时/无 git 时降级返回空，不挡）。 */
function gitTrace(file, line) {
  try {
    const r = cp.spawnSync('git', ['blame', '-L', line + ',' + line, '--', file],
      { cwd: _BASE, encoding: 'utf8', timeout: 20000 });
      /* 2026-12-09 修红：blame 必须在「文件所在仓」跑。文件是从 _BASE 扫的（PROJECT_HOME||ROOT），
         以前 cwd 写死 ROOT ⇒ 跨仓（产品 content/ 在 tenonrail）时全报 no such path in HEAD。 */
    if (r.status !== 0) return { ok: false, why: String(r.stderr || '').trim().slice(0, 120) };
    const head = String(r.stdout || '').trim().split(/\r?\n/)[0] || '';
    const m = head.match(/^(\^?[0-9a-f]{7,})\s+\((.*?)\)/);
    return { ok: true, sha: m ? m[1].replace(/^\^/, '') : '', who: m ? m[2].trim() : '', line: head.slice(0, 180) };
  } catch (e) { return { ok: false, why: String(e && e.message || e).slice(0, 120) }; }
}

/** ④ 串起来：trace(input) → 候选赋值点（带 git 证据），可直接写 claim。 */
function trace(input, opts) {
  const o = opts || {};
  const opened = open(input, o);
  if (!opened.ok) return { ok: false, why: opened.why, words: opened.words, cites: [] };
  const cites = [];
  opened.hits.slice(0, Number(o.top) || 6).forEach(function (h) {
    assign(h, o).forEach(function (a) {
      if (cites.some(function (c) { return c.file === a.file && c.line === a.line; })) return;
      cites.push({ file: a.file, line: a.line, quote: a.text,
        cite: a.file + ':' + a.line + ' `' + a.text.slice(0, 120) + '`',
        git: gitTrace(a.file, a.line), fromProbe: h.file + ':' + h.line });
    });
  });
  return { ok: cites.length > 0, words: opened.words, opened: opened.hits.length,
    cites: cites.slice(0, Number(o.maxCites) || 12),
    why: cites.length ? '追到 ' + cites.length + ' 个赋值候选（路径:行号+原文+git）；是不是根因仍须五句自审'
      : '命中代码但未找到赋值行：可能要扩大 pad 或换词' };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const kw = keywords({ probe: 'page.last', reason: 'fail', symptom: '封面黑无法播放' });
  ck('关键词提取去噪（fail/http 不进）', kw.indexOf('fail') < 0 && kw.length > 0);
  const files = jsFiles();
  ck('真扫 content 代码（非空恒绿）', files.length > 100 && files.some(function (f) { return /player-source|PlayerSource|tenonrailPlayerSource/i.test(f); }));
  const hit = open({ probe: 'playerSource', symptom: '封面黑' }, { limit: 5 });
  ck('open 命中真实代码行', hit.ok === true && hit.hits[0].file.indexOf('content/') === 0);
  const as = assign(hit.hits[0]);
  ck('assign 找到赋值/return 候选', as.length > 0 && as[0].file === hit.hits[0].file);
  const tr = trace({ probe: 'playerSource', symptom: '封面黑' }, { top: 1, maxCites: 3 });
  ck('trace 串起 open→赋值→证据', tr.ok === true && tr.cites[0].cite.indexOf(':') > 0
    && /路径:行号|追到/.test(tr.why));
  /* 变异自证：无意义词不硬凑答案 */
  ck('变异自证：噪声词不产出候选', open({ probe: '', reason: 'fail', symptom: '的 了 和' }).ok === false);
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { ROOT: ROOT, keywords: keywords, jsFiles: jsFiles, open: open,
  assign: assign, gitTrace: gitTrace, trace: trace, selfCheck: selfCheck };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const val = function (n) {
    const p = '--' + n + '=';
    for (let i = 0; i < argv.length; i += 1) { if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length); if (argv[i] === '--' + n) return argv[i + 1] || ''; }
    return '';
  };
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[代码追踪] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  const r = trace({ probe: val('probe'), reason: val('reason'), symptom: val('symptom') || val('text') });
  console.log('[代码追踪] ' + r.why + '　词=' + r.words.join(','));
  r.cites.forEach(function (c) { console.log('  ' + c.cite + (c.git.ok ? '  ← ' + c.git.sha : '')); });
  process.exit(r.ok ? 0 : 1);
}
