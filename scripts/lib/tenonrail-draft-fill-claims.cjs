'use strict';
/**
 * `--fill --claims=`：把拍板清单原文抄进 §已拍板。
 * 不编刀心、不猜编号、空清单不落笔、已开刀冻结。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

function isInlineClaimsLike(text) {
  return /(^|\n)\s*\d+\s*[.、)]\s+|## 落刀正文/.test(String(text || ''));
}

function parseClaimLines(text) {
  const rows = [];
  const seen = {};
  String(text || '').split(/\r?\n/).forEach(function (raw) {
    const ln = String(raw || '').trim();
    if (!ln || ln.charAt(0) === '#') return;
    let m = ln.match(/^(\d+)\s*[\.、\)]\s+(.+)$/);
    /* 表格行读入：`\|` 是内容里的转义竖线，不当列分隔符——配套上面写入端的标准转义。 */
    if (!m) m = ln.match(/^\|\s*(\d+)\s*\|\s*((?:\\.|[^|\\])+)\|/);
    if (!m) return;
    const n = Number(m[1]);
    const body = String(m[2] || '').trim().replace(/^\*+|\*+$/g, '').trim();
    if (!n || !body || body === '决定' || body === '待填') return;
    if (seen[n]) return;
    seen[n] = true;
    /* 2026-11-27 断点4 产生端根治：原来把 `|` 全角化成 `／` 防表格破裂——
       但拍板决定里嵌着带 `|` 的代码引文（`https?:|\/|js\/`），一换就失真，
       audit 判 ambiguous、落刀卡死（四产品件稿实测）。
       正路：markdown 表格内用标准转义 `\|`——保表格结构，内容不失真（审计 normCite 去反斜杠后能认）。 */
    rows.push({ n: n, text: body.replace(/(?<!\\)\|/g, '\\|') });
  });
  rows.sort(function (a, b) { return a.n - b.n; });
  return rows;
}

/** 快稿 trim 漏节或旧稿缺 §已拍板 时补机械框架（不编刀心，表行仍须 --claims= 抄）。 */
function ensureClaimsSection(src) {
  let work = String(src || '');
  if (/^## 已拍板/m.test(work)) {
    if (!/\| # \| 决定 \|/.test(work.split(/^## 已拍板[^\n]*\n/m)[1] || '')) {
      work = work.replace(
        /(## 已拍板[^\n]*\n)(?=\n## |\s*$)/,
        '$1\n| # | 决定 |\n|---|---|\n| 1 | 待填 |\n'
      );
    }
    return work;
  }
  const block = '## 已拍板\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |\n\n';
  const anchors = ['## 验收表', '## 现网缺口清单', '## 落刀正文', '## 精确实现'];
  for (let i = 0; i < anchors.length; i++) {
    const mark = anchors[i];
    const j = work.search(new RegExp('^' + mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm'));
    if (j >= 0) return work.slice(0, j) + block + work.slice(j);
  }
  return work.replace(/\s*$/, '\n\n' + block);
}

function parseClaimTable(src) {
  const sec = String(src || '').match(/(## 已拍板[^\n]*\n)([\s\S]*?)(?=\n## |\s*$)/);
  if (!sec) return [];
  const rows = [];
  String(sec[2] || '').split(/\r?\n/).forEach(function (ln) {
    const m = ln.match(/^\|\s*(\d+)\s*\|\s*([^|]*)\|/);
    if (!m) return;
    const n = Number(m[1]);
    const body = String(m[2] || '').trim();
    if (!n || !body || body === '决定' || body === '待填') return;
    rows.push({ n: n, text: body });
  });
  return rows;
}

function fillClaims(src, claimsText, opts) {
  const rows = parseClaimLines(claimsText);
  if (!rows.length) {
    return { src: src, filled: 0, reason: '拍板清单空，不落笔' };
  }
  if (/^状态：已开刀/m.test(String(src || ''))) {
    return { src: src, filled: 0, frozen: true, reason: 'C 层状态槽：稿已开刀，冻结拒改' };
  }
  // 已绑定的稿由中控原话决定「已拍板」，技术清单只能给后续施工步骤提供材料。
  if (/^<!-- tenonrail-intent |^## 施工依据（技术判断）/m.test(String(src || ''))) {
    return {src,filled:0,added:0,replaced:0,kept:parseClaimTable(src).length,
      reason:'原任务已绑定，保留原话。技术清单不写入已拍板，变更要求须沿原任务更新原话版本'};
  }
  let body = ensureClaimsSection(src);
  const hadBoard = /^## 已拍板/m.test(String(src || ''));
  if (!/^## 已拍板/m.test(body)) {
    return { src: src, filled: 0, reason: '稿内没有 ## 已拍板' };
  }
  src = body;
  /* 2026-11-19 · 按编号 upsert，不再整表覆盖。
     事故：追加第 11 条订正时只给了第 11 条，整表被替换，前 10 条拍板被冲掉。
     规则：已有编号保留原文；新编号追加；只有显式 --replace=N 才覆盖那一条。 */
  const replace = (opts && opts.replace) || {};
  let known = {};
  parseClaimTable(src).forEach(function (r) { known[r.n] = r.text; });
  /* 2026-12-09 主人令：--replace-all = 整表以本次清单为准。
     原 upsert 只增不删：一次不带拍板的 fill 会把占位行永久留下，后续真锚永远进不去
     （实测：稿里有 6 行，实际只该有 2 行；第 1 行真锚因此判「无唯一现网锚」）。
     传 replaceAll 时清空旧表，只写本次清单的行；旧行数记在 dropped 供账本核对。 */
  let dropped = 0;
  if (opts && opts.replaceAll) {
    dropped = Object.keys(known).length;
    known = {};
  }
  let added = 0;
  let replaced = 0;
  rows.forEach(function (r) {
    if (known[r.n] === undefined) {
      known[r.n] = r.text;
      added += 1;
      return;
    }
    /* 2026-11-24（主人令：稿子不行就重写稿／写稿机不行就修它）：同编号但**拍板原文变了**时，
       以前静默保留旧行——于是按新 claims 补的锚永远进不了稿，fill 一直报「没锚」。
       现在：同编号文本不同就按新 claims 覆盖并计数（写进 notes），只有完全相同的才保留。
       要恢复旧行只能显式 --keep-claims 或把清单改回去。 */
    if (String(known[r.n]) !== String(r.text)) {
      known[r.n] = r.text;
      replaced += 1;
    }
  });
  const nums = Object.keys(known).map(Number).sort(function (a, b) { return a - b; });
  const table = ['| # | 决定 |', '|---|---|'].concat(nums.map(function (n) {
    return '| ' + n + ' | ' + known[n] + ' |';
  })).join('\n');
  const next = String(src).replace(
    /(## 已拍板[^\n]*\n)([\s\S]*?)(?=\n## |\s*$)/,
    '$1\n' + table + '\n'
  );
  const structChanged = body !== String(src || '');
  if (next === src) {
    return {
      src: src, filled: 0, added: 0, replaced: 0, kept: nums.length, dropped: dropped,
      reason: '§已拍板 无变化（新增 0／替换 0）',
      insertedBoard: structChanged
    };
  }
  return {
    src: next,
    filled: added + replaced,
    added: added,
    replaced: replaced,
    kept: nums.length - added - replaced,
    dropped: dropped,
    reason: '',
    insertedBoard: structChanged
  };
}

function applyPlan(planRel, claimsRel, dryRun, root, opts) {
  const res = {
    filledClaims: 0, claimsWrote: false, claimsReason: '', claimsBackup: null,
  };
  const plan = String(planRel || '').replace(/\\/g, '/');
  const claims = String(claimsRel || '').replace(/\\/g, '/');
  if (!plan || !claims) {
    res.claimsReason = '未给 --plan= 或 --claims=，不抄拍板';
    return res;
  }
  const base = root || path.join(__dirname, '..', '..');
  const planFull = path.isAbsolute(plan) ? plan : path.join(base, plan);
  const claimsFull = path.isAbsolute(claims) ? claims : path.join(base, claims);
  if (!fs.existsSync(planFull)) {
    res.claimsReason = '取不到目标稿：' + plan;
    return res;
  }
  if (!fs.existsSync(claimsFull)) {
    /* 2026-11-22 夜：--claims 是文件路径，不是内联文本。实测把拍板当字符串传，
       机器只静默「取不到拍板清单」→「拍板空」，人空转十几轮。这里验出内联形态就指路。 */
    const inlineLike = isInlineClaimsLike(claimsRel);
    res.claimsReason = inlineLike
      ? '取不到拍板清单：--claims 要传拍板清单「文件路径」，不是内联文本。检测到你传的是拍板正文；先写成 docs/wip/_claims-*.md（编号拍板 + ## 落刀正文），再 --claims=<该文件路径>'
      : '取不到拍板清单：' + claims;
    return res;
  }
  let src = '';
  let claimsText = '';
  try { src = fs.readFileSync(planFull, 'utf8'); } catch (e) {
    res.claimsReason = '稿读不到：' + e.message;
    return res;
  }
  try { claimsText = fs.readFileSync(claimsFull, 'utf8'); } catch (e) {
    res.claimsReason = '拍板清单读不到：' + e.message;
    return res;
  }
  const out = fillClaims(src, claimsText, {
    replace: (opts && opts.replace) || {},
    replaceAll: !!(opts && opts.replaceAll),
  });
  res.filledClaims = out.filled;
  res.claimsAdded = out.added || 0;
  res.claimsReplaced = out.replaced || 0;
  res.claimsKept = out.kept || 0;
  res.claimsReason = out.reason || (out.filled ? '§已拍板 新增 ' + (out.added || 0) + '／替换 ' + (out.replaced || 0) + '／保留 ' + (out.kept || 0) : '');
  if (out.frozen) return res;
  if (out.src === src) return res;
  if (out.filled <= 0 && !out.insertedBoard) return res;
  if (dryRun) return res;
  try {
    const backup = path.join(os.tmpdir(), 'tenonrail-dm-claims-backup-' + process.pid + '-' + Date.now() + '.md');
    fs.copyFileSync(planFull, backup);
    res.claimsBackup = path.basename(backup);
  } catch (e) { /* 备份失败仍写：可 git checkout */ }
  fs.writeFileSync(planFull, out.src, 'utf8');
  res.claimsWrote = true;
  try { require('./tenonrail-machine-ledger.cjs').record(base, 'fill-claims', plan); } catch (e) { /* pre-commit 兜底 */ }
  return res;
}

function applyAfterFill(fillRes, claimsRel, root) {
  const r = fillRes || {};
  if (r.frozen) return { filledClaims: 0, claimsReason: '已开刀冻结，不抄拍板' };
  /* 2026-11-23 主人令：产品面占用**按重合判**，不重合就继续抄拍板 */
  if (r.treeClean === false) {
    const lane = (function () {
      try { return require('../tenonrail-product-lane.cjs').overlapForDraft(r.plan); } catch (e) { return null; }
    })();
    if (!lane || lane.block) {
      return {
        filledClaims: 0,
        claimsReason: '产品面有未入库改动' + (lane && lane.overlap.length
          ? '，且与本刀重合：' + lane.overlap.join('、')
          : '；本刀清单未知，无法证明不重合'),
      };
    }
    console.log('[claims] 产品面有别窗脏件 ' + lane.occupied.length + ' 件，与本刀不重合，继续');
  }
  if (!r.plan) return { filledClaims: 0, claimsReason: 'fill 未给出稿路径' };
  return applyPlan(r.plan, claimsRel, !!r.dryRun, root);
}

function extractLand(text) {
  const m = String(text || '').match(/(?:^|\n)## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/);
  return m ? String(m[1] || '').replace(/^\s+|\s+$/g, '') : '';
}

/* 取证件三节（规范 §4.2-724）：写作机器原来**没有**任何一件会产它们，
   于是 子稿·取证件 永远停在「三态表／判据去向／未达终点 须成节且有料」——
   两条真实取证件（下载通道核查、付费开关）都卡在这里。法：与 `## 落刀正文` 同一条路，
   拍板清单里写这三节，--fill 抄进稿（只抄空节，已有正文不覆盖）。 */
const EVIDENCE_SECTIONS = ['三态表', '判据去向', '未达终点'];

function extractSection(text, name) {
  const re = new RegExp('(?:^|\\n)## ' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^\\n]*\\n([\\s\\S]*?)(?=\\n## |\\s*$)');
  const m = String(text || '').match(re);
  return m ? String(m[1] || '').replace(/^\s+|\s+$/g, '') : '';
}

function sectionBody(text, name) {
  const re = new RegExp('(?:^|\\n)## ' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^\\n]*\\n([\\s\\S]*?)(?=\\n## |\\s*$)');
  const m = String(text || '').match(re);
  return m ? { found: true, body: String(m[1] || '').trim() } : { found: false, body: '' };
}

function isEvidenceTier(src) {
  return /^档：取证件/m.test(String(src || '')) || /^体裁：取证件/m.test(String(src || ''));
}

function copyEvidence(planRel, claimsRel, dryRun, root) {
  const res = { evidenceCopied: 0, evidenceSections: [], evidenceReason: '' };
  const plan = String(planRel || '').replace(/\\/g, '/');
  const claims = String(claimsRel || '').replace(/\\/g, '/');
  if (!plan || !claims) { res.evidenceReason = '未给 --plan= 或 --claims=，不抄取证件三节'; return res; }
  const base = root || path.join(__dirname, '..', '..');
  const planFull = path.isAbsolute(plan) ? plan : path.join(base, plan);
  const claimsFull = path.isAbsolute(claims) ? claims : path.join(base, claims);
  let src = '';
  let claimsText = '';
  try { src = fs.readFileSync(planFull, 'utf8'); } catch (e) { res.evidenceReason = '稿读不到'; return res; }
  try { claimsText = fs.readFileSync(claimsFull, 'utf8'); } catch (e) { res.evidenceReason = '拍板清单读不到'; return res; }
  if (/^状态：已开刀/m.test(src)) { res.evidenceReason = '已开刀冻结，不抄取证件三节'; return res; }
  if (!isEvidenceTier(src)) { res.evidenceReason = '不是取证件档，不抄取证件三节'; return res; }
  let next = src;
  EVIDENCE_SECTIONS.forEach(function (name) {
    const fromClaims = extractSection(claimsText, name);
    if (!fromClaims) return;
    const cur = sectionBody(next, name);
    if (cur.found && cur.body.replace(/[\s\-|:：#>*]/g, '').length >= 12) return;
    if (cur.found) {
      const re = new RegExp('(## ' + name + '[^\\n]*\\n)([\\s\\S]*?)(?=\\n## |\\s*$)');
      next = next.replace(re, '$1\n' + fromClaims + '\n');
    } else {
      next = next.replace(/\s*$/, '\n\n## ' + name + '\n\n' + fromClaims + '\n');
    }
    res.evidenceCopied += 1;
    res.evidenceSections.push(name);
  });
  if (next === src) { res.evidenceReason = '取证件三节已在稿内，不覆盖'; return res; }
  if (dryRun) { res.evidenceReason = '干跑：将抄 ' + res.evidenceSections.join('／'); return res; }
  try { fs.writeFileSync(planFull, next, 'utf8'); } catch (e) { res.evidenceReason = '写不下：' + e.message; return res; }
  res.evidenceReason = '已抄取证件三节：' + res.evidenceSections.join('／');
  try { require('./tenonrail-machine-ledger.cjs').record(base, 'fill-evidence', plan); } catch (e2) { /* 兜底 */ }
  return res;
}

/** 括号平衡（忽略字符串/注释里的括号，粗粒度但够拦「开了函数没闭合」这类坏块）。 */
/** 引号是否成对未闭合（字符串里有未闭合 ' / " / `）——对等替换也要防引号不平衡 */
function quoteUnbalanced(code) {
  const s = String(code || '');
  let quote = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
  }
  return !!quote;
}

function codeBalanced(code) {
  const s = String(code || '');
  if (!/[{}\(\)]/.test(s)) return true;             // 非代码块不判
  const pairs = { '}': '{', ')': '(' };
  const stack = [];
  let quote = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i += 1; continue; }
    if (c === '/' && s[i + 1] === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i += 1; i += 1; continue; }
    if (c === '{' || c === '(') stack.push(c);
    else if (pairs[c]) { if (stack.pop() !== pairs[c]) return false; }
  }
  return stack.length === 0 && !quote;
}

function landParseOk(src) {
  try {
    /* 2026-12-10 主人令（哨兵死循环）：哨兵块要能**进稿供人审**，所以 fill 侧判定允许它；
       但落刀机 parseLand 必须拒它（见 tenonrail-knife-machine.cjs 的 PLACEHOLDER 加了【待填】）。
       两边用不同严格度：这里先把哨兵中立化成合法字面，再判「可抄进稿」。 */
    const probeSrc = String(src || '').replace(/【待填】/g, '__SENTINEL_FILL__');
    const r = require('./tenonrail-knife-machine.cjs').parseLand(probeSrc, []);
    if (!(r.steps && r.steps.length >= 1 && !(r.problems || []).length)) return false;
    /* 2026-11-28 缺口修：parseLand 只认「有步无问题」，不验换成内容的 JS 结构。
       实测坏块「function runWithCore(core) { ...」开了没闭照样绿 ⇒ 坏施工语言进稿、落刀写坏产品。
       这里对每个换成目标做括号平衡校验，不平衡就判不可拆步，挡在 fill 之前。 */
    return r.steps.every(function (st) {
      const nt = st.newText != null ? st.newText : st.body;
      if (codeBalanced(nt)) return true;
      /* 2026-11-30 欠账18：对等替换（原文 `'if (x) {'` → 换成 `'if (y) {'`）两边各有一个
         未闭合括号，单看换成恒不平衡——但替换前后结构相同、括号总量不变，是合法施工语言。
         正路：newText 单独不平衡时，用 oldText 的括号缺口比对其；两边缺口一致即放行。
         真坏块（开括号没闭且原文也没有对应开括号）仍被拦。 */
      const ot = st.oldText != null ? st.oldText : '';
      function openBalance(s) {
        const t = String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        return (t.match(/\{/g) || []).length - (t.match(/\}/g) || []).length;
      }
      /* 替换是"拿新行换旧行"，不是两行并存 ⇒ 只看两边缺口一致即可，不拼起来判。 */
      return openBalance(nt) === openBalance(ot) && !quoteUnbalanced(nt) && !quoteUnbalanced(ot);
    });
  } catch (e) { return false; }
}

/* 首个指令行之前的小标题剥掉（只剥开头；中间的小标题 parseLand 自己会消费）。
   指令行＝parseLand 认得的那些起头词，与 tenonrail-knife-machine 的 step 分支同源。 */
const LAND_DIRECTIVES = [
  '原文', '整段换成', '整段删除', '换成', '之前插入', '下一行加上', '删到',
  '套件换成', 'pass 换成', '换套件', '删掉',
];
function stripLeadingProse(land) {
  const lines = String(land || '').split(/\r?\n/);
  let i = 0;
  for (; i < lines.length; i += 1) {
    const t = String(lines[i] || '').trim();
    if (!t) continue;
    if (t.charAt(0) === '#' && t.indexOf('## ') !== 0) continue;
    if (LAND_DIRECTIVES.some(function (d) { return t.indexOf(d) === 0 || t.indexOf(d + '：') >= 0 || t.indexOf(d + ':') >= 0; })) break;
    /* 代码围栏之前的散文：跳过；一旦遇到围栏却还没指令行，说明这行不是小标题，原样返回 */
    if (t.charAt(0) === '`') return String(land || '').replace(/^\s+|\s+$/g, '');
  }
  if (i >= lines.length) return String(land || '').replace(/^\s+|\s+$/g, '');
  return lines.slice(i).join('\n').replace(/^\s+|\s+$/g, '');
}

/**
 * 拍板清单里的 ## 落刀正文，parseLand 有步且零认不出才抄进稿。
 * 已可拆步的稿不覆盖。不编刀心：清单没有合格施工语言就不抄。
 */
function copyLand(planRel, claimsRel, dryRun, root) {
  const res = { landCopied: false, landReason: '' };
  const plan = String(planRel || '').replace(/\\/g, '/');
  const claims = String(claimsRel || '').replace(/\\/g, '/');
  if (!plan || !claims) {
    res.landReason = '未给 --plan= 或 --claims=，不抄落刀正文';
    return res;
  }
  const base = root || path.join(__dirname, '..', '..');
  const planFull = path.isAbsolute(plan) ? plan : path.join(base, plan);
  const claimsFull = path.isAbsolute(claims) ? claims : path.join(base, claims);
  if (!fs.existsSync(planFull) || !fs.existsSync(claimsFull)) {
    res.landReason = '取不到稿或拍板清单，不抄落刀正文';
    return res;
  }
  let src = '';
  let claimsText = '';
  try { src = fs.readFileSync(planFull, 'utf8'); } catch (e) {
    res.landReason = '稿读不到：' + e.message;
    return res;
  }
  if (/^状态：已开刀/m.test(src)) {
    res.landReason = 'C 层状态槽：稿已开刀，冻结不抄落刀正文';
    return res;
  }
  try { claimsText = fs.readFileSync(claimsFull, 'utf8'); } catch (e) {
    res.landReason = '拍板清单读不到：' + e.message;
    return res;
  }
  const land = extractLand(claimsText);
  if (!land) {
    const guideMod = require('./tenonrail-draft-guide.cjs');
    res.landReason = '拍板清单没有 ## 落刀正文，不抄';
    res.landGuide = guideMod.claimsFileShape().concat(['', '落刀节须为：']).concat(guideMod.landSyntaxGuide());
    return res;
  }
  /* 2026-11-23（进化机接手，实测稿 G）：落刀正文第一行若是「第一步 …（`路径`）——」这类小标题，
     parseLand 会把它当「这句话机器还不认识」，整段 landCopied=false——人只能猜着删那一行。
     认识不了的只在**开头**：首个指令行（原文／整段换成／之前插入／删到／套件换成）之前的小标题一律剥掉。 */
  const landClean = stripLeadingProse(land);
  /* 2026-11-28 主人令「需求多大写多少，不许一块坏全段废」：
     旧版整段 parseLand，只要有一块"换成"是占位（分析器推不出目标字面），
     整段 landCopied=false ⇒ 四件需求合格的那块也抄不进稿，还要人从外面喂。
     正路：**逐块过滤**——每块单独 parseLand 验形；合格的抄进稿，占位的剔出并
     明确报"待 agent 判"，提示留在拍板清单。机器不编造字面，也不连坐废掉合格块。 */
  let blocks = landClean.split(/\n(?=块 \d+（拍板 \d+）)/).filter(function (b) { return /^块 \d+（拍板/.test(b); });
  /* 2026-12-07 修：块标题也可写成指南教的「块 N：`路径`。原文：」——此时上面的切块切不出来。
     切不出块就整段当一块（下面 2026-12-05 注释自称有此兜底，实际分支不存在）。 */
  const singleBlock = blocks.length === 0;
  if (singleBlock) blocks = [landClean];
  /* 2026-12-05 主人令「先把写稿机修通」：单块占位符也要哨兵化。
     旧版哨兵化只在 blocks.length>1 分支做，单块需求（本轮视频黑屏只改一个文件）直接走 else
     kept=[landClean]，占位符 parseLand 不过 ⇒ 整段不抄 ⇒ 稿落刀正文空 ⇒ 交付闸恒红、无法落刀。
     正路：哨兵化对所有块一视同仁——把"待人确认"占位换成可解析的待填哨兵，稿里能审，
     落刀门 PLACEHOLDER 仍拦（不会误落产品）。 */
  function sentinelize(b) {
    /* 哨兵文本不许含「目标字面/待人确认」——那正是落刀机的占位检测词，
       会把自己判成占位（实测 steps=0）。改成中性词「待填」。 */
    return b.replace(/（拍板 \d+ 目标字面待人确认：[^）]+）/g, '【待填】');
  }
  let kept = [];
  let held = [];
  blocks.forEach(function (b) {
    const probeOne = '# t\n## 落刀正文\n\n' + b + '\n';
    if (landParseOk(probeOne)) kept.push(b);
    else held.push(b);
  });
  if (held.length) {
    res.landDeferred = held.length;
    res.landDeferredWhy = held.map(function (b) {
      var head = b.split(String.fromCharCode(10))[0] || '一块待判';
      return head.slice(0, 60) + ' 目标字面待 agent 判';
    });
    held = held.map(sentinelize);
    held = held.filter(function (b) { return landParseOk('# t\n## 落刀正文\n\n' + b + '\n'); });
    kept = kept.concat(held);
  }
  const landKept = kept.join('\n\n');
  const probe = '# t\n## 落刀正文\n\n' + landKept + '\n';
  if (!landParseOk(probe)) {
    const guideMod = require('./tenonrail-draft-guide.cjs');
    const diag = guideMod.diagnoseLandText(landKept);
    res.landReason = '拍板落刀正文 parseLand 不过（无步或有认不出），不抄、不编';
    res.landProblems = diag.problems || [];
    res.landGuide = diag.guide || [];
    return res;
  }
  /* 2026-11-24（主人令：稿子不行就重写稿／写稿机不行就修它）：
     以前只要**稿内那节能拆步**就不覆盖——于是落刀后重新对锚的稿（原文已随上一刀漂移）
     永远抄不进新正文，apply 只会报「旧句找不到」。现在按**内容**判：与 claims 不同就覆盖并记账。 */
  if (landParseOk(src)) {
    const nowSec = (String(src).match(/## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
    const norm = function (t) { return String(t).replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim(); };
    if (norm(nowSec) === norm(landKept)) {
      res.landReason = '稿内落刀正文与拍板一致，不覆盖';
      return res;
    }
    res.landRefreshed = true;
  }
  let next = src;
  if (/^## 落刀正文/m.test(src)) {
    next = src.replace(/(## 落刀正文[^\n]*\n)([\s\S]*?)(?=\n## |\s*$)/, '$1\n' + landKept + '\n');
  } else {
    next = src.replace(/(## 精确实现)/, '## 落刀正文\n\n' + landKept + '\n\n$1');
  }
  if (next === src) {
    res.landReason = '稿内落刀正文无变化';
    return res;
  }
  if (dryRun) {
    res.landCopied = true;
    res.landReason = '干跑：将抄落刀正文';
    return res;
  }
  try { fs.writeFileSync(planFull, next, 'utf8'); } catch (e) {
    res.landReason = '落刀正文写不下：' + e.message;
    return res;
  }
  res.landCopied = true;
  res.landReason = '已从拍板抄落刀正文（parseLand 可拆步）';
  try { require('./tenonrail-machine-ledger.cjs').record(base, 'fill-land', plan); } catch (e) { /* pre-commit 兜底 */ }
  return res;
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const skel = '# t\n状态：未开刀\n\n## 已拍板\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |\n## 覆盖已有优化\n';
  const a = fillClaims(skel, '1. 七个包\n2. 七个按钮');
  t('抄两条进已拍板', a.filled === 2 && /七个包/.test(a.src) && /七个按钮/.test(a.src) && !/待填/.test(a.src.split('## 覆盖')[0]));
  t('快稿缺 §已拍板 时先插入再抄', (function () {
    const r = fillClaims('# t\n状态：未开刀\n## 验收表\n\n', '1. Hero\n2. 开关');
    return r.filled === 2 && /^## 已拍板/m.test(r.src) && /Hero/.test(r.src);
  })());
  t('空清单不落笔', fillClaims(skel, '').filled === 0 && fillClaims(skel, '').src === skel);
  t('已开刀冻结', fillClaims(skel.replace('未开刀', '已开刀'), '1. x').frozen === true);
  {
    const bound=require('../tenonrail-intent-map.cjs').bind(a.src,
      {project:'p',taskId:'t',messageId:'m',version:'a'.repeat(64),effective:'保留我的原句 | 不追加别的决定'},'技术依据');
    const retry='## 施工依据（技术判断）\n1. 换个方法\n2. 新的施工锚';
    t('有原话版本时复填技术清单不替换或追加用户拍板，整表替换也不越权',
      [{},{replaceAll:true},{replace:{1:true}}].every(opts=>{
        const out=fillClaims(bound,retry,opts);
        return out.src===bound && out.filled===0 && out.kept===1 && out.replaced===0;
      }));
    const broken=bound.replace(/^<!-- tenonrail-intent .*$/m,'');
    t('丢了原话版本标记的施工依据也不得降级成用户拍板',fillClaims(broken,retry).src===broken);
  }
  t('不编未编号行', fillClaims(skel, '随便写一句').filled === 0);
  /* 2026-11-19 · upsert 三条反锁（事故：追加第 11 条把前 10 条冲掉） */
  const ten = '# t\n状态：未开刀\n\n## 已拍板\n\n| # | 决定 |\n|---|---|\n'
    + Array.from({ length: 10 }, function (_, i) { return '| ' + (i + 1) + ' | 原第' + (i + 1) + '条 |'; }).join('\n')
    + '\n## 覆盖已有优化\n';
  const add11 = fillClaims(ten, '11. 订正：胶囊切全站开关');
  t('upsert：追加第 11 条时前 10 条原文不动',
    add11.added === 1 && add11.replaced === 0 && add11.kept === 10
    && /原第1条/.test(add11.src) && /原第10条/.test(add11.src) && /订正：胶囊切全站开关/.test(add11.src));
  const again = fillClaims(add11.src, '11. 订正：胶囊切全站开关');
  t('upsert 幂等：同一条再给一次不重复、不覆盖',
    again.filled === 0 && (again.src.match(/\| 11 \|/g) || []).length === 1);
  const rep = fillClaims(ten, '3. 改过的第3条', { replace: { 3: true } });
  t('只有 --replace=3 才覆盖第 3 条，其余不动',
    rep.replaced === 1 && rep.added === 0 && /改过的第3条/.test(rep.src) && /原第4条/.test(rep.src));
  t('反锁：upsert 后条数只增不减', (add11.src.match(/^\| \d+ \|/gm) || []).length === 11);
  t('extractLand 只取落刀正文节', extractLand('# t\n## 已拍板\n1\n## 落刀正文\n\n步\n\n## 精确实现\n') === '步');
  t('无落刀正文节不抄', extractLand('# t\n## 已拍板\n1\n') === '');
  t('原文换成可拆步才算施工语言', landParseOk('# t\n## 落刀正文\n\n原文：\n\n```\nold line\n```\n\n换成：\n\n```\nnew line\n```\n'));
  t('空落刀正文不算可拆步', !landParseOk('# t\n## 落刀正文\n\n待填\n'));
  /* 2026-11-28 缺口修：换成块括号不平衡必须拦（实测坏块开了没闭照样绿，落刀写坏产品） */
  t('平衡代码块算可拆步', landParseOk('# t\n## 落刀正文\n\n原文：\n\n```\nif (x) { go(); }\n```\n\n换成：\n\n```\nfunction f() { return 1; }\n```\n'));
  t('括号不平衡的换成块被拒（防坏块进稿）', !landParseOk('# t\n## 落刀正文\n\n原文：\n\n```\nif (x) { go(); }\n```\n\n换成：\n\n```\nfunction f() { return 1;\n```\n'));
  t('字符串里的括号不误判', codeBalanced('var s = "{"; function f() { return s; }') === true);
  t('内联拍板被识别为错用法（指路，不静默）', isInlineClaimsLike('1. 内联拍板正文') && isInlineClaimsLike('x\n## 落刀正文') && !isInlineClaimsLike('docs/wip/_claims-x.md'));
  t('parseLand 不过时带 landGuide', (function () {
    const os = require('os');
    const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-landg-'));
    const planP = path.join(fx, 'p.md');
    const claimsP = path.join(fx, 'c.md');
    try {
      fs.writeFileSync(planP, '# t\n状态：未开刀\n\n## 精确实现\n', 'utf8');
      fs.writeFileSync(claimsP, '# c\n\n## 落刀正文\n\n第一步散文\n块1把 a 换成 b\n', 'utf8');
      const r = copyLand('p.md', 'c.md', true, fx);
      return !r.landCopied && Array.isArray(r.landGuide) && r.landGuide.length >= 2;
    } finally {
      try { fs.rmSync(fx, { recursive: true, force: true }); } catch (eRm) { /* 同上 */ }
    }
  })());
  /* 2026-11-23（进化机接手）：取证件三节同一条抄写通道。三条正反：抄进去／已有正文不覆盖／非取证件不抄。 */
  t('copyEvidence：取证件三节从拍板清单抄进空节', (function () {
    const os = require('os');
    const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ev-'));
    const planP = path.join(fx, 'p.md');
    const claimsP = path.join(fx, 'c.md');
    try {
      fs.writeFileSync(planP, '# t\n档：取证件\n\n## 三态表\n\n���\n\n## 判据去向\n\n\n## 未达终点\n\n', 'utf8');
      fs.writeFileSync(claimsP, '# c\n\n## 三态表\n\n| 1 | 现状 | 读到 apk_url 恒指服务器 |\n| 2 | 结论 | 副字段优先 |\n| 3 | 待裁 | 通道要不要切 |\n\n## 判据去向\n\n本刀不新增判据（取证件）。\n\n## 未达终点：通道未改，待主人拍板。\n', 'utf8');
      const r1 = copyEvidence(planP, claimsP, false, fx);
      const txt = fs.readFileSync(planP, 'utf8');
      const r2 = copyEvidence(planP, claimsP, false, fx);
      return r1.evidenceCopied === 2 && /apk_url 恒指服务器/.test(txt) && /本刀不新增判据/.test(txt)
        && r2.evidenceCopied === 0;
    } finally {
      try { fs.rmSync(fx, { recursive: true, force: true }); } catch (eRm) { /* 清不掉不挡 */ }
    }
  })());
  t('copyEvidence：不是取证件档就一个字不抄', (function () {
    const os = require('os');
    const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ev2-'));
    const planP = path.join(fx, 'p.md');
    const claimsP = path.join(fx, 'c.md');
    try {
      fs.writeFileSync(planP, '# t\n档：产品刀\n\n## 三态表\n\n', 'utf8');
      fs.writeFileSync(claimsP, '# c\n\n## 三态表\n\n| 1 | 不该抄进来 |\n', 'utf8');
      const r = copyEvidence(planP, claimsP, false, fx);
      return r.evidenceCopied === 0 && fs.readFileSync(planP, 'utf8').indexOf('不该抄进来') < 0;
    } finally {
      try { fs.rmSync(fx, { recursive: true, force: true }); } catch (eRm2) { /* 同上 */ }
    }
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/** 抄拍板进稿的唯一入口（2026-11-28 事故2根修）：CLI --fill 与零成本入口 --ask 都走这里。
 *  此前抄写三步只写在 CLI 层（tenonrail-draft-machine.cjs:629-647），ask 直调 lib.fillCell 把它整个
 *  绕过去——拍板清单造好了却从没进稿，空槽稿过不了写完门。一处定义，两个调用方。
 *  @returns {object} 三步结果合并（filledClaims / copiedLand / copiedEvidence 等） */
/* 2026-12-09 主人令（黑箱产稿）：落刀正文已经能由机器从人话自动生成，
   但「本刀产品文件清单」这一节**从来没有写入端**（只有分析器产一条拍板行、fill-heart 读它），
   于是每次产稿都卡「写未完：本刀产品文件清单可解析」。这里从落刀正文派生：只补空节，
   已有实际路径不覆盖；一条都不改断言字面。 */
function deriveProductList(planRel, root, dryRun) {
  const abs = path.join(root, planRel);
  let src = '';
  try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return { ok: false, why: '稿读不到' }; }
  const land = extractLand(src);
  if (!land) return { ok: false, why: '无落刀正文' };
  const files = [];
  const re = /`((?:content|api|includes|mobile|pay|download|share|legal|tools)\/[^`\n]+)`/g;
  let m;
  while ((m = re.exec(land))) {
    if (files.indexOf(m[1]) < 0) files.push(m[1]);
  }
  if (!files.length) return { ok: false, why: '落刀正文里没有产品文件' };
  const sec = sectionBody(src, '本刀产品文件清单');
  if (!sec.found) return { ok: false, why: '稿里没有本节' };
  const line = '本刀产品文件清单：' + files.join('、');
  /* 只能在该节正文里判「已填」：全文 indexOf 会命中 §已拍板表里那条同名拍板行，
     于是每次都判 changed:false、清单永远不落盘（实测第 5/6 轮都卡这里）。 */
  if (String(sec.body || '').indexOf(line) >= 0) return { ok: true, changed: false, files: files };
  const next = src.replace(/(## 本刀产品文件清单[^\n]*\n)([\s\S]*?)(?=\n## |\s*$)/, function (all, head, body) {
    const kept = String(body).split(/\r?\n/).filter(function (l) { return !/^\s*本刀产品文件清单[:：]/.test(l); });
    const tail = kept.length && kept[kept.length - 1].trim() ? '\n' : '';
    return head + kept.join('\n') + tail + line + '\n';
  });
  if (next === src) return { ok: true, changed: false, files: files };
  if (dryRun) return { ok: true, changed: true, dryRun: true, files: files };
  fs.writeFileSync(abs, next, 'utf8');
  return { ok: true, changed: true, files: files };
}

function applyClaims(planRel, claimsRel, opts) {
  const o = opts || {};
  const root = o.root || path.resolve(__dirname, '..', '..');
  const meta = {};
  if (!planRel || !claimsRel) return meta;
  const replace = {};
  String(o.replaceArg || '').split(',').forEach(function (s) {
    const n = Number(String(s).trim());
    if (n > 0) replace[n] = true;
  });
  /* upsert：已有编号保留原文，新编号追加；改某条必须显式 --replace=N（2026-11-19 事故）。 */
  Object.assign(meta, applyPlan(planRel, claimsRel, !!o.dryRun, root, { replace: replace, replaceAll: !!o.replaceAll }));
  /* 落刀正文必须在 fillCell 取证之前进稿（2026-11-20 终点强制）。 */
  Object.assign(meta, copyLand(planRel, claimsRel, !!o.dryRun, root));
  Object.assign(meta, copyEvidence(planRel, claimsRel, !!o.dryRun, root));
  /* 落刀正文进稿之后才派生产品清单（顺序不能反：清单来源就是落刀正文）。 */
  meta.derivedProductList = deriveProductList(planRel, root, !!o.dryRun);
  return meta;
}

// 只构造供后续使用的稿件候选，不写正式稿、套件或产品。
function firstSlots(bus,basis,triage) {
  try {
    const evidence=require('./tenonrail-first-evidence.cjs');
    const {d,first,orchestration}=evidence.activeSteps(bus,basis,require('./tenonrail-change-decision.cjs').review);
    const filled=fillFirst(basis,d,orchestration,triage);
    return evidence.saveSlots(bus.BOOK(),first,filled);
  }catch(e){return {status:'failed',reason:String(e.reason||e.message||'填槽失败').slice(0,320)};}
}

// 只呈现本次已复核的选择。重新按接口名字猜一次，会丢掉调用方的归属。
function decisionBasis(d) {
  const c=d.chosen;
  const viable=d.alternatives.filter(a=>!a.counterexamples.length);
  const selected=viable[0];
  const split=c.kind==='read-config-by-presence';
  if(viable.length!==1 || selected.kind!==c.kind ||
      (split ? selected.ifPresent!==c.ifPresent || selected.otherwise!==c.otherwise :
        c.kind!=='read-config' || selected.port!==c.port) ||
      !d.bindings.length || !d.reasons.some(Boolean) || c.defaultWhen!=='absent')
    throw Error('首稿缺少可核对的读取方案或取舍理由');
  const route=split?'有 '+c.ifPresent+' 接口时用它，否则用 '+c.otherwise:'复用 '+c.port;
  const actual=d.bindings.map(b=>b.file+' 用 '+b.port+' 读取 '+b.owner);
  const rejected=d.alternatives.flatMap(a=>a.counterexamples.map(e=>{
    const why={'other-project':'归属 '+e.owner,'missing-port':'接口不存在','prior-failure':'已有失败记录'}[e.why];
    if(!why)throw Error('首稿未识别读取反例');
    return '不选统一使用 '+e.port+' 的方案，'+e.file+' 中该接口'+why;
  }));
  return ['行业最优解对照（当前项目）'+route,...d.reasons,...actual,...rejected,selected.cost.maintenance,
    '只改 '+c.file+' 中的 '+c.symbol+'，保留调用方和数据文件，不新增依赖',
    '仅缺少 '+c.key+' 时沿用 '+JSON.stringify(c.fallback)+'，保留空字符串，另一项目不变',
    '失败时只恢复本次改动，核对原摘要 '+c.restore+' 并复测以上入口'].join('。')+'。';
}

function firstMaterial(d,o) {
  const anchor=o.anchors[0];
  return {technical:decisionBasis(d),claim:'1. 决定 '+d.decisionDigest+'。锚 '+anchor.file+':'+anchor.line};
}

function fillFirst(basis,d,o,triage) {
  const root=path.resolve(__dirname,'..','..');
  const map=require('../tenonrail-intent-map.cjs');
  if(basis.project!==d.project || basis.taskId!==d.taskId ||
      basis.version!==d.intentVersion || d.requirements.some(r=>basis.effective.slice(r.start,r.end)!==r.text))
    throw Error('首件要求与原话不符');
  const resolved=require('./tenonrail-draft-triage.cjs').resolveSeedGenre(triage,'');
  if(!resolved.ok)throw Error(resolved.why);
  const genre=resolved.kind==='快稿'?'快稿':resolved.tier;
  const shell=require('node:child_process').spawnSync(process.execPath,['scripts/tenonrail-plan-gate.cjs','--shell','--genre='+genre],
    {cwd:root,timeout:10000,encoding:'utf8',windowsHide:true});
  if(shell.status!==0)throw Error('首件取骨架失败');
  const target='docs/wip/_drafts/first-'+d.decisionDigest.slice(0,16)+'.md';
  const seed=require('./tenonrail-draft-seed.cjs').buildSkeleton({target,genre,shellText:shell.stdout,
    title:basis.effective,kind:resolved.kind,lane:'日常'});
  if(!seed.ok)throw Error(seed.why);
  if(require('./tenonrail-plan-deep-root.cjs').combosCheck(seed.md).length)throw Error('首稿体裁不符');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tr-first-fill-'));
  try{
    fs.mkdirSync(path.join(tmp,path.dirname(target)),{recursive:true});
    const plan=path.join(tmp,target),anchor=o.anchors[0];
    const {technical,claim}=firstMaterial(d,o);
    const text=claim+'\n\n## 落刀正文\n\n'+o.landDraft.join('\n\n')+'\n';
    fs.writeFileSync(plan,seed.md+require('./tenonrail-step-ir.cjs').stepsSection(o.steps,{proposed:true}));
    fs.writeFileSync(path.join(tmp,'claims.md'),text);
    const meta=applyClaims(target,'claims.md',{root:tmp});
    if(!meta.landCopied || !meta.derivedProductList?.ok)throw Error(meta.landReason||meta.derivedProductList?.why||'填入正文失败');
    const md=map.bind(fs.readFileSync(plan,'utf8'),basis,technical);
    const filled=require('./tenonrail-draft-fill-heart.cjs').fillHeart(md,root,target,{steps:o.steps});
    const gate=require('./tenonrail-plan-write-shell.cjs').checkWriteDraft(filled.src,o.steps);
    const check=gate.intent;
    if(!check.ok||check.version!==basis.version)throw Error('原话核验失败 '+JSON.stringify(check.missing).slice(0,380));
    if(!gate.ok)throw Error('首稿写完门未通过 '+gate.missing.join('、'));
    if(filled.unfillable.length || extractLand(filled.src).trim()!==o.landDraft[0].trim())
      throw Error('填槽后正文或锚点不一致 '+JSON.stringify(filled.unfillable));
    if(!filled.filled || !filled.ev.hits.some(h=>h.file===anchor.file && h.line===anchor.line && h.text===anchor.text) ||
      !check.review.facts.some(f=>f.method==='first-replay' && f.decisionDigest===d.decisionDigest))
      throw Error('填槽未采用本次原件或回放');
    return {md:filled.src,filled:filled.filled,identity:check.review.identity};
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

module.exports = {
  firstSlots,firstMaterial,
  applyClaims: applyClaims,
  deriveProductList: deriveProductList,
  parseClaimLines: parseClaimLines,
  ensureClaimsSection: ensureClaimsSection,
  fillClaims: fillClaims,
  applyPlan: applyPlan,
  applyAfterFill: applyAfterFill,
  extractLand: extractLand,
  extractSection: extractSection,
  stripLeadingProse: stripLeadingProse,
  copyLand: copyLand,
  copyEvidence: copyEvidence,
  EVIDENCE_SECTIONS: EVIDENCE_SECTIONS,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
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
