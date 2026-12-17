'use strict';
/**
 * 实施方案 diff 块「锚真实性」核对器（主窗 2026-11-03 01:4x，主人令：补闸＋让骨架照着填）
 *
 *   node scripts/tenonrail-plan-anchor-check.cjs docs/Cursor稿-K3-....md [更多稿...]
 *   node scripts/tenonrail-plan-anchor-check.cjs --plan=docs/Cursor稿-K3-....md
 *   node scripts/tenonrail-plan-anchor-check.cjs --self-test
 *
 * 为什么要有它（实测成因，11-03 01:2x）：Cursor 返工的 K3 那份稿，
 * `tenonrail-plan-apply.cjs --check` 报 **0 条 FAIL**，但把每块 `@@ -L,N` 的上下文行与真实文件逐行比，
 * 有 7 处不等 ⇒ **`git apply` 靠 offset 自己找到了位置，所以"能打上"证明不了"锚是真的"**。
 * 锚错＋稿钉旧父 blob＝静默改到别处（`APPLY-PARENT-DRIFT` 那族）。
 *
 * 本件只做一件事：按稿申报的行号取真实文件那一行，逐行等值比对；不等就点名到块。
 * 它**不改** `plan-apply`（那是 `PLAN-APPLY-REPLAY-FG` 第三格的活，实现时直接复用本件的 `checkPlan`）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();

function readLines(p) {
  return fs.readFileSync(p, 'utf8').split(/\r?\n/);
}

/** 从一份方案 md 里抽出所有 diff 块：{ n, rel, hunks: [{start, lines:[{kind,txt}]}], hasMinus } */
function parseBlocks(mdText) {
  const md = String(mdText).split(/\r?\n/);
  const blocks = [];
  let i = 0, n = 0;
  while (i < md.length) {
    if (md[i].indexOf('```diff') !== 0) { i += 1; continue; }
    n += 1;
    let k = i + 1;
    const body = [];
    while (k < md.length && md[k].trim() !== '```') { body.push(md[k]); k += 1; }
    i = k + 1;
    const minus = body.filter(function (l) { return /^--- \S/.test(l); })[0] || '';
    const plus = body.filter(function (l) { return /^\+\+\+ \S/.test(l); })[0] || '';
    let rel = String(minus.replace(/^---\s+/, '') || plus.replace(/^\+\+\+\s+/, '')).split(/\s/)[0];
    // 新建件的形：`--- /dev/null` ⇒ 真身写在 `+++ ` 头（11-03 02:2x：`ROLLBACK-ZIP-MISSING` 那份稿的块 5 就是这形，被误判"目标件不存在 /dev/null"）
    const newFile = (rel === '/dev/null' || rel === 'dev/null');
    if (newFile) rel = String(plus.replace(/^\+\+\+\s+/, '')).split(/\s/)[0];
    const hunks = [];
    body.forEach(function (l, bi) {
      const m = l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!m) {
        if (/^@@/.test(l)) hunks.push({ bad: 'hunk 头缺行号：' + l });
        return;
      }
      const lines = [];
      for (let b = bi + 1; b < body.length; b += 1) {
        const bl = body[b];
        if (/^@@/.test(bl)) break;
        if (bl[0] === '+' || bl[0] === '\\') continue;
        if (bl[0] === '-' || bl[0] === ' ') lines.push({ kind: bl[0], txt: bl.slice(1) });
      }
      hunks.push({ start: Number(m[1]), lines: lines });
    });
    blocks.push({ n: n, rel: rel, newFile: newFile, hunks: hunks, hasMinusHeader: !!minus });
  }
  return blocks;
}

/** 目标是 gitignore 的生成物吗（构建器产出，禁手改）。tracked 件 git 自己会不认这条规则。 */
function isIgnored(rel) {
  try {
    const r = require('child_process').spawnSync('git', ['check-ignore', '-q', rel], { cwd: ROOT, encoding: 'utf8' });
    return r.status === 0;
  } catch (e) { return false; }
}

/** 目标件真身：GNU 形 `--- a/x` 与裸形 `--- x` 必须认同一个件（11-03 02:2x 修 `PLAN-ANCHOR-CHECK-PREFIX` 那枚假红）。 */
function resolveTarget(rel) {
  const cands = [rel, rel.replace(/^a\//, ''), rel.replace(/^b\//, '')];
  for (let i = 0; i < cands.length; i += 1) {
    const c = cands[i];
    if (!c || c.indexOf('/') === 0) continue;
    if (fs.existsSync(path.join(ROOT, c))) return c;
  }
  return null;
}

/** 稿自己声明"本件零 hunk／只是判据表／只是取证件"吗？——声明了就没块是合规的，不该按空稿判退。
 *  第三形（读数包／取证件）是 11-03 02:5x 被 K20 逼出来的：D 档取证包零产品改动、零 hunk 是本性，
 *  但它不会写"判据表"那三个字，它写「读数包。只读生产库，没有改任何既有文件」。
 *  ★08:1x 收紧（K22–K49 廿八份到盘后自查出来的口子）：裸「零 hunk」**只认文档头 14 行**——规范模板的
 *    `回滚：不适用。零 hunk` 那行几乎每份稿都带，按全文匹配会让"该带块却一块没带"的施工稿拿模板废话自证合规
 *    ＝我 02:5x 开的这道口子反过来咬自己。写明「判据表／取法件／读数包／取证件／只出账／没有改任何既有文件」的照旧认。 */
const HEAD_LINES = 14;
/** 表头区＝到第一枚 `^## ` 标题之前（封顶 40 行）；整份没标题就回落到 14 行的旧口子。
 *  12:0x 改这一格的凭据＝K13/K15 两份取法件把「回滚：不适用。零 hunk」写在表头第 16 行（首节标题在第 25 行），
 *  被 14 行硬口子误判成"正文里裸声明"＝假红；而"没标题的稿"仍按 14 行算，夹具 12 那形不许松。 */
function headerLineCount(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) return Math.min(i, 40);
  }
  return Math.min(HEAD_LINES, lines.length);
}
function declaresZeroHunk(mdText) {
  const t = String(mdText);
  if (/(判据表|取法件|读数包|取证件|只出账|只读取数|没有改任何既有文件|不改任何既有文件)/i.test(t.slice(0, 6000))) return true;
  const lines = t.split(/\r?\n/);
  return lines.slice(0, headerLineCount(lines)).some(function (l) { return /零\s*hunk/i.test(l); });
}

/** 正文里把生成物当"要提交的改动面"的行。
 *  机器只咬**无可疑形**的那一种：回滚／提交命令点名 gitignore 的件（git 根本不会有它）＝红。
 *  改面表行里"同一 hunk／必须同改"这类多解散文只报 `[WARN]` 不拦——11-03 02:2x 实测它在长行稿上误伤
 *  （`回滚腿归因与保留策略` 第 186 行讲"块 5 不读 dist 那份哈希账"被判成改动面）。
 *  这一类的真牙齿在开刀态：`regression/local/lyric-probe.cjs` 第 5 条逐字节比两副本，只改内容腿必红。 */
const GEN_AS_TARGET_HARD_RE = /git\s+(?:checkout|add|commit)\b/i;
const GEN_AS_TARGET_SOFT_RE = /(同改|只改|hunk|与\s*块)/i;
const PATH_TOKEN_RE = /[A-Za-z0-9_.\-/]*[A-Za-z0-9_-][A-Za-z0-9_.\-/]*\.(?:js|cjs|mjs|php|css|json|java|md|txt|html)\b/g;

function scanGeneratedAsTarget(mdText) {
  const bad = [];
  const warn = [];
  const hits = {};
  String(mdText).split(/\r?\n/).forEach(function (line, idx) {
    const hard = GEN_AS_TARGET_HARD_RE.test(line);
    if (!hard && !GEN_AS_TARGET_SOFT_RE.test(line)) return;
    (line.match(PATH_TOKEN_RE) || []).forEach(function (t) {
      if (!isIgnored(t)) return;
      const h = hits[t] || (hits[t] = { hard: false, at: idx + 1 });
      if (hard) { h.hard = true; h.at = idx + 1; }
    });
  });
  Object.keys(hits).forEach(function (t) {
    const h = hits[t];
    const why = '第 ' + h.at + ' 行提到 gitignore 的生成物 ' + t
      + ' ⇒ 构建器产出（`app/mobile/native/**` 由 `scripts/deploy-native-app-server.cjs:383` 随发版从 `content/` 重建），不得列 hunk、不得进改面表、不得写进提交／回滚命令';
    if (h.hard) bad.push(why); else warn.push('[WARN] ' + why);
  });
  return { bad: bad, warn: warn };
}

/** 稿自报的开刀父（`开刀父提交 = HEAD：\`<sha>\``）。判锚必须读**那一拍**的字节，不是工作区。 */
function planParent(mdText) {
  const m = String(mdText).match(/开刀父提交\s*=\s*HEAD[：:]\s*`?([0-9a-f]{7,40})/);
  return m ? m[1] : '';
}

function gitShow(rel, sha) {
  try {
    const r = require('child_process').spawnSync('git', ['-c', 'core.autocrlf=false', 'show', sha + ':' + rel],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
    if (r.status === 0 && typeof r.stdout === 'string') return r.stdout.split(/\r?\n/);
  } catch (e) { /* 取不到就退回工作区 */ }
  return null;
}

function isDirty(rel) {
  try {
    const r = require('child_process').spawnSync('git', ['status', '--porcelain', '--', rel], { cwd: ROOT, encoding: 'utf8' });
    return String(r.stdout || '').trim().length > 0;
  } catch (e) { return false; }
}

/** 取预像：①稿钉了开刀父就用那枚 blob；②工作区脏（有窗在切／已 add 未 commit）用 HEAD blob；③否则用工作区。 */
function preImage(rel, mdText) {
  const sha = planParent(mdText);
  if (sha) {
    const byParent = gitShow(rel, sha);
    if (byParent) return { lines: byParent, from: '开刀父 ' + sha.slice(0, 8) + ' blob' };
  }
  if (isDirty(rel)) {
    const atHead = gitShow(rel, 'HEAD');
    if (atHead) return { lines: atHead, from: 'HEAD blob（工作区脏＝有窗在切或已 add 未 commit）' };
  }
  return { lines: readLines(path.join(ROOT, rel)), from: '工作区' };
}

/** 核对一份稿。返回 { file, blocks, checked, bad:[msg] } */
function checkPlan(mdText, fileLabel) {
  const blocks = parseBlocks(mdText);
  const bad = [];
  const notes = [];
  let checked = 0;
  const zero = declaresZeroHunk(mdText);
  if (!blocks.length && !zero) bad.push('本稿没有任何 ```diff 块，也没自标"零 hunk／判据表"⇒ 要么补块，要么在文档头写明本件零 hunk（§4.2-722 附口径）');
  blocks.forEach(function (b) {
    if (!b.rel) { bad.push('块 ' + b.n + '：缺 `--- 相对路径` 头，不知道改哪个件'); return; }
    if (!b.hunks.length) { bad.push('块 ' + b.n + '（' + b.rel + '）：没有 `@@ -L,N +M,K @@` 行锚 ⇒ 裸 @@ 不认'); return; }
    const relReal = resolveTarget(b.rel);
    if (!relReal) {
      if (b.newFile) { notes.push('[读数] 块 ' + b.n + '＝新建件（`--- /dev/null` ⇒ ' + b.rel + '）：无改前锚可核，本块不比行'); return; }
      bad.push('块 ' + b.n + '：目标件不存在 ' + b.rel + '（`a/`、`b/` 前缀本器已认，其余形请在 `--- ` 头写仓库相对路径）'); return;
    }
    if (isIgnored(relReal)) {
      bad.push('块 ' + b.n + '：目标是 **gitignore 的生成物** ' + relReal
        + ' ⇒ 构建器产出、禁手改（例：`app/mobile/native/**` 由 `scripts/deploy-native-app-server.cjs:383 copyTree(otaSrc, ...)` 随发版从 `content/` 重建）');
      return;
    }
    if (b.newFile) { notes.push('[读数] 块 ' + b.n + '＝新建件（`--- /dev/null`）但 ' + relReal + ' 已在盘：无改前锚可核，本块不比行'); return; }
    const before = checked;
    const badBefore = bad.length;
    const pre = preImage(relReal, mdText);
    const src = pre.lines;
    if (pre.from !== '工作区') notes.push('块 ' + b.n + '（' + relReal + '）预像=' + pre.from);
    b.hunks.forEach(function (h) {
      if (h.bad) { bad.push('块 ' + b.n + '（' + b.rel + '）：' + h.bad); return; }
      let at = h.start - 1;
      h.lines.forEach(function (l) {
        const have = at < src.length ? src[at] : '<<超出文件尾（共 ' + src.length + ' 行）>>';
        checked += 1;
        if (have !== l.txt) {
          bad.push('块 ' + b.n + ' 锚与实物不符：' + b.rel + ':' + (at + 1)
            + ' 稿要「' + l.txt.slice(0, 60) + '」实读「' + have.slice(0, 60) + '」'
            + (l.kind === '-' ? '（删除行）' : '（上下文行）'));
        }
        at += 1;
      });
    });
    // 零覆盖必须是红（11-03 02:2x 派单件 判据②）：有块、有 @@，却一行都没比＝工具又退回"看着像红、实际没比"的假形
    if (checked === before && bad.length === badBefore) {
      bad.push('块 ' + b.n + '（' + relReal + '）零覆盖：有 hunk 却一行都没比（全是新增行？）⇒ 判据无效，须显形为新建件或补上下文行');
    }
  });
  const gen = scanGeneratedAsTarget(mdText);
  gen.bad.forEach(function (m) { bad.push(m); });
  gen.warn.forEach(function (m) { notes.push(m); });
  return { file: fileLabel, blocks: blocks.length, checked: checked, bad: bad, zeroHunk: zero, notes: notes };
}

function selfTest() {
  const rel = 'scripts/tenonrail-plan-anchor-check.cjs';
  // 本件自己此刻很可能就是脏的（正在被改）⇒ 夹具的预像必须和 checkPlan 用同一份字节（HEAD blob）
  let headSha = '';
  try {
    headSha = String(require('child_process').spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  } catch (e) { headSha = ''; }
  const real = gitShow(rel, 'HEAD') || readLines(path.join(ROOT, rel));
  const pick = function (idx) { return real[idx]; };
  /* 正例：拿真实文件第 12/13 行当上下文，锚号写对 ⇒ 必须 0 错 */
  const good = '```diff\n--- ' + rel + '\n@@ -12,2 +12,3 @@\n ' + pick(11) + '\n ' + pick(12) + '\n+// x\n```\n';
  /* 反例：内容真实存在，但锚号偏 2 行 ⇒ 必须红（这正是 K3 那枚 `apply --check` 漏掉的形） */
  const shifted = '```diff\n--- ' + rel + '\n@@ -' + (12 + 2) + ',2 +14,3 @@\n ' + pick(11) + '\n ' + pick(12) + '\n+// x\n```\n';
  const bare = '```diff\n--- ' + rel + '\n@@\n ' + pick(11) + '\n```\n';
  /* 反例③：目标是真的、锚也对，但它是 gitignore 的生成物（构建器产出）⇒ 必须红。
     取一个当前工作区里真实存在的被忽略件当靶，取不到就跳过并显形（不拿假路径糊弄夹具）。 */
  let ign = '';
  try {
    const out = require('child_process').spawnSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard'],
      { cwd: ROOT, encoding: 'utf8' }).stdout || '';
    ign = String(out).split(/\r?\n/).filter(function (l) {
      return l && /\.js$|\.css$/.test(l) && fs.existsSync(path.join(ROOT, l));
    })[0] || '';
  } catch (e) { ign = ''; }
  const zeroNote = ['# K99 · 探针 · 判据表', '', '本文件只给判据表，零 hunk。', ''].join('\n');
  /* 反例⑤（11-03 02:2x）：GNU 形 `--- a/路径` 是本仓草稿的常见写法，必须与裸形解析成同一个件
     ⇒ 这一条该绿。它当初就是那条假红的成因（`比对行=0` 却 EXIT=2）。 */
  const gnuPrefixed = '```diff\n--- a/' + rel + '\n@@ -12,2 +12,3 @@\n ' + pick(11) + '\n ' + pick(12) + '\n+// x\n```\n';
  const cases = [
    { name: '该绿：锚号与实物逐行相等', r: checkPlan(good, 'fixture-good'), want: 0 },
    { name: '该红：内容真在、锚号偏 2 行（apply --check 会靠 offset 放过）', r: checkPlan(shifted, 'fixture-shift'), want: 1 },
    { name: '该红：裸 @@ 无行号', r: checkPlan(bare, 'fixture-bare'), want: 1 },
    { name: '该绿：自标「判据表／零 hunk」的无块稿（不算空稿）', r: checkPlan(zeroNote, 'fixture-zero'), want: 0 },
    /* 反例（08:1x 收紧这道口子自己）：裸「零 hunk」只出现在模板 `回滚：不适用。零 hunk` 那一行（第 14 行之后），
       又没有「判据表／取法件／读数包／只出账」任何一词 ⇒ 必须红——否则一份该带块却一块没带的施工稿会拿模板废话自证合规。 */
    { name: '该红：裸「零 hunk」只在模板回滚行（第 14 行之后）＝不算自标',
      r: checkPlan('# K99 · 探针 · 施工稿\n\n1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n回滚：不适用。零 hunk。\n', 'fixture-late-bare-zerohunk'), want: 1 },
    /* 反例⑥（12:0x 修这道口子自己咬出来的假红）：K13/K15 两份取法件的「回滚：不适用。零 hunk」在表头**第 16 行**，
       而本仓模板的第一枚 `^## ` 标题在第 25 行 ⇒ 那是表头区不是正文，必须绿；
       标题之后再出现裸「零 hunk」仍按上面那形判红（夹具 12 的牙不许松）。 */
    { name: '该绿：裸「零 hunk」在表头第 17 行、首枚 `^## ` 标题在第 25 行（＝K13/K15 那两形的表头）',
      r: checkPlan(['# K99 · 探针 · 范围表', ''].concat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(function (x) { return String(x); }))
        .concat(['回滚：不适用。零 hunk。', '15', '16', '17', '18', '19', '20', '21', '## 执行记录']).join('\n'), 'fixture-header-zerohunk'), want: 0 },
    { name: '该绿：同一句「零 hunk」写在文档头（第 5 行）＝算自标',
      r: checkPlan('# K99 · 探针\n\n一行\n二行\n零 hunk。\n\n回滚见正文。\n', 'fixture-head-zerohunk'), want: 0 },
    /* 第三形＝D 档取证包（11-03 02:5x 由 K20 逼出：它写的是「读数包…没有改任何既有文件」，不含"判据表"三个字） */
    { name: '该绿：自标「读数包／没有改任何既有文件」的取证件（K20 那形）',
      r: checkPlan('# K99 · 已装壳版本分布\n\n读数包。只读生产库，没有改任何既有文件，没有跑模拟器。\n\n| 版本 | 台数 |\n|---|---:|\n| 2.0.7 | 4 |\n', 'fixture-evidence-pack'), want: 0 },
    { name: '该绿：`--- a/路径` GNU 前缀与裸形认同一个件（PLAN-ANCHOR-CHECK-PREFIX 的成因形）', r: checkPlan(gnuPrefixed, 'fixture-gnu'), want: 0 },
    /* 派单件 判据①的后半＋判据② */
    { name: '该绿：`--- /dev/null` 新建件块＝无改前锚可核，只显形不计错锚（交付规范 §5 模板教的形）',
      r: checkPlan('```diff\n--- /dev/null\n+++ b/regression/local/__fixture-newfile__.cjs\n@@ -0,0 +1,2 @@\n+\'use strict\';\n+module.exports = {};\n```\n\n本件新建，判据表零 hunk。\n', 'fixture-newfile'), want: 0 },
    { name: '该红：有块有 @@ 却一行都没比（零覆盖＝假形）',
      r: checkPlan('```diff\n--- ' + rel + '\n@@ -12,0 +13,1 @@\n+// x\n```\n'), want: 1 }
  ];
  /* 正例②（11-03 02:2x）：稿钉了开刀父 ⇒ 必须按**那枚 blob**取预像。
     本件此刻十有八九是脏的（正被改），拿工作区比就会一片假红——这正是 `ROLLBACK-ZIP-MISSING` 那份稿被误判 60 处错锚的成因。 */
  if (headSha) cases.push({ name: '该绿：稿钉开刀父 `' + headSha.slice(0, 8) + '` ⇒ 预像取该 blob 而非工作区',
    r: checkPlan('开刀父提交 = HEAD：`' + headSha + '`\n\n```diff\n--- ' + rel + '\n@@ -12,2 +12,3 @@\n ' + pick(11) + '\n ' + pick(12) + '\n+// x\n```\n', 'fixture-parent'), want: 0 });
  if (ign) {
    cases.push({ name: '该红：目标是 gitignore 的生成物 ' + ign, r: checkPlan('```diff\n--- ' + ign + '\n@@ -1,1 +1,2 @@\n ' + readLines(path.join(ROOT, ign))[0] + '\n+// x\n```', 'fixture-ignored'), want: 1 });
    /* 反例⑥（11-03 02:2x，K10 返工件的实物形）：块删干净了，回滚命令里仍点名生成物 ⇒ 提交不到的件写进 `git checkout`＝红 */
    cases.push({ name: '该红：提交／回滚命令点名生成物（' + ign + '）',
      r: checkPlan('# K99 · 判据表\n\n零 hunk。\n\n回滚：`git checkout 32dd9399 -- ' + ign + '`\n', 'fixture-generated-in-cmd'), want: 1 });
    /* 正例③（同一枚改动的反跑）：长表行里只是**讲到**生成物（"块 5 不读 dist 那份账"）⇒ 只 WARN，不红。
       这一条锁的是我第一版把 `hunk` 当关键词造成的误伤（`回滚腿归因与保留策略` 第 186 行）。 */
    cases.push({ name: '该绿：长行只是讲到生成物、没写进提交命令（' + ign + '）',
      r: checkPlan('# K99 · 判据表\n\n零 hunk。\n\n| 2c | 说白：块 5 那颗工具不读 `' + ign + '`（与块 1 不是同一 hunk），所以哈希账骗不到它，本窗不塞进本刀 |\n', 'fixture-generated-mention-only'), want: 0 });
  } else console.log('  [SKIP] 生成物夹具：本工作区当前取不到被忽略的 js/css 靶件');
  let fail = 0;
  cases.forEach(function (c) {
    const ok = c.want === 0 ? c.r.bad.length === 0 : c.r.bad.length > 0;
    if (!ok) { fail += 1; process.stderr.write('  [FAIL] ' + c.name + ' ⇒ bad=' + c.r.bad.length + '\n'); }
    else process.stdout.write('  [OK] ' + c.name + '\n');
  });
  return { fail: fail, total: cases.length };
}

function main() {
  const raw = process.argv.slice(2);
  // 本仓所有闸件都写 `--plan=<稿>`，位置参数与它同认（11-03 02:2x：只认位置参数会把判据读成"读不到"）
  const args = [];
  raw.forEach(function (a) {
    if (a.indexOf('--plan=') === 0) args.push(a.slice(7));
    else if (a.charAt(0) !== '-') args.push(a);
  });
  if (raw.indexOf('--self-test') >= 0) {
    const st = selfTest();
    const f = st.fail;
    console.log(f ? '[FAIL] 锚核对器自证红 ' + f + ' 条' : '[OK] 锚核对器自证：正反例 ' + st.total + ' 条每次真跑');
    process.exit(f ? 2 : 0);
    return;
  }
  if (!args.length) {
    console.log('用法: node scripts/tenonrail-plan-anchor-check.cjs <方案md>|--plan=<方案md> [...] | --self-test');
    return;
  }
  let total = 0;
  args.forEach(function (f) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { console.log('[FAIL] 读不到 ' + f); total += 1; return; }
    const r = checkPlan(text, f);
    total += r.bad.length;
    console.log((r.bad.length ? '[FAIL] ' : '[OK]   ') + f + ' | diff块=' + r.blocks + ' 比对行=' + r.checked + ' 错锚=' + r.bad.length + (r.zeroHunk && !r.blocks ? '（自标零 hunk 判据表／取法件＝无块合规；对应条目不得报 ready，施工稿另交）' : ''));
    r.bad.slice(0, 12).forEach(function (m) { console.log('   ' + m); });
    if (r.bad.length > 12) console.log('   …另有 ' + (r.bad.length - 12) + ' 条');
    r.notes.forEach(function (m) { console.log('   ' + (/^\[WARN\]/.test(m) ? m : '[读数] ' + m)); });
  });
  process.exit(total ? 2 : 0);
}

if (require.main === module) main();
module.exports = { name: 'tenonrail-plan-anchor-check', parseBlocks: parseBlocks, checkPlan: checkPlan, selfTest: selfTest };
