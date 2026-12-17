'use strict';

/**
 * 鲁班锁 · 审核对照 diff 块的唯一解析与重放面（§4.2-694）
 *
 * 一份 md 里的 ```diff 块只能由本件拆；闸、守卫、CLI 都转调本件（§4.2-634 禁第二份判定）。
 * 落刀只许机械打入：git show 取开刀父原文 → git apply 逐块 → 与工作区比字节。
 * 本机 core.autocrlf=true：工作树 CRLF、blob LF，一切比对先归一行尾。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {historyRoot,gitTargetEnv} = require('./tenonrail-project-git.cjs');

const {SITE_ENTRY_FILES,isDraftProductPath} = require('./tenonrail-product-surface.cjs');
const PRODUCT_PREFIX = 'content|api|includes|mobile|pay|download|share|legal';
const SITE_ENTRY_PATTERN = SITE_ENTRY_FILES.map(file=>file.replaceAll('.', '\\.')).join('|');

const DEFAULT_CODE_EXTS = 'js|php|java|css|cjs|html';
/** exts 可放宽扩展名集合；审核对照的「路径:行号」锚需要认 docs 的 .md（见 anchorCiteRe）。
    默认值不变，故 pathHitRe / rowPathRe 的既有口径不受影响。 */
function reviewPathPattern(prefixes, exts) {
  return '(?<![\\w./-])(?:(?:' + prefixes + ')/[\\w./#-]+\\.(?:' + (exts || DEFAULT_CODE_EXTS) + ')|' + SITE_ENTRY_PATTERN + ')(?![\\w./-])';
}
const GATE_PREFIX = 'scripts|regression';
const DOC_PREFIX = 'docs';
const ALL_PREFIX = PRODUCT_PREFIX + '|' + GATE_PREFIX + '|' + DOC_PREFIX;

function dayLetter(ver) {
  const v = String(ver || '');
  return { day: v.slice(0, 10), letter: v.slice(10) || '' };
}
/** 2026-10-21h 起闸面件（scripts/regression）与 docs 件才进审核对照的取数面；旧稿不追溯。 */
function needsGatePrefix(ver) {
  const d = dayLetter(ver);
  if (!d.day) return false;
  if (d.day > '2026-10-21') return true;
  return d.day === '2026-10-21' && d.letter >= 'h';
}
function needsDocsCarveOut(ver) {
  return needsGatePrefix(ver);
}
function diffPrefixes(ver) {
  const wide = needsGatePrefix(ver);
  return {
    product: PRODUCT_PREFIX,
    gate: GATE_PREFIX,
    doc: DOC_PREFIX,
    all: wide ? ALL_PREFIX : PRODUCT_PREFIX,
    wide: wide,
  };
}
function pathHitRe(ver) {
  return new RegExp(reviewPathPattern(diffPrefixes(ver).all) + ':\\d+', 'g');
}
function rowPathRe(ver) {
  return new RegExp('(' + reviewPathPattern(diffPrefixes(ver).all) + ')');
}
/** 块前行上的 路径:行号 锚（允许 docs 件在路径里带 # 锚点） */
function anchorCiteRe() {
  return new RegExp(reviewPathPattern(ALL_PREFIX, DEFAULT_CODE_EXTS + '|md') + ':\\d+');
}

function isProductPath(p) {
  return isDraftProductPath(p) && !/^app\//.test(String(p || ''));
}

function isAllPath(p, ver) {
  return isProductPath(p) || (needsGatePrefix(ver) && /^(?:scripts|regression|docs)\//.test(String(p || '')));
}
function isDocPath(p) {
  return new RegExp('^' + DOC_PREFIX + '/').test(String(p || ''));
}

function toLf(s) {
  return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parseReviewBlocks(md) {
  const lines = toLf(md).split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (/^```diff[ \t]*$/.test(lines[i])) {
      const open = i;
      let j = i + 1;
      const body = [];
      while (j < lines.length && !/^```[ \t]*$/.test(lines[j])) {
        body.push(lines[j]);
        j += 1;
      }
      out.push({ startLine: open + 1, endLine: j + 1, text: body.join('\n') + '\n', anchorLine: anchorBefore(lines, open) });
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out;
}

function anchorBefore(lines, fenceLineIdx) {
  const citeRe = anchorCiteRe();
  for (let k = fenceLineIdx - 1; k >= 0 && k >= fenceLineIdx - 8; k -= 1) {
    if (/^```/.test(lines[k])) continue;
    if (citeRe.test(lines[k])) return lines[k];
  }
  return '';
}

function splitHunks(body) {
  const lines = toLf(body).split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const heads = [];
  lines.forEach(function (l, i) {
    if (/^@@\s+-\d+/.test(l)) heads.push(i);
  });
  if (!heads.length) return [];
  return heads.map(function (start, k) {
    const stop = k + 1 < heads.length ? heads[k + 1] : lines.length;
    const inner = lines.slice(start + 1, stop)
      .filter(function (l) { return !/^\\ No newline at end of file/.test(l); });
    while (inner.length && inner[inner.length - 1] === '') inner.pop();
    return { header: lines[start], body: inner, index: k + 1 };
  });
}

function countHunk(hunkBody) {
  let adds = 0;
  let dels = 0;
  let ctx = 0;
  hunkBody.forEach(function (l) {
    if (l.charAt(0) === '+') adds += 1;
    else if (l.charAt(0) === '-') dels += 1;
    else if (/^@@/.test(l)) { /* 头不进计数 */ }
    else ctx += 1;
  });
  return { adds: adds, dels: dels, ctx: ctx };
}

/** 块内是否只有一枚「裸 `@@`」：`@@` 后面不接 ` -起始` 就不算行锚。
    这一枚判据是 §4.2-694 两支红语的唯一分叉点，`tenonrail-plan-exact.cjs` 调本函数，不许再各写一份正则。 */
function hasBareAt(text) {
  return /^@@(?!\s+-\d)/m.test(toLf(String(text || '')));
}


function blockHeader(text) {
  const body = toLf(text);
  const minus = body.match(/^---\s+(\S+)/m);
  const plus = body.match(/^\+\+\+\s+(\S+)/m);
  const at = body.match(/@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
  const kind = at ? 'unified' : (minus && plus ? 'mined' : 'bare');
  const hunks = splitHunks(body);
  const badHunks = [];
  let adds = 0;
  let dels = 0;
  let ctx = 0;
  hunks.forEach(function (h) {
    const c = countHunk(h.body);
    adds += c.adds;
    dels += c.dels;
    ctx += c.ctx;
    const m = h.header.match(/@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
    if (!m) return;
    const oldN = m[2] === undefined ? 1 : Number(m[2]);
    const newN = m[4] === undefined ? 1 : Number(m[4]);
    if (oldN !== c.ctx + c.dels || newN !== c.ctx + c.adds) {
      badHunks.push({ index: h.index, wantOld: oldN, gotOld: c.ctx + c.dels, wantNew: newN, gotNew: c.ctx + c.adds });
    }
  });
  const detail = badHunks.map(function (bad) {
    return '第' + bad.index + 'hunk 声明' + bad.wantOld + '/' + bad.wantNew + ' 实拆' + bad.gotOld + '/' + bad.gotNew;
  }).join('；');
  const fromRaw = (minus && minus[1]) || '';
  return {
    file: stripAb(((plus && plus[1]) || fromRaw)),
    from: stripAb(fromRaw),
    isNew: fromRaw === '/dev/null',
    hasAt: !!at,
    kind: kind,
    adds: adds,
    dels: dels,
    ctx: ctx,
    hunkN: hunks.length,
    badHunks: badHunks,
    countDetail: detail,
    countsOk: !at || badHunks.length === 0,
  };
}

/** git 原生头是 a/… b/…；方案里常抄裸路径。两种形态同一解读。 */
function stripAb(p) {
  return String(p || '').replace(/^([ab])\//, '');
}

function addedLines(text) {
  return toLf(text).split('\n')
    .filter(function (l) { return /^\+[^+]/.test(l) || l === '+'; })
    .map(function (l) { return l.replace(/^\+/, ''); })
    .filter(function (l) { return l.trim() !== ''; });
}

function keptLines(text) {
  return toLf(text).split('\n')
    .filter(function (l) { return /^ /.test(l); })
    .map(function (l) { return l.slice(1); })
    .filter(function (l) { return l.trim() !== ''; });
}

function removedLines(text) {
  return toLf(text).split('\n')
    .filter(function (l) { return /^-[^-]/.test(l) || l === '-'; })
    .map(function (l) { return l.slice(1); })
    .filter(function (l) { return l.trim() !== ''; });
}

function normalizePatchText(text) {
  const lines = toLf(text).split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.map(function (l) {
    if (l === '') return ' ';
    // 统一成 git 原生活路（a/ b/），配 -p1 两种抄法都能打
    if (/^--- (?!\/dev\/null|a\/)/.test(l)) return '--- a/' + l.slice(4);
    if (/^\+\+\+ (?!\/dev\/null|b\/)/.test(l)) return '+++ b/' + l.slice(4);
    return l;
  }).join('\n') + '\n';
}

function patchForBlock(b, rel) {
  const text = normalizePatchText(b && b.text !== undefined ? b.text : b);
  if (/^\+\+\+\s+/m.test(text)) return text;
  const header = [
    '--- a/' + rel,
    '+++ b/' + rel,
    '@@ -1,1 +1,1 @@',
    '-',
  ].join('\n');
  return header + '\n' + text;
}

function git(args, root, opts) {
  const o = {cwd:root,encoding:'utf8',windowsHide:true,env:{...gitTargetEnv(),...opts?.env}};
  const r = spawnSync('git', args, o);
  return { ok: r.status === 0, code: r.status, out: toLf(r.stdout || ''), err: toLf(r.stderr || '') };
}

/** git 的判定行（-v 才有 Skipped/Checking 这类原文）；取第一条能说明问题的那行。 */
function gitVerdictLine(r) {
  const all = String((r && r.err) || '') + '\n' + String((r && r.out) || '');
  const lines = all.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  if (!lines.length) return '(git 无输出)';
  const hit = lines.filter(function (l) {
    return /Skipped|error:|failed|Checking patch|Applying patch/i.test(l);
  });
  return String((hit.length ? hit[0] : lines[0])).slice(0, 160);
}

/** 开刀父取法：方案写了「开刀父提交 = HEAD：`abc1234`」就用那枚，未钉回 HEAD（写作态）。 */
function planRef(md) {
  const m = String(md || '').match(/开刀父提交\s*=\s*HEAD[：:]?\s*`?([0-9a-f]{7,40})\s*`?/)
    || String(md || '').match(/开刀父提交[^]{0,10}?`([0-9a-f]{7,40})`/);
  return m ? m[1] : 'HEAD';
}

// A pre-split pin may own scripts in the product history. Resolve the
// requested commit first. A missing blob cannot be reconstructed from disk.
function pinnedHistory(root,ref) {
  return /^[a-f0-9]{7,40}$/.test(ref || '') ? historyRoot(root,[ref]) : root;
}
function headBlob(rel, root, ref) {
  const owner=pinnedHistory(root,ref);
  const r=git(['show',(ref || 'HEAD')+':'+rel],owner);
  return r.ok ? r.out : null;
}

function workTree(rel, root) {
  const abs = path.join(root, String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? toLf(fs.readFileSync(abs, 'utf8')) : '';
}

function applyPatchFile(patchPath, mode, root, opts) {
  const ex = (opts && opts.env) ? { env: opts.env } : null;
  const args = ['apply'];
  // `-v` 不是装饰：不带它，git 跳过整份补丁时**一个字都不打**且退 0（实测 git 2.52），
  // 闸②的 Skipped 判据就成了读不到东西的空判据，只能靠字节比对把「没打进去」误报成「净零块」。
  args.push('-v');
  if (mode === 'check') args.push('--check');
  args.push('-p1', patchPath);
  const r = git(args, root, ex);
  if (r.ok) return r;
  /* 退路：git diff 生成的块带 a/ b/ 前缀，与手写块混用时 -p1 可能不认；去前缀走 -p0 重试 */
  try {
    const txt = fs.readFileSync(patchPath, 'utf8');
    if (/^--- a\//m.test(txt) || /^\+\+\+ b\//m.test(txt)) {
      const fixed = txt.replace(/^--- a\//gm, '--- ').replace(/^\+\+\+ b\//gm, '+++ ');
      const p2 = patchPath + '.p0';
      fs.writeFileSync(p2, fixed, 'utf8');
      const args2 = ['apply', '-v'];
      if (mode === 'check') args2.push('--check');
      args2.push('-p0', p2);
      const r2 = git(args2, root, ex);
      try { fs.rmSync(p2, { force: true }); } catch (e) { }
      if (r2.ok) return r2;
    }
  } catch (e) { }
  return r;
}

/**
 * 对开刀父（HEAD）重放一个块：git apply 打的是工作树，直接打会把「工作区已有新文件」
 * 当成失败、也会把别人的在途改动混进来。故先把开刀父原文铺进**仓库外**的临时目录再打。
 * 临时目录为什么必须在仓外（2026-11-02 实测）：落在 `root` 里面时 `git rev-parse --show-prefix`
 * 返回 `.tmp-review-replay/`、`--show-toplevel` 仍等于被改的那棵树 ⇒ git 是把「重放副本」当成
 * 本工作树里的一个真实子目录在写；一旦块的路径解析换轨（`-p0` 退路、路径归一），落点就是工作树真实件。
 * 搬出仓外后 `--show-toplevel` 不再等于 root，任何解析结果都回不到被改的树上（§开刀轮红清单 对照读数）。
 * 成功三道闸：① `git apply` 退 0（挡硬失败）② 输出不含 `Skipped`（挡补丁被整体跳过）
 * ③ 目标件字节相对开刀父 blob 真的变了（挡净零块／"内容本来就是那样"——退 0 但什么都没打进去的假绿形）。
 * 三道缺一不可：`Skipped` 的措辞会随 git 版本变，而"字节没变"也可能是块本来就是空 hunk ⇒ 两道都读。
 */
function replayBlockToHead(blockText, root, ref) {
  const h = blockHeader(blockText);
  const fail = function (why) { return { ok: false, why: why, header: h }; };
  let dir = '';
  try {
    if (h.kind !== 'unified') return fail('非 unified 块，不可机械打入');
    if (!h.file) return fail('块里没有 --- /+++ 头，取不到目标件＝不猜路径（只有 @@ 的摘录块要过这道门，须先把件头补上）');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-replay-'));
    /* 重放目录可能落在**别的仓库工作树里面**（本机 os.tmpdir()＝<PROJECT_HOME>\.tmp，而 <LOCAL_ENV_HOME> 是
       一枚 git 工作树）。git 对带 `diff --git` 头的块会先按"本仓库的树"解析路径，判它不在
       当前工作树内 ⇒ 整份 **Skipped 且退 0**；只写 `--- /+++ /@@` 的短形走的是普通补丁路径，
       于是同一份内容两形各说一套（11-03 现读：全形字节不变、短形打上）。
       ceiling 让 git 停止向上发现仓库，两形走同一条路径；不改 cwd、不动真实树，也不用改旗标绕路径解析（实测那条治不了这一形）。 */
    const opt = { env: { GIT_CEILING_DIRECTORIES: path.dirname(dir) } };
    const abs = path.join(dir, h.file);
    const tmp = path.join(dir, h.file.replace(/[^\w.-]/g, '_') + '.patch');
    let pre = null;
    if (h.isNew) {
      if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
    } else {
      const blob = headBlob(h.file, root, ref);
      if (blob === null) return fail('开刀父 '+(ref || 'HEAD')+' 缺此文件或提交不可读 '+h.file);
      pre = toLf(blob);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, pre, 'utf8');
    }
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    fs.writeFileSync(tmp, patchForBlock(blockText, h.file), 'utf8');
    const resolved = resolveRef(ref, root) || '(ref 取不到)';
    const diag = '｜诊断：件=' + h.file + '、hunk=' + h.hunkN + ' 枚、块内 +' + h.adds + '/−' + h.dels
      + '、声明计数' + (h.countsOk ? '相符' : '不符（' + h.countDetail + '）')
      + '、传的 ref=' + (ref || '未钉（回 HEAD）') + '→解析=' + resolved;
    const r = applyPatchFile(tmp, 'apply', dir, opt);
    const verdict = gitVerdictLine(r);
    if (!r.ok) return fail('git apply 退 ' + r.code + '：' + verdict + diag);
    if (/Skipped/i.test(String(r.out || '') + ' ' + String(r.err || ''))) {
      return fail('git apply 打了 Skipped（补丁被跳过＝退 0 的假绿形）：' + verdict + diag);
    }
    if (!fs.existsSync(abs)) return fail('打入后目标文件缺席' + diag);
    const post = toLf(fs.readFileSync(abs, 'utf8'));
    if (!h.isNew && post === pre) {
      /* 按块分流：块自己申报了**净增**（adds>dels）而字节纹丝不动＝闸没打进去（净增不可能不改变字节）；
         净增为零（+0/−0，或 D13 那种 `-行` `+同一行`）才是真净零。旧写法把两种混成一句，
         作者无法当场区分「我写的真是净零」与「工具没打进去」（11-03 现读：全形被 git Skipped 时就是这样误算到作者头上）。 */
      if (h.adds > h.dels) {
        return fail('重放后字节与开刀父相同，但本块净增 +' + (h.adds - h.dels) + ' 行＝这块没被打进去（不是净零块）'
          + diag + '、git=' + verdict);
      }
      return fail('重放后字节与开刀父相同（净零块／该块本来就没改任何东西——退 0 不等于打进了东西）' + diag + '、git=' + verdict);
    }
    return { ok: true, header: h, result: post, gitVerdict: verdict };
  } finally {
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { } }
  }
}

/** 钉取法归一：空或 HEAD 都算现 HEAD；取不到返回 null（＝这枚钉在盘上不存在）。 */
function resolveRef(ref, root) {
  const r = git(ref ? ['rev-parse', '--verify', ref + '^{commit}'] : ['rev-parse', 'HEAD'], pinnedHistory(root,ref));
  return r.ok ? String(r.out || '').trim() : '';
}

/** 块头旧侧区间（@@ -A,B @@），用于判漂移行落在本块 hunk 内还是外。 */
function blockOldRanges(blockText) {
  const out = [];
  const re = /^@@ -(\d+)(?:,(\d+))?/gm;
  let m;
  while ((m = re.exec(String(blockText || '')))) {
    const start = Number(m[1]);
    const len = m[2] === undefined ? 1 : Number(m[2]);
    out.push([start, start + Math.max(len, 1) - 1]);
  }
  return out;
}

/** 某件在两枚之间有改动的旧侧行号；取不到返回 null（＝只报行数，标「区间未知」）。 */
function driftedOldLines(pinSha, headSha, rel, root) {
  const r = git(['diff', '-U0', pinSha, headSha, '--', rel], root);
  if (!r.ok) return null;
  const lines = [];
  const re = /^@@ -(\d+)(?:,(\d+))?/gm;
  let m;
  while ((m = re.exec(r.out))) {
    const start = Number(m[1]);
    const len = m[2] === undefined ? 1 : Number(m[2]);
    for (let i = 0; i < Math.max(len, 1); i++) lines.push(start + i);
  }
  return lines;
}

/**
 * 刀父漂移对账（APPLY-PARENT-DRIFT，11-02）。
 * 为什么必须有：`--apply` 走的是「取 pin 那枚的整件 blob → 重放本块 → writeBlockFile 整份写盘」，
 * 钉的父不等于现 HEAD 时，同一件文件在两枚之间被别的刀改过的行（哪怕在 hunk 之外、哪怕两行）
 * 会被静默抹掉，而块对旧父当然打得进 ⇒ 双门、preflight、git apply 一个都不红。
 * 判据只有一条形状：pin≠HEAD **且同件有改动**才红；比相等就早退、或不比 numstat 只比 pin，两种都是退化形。
 */
function checkParentDrift(md, blocks, root) {
  const rootDir = root || process.cwd();
  const lines = [];
  const pins = [];
  String(md || '').split('\n').forEach(function (ln, i) {
    const m = ln.match(/开刀父提交[^`]{0,14}`([0-9a-f]{7,40})`/);
    if (m) pins.push({ line: i + 1, sha: m[1] });
  });
  const bySha = {};
  pins.forEach(function (p) {
    const s = resolveRef(p.sha, rootDir) || ('@unresolved:' + p.sha);
    (bySha[s] = bySha[s] || []).push(p.line);
  });
  const distinct = Object.keys(bySha);
  if (distinct.length > 1) {
    lines.push('稿内 ' + pins.length + ' 枚「开刀父提交 = HEAD」钉不一致：'
      + distinct.map(function (s) { return (s.charAt(0) === '@' ? s.slice(9) : s.slice(0, 8)) + '（第 ' + bySha[s].join('、') + ' 行）'; }).join(' 与 ')
      + '——planRef 只认第一枚，等于把“父钉在哪”交给排版顺序；先统一成一枚现 HEAD');
  }
  const ref = planRef(md);
  const pinSha = ref === 'HEAD' ? resolveRef('HEAD', rootDir) : resolveRef(ref, rootDir);
  if (!pinSha) {
    return { ok: false, exit: 2, lines: lines.concat(['刀父 ' + ref + ' 在盘上取不到（rev-parse --verify 失败）：先按现 HEAD 重钉']) };
  }
  const owner=pinnedHistory(rootDir,ref);
  const headSha = resolveRef('HEAD', owner);
  blocks.forEach(function (b, i) {
    const h = blockHeader(b.text);
    if (h.isNew || isDocPath(h.file)) return;
    if (path.relative(owner,rootDir)!=='' && !isDraftProductPath(h.file)) {
      lines.push('旧产品仓的刀父只能重放历史，不能用来覆盖当前机器件 '+h.file);
      return;
    }
    const num = git(['diff', '--numstat', pinSha, headSha, '--', h.file], owner);
    if (!headSha || !num.ok) {
      lines.push('无法核实原仓刀父与当前提交的差异 '+h.file);
      return;
    }
    const row = String(num.out || '').trim();
    if (!row) return;
    const cells = row.split('\t');
    const add = parseInt(cells[0], 10) || 0;
    const del = parseInt(cells[1], 10) || 0;
    if (add + del === 0) return;
    const ranges = blockOldRanges(b.text);
    const drift = driftedOldLines(pinSha, headSha, h.file, owner);
    let where = '区间未知';
    if (drift && drift.length) {
      const inside = drift.some(function (n) {
        return ranges.some(function (rg) { return n >= rg[0] && n <= rg[1]; });
      });
      where = inside ? '漂在 hunk 内＝须退写窗重钉块' : '漂在 hunk 外＝改钉即可';
    }
    lines.push('刀父 ' + pinSha.slice(0, 8) + ' 与 HEAD ' + headSha.slice(0, 8) + ' 漂移且同件有改动：第 '
      + (i + 1) + ' 块整件写盘会回退 ' + (add + del) + ' 行（' + h.file + '，+' + add + '/-' + del + '，' + where + '），先按现 HEAD 重钉');
  });
  return { ok: lines.length === 0, exit: lines.length ? 2 : 0, lines: lines };
}

function checkReviewBlocks(blocks, opts) {
  const fails = [];
  const o = opts || {};
  const root = o.root || process.cwd();
  const ver = String(o.ver || '');
  const needLine = o.needLine === true;
  const replay = o.replay === true;
  blocks.forEach(function (b, i) {
    const n = i + 1;
    const h = blockHeader(b.text);
    if (needLine && !h.hasAt && !anchorCiteRe().test(b.anchorLine)) {
      fails.push(hasBareAt(b.text)
        ? '第 ' + n + ' 个 diff 块无行锚：裸 @@ 不算，须 @@ -起始,行数 +起始,行数 @@（规范 §4.2-694）'
        : '第 ' + n + ' 个 diff 块无行锚：块内无 @@ 且块前 8 行无 路径:行号');
      return;
    }
    if (needLine && h.kind !== 'unified') {
      fails.push('第 ' + n + ' 个 diff 块不是 unified（缺 @@）：落刀器会静默跳过，禁止只写摘录（规范 §4.2-694）');
      return;
    }
    if (!isAllPath(h.file, ver)) return;
    if (isDocPath(h.file) && o.docsCarveOut === true) return;
    if (h.kind === 'unified' && !h.countsOk) {
      const detail = '第 ' + h.file + '：' + h.countDetail;
      fails.push('第 ' + n + ' 块 @@ 行数与实际不符（' + detail + '）');
      return;
    }
    if (!replay || h.kind !== 'unified') return;
    const rp = replayBlockToHead(b.text, root, o.ref);
    if (!rp.ok) {
      fails.push('第 ' + n + ' 块对开刀父不可 apply：' + rp.why + ' @ ' + h.file);
    } else if (o.compareWork === true && rp.result !== workTree(h.file, root)) {
      fails.push('第 ' + n + ' 块的重放结果与工作区不一致（同义改写落刀）@ ' + h.file);
    }
  });
  return fails;
}

module.exports = {
  diffPrefixes: diffPrefixes,
  hasBareAt: hasBareAt,
  needsGatePrefix: needsGatePrefix,
  needsHunkLine: needsGatePrefix,
  pathHitRe: pathHitRe,
  rowPathRe: rowPathRe,
  isDocPath: isDocPath,
  stripAb: stripAb,
  anchorCiteRe: anchorCiteRe,
  isProductPath: isProductPath,
  isAllPath: isAllPath,
  toLf: toLf,
  normalizePatchText: normalizePatchText,
  parseReviewBlocks: parseReviewBlocks,
  splitHunks: splitHunks,
  countHunk: countHunk,
  blockHeader: blockHeader,
  addedLines: addedLines,
  keptLines: keptLines,
  removedLines: removedLines,
  patchForBlock: patchForBlock,
  headBlob: headBlob,
  planRef: planRef,
  workTree: workTree,
  applyPatchFile: applyPatchFile,
  replayBlockToHead: replayBlockToHead,
  resolveRef: resolveRef,
  blockOldRanges: blockOldRanges,
  driftedOldLines: driftedOldLines,
  checkParentDrift: checkParentDrift,
  checkReviewBlocks: checkReviewBlocks,
};
