#!/usr/bin/env node
'use strict';
/* 每刀收尾五件套：gap3/check3、A11、ci-subset、clean 报告、handover-auto。--write 才补锁/清单/报告/交接。
   第六件（2026-11-01 CRLFLOCK）：行尾提交前闸——core.autocrlf 必须为 true，且 staged 的 js/cjs/mjs/php/json/md blob 不得带 CR。
   本工具只读数、只报红并打印复位命令，绝不写 git 配置（复位由人执行）。
   签锁那一格的 HEAD 面（POSTFLIGHT-CLEAN-HEADFACE 2026-11-04）：判轴＝报告 head→当拍 HEAD 区间内每笔只动 docs/**（零判据面），
   不是「两枚 head 相等」；证不到区间＝照旧重跑全量 clean，跑完仍不满足＝照原样拒签「clean 报告 HEAD 过期」。 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const kp = require('./lib/tenonrail-knife-process.cjs');
const dr = require('./lib/dep-ratchet.cjs');

const ROOT = path.resolve(__dirname, '..');
const countLib = require('./lib/tenonrail-suite-count-lib.cjs');
/* 计数现读（2026-11-17 类型四），不再是写死常量 */
const EXPECT = (function () {
  try { return countLib.counts(countLib.readSub(ROOT)); } catch (e) { return { total: -1, incloud: -1, localOnly: -1 }; }
})();
const SUB = 'regression/ci-subset.json';
const CLEAN = 'regression/manifests/ci-clean-smoke.json';
const STALE = 'manual:stale-gate-n2-batch2-3';
const CRLF_EXT = /\.(js|cjs|mjs|php|json|md)$/i;
const RESET_CMD = 'git config core.autocrlf true';
const RENORM_CMD = 'git add --renormalize <path>';
const FAMILY = ['dep-graph', 'scc-baseline-exception', 'domain-intra-cycle', 'n2-route-batch4-2', 'n2-route-batch4-2b', 'old-suite-freeze'];
function cleanFailText(clean) {
  const list = (clean && Array.isArray(clean.fail)) ? clean.fail : [];
  if (!list.length) return '';
  return 'clean 有失败 ' + list.length + '（' + list.slice(0, 5).join('、') + (list.length > 5 ? '…' : '') + '）';
}
/* ── 区间零判据面取证（POSTFLIGHT-CLEAN-HEADFACE，2026-11-04）──────────────────
   签锁那一格的判轴＝「报告 head 到当拍 HEAD 之间每一笔都只动 docs/**」，不是「两枚 head 相等」。
   多窗并发推 HEAD 是常态：拿相等当判轴 ⇒ 每把重跑一次全量 clean（≈7 分钟），报告永远追不上当拍。
   fail-closed：head 空／不是祖先／rev 退非零／区间一笔取不到／某笔改动面读不到（含 merge）／某笔碰判据面
   ⇒ 一律 ok:false，调用方照旧重跑全量 clean，跑完仍不满足就照原样拒签。判据面一动就得重跑，无例外形。
   放行那形的每一枚 SHA 必须逐枚进锁正文（headRangeSha=）并进 check3 的 evidence 行，事后可审可反证。 */
const JUDGE_FACES = ['scripts/', 'regression/', 'content/', 'api/', 'includes/', 'mobile/'];
const JAVA_RE = /\.java$/i;
/* ── 清洁报告自证豁免（CLEAN-REPORT-EXEMPT-ZEROFACE，2026-11-05）──────────────────
   收尾笔每轮都把全量 clean 报告写进 HEAD（路径＝上面那枚 CLEAN 常量，本刀不重抄字面），
   而前缀判据把整个 regression/ 算判据面 ⇒ 报告自己把自己判过期，下一拍签锁必然重跑 7—10 分钟。
   豁免只认这一枚精确路径：同目录别的清单、regression/local/**、regression/domains/** 照旧算判据面。 */
const FACE_CLEAN_REPORT = 'clean-report-exempt';
const FACE_DOCS_ONLY = 'docs-only';
function isCleanReportPath(p) {
  return String(p == null ? '' : p).replace(/\\/g, '/') === CLEAN;
}
function isJudgeFace(p) {
  const k = String(p == null ? '' : p).replace(/\\/g, '/');
  if (isCleanReportPath(k)) return false;
  return JAVA_RE.test(k) || JUDGE_FACES.some(function (f) { return k.indexOf(f) === 0; });
}
function splitLines(text) {
  return String(text == null ? '' : text).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
}
/* 每枚 SHA 的面挂在名单自己身上：signLocks 与 evidenceWithRange 的调用串是既有套件钉死的字面
   （区间取证只往 shas 这一枚参数里走），加第二枚参数就会把那一串改掉＝既有 K58／K68 当场红。 */
function rangeShaLines(shas) {
  const list = Array.isArray(shas) ? shas : [];
  const faces = (shas && shas.faces) || {};
  return list.map(function (s) { return 'headRangeSha=' + s + ' face=' + (faces[s] || FACE_DOCS_ONLY); });
}
/** 反锁 ③：区间里每一枚 SHA 都得把**整行**（含面）逐枚写进锁正文；少一枚＝这一把不签。
 *  只比 headRangeSha=<sha> 前缀＝面写错也照签，豁免面（clean-report-exempt）就永远没人验得到。 */
function rangeShaMiss(text, shas) {
  const list = Array.isArray(shas) ? shas : [];
  if (!list.length) return [];
  const t = String(text == null ? '' : text);
  const lines = rangeShaLines(shas);
  return list.filter(function (s, i) { return t.indexOf(lines[i]) < 0; });
}
/** 区间取证唯一实现：--check（judge/exitCode）与 --write（writeOne/batchAll）都从这一支取数。 */
function zeroFaceRange(clean, nowHead, deps) {
  const from = clean && clean.head ? String(clean.head).trim() : '';
  const to = String(nowHead == null ? '' : nowHead).trim();
  if (!from || !to) return { ok: false, why: 'NA(head 读不到：报告或当拍为空)', shas: [] };
  if (from === to) return { ok: true, why: '', shas: [] };
  const anc = deps.run('git', ['merge-base', '--is-ancestor', from, to]);
  if (!anc || anc.status !== 0) return { ok: false, why: 'NA(报告 head 不是当拍 HEAD 的祖先)', shas: [] };
  const rl = deps.run('git', ['rev-list', '--first-parent', from + '..' + to]);
  if (!rl || rl.status !== 0) return { ok: false, why: 'NA(rev-list 退非零)', shas: [] };
  const shas = splitLines(rl.stdout);
  if (!shas.length) return { ok: false, why: 'NA(区间内一笔都取不到)', shas: [] };
  const faces = {};
  for (let i = 0; i < shas.length; i += 1) {
    const d = deps.run('git', ['-c', 'core.quotePath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', shas[i]]);
    if (!d || d.status !== 0) return { ok: false, why: 'NA(' + shas[i] + ' 改动面退非零)', shas: shas };
    const files = splitLines(d.stdout);
    if (!files.length) return { ok: false, why: 'NA(' + shas[i] + ' 改动面读不到＝merge 或未入库，不许当零判据面)', shas: shas };
    const hit = files.filter(isJudgeFace);
    if (hit.length) return { ok: false, why: shas[i] + ' 碰判据面：' + hit.slice(0, 3).join('、'), shas: shas };
    /* 这一笔只因为"把报告自己写进 HEAD"才让 head 落后；其余文件全是 docs/** ⇒ 记面不记判据面。 */
    if (files.some(isCleanReportPath)) faces[shas[i]] = FACE_CLEAN_REPORT;
  }
  shas.faces = faces;
  return { ok: true, why: '', shas: shas };
}
/** 豁免面那一串的取数（只被 evidenceWithRange 调用一处，不另开第二家判定）。 */
function cleanReportShaList(shas) {
  const faces = (shas && shas.faces) || {};
  return (Array.isArray(shas) ? shas : []).filter(function (s) { return faces[s] === FACE_CLEAN_REPORT; });
}
function evidenceWithRange(evidence, shas) {
  const list = Array.isArray(shas) ? shas : [];
  let base = String(evidence == null ? '' : evidence);
  if (list.length) base += ' headZeroFace=' + list.join(',');
  /* 被豁免的报告笔不许静默当 docs-only 混过去：另起一串逐枚点名（headCleanReport=），
     headZeroFace 那一串的字面形是既有套件钉死的，两串并写、互不改写。 */
  const ex = cleanReportShaList(shas);
  if (ex.length) base += ' headCleanReport=' + ex.join(',');
  return base;
}
/* ── 红归属筛（POSTFLIGHT-SCOPE-RED，2026-11-04）──────────────────────────────
   判据只此一家：--write（writeAll）与 --check（judge/exitCode）两条支路都从 cleanScope() 取数，
   不许两边各写一份口径。本刀面的红照旧一票拦死（这是本闸的牙齿，一字不松）；
   只有「件面零交集」的红才放行，且必须逐枚点名写进 gap3/check3 两把锁正文。
   fail-closed：读不到稿件面（f.knifeFace 不是数组）或读不到某枚红的件面 ⇒ 一律按本刀面拦。 */
const FACE_RE = /(?:scripts|regression|content|api|includes|mobile|docs)\/[\w.\-\/一-龥]*\.(?:cjs|js|mjs|json|md|php|java|css)/g;
const SUITE_DIRS = ['regression/local', 'regression/domains', 'regression'];
function faceTokens(text) {
  const hits = String(text == null ? '' : text).match(FACE_RE) || [];
  const out = [];
  hits.forEach(function (p) { const k = p.replace(/\\/g, '/'); if (out.indexOf(k) < 0) out.push(k); });
  return out;
}
function mdSection(md, name) {
  const lines = String(md == null ? '' : md).replace(/\r/g, '').split('\n');
  let s = -1;
  for (let i = 0; i < lines.length; i++) {
    if (new RegExp('^##[ \\t]*' + name).test(lines[i])) { s = i; break; }
  }
  if (s < 0) return '';
  let e = s + 1;
  while (e < lines.length && !/^##[ \t]/.test(lines[e])) e += 1;
  return lines.slice(s + 1, e).join('\n');
}
function mdLabelLine(md, label) {
  const m = new RegExp('^' + label + '[：:][ \\t]*(.*)$', 'm').exec(String(md == null ? '' : md).replace(/\r/g, ''));
  return m ? m[1] : '';
}
/** 本刀文件面＝§执行记录 全节 ＋「本刀产品文件清单」「本刀闸/规范文件清单」的行内形与整节形（票 §二.1 点名的那三处）。 */
function knifeFace(md) {
  if (md == null || String(md) === '') return null;
  const src = [
    mdSection(md, '执行记录'),
    mdLabelLine(md, '本刀产品文件清单'),
    mdLabelLine(md, '本刀闸/规范文件清单'),
    mdSection(md, '本刀产品文件清单'),
    mdSection(md, '本刀闸/规范文件清单')
  ].join('\n');
  return faceTokens(src);
}
function suiteRelOf(name, root) {
  const base = String(name == null ? '' : name).replace(/\\/g, '/').replace(/^regression\//, '').replace(/\.cjs$/, '');
  const cands = [];
  if (base.indexOf('/') < 0) {
    SUITE_DIRS.slice(0, 2).forEach(function (d) { cands.push(d + '/' + base + '.cjs'); });
  } else {
    cands.push('regression/' + base + '.cjs');
    cands.push(base + '.cjs');
  }
  cands.push('regression/' + base + '.cjs');
  for (let i = 0; i < cands.length; i++) {
    const abs = path.join(root || ROOT, cands[i].replace(/\//g, path.sep));
    if (fs.existsSync(abs)) return cands[i];
  }
  return '';
}
/** 一枚红的件面＝那把套件文件自己 ＋ 它正文里点名的仓内路径；件面读不到＝ok:false，调用方必须拦。 */
function suiteFace(name, root) {
  const rel = suiteRelOf(name, root);
  if (!rel) return { rel: '', files: [], ok: false };
  let src = '';
  try {
    src = fs.readFileSync(path.join(root || ROOT, rel.replace(/\//g, path.sep)), 'utf8');
  } catch (e) {
    return { rel: rel, files: [], ok: false };
  }
  const files = faceTokens(src);
  if (files.indexOf(rel) < 0) files.unshift(rel);
  return { rel: rel, files: files, ok: true };
}
/** 放行那枚红的在册条目 id：现读 _队列.json 未 done 条目的 title/note/eta/派单件正文，命中该红件面或套件名即取那一枚 id。 */
function entryIdOf(files, suiteName, root) {
  let j = null;
  try {
    j = JSON.parse(fs.readFileSync(path.join(root || ROOT, 'docs', 'wip', '_队列.json'), 'utf8'));
  } catch (e) {
    return 'NA(队列读不到)';
  }
  const items = j && Array.isArray(j.items) ? j.items : [];
  const want = files.concat([String(suiteName), String(suiteName).replace(/^local\//, '')]);
  const hit = items.filter(function (it) { return it && String(it.status || '') !== 'done'; }).filter(function (it) {
    const hay = [it.id, it.title, it.note, it.eta, it.dispatch_prompt_file].filter(Boolean).join(' ');
    const pf = String(it.dispatch_prompt_file || '');
    if (want.some(function (w) { return w && hay.indexOf(w) >= 0; })) return true;
    if (!pf) return false;
    let txt = '';
    try {
      txt = fs.readFileSync(path.join(root || ROOT, pf.replace(/\//g, path.sep)), 'utf8').slice(0, 20000);
    } catch (e) {
      return false;
    }
    return want.some(function (w) { return w && txt.indexOf(w) >= 0; });
  })[0];
  return hit ? String(hit.id) : 'NA(未在册)';
}
/** 唯一一次筛法。f.knifeFace 不是数组＝读不到稿件面＝fail-closed 全拦（allBlocking）。 */
function cleanScope(f, root) {
  const list = (f && f.clean && Array.isArray(f.clean.fail)) ? f.clean.fail : [];
  const blocking = [], released = [], unreadable = [], unlisted = [];
  if (!list.length) return { allBlocking: false, blocking: blocking, released: released, unreadable: unreadable, unlisted: unlisted };
  const face = f && Array.isArray(f.knifeFace) ? f.knifeFace : null;
  if (!face) return { allBlocking: true, blocking: list.slice(), released: released, unreadable: unreadable, unlisted: unlisted };
  list.forEach(function (name) {
    const sf = suiteFace(name, root);
    if (!sf.ok) { unreadable.push(name); blocking.push(name); return; }
    if (sf.files.some(function (p) { return face.indexOf(p) >= 0; })) { blocking.push(name); return; }
    const entry = entryIdOf(sf.files, name, root);
    if (String(entry).indexOf('NA') === 0) { unlisted.push(name); blocking.push(name); return; }
    released.push({
      name: name,
      face: sf.files.slice(0, 8),
      entry: entry,
      head: (f.clean && f.clean.head) || '',
      baseHead: (f.clean && f.clean.baseHead) || ''
    });
  });
  return { allBlocking: false, blocking: blocking, released: released, unreadable: unreadable, unlisted: unlisted };
}
function scopedBlockingText(sc) {
  const bits = [];
  if (sc.blocking.length) bits.push('clean 有失败（本刀面）' + sc.blocking.length + '（' + sc.blocking.join('、') + '）⇒ 红不签锁');
  if (sc.unreadable.length) bits.push('clean 红读不到件面（NA）：' + sc.unreadable.join('、') + ' ⇒ 不许放行、不许落锁、不许打印「全绿」');
  if (sc.unlisted.length) bits.push('clean 红对不上在册条目（NA(未在册)）：' + sc.unlisted.join('、') + ' ⇒ 不许放行、不许落锁、不许打印「全绿」');
  return bits.join('；');
}
/** 报告 head 与当拍 HEAD 不等时，先按现 HEAD 单跑那把正脸（票 §二.3；不拿旧报告的 fail 判本刀）。 */
function refreshFails(names) {
  const rows = [];
  (Array.isArray(names) ? names : []).forEach(function (name) {
    if (!suiteRelOf(name, ROOT)) { rows.push({ name: name, status: 1, ms: 0 }); return; }
    rows.push(runExact(name));
  });
  return rows;
}
function releasedLockLines(released) {
  return (released || []).map(function (r) {
    return 'released-red=' + r.name
      + ' face=' + r.face.join(',')
      + ' head=' + (r.head || 'NA(无)')
      + ' baseHead=' + (r.baseHead || 'NA(无)')
      + ' entry=' + r.entry
      + ' 归因=派生红：不在本刀面';
  });
}
function runExact(name) {
  const t0 = Date.now();
  const rel = suiteRelOf(name, ROOT) || path.join('regression', 'local', name + '.cjs');
  const file = path.join(ROOT, String(rel).replace(/\//g, path.sep));
  const child = 'const m = require(' + JSON.stringify(file) + ');'
    + 'Promise.resolve(m.run()).then(function (r) {'
    + 'process.exit(r && r.ok === true ? 0 : 1);'
    + '}).catch(function () { process.exit(1); });';
  const r = cp.spawnSync(process.execPath, ['-e', child], {
    cwd: ROOT, encoding: 'utf8', timeout: 900000, maxBuffer: 64 * 1024 * 1024
  });
  return { name: name, status: r.status == null ? 1 : r.status, ms: Date.now() - t0 };
}
function runFamily() {
  const rows = [];
  FAMILY.forEach(function (name) { rows.push(runExact(name)); });
  return rows;
}
function familyFailFrom(rows) {
  if (!Array.isArray(rows) || rows.length !== FAMILY.length) return '落刀态同族未过：' + FAMILY.join('、');
  const bad = rows.filter(function (row) { return !row || row.status !== 0; });
  if (!bad.length) return '';
  return '落刀态同族未过：' + bad.map(function (row) {
    return row.name + ' status=' + row.status + ' ms=' + row.ms;
  }).join('、');
}
function exitCode(f) {
  if (f && f.crlf && f.crlf.autocrlf !== 'true') return 2;
  if (f && f.familyFail) return 2;
  if (f && f.clean && f.clean.head !== f.head && !(f.range && f.range.ok)) return 2;
  if (cleanScope(f, (f && f.root) || ROOT).blocking.length) return 2;
  return 1;
}

function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function run(cmd, args) {
  const env={...process.env,...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(ROOT,args)};
  return cp.spawnSync(cmd,args,{cwd:ROOT,encoding:'utf8',timeout:900000,env});
}
function gitAt(root, args) {
  return cp.spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
}
function head() { return String(run('git', ['rev-parse', 'HEAD']).stdout || '').trim(); }
/* 真取数面（本仓）；夹具与临时树走注入的那一份，两边同一实现。 */
const REAL_DEPS = { root: ROOT, run: run, readJson: readJson, read: read, head: head };
function stagedRels(root) {
  const out = [];
  const seen = {};
  String(gitAt(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR']).stdout || '')
    .split(/\r?\n/)
    .forEach(function (rel) {
      const k = rel.trim();
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(k.replace(/^"|"$/g, ''));
    });
  return out;
}
function blobHasCr(root, rel) {
  const r = cp.spawnSync('git', ['cat-file', 'blob', ':' + rel], { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  const buf = r.stdout;
  if (!Buffer.isBuffer(buf)) return false;
  return buf.indexOf(0x0d) >= 0;
}
function crlfState(root) {
  const cfg = String(gitAt(root, ['config', '--get', 'core.autocrlf']).stdout || '').trim();
  const rels = stagedRels(root).filter(function (rel) { return CRLF_EXT.test(rel); });
  const crBlobs = rels.filter(function (rel) { return blobHasCr(root, rel); });
  return {
    root: root,
    autocrlf: cfg,
    resetCmd: RESET_CMD,
    renormCmd: RENORM_CMD,
    stagedChecked: rels.length,
    crBlobs: crBlobs
  };
}
function locksFor(planRel, kind) {
  const dir = path.join(ROOT, 'docs', 'wip');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) { return f.endsWith('-' + kind + '.lock'); }).map(function (f) {
    return { file: 'docs/wip/' + f, text: fs.readFileSync(path.join(dir, f), 'utf8') };
  }).filter(function (l) { return l.text.indexOf('plan=' + planRel) >= 0; });
}
function lockFails(planRel, md) {
  if (!planRel) return ['缺 --plan'];
  const blob = kp.planBlob(ROOT, planRel, md);
  const fails = [];
  ['gap3', 'check3'].forEach(function (kind) {
    const locks = locksFor(planRel, kind);
    if (!locks.length) { fails.push('缺 ' + kind + ' 锁件'); return; }
    if (!locks.some(function (l) { return kp.lockSatisfies(l.text, planRel, blob, kind); })) {
      fails.push(kind + ' 锁件不成立（plan_blob/字段）；改正文任意一行会令 plan_blob 变，须先重跑'
        + ' 全量 clean 全绿后再签 gap3/check3（与 runClean 同一支 runner）');
    }
  });
  return fails;
}
/* 申报格 ↔ 账 的对账（PLANNED-BASELINE-RISE 11-03）：稿里申报的每一格都必须在 dep-baseline.json 落账，
   两处任一漂（旧值对不上基线现读、新值在 planned/raiseLog 里读不到）即红＝「批了没落账」与「稿自说自话」同一把闸。 */
const BASE_REL = 'regression/domains/dep-baseline.json';
const PLANNED_HEADER = '| 键 | 旧值 | 新值 | 正当性一句话 | 回收条件 | 批准人＋批准时刻 |';
function plannedTable(md) {
  const lines = String(md).split(/\r?\n/);
  let inFence = false, seen = false, header = '';
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\u0060{3}/.test(line.trim())) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (!seen) {
      if (/^##\s*预抬基线\s*$/.test(line)) seen = true;
      continue;
    }
    if (/^##\s/.test(line)) break;
    const t = line.trim();
    if (t.charAt(0) !== '|') continue;
    if (!header) { header = t; continue; }
    if (/^\|[\s|:-]+$/.test(t)) continue;
    rows.push(t);
  }
  if (!seen) return null;
  return { header: header, rows: rows };
}
function plannedCell(row, i) {
  const cols = row.split('|').slice(1, -1);
  return String(cols[i] === undefined ? '' : cols[i]).trim();
}
function grantKeys(base) {
  const out = (Array.isArray(base.planned) ? base.planned : []).map(function (r) {
    return String(r && r.key) + '=' + (r && r.value);
  });
  (Array.isArray(base.raiseLog) ? base.raiseLog : []).forEach(function (e) {
    const keys = (e && e.keys) || {};
    Object.keys(keys).forEach(function (k) { out.push(k + '=' + keys[k]); });
  });
  return out;
}
function plannedFails(md, baseIn) {
  const tbl = plannedTable(md);
  if (!tbl) return [];
  const fails = [];
  if (tbl.header !== PLANNED_HEADER) {
    fails.push('预抬基线表头逐字不符：现读「' + tbl.header + '」，须「' + PLANNED_HEADER + '」');
    return fails;
  }
  let base = baseIn || null;
  if (!base) { try { base = readJson(BASE_REL); } catch (e) { return [BASE_REL + ' 读不到＝申报格无法对账']; } }
  const grants = grantKeys(base);
  tbl.rows.forEach(function (row) {
    const key = plannedCell(row, 0);
    const oldText = plannedCell(row, 1);
    const newText = plannedCell(row, 2);
    const oldV = Number(oldText);
    const newV = Number(newText);
    const label = '预抬基线行「' + key + '」';
    if (dr.KEYS.indexOf(key) < 0) { fails.push(label + '：键不在棘轮五格之内（' + dr.KEYS.join('、') + '）'); return; }
    if (!oldText || !newText || !isFinite(oldV) || !isFinite(newV)) { fails.push(label + '：旧值/新值不是数（现读 ' + oldText + '／' + newText + '）'); return; }
    if (typeof base[key] !== 'number') fails.push(label + '：基线现读缺该格');
    else if (oldV !== base[key]) fails.push(label + '：旧值与基线现读漂移（稿 ' + oldV + '／账 ' + base[key] + '）');
    if (!(newV > oldV)) fails.push(label + '：申报必须是涨（新值 ' + newV + ' ≤ 旧值 ' + oldV + '，这一格不必申报）');
    if (!plannedCell(row, 3)) fails.push(label + '：缺正当性一句话');
    if (!plannedCell(row, 4)) fails.push(label + '：缺回收条件（例外要有牙齿）');
    const approver = plannedCell(row, 5);
    if (!approver || !/\d{4}-\d{2}-\d{2}/.test(approver)) fails.push(label + '：批准人＋批准时刻须同时给出批准人与 YYYY-MM-DD 时刻');
    if (grants.indexOf(key + '=' + newV) < 0) fails.push(label + '：稿申报 ' + oldV + '→' + newV + '，而 ' + BASE_REL + ' 的 planned/raiseLog 都读不到这一值＝批准未落账或两处已漂');
  });
  return fails;
}
function collect(planRel) {
  const md = planRel ? read(planRel) : '';
  const review = require('./tenonrail-review-chain.cjs');
  const sub = readJson(SUB);
  const clean = readJson(CLEAN);
  const check3 = planRel ? locksFor(planRel, 'check3') : [];
  const evidenceOk = check3.some(function (l) {
    const m = l.text.match(/^evidence=(.+)$/m);
    return !!m && /exit=0/.test(m[1]) && /suites=/.test(m[1]);
  });
  const nowHead = head();
  /* 三审三核第二刀：判据本体只在 tenonrail-review-chain.cjs，这里只转发。
     增量门按节分门，历史稿零新增红；warns 独立通道，judge 不读它。
     第四刀：只多转发一枚 planRel，增量右端由判据本体锚在本刀 gap3 锁入库笔。 */
  const chain = planRel ? review.chainSink(md, planRel) : { enabled: false, fails: [], warns: [] };
  let readings;
  try { readings = review.effectReadings(); }
  catch (e) { readings = { ok: false, why: String(e && e.message || e), head: '' }; }
  const warn = review.headWarn(readings.ok ? readings.head : '', nowHead);
  return {
    planRel: planRel,
    lockFails: lockFails(planRel, md).concat(planRel ? kp.checkPlan(ROOT, planRel, md) : []),
    plannedFails: planRel ? plannedFails(md) : [],
    evidenceOk: evidenceOk,
    head: nowHead,
    sub: { total: sub.total, incloud: sub.incloud.length, localOnly: sub.localOnly.length, stale: sub.localOnly.some(function (x) { return String(x.reason || '').indexOf(STALE) >= 0; }) },
    clean: { head: clean.head, baseHead: clean.baseHead, total: clean.total, fail: clean.fail },
    range: zeroFaceRange(clean, nowHead, REAL_DEPS),
    knifeFace: knifeFace(md),
    handoverOk: true,
    crlf: crlfState(ROOT),
    chain: chain,
    readings: readings,
    warns: warn ? [warn] : []
  };
}
function judge(f) {
  const fails = [];
  if (!f || !f.planRel) fails.push('缺 --plan');
  if (f && f.lockFails && f.lockFails.length) f.lockFails.forEach(function (x) { fails.push(x); });
  if (f && f.plannedFails && f.plannedFails.length) f.plannedFails.forEach(function (x) { fails.push(x); });
  if (f && !f.evidenceOk) fails.push('check3 evidence= 须独立一行且含 exit=0/suites=');
  if (f && f.sub) {
    if (f.sub.total !== f.sub.incloud + f.sub.localOnly) fails.push('ci 计数不自洽');
    if (f.sub.stale) fails.push('A11 stale 例外仍在');
  }
  if (f && f.clean && f.clean.head !== f.head && !(f.range && f.range.ok)) {
    fails.push('clean 报告 HEAD 过期（区间未证到零判据面：' + (f.range && f.range.why ? f.range.why : 'NA(判据未带区间取证)') + '）');
  }
  if (f && f.clean && f.sub && f.clean.total !== f.sub.incloud) fails.push('clean total 与 incloud 不符');
  const sc = cleanScope(f, (f && f.root) || ROOT);
  f.releasedReds = sc.released;
  if (sc.allBlocking) {
    const namedClean = cleanFailText(f && f.clean);
    if (namedClean) fails.push(namedClean);
  } else if (sc.blocking.length || sc.unreadable.length) {
    fails.push(scopedBlockingText(sc));
  }
  /* 三审三核第二刀：chain.fails 进红、坏读数进红；warns 只打不判（不在这里读）。
     既有夹具不带 chain/readings 时，这两个可选字段不产生任何新增红。 */
  if (f && f.chain && Array.isArray(f.chain.fails)) {
    f.chain.fails.forEach(function (x) { fails.push('三审三核：' + x); });
  }
  if (f && f.readings && f.readings.ok === false) {
    fails.push('效果读数取不到（坏读数不许当绿）：' + String(f.readings.why || ''));
  }
  if (f && f.familyFail) fails.push(f.familyFail);
  if (f && f.crlf) {
    if (f.crlf.autocrlf !== 'true') {
      fails.push('core.autocrlf 现读「' + (f.crlf.autocrlf || '(未设)') + '」，提交前必须 true；本工具不改配置，复位由人跑：' + f.crlf.resetCmd);
    }
    if (f.crlf.crBlobs.length) {
      fails.push('暂存 blob 带 CR（' + f.crlf.crBlobs.length + ' 件）：' + f.crlf.crBlobs.join('、') + '；归一由人跑：' + f.crlf.renormCmd + '（只点名件，不整仓重排）');
    }
  }
  return fails;
}
function formatLock(planRel, blob, kind, evidence, released) {
  const lines = ['3/3', 'plan=' + planRel, 'plan_blob=' + blob, 'conclusion=postflight', 'at=' + new Date().toISOString()];
  if (kind === 'check3') lines.push('evidence=' + evidence);
  releasedLockLines(released).forEach(function (l) { lines.push(l); });
  if ((released || []).length) lines.push('本刀放行依据＝件面零交集，非判据放宽');
  return lines.join('\n') + '\n';
}
function lockText(planRel, md, kind, evidence, released) {
  return formatLock(planRel, kp.planBlob(ROOT, planRel, md), kind, evidence, released);
}
function scopeOf(clean, md, nowHead) {
  return scopeOfD(clean, md, nowHead, REAL_DEPS);
}
function scopeOfD(clean, md, nowHead, deps) {
  return cleanScope({ clean: clean, knifeFace: knifeFace(md), head: nowHead }, deps.root);
}
/* 一轮只跑一次的公共取数面（POSTFLIGHT-BATCH 格 3）：单件与批量都从这里走，
   两处实现＝一份口径写两遍，收尾税也会跟着翻倍。 */
function syncReports(deps) {
  let r = deps.run(process.execPath, [path.join('scripts', 'tenonrail-ci-subset.cjs'), '--write']);
  if (r.status !== 0) return { why: 'ci-subset --write 失败' };
  return { sub: deps.readJson(SUB), clean: deps.readJson(CLEAN), nowHead: deps.head() };
}
function runClean(deps) {
  const r = deps.run(process.execPath, [path.join('scripts', 'tenonrail-ci-clean-smoke.cjs')]);
  return { status: r.status == null ? 1 : r.status, clean: deps.readJson(CLEAN), nowHead: deps.head() };
}
/* 两把锁：plan_blob 逐把现算（硬边界 2），锁正文缺枚、不满足 lockSatisfies、缺放行点名或缺区间取证才重写。
   返回非空＝这一把不签的理由（区间里某枚 SHA 没逐枚写进锁＝取证不全，签了也没法事后反证）。 */
function signLocks(planRel, md, released, evidence, deps, shas) {
  const guardWhy = require('./tenonrail-write-guard.cjs').blockSign(md, deps);
  if (guardWhy) return guardWhy;
  const review = require('./lib/tenonrail-knife-review.cjs');
  const reviewWhy = review.signBlock(deps.root, planRel, md);
  if (reviewWhy) return reviewWhy;
  const reviewLine = review.needsAiReview(deps.root, md) ? ('review=' + review.reviewRel(planRel) + '\n') : '';
  const blob = kp.planBlob(deps.root, planRel, md);
  const base = path.basename(planRel).replace(/\.md$/, '');
  const lockOf = function (kind) { return path.join(deps.root, 'docs/wip', base + '-' + kind + '.lock'); };
  const named = releasedLockLines(released);
  const extra = rangeShaLines(shas);
  ['gap3', 'check3'].forEach(function (kind) {
    const f = lockOf(kind);
    const want = formatLock(planRel, blob, kind, evidence, released)
      + reviewLine
      + (extra.length ? extra.join('\n') + '\n' : '');
    const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    const missingNamed = named.some(function (l) { return cur.indexOf(l) < 0; });
    const missingSha = rangeShaMiss(cur, shas).length > 0;
    if (!fs.existsSync(f) || !kp.lockSatisfies(cur, planRel, blob, kind) || missingNamed || missingSha) {
      fs.writeFileSync(f, want);
    }
  });
  const miss = [];
  ['gap3', 'check3'].forEach(function (kind) {
    const cur = fs.existsSync(lockOf(kind)) ? fs.readFileSync(lockOf(kind), 'utf8') : '';
    rangeShaMiss(cur, shas).forEach(function (s) { miss.push(kind + '=' + s); });
  });
  if (miss.length) return '区间取证缺枚（headRangeSha）：' + miss.join('、') + ' ⇒ 这一把不签';
  return '';
}
/* A21 的代价链落点（票 §七.2）：一轮内全量 clean 跑超了主人 00:4x 那道口径，
   就挡轮末记账笔——与 A13／A14 同族形＝--write 侧先证红退再落笔。读数取不到（无锁／缺行）不咬人，
   但必须逐字显形，不许把 NA 写成绿。判定本体住在 tenonrail-workflow-audit（唯一实现，本处只转调）。 */
function a21Block(deps) {
  const d = deps || REAL_DEPS;
  const wa = require('./tenonrail-workflow-audit.cjs');
  const lockRel = 'docs/wip/_托管.lock';
  let lock = '';
  try { lock = String(d.read(lockRel) || ''); } catch (e) { lock = ''; }
  const names = (function () {
    const dir = path.join(d.root, '.tmp');
    try { return fs.readdirSync(dir); } catch (e2) { return []; }
  })();
  const v = wa.cleanRunsJudge(lock, {
    git: function (args) { const r = d.run('git', args); return r && r.stdout ? String(r.stdout) : ''; },
    names: names,
    mtime: function (n) {
      try { return fs.statSync(path.join(d.root, '.tmp', n)).mtimeMs; } catch (e) { return null; }
    }
  });
  if (v.kind === 'red') return v.redText;
  return '';
}
function writeOne(planRel, evidence, deps) {
  const md = deps.read(planRel);
  const a21 = a21Block(deps);
  if (a21) return a21;
  const st = syncReports(deps);
  if (st.why) return st.why;
  const sub = st.sub;
  let clean = st.clean;
  let nowHead = st.nowHead;
  let sc = scopeOfD(clean, md, nowHead, deps);
  let rg = zeroFaceRange(clean, nowHead, deps);
  // 票 §二.3 那一支照旧：判轴不满足且报告里有红 ⇒ 不许拿旧报告的 fail 判本刀，先按现 HEAD 单跑那把正脸
  if (!rg.ok && sc.blocking.length) {
    const still = refreshFails(clean.fail).filter(function (x) { return x.status !== 0; }).map(function (x) { return x.name; });
    clean = Object.assign({}, clean, { fail: still });
    sc = scopeOfD(clean, md, nowHead, deps);
    if (sc.blocking.length) return scopedBlockingText(sc);
  }
  if (!rg.ok || clean.total !== sub.incloud.length) {
    const rc = runClean(deps);
    nowHead = rc.nowHead;
    clean = rc.clean;
    sc = scopeOfD(clean, md, nowHead, deps);
    if (sc.blocking.length) return scopedBlockingText(sc);
    if (rc.status !== 0) return 'clean 重跑未过 status=' + rc.status;
    rg = zeroFaceRange(clean, nowHead, deps);
    if (!rg.ok) return 'clean 报告 HEAD 过期';
  } else if (sc.blocking.length) {
    return scopedBlockingText(sc);
  }
  return signLocks(planRel, md, sc.released, evidenceWithRange(evidence, rg.shas), deps, rg.shas);
}
function writeAll(planRel, evidence) {
  return writeOne(planRel, evidence, REAL_DEPS);
}
/* ── 批量签锁（POSTFLIGHT-BATCH，2026-11-04）──────────────────────────────
   名单＝JSON 数组，每条只许 plan 与 evidence 两键（票 §二 写「固定三键」而样例与单件路径都只有
   这两枚 ⇒ 取样例形，并把「多一键即退」钉死：任何不在册的键、缺键、空串、非数组都退，不静默签）。
   一轮内 subset/交接/全量 clean 各至多一次；同一份 clean 报告逐把算件面筛；
   本刀面有红的那把不签并点名，其余照签；clean 只要 status ≠ 0 ⇒ 整批一把都不签（硬边界 3）。 */
const BATCH_KEYS = ['plan', 'evidence'];
function batchValidate(list) {
  if (!Array.isArray(list)) return '--batch 名单必须是数组（现在不是）';
  if (!list.length) return '--batch 名单为空（批量至少要一把；单把请走 --plan）';
  for (let i = 0; i < list.length; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) return '--batch[' + i + '] 必须是对象';
    const keys = Object.keys(it);
    for (let k = 0; k < keys.length; k += 1) {
      if (BATCH_KEYS.indexOf(keys[k]) < 0) return '--batch[' + i + '] 多了不在册的键「' + keys[k] + '」（只许 plan 与 evidence）';
    }
    for (let b = 0; b < BATCH_KEYS.length; b += 1) {
      const key = BATCH_KEYS[b];
      if (typeof it[key] !== 'string' || !String(it[key]).trim()) return '--batch[' + i + '] 缺非空的「' + key + '」';
    }
  }
  return '';
}
function batchAll(list, deps) {
  const d = deps || REAL_DEPS;
  const bad = batchValidate(list);
  const n = Array.isArray(list) ? list.length : 0;
  if (bad) return { why: bad, rows: [], signed: 0, skipped: 0, cleanRuns: 0, summary: '[batch] 共 ' + n + ' 把：签出 0、跳过 0（整批不签）' };
  const a21 = a21Block(d);
  if (a21) return { why: a21, rows: [], signed: 0, skipped: 0, cleanRuns: 0, summary: '[batch] 共 ' + n + ' 把：签出 0、跳过 0（整批不签＝A21 挡下）' };
  const st = syncReports(d);
  if (st.why) return { why: st.why, rows: [], signed: 0, skipped: 0, cleanRuns: 0, summary: '[batch] 共 ' + n + ' 把：签出 0、跳过 0（整批不签）' };
  const sub = st.sub;
  let clean = st.clean;
  let nowHead = st.nowHead;
  let cleanRuns = 0;
  let rg = zeroFaceRange(clean, nowHead, d);
  if (!rg.ok || clean.total !== sub.incloud.length) {
    const rc = runClean(d);
    cleanRuns = 1;
    nowHead = rc.nowHead;
    clean = rc.clean;
    if (rc.status !== 0) return { why: 'clean 重跑未过 status=' + rc.status, rows: [], signed: 0, skipped: 0, cleanRuns: cleanRuns, summary: '[batch] 共 ' + n + ' 把：签出 0、跳过 0（整批不签）' };
    rg = zeroFaceRange(clean, nowHead, d);
  }
  if (!rg.ok) return { why: 'clean 报告 HEAD 过期', rows: [], signed: 0, skipped: 0, cleanRuns: cleanRuns, summary: '[batch] 共 ' + n + ' 把：签出 0、跳过 0（整批不签）' };
  const rows = [];
  list.forEach(function (it) {
    let md = null;
    try { md = d.read(it.plan); } catch (e) {
      rows.push({ plan: it.plan, action: '跳过', reason: 'NA(稿读不到)：' + (e && e.message ? e.message : e) });
      return;
    }
    const sc = scopeOfD(clean, md, nowHead, d);
    if (sc.blocking.length) { rows.push({ plan: it.plan, action: '跳过', reason: scopedBlockingText(sc) }); return; }
    const notSigned = signLocks(it.plan, md, sc.released, evidenceWithRange(it.evidence, rg.shas), d, rg.shas);
    if (notSigned) { rows.push({ plan: it.plan, action: '跳过', reason: notSigned }); return; }
    rows.push({ plan: it.plan, action: '签出', reason: '' });
  });
  const signed = rows.filter(function (r) { return r.action === '签出'; }).length;
  return {
    why: '', rows: rows, signed: signed, skipped: rows.length - signed, cleanRuns: cleanRuns,
    summary: '[batch] 共 ' + rows.length + ' 把：签出 ' + signed + '、跳过 ' + (rows.length - signed)
  };
}
function main() {
  const args = process.argv.slice(2);
  const rows = runFamily();
  rows.forEach(function (row) {
    console.log('[family] ' + row.name + ' status=' + row.status + ' ms=' + row.ms);
  });
  const familyFail = familyFailFrom(rows);
  if (familyFail) { console.error('[FAIL] ' + familyFail); process.exit(2); }
  const planRel = (args.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '').slice('--plan='.length);
  const evidence = (args.filter(function (a) { return a.indexOf('--evidence=') === 0; })[0] || '').slice('--evidence='.length);
  const batchRel = (args.filter(function (a) { return a.indexOf('--batch=') === 0; })[0] || '').slice('--batch='.length);
  const writing = args.indexOf('--write') >= 0;
  if (batchRel && planRel) { console.error('[FAIL] --batch 与 --plan 不许同时给'); process.exit(2); }
  if (batchRel && !writing) { console.error('[FAIL] --batch 须与 --write 同给（没有 --write 就只是读数，不签锁）'); process.exit(2); }
  if (batchRel) {
    let list = null;
    try { list = JSON.parse(read(batchRel)); } catch (e) {
      console.error('[FAIL] --batch 名单读不到或不是 JSON：' + batchRel + '（' + (e && e.message ? e.message : e) + '）');
      process.exit(2);
    }
    const out = batchAll(list);
    out.rows.forEach(function (r) {
      console.log('[batch] ' + r.plan + ' ' + r.action + (r.reason ? '(' + r.reason + ')' : ''));
    });
    console.log(out.summary);
    if (out.why) { console.error('[FAIL] ' + out.why); process.exit(2); }
    process.exit(out.skipped ? 1 : 0);
  }
  if (writing) {
    if (!planRel) { console.error('[FAIL] --write 须带 --plan='); process.exit(2); }
    if (!evidence) { console.error('[FAIL] --write 须带 --evidence=（独立一行）'); process.exit(2); }
    const why = writeAll(planRel, evidence);
    if (why) { console.error('[FAIL] ' + why); process.exit(why.indexOf('clean ') === 0 ? 2 : 1); }
  }
  const f = collect(planRel);
  f.familyFail = '';
  /* WARN 只打不判：在判红绿之前逐条打到 stdout，与 --report/--check 同源同函数。 */
  (f.warns || []).forEach(function (w) { console.log(w); });
  const fails = judge(f);
  if (fails.length) {
    fails.forEach(function (x) { console.error('[FAIL] ' + x); });
    process.exit(exitCode(f));
  }
  const rel = f.releasedReds || [];
  console.log('[OK] 每刀五件套' + (rel.length
    ? '本刀面零红·放行非本刀面红 ' + rel.length + ' 枚（' + rel.map(function (x) { return x.name + '/' + x.entry; }).join('、') + '）：逐枚点名已写进两把锁，本刀放行依据＝件面零交集，非判据放宽'
    : '全绿')
    + '：' + planRel + ' ci=' + f.sub.total + '/' + f.sub.incloud + '/' + f.sub.localOnly
    + ' clean=' + f.clean.total + ' crlf=' + f.crlf.autocrlf + '/暂存核' + f.crlf.stagedChecked + '件·带CR' + f.crlf.crBlobs.length + '件'
    + ' 本刀面红=' + (function () { return cleanScope(f, ROOT).blocking.length; })());
}
if (require.main === module) main();
module.exports = {
  judge: judge,
  collect: collect,
  plannedTable: plannedTable,
  plannedFails: plannedFails,
  PLANNED_HEADER: PLANNED_HEADER,
  lockText: lockText,
  formatLock: formatLock,
  crlfState: crlfState,
  EXPECT: EXPECT,
  FAMILY: FAMILY,
  cleanFailText: cleanFailText,
  familyFailFrom: familyFailFrom,
  exitCode: exitCode,
  faceTokens: faceTokens,
  knifeFace: knifeFace,
  suiteFace: suiteFace,
  cleanScope: cleanScope,
  scopedBlockingText: scopedBlockingText,
  refreshFails: refreshFails,
  releasedLockLines: releasedLockLines,
  zeroFaceRange: zeroFaceRange,
  isCleanReportPath: isCleanReportPath, FACE_CLEAN_REPORT: FACE_CLEAN_REPORT, FACE_DOCS_ONLY: FACE_DOCS_ONLY,
  cleanReportShaList: cleanReportShaList, a21Block: a21Block,
  isJudgeFace: isJudgeFace,
  rangeShaMiss: rangeShaMiss,
  rangeShaLines: rangeShaLines,
  evidenceWithRange: evidenceWithRange,
  JUDGE_FACES: JUDGE_FACES,
  REAL_DEPS: REAL_DEPS,
  syncReports: syncReports,
  runClean: runClean,
  signLocks: signLocks,
  writeOne: writeOne,
  BATCH_KEYS: BATCH_KEYS,
  batchValidate: batchValidate,
  batchAll: batchAll
};
