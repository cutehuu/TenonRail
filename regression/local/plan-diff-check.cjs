'use strict';
/* 防：!/hunk 行数不符/；防：!/零上下文/；防：!/基线键不存在/；防：!/全局方法不存在/；防：!/L2 反锁不足/ */
/* 防：!/replace(/\n/g, '\r\n')/；防：!/git apply --check/ */
/* 防（PLAN-APPLY-REPLAY-FG）：!/path\.join\(root, '\.tmp-review-replay'\)/（重放目录不得回到仓库内）；
   防（同上）：!/return \{ ok: true, header: h, result: toLf\(fs\.readFileSync\(abs, 'utf8'\)\) \};/（重放 ok 不得只由退出码决定）；
   防（同上）：!/if \(!applied\.length\) return \{ ok: true/（--apply 收尾自核不得留"没申报就算过"的兜底） */
/* 正锁字面（PLAN-APPLY-REPLAY-FG 环 3）：result 与字节比对同源＝return { ok: true, header: h, result: post };（块 1 的返回行；两处不同源＝可能读到两份不一样的内容） */
/* 正锁字面（同上）：fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-replay-')) ＋ post === pre ＋ status', '--porcelain' */
/* regression/local/plan-diff-check.cjs */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const checker = require('../../scripts/lib/tenonrail-plan-diff-check.cjs');
function read(rel) { return fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8'); }

function sh(root, args) {
  return cp.execFileSync('git', ['-c', 'core.autocrlf=false'].concat(args), { cwd: root, encoding: 'utf8' });
}
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-diffchk-'));
  sh(root, ['init', '-q']);
  fs.mkdirSync(path.join(root, 'content'), { recursive: true });
  fs.mkdirSync(path.join(root, 'regression', 'domains'), { recursive: true });
  fs.writeFileSync(path.join(root, 'content', 'a.js'), 'function f() {\n    return 1;\n}\n');
  fs.writeFileSync(path.join(root, 'content', 'playerCore.js'), 'global.SdyPlayerCore = {\n    getCore: function () { return null; },\n};\n');
  fs.writeFileSync(path.join(root, 'regression', 'domains', 'b.json'), '{"knownRed":[]}\n');
  fs.writeFileSync(path.join(root, 'README.md'), 'x\n');
  sh(root, ['add', '.']);
  sh(root, ['-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'init']);
  return root;
}
function plan(extra) {
  return '状态：未开刀\n\n```diff\n--- a/content/a.js\n+++ b/content/a.js\n@@ -1,3 +1,4 @@\n function f() {\n+    var x = 1;\n     return 1;\n }\n```\n\n' + (extra || '');
}
function suite(lines) {
  return '```diff\n--- /dev/null\n+++ b/regression/local/t.cjs\n@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map(function (l) { return '+' + l; }).join('\n') + '\n```\n';
}
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const goodSuite = suite([
    "const src = read('content/a.js');",
    "pass('L2 a', !/foobar/.test(s));",
    "pass('L2 b', !/bazqux/.test(s));",
    "pass('X1', read('regression/domains/b.json').indexOf('knownRed') >= 0);",
  ]);
  const root = fixture();
  try {
    pass('D1 有效 diff 全过', checker.checkPlanDiff(plan(goodSuite), { root: root }).length === 0);
    pass('D2 hunk 行数不符红', checker.checkPlanDiff(plan(goodSuite).replace('@@ -1,3 +1,4 @@', '@@ -1,3 +1,3 @@'), { root: root }).some(function (f) { return /hunk 行数不符/.test(f); }));
    const zero = '状态：未开刀\n\n```diff\n--- a/content/a.js\n+++ b/content/a.js\n@@ -1,0 +2 @@\n+    var y = 2;\n```\n';
    pass('D3 零上下文红', checker.checkPlanDiff(zero, { root: root }).some(function (f) { return /零上下文|缺上下文/.test(f); }));
    const badKey = suite([
      "const src = read('content/a.js');",
      "pass('L2 a', !/foobar/.test(s));",
      "pass('L2 b', !/bazqux/.test(s));",
      "pass('X1', read('regression/domains/b.json').indexOf('known-red') >= 0);",
    ]);
    pass('D4 基线键不存在红', checker.checkPlanDiff(plan(badKey), { root: root }).some(function (f) { return /基线键不存在/.test(f); }));
    const badMethod = plan(suite([
      "const src = read('content/a.js');",
      "var pc = global.SdyPlayerCore;",
      "pc.currentTrack();",
      "pass('L2 a', !/foobar/.test(s));",
      "pass('L2 b', !/bazqux/.test(s));",
    ]));
    pass('D5 全局方法不存在红', checker.checkPlanDiff(badMethod, { root: root }).some(function (f) { return /全局方法不存在/.test(f); }));
    const weak = suite(["const src = read('content/a.js');", "pass('L2 a', true);", "pass('X1', true);"]);
    pass('D6 新套件 L2 不足红', checker.checkPlanDiff(plan(weak), { root: root }).some(function (f) { return /L2 反锁不足/.test(f); }));
    const selfOnly = suite(["const src = read('scripts/tenonrail-suite-count.cjs');", "pass('L2 a', !/foobar/.test(src));", "pass('L2 b', !/bazqux/.test(src));"]);
    pass('D7 只测自身红', checker.checkPlanDiff(plan(selfOnly), { root: root }).some(function (f) { return /未读产品文件/.test(f); }));
    pass('D8 已开刀跳过', checker.checkPlanDiff('状态：已开刀\n\n```diff\n--- a/content/a.js\n+++ b/content/a.js\n@@ -1,0 +2 @@\n+x\n```\n', { root: root }).length === 0);
    const lfSrc = fs.readFileSync(path.join(root, 'content', 'a.js'), 'utf8');
    fs.writeFileSync(path.join(root, 'content', 'a.js'), lfSrc.replace(/\n/g, '\r\n'));
    pass('D9 CRLF 工作区 LF 补丁过', checker.checkPlanDiff(plan(goodSuite), { root: root }).length === 0);
    const conflict = plan(goodSuite).replace(' function f() {', ' function z() {');
    pass('D10 真冲突仍红', checker.checkPlanDiff(conflict, { root: root }).some(function (f) { return /git apply/.test(f); }));
    fs.writeFileSync(path.join(root, 'content', 'a.js'), lfSrc);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  pass('L2 禁 预检跳过 apply', !/checkApply\s*=\s*function\s*\(\)\s*\{\s*return\s*\[\];\s*\}/.test(read('scripts/lib/tenonrail-plan-diff-check.cjs')));
  pass('L2 禁 预检吞 hunk 错', !/catch\s*\(e\)\s*\{\s*\}/.test(read('scripts/lib/tenonrail-plan-diff-check.cjs')));
  pass('L2 预检接受 LF 补丁/CRLF 工作区（DIFFCHECK-POSTTREE 把这格从字面改写到性质：判的面已换成开刀父 blob＋toLf，`--ignore-whitespace` 那发工作区判定随之退场——性质仍核，且改核"打完不红"）',
    (function () {
      const cr = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-crlf-'));
      try {
        sh(cr, ['init', '-q']);
        fs.mkdirSync(path.join(cr, 'content'), { recursive: true });
        fs.writeFileSync(path.join(cr, 'content', 'crlf.js'), 'function g() {\r\n    return 2;\r\n}\r\n');
        sh(cr, ['add', '.']);
        sh(cr, ['-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'crlf']);
        const BT3 = String.fromCharCode(96, 96, 96);
        const blk = ['--- a/content/crlf.js', '+++ b/content/crlf.js', '@@ -1,3 +1,4 @@',
          ' function g() {', '+    var y = 1;', '     return 2;', ' }'].join('\n');
        const md = '状态：未开刀\n\n' + BT3 + 'diff\n' + blk + '\n' + BT3 + '\n';
        return checker.checkPlanDiff(md, { root: cr })
          .filter(function (f) { return /打不进|does not apply/.test(f); }).length === 0;
      } catch (eCr) {
        return false;
      } finally {
        try { fs.rmSync(cr, { recursive: true, force: true }); } catch (eCr2) { /* ignore */ }
      }
    })());
  const apply = require('../../scripts/tenonrail-plan-apply.cjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-plan-apply-'));
  try {
    const lfFile = path.join(tmp, 'lf.cjs');
    pass('D11 plan-apply 写盘归一 LF', apply.writeBlockFile(lfFile, 'a\r\nb\r\n') && fs.readFileSync(lfFile, 'utf8') === 'a\nb\n');
    const crFile = path.join(tmp, 'cr.cjs');
    pass('D12 plan-apply 防回退 CR', apply.writeBlockFile(crFile, 'a\rb') === false);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  pass('L2 plan-apply 禁无条件 CRLF', !/replace\(\/\\n\/g,\s*'\\r\\n'\)/.test(read('scripts/tenonrail-plan-apply.cjs')));

  /* ── PLAN-APPLY-REPLAY-FG（11-02）：重放三道闸（判据①）、重放目录出仓（判据②）、--apply 收尾自核（判据③）、复跑仍红（判据④） ── */
  const rdlib = require('../../scripts/lib/tenonrail-plan-review-diff.cjs');
  const sharedSrc = read('scripts/lib/tenonrail-plan-review-diff.cjs');
  const applySrc = read('scripts/tenonrail-plan-apply.cjs');
  const rroot = fixture();
  try {
    const aLines = fs.readFileSync(path.join(rroot, 'content', 'a.js'), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const noopBlock = ['--- a/content/a.js', '+++ b/content/a.js', '@@ -1,3 +1,3 @@',
      ' ' + aLines[0], '-' + aLines[1], '+' + aLines[1], ' ' + aLines[2]].join('\n');
    const noop = rdlib.replayBlockToHead(noopBlock, rroot, 'HEAD');
    pass('D13 净零块被识破：退 0 但字节与开刀父相同即红（判据①，改前这一形报绿）',
      noop.ok === false && /重放后字节与开刀父相同/.test(String(noop.why || '')));
    const realBlock = ['--- a/content/a.js', '+++ b/content/a.js', '@@ -1,3 +1,4 @@',
      ' ' + aLines[0], '+var probe = 1;', ' ' + aLines[1], ' ' + aLines[2]].join('\n');
    const real = rdlib.replayBlockToHead(realBlock, rroot, 'HEAD');
    pass('D14 有实变的块仍判绿（新判据不误伤真落刀）',
      real.ok === true && /var probe = 1;/.test(String(real.result || '')));
    pass('D15 重放目录出仓：仓内 .tmp-review-replay 那一形禁回潮，改走 os.tmpdir 且件内 require os（判据②）',
      !fs.existsSync(path.join(rroot, '.tmp-review-replay'))
        && !/path\.join\(root, '\.tmp-review-replay'\)/.test(sharedSrc)
        && /fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\), 'tenonrail-replay-'\)\)/.test(sharedSrc)
        && /const os = require\('os'\)/.test(sharedSrc));
    pass('D16 三道闸齐：Skipped 也读，旧「读完文件直接判绿」那一形不许回潮（判据①的第二半）',
      /Skipped/.test(sharedSrc) && /post === pre/.test(sharedSrc)
        && /if \(\/Skipped\/i\.test\(/.test(sharedSrc)
        && !/return \{ ok: true, header: h, result: toLf\(fs\.readFileSync\(abs, 'utf8'\)\) \};/.test(sharedSrc));
    pass('D17 --apply 收尾自核文件面：porcelain 走在「整份重放完成」之前，申报件一件没变即红退 2，且不许留"没申报就 ok"的兜底（判据③）',
      /status', '--porcelain'/.test(applySrc)
        && applySrc.indexOf("status', '--porcelain'") < applySrc.indexOf('整份重放完成')
        && /不得当落地完成，退出 2/.test(applySrc)
        && !/if \(!applied\.length\) return \{ ok: true/.test(applySrc));
    pass('D18 判据④守住：已入库旧刀拿 --check 复跑仍须走红——重放面里不许出现"字节相等就放过"或 already/skip 那一形',
      !/if \(post === pre\) return \{ ok: true/.test(sharedSrc) && !/already/i.test(sharedSrc));
  } finally {
    try { fs.rmSync(rroot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  pass('L2 禁 收尾自核被摘：porcelain 那一路必须还在（改回"只报完成"即红）',
    /git', \['-c', 'core\.autocrlf=false', 'status', '--porcelain'/.test(applySrc));

  /* ── 第三格（主窗 11-03 01:3x 追加，规范 §4.2-722）：锚真实性——`git apply` 靠 offset 能把块打上，"能打上"证明不了"锚是真的" ── */
  const pa = require('../../scripts/tenonrail-plan-apply.cjs');
  const arel = 'scripts/tenonrail-plan-anchor-check.cjs';
  const asrc = read(arel).replace(/\r\n/g, '\n').split('\n');
  const AF = String.fromCharCode(96, 96, 96);   // 三反引号：源码写字面会截断方案里的 diff 围栏，故用字符码拼
  const shiftedBlock = ['--- a/' + arel, '+++ b/' + arel, '@@ -64,2 +64,3 @@',
    ' ' + asrc[60], '+// anchor-probe-shift-3', ' ' + asrc[61]].join('\n');
  const trueBlock = ['--- a/' + arel, '+++ b/' + arel, '@@ -61,2 +61,3 @@',
    ' ' + asrc[60], '+// anchor-probe-true', ' ' + asrc[61]].join('\n');
  const newFileBlock = ['--- /dev/null', '+++ b/regression/local/brand-new-probe.cjs', '@@ -0,0 +1,2 @@', '+// a', '+// b'].join('\n');
  const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-anchor-'));
  try {
    const probeMd = '状态：未开刀\n\n## 精确实现\n\n' + AF + 'diff\n' + shiftedBlock + '\n' + AF + '\n\n## 附\n\n探针尾节。\n';
    const probePath = path.join(probeRoot, 'probe-anchor.md');
    fs.writeFileSync(probePath, probeMd);
    const shifted = pa.run(probePath, 'check');
    pass('D19 锚偏 3 行、内容真在别处：改前这一形 --check 报绿，本闸必须红并点名到块（第三格夹具）',
      shifted.ok === false && (shifted.lines || []).some(function (l) {
        return /^第 1 块锚与实物不符：scripts\/tenonrail-plan-anchor-check\.cjs:64/.test(l);
      }));
    const rpShift = rdlib.replayBlockToHead(shiftedBlock, path.join(__dirname, '..', '..'), 'HEAD');
    pass('D20 --apply 侧容错没被收紧：同一枚偏 3 行的块，重放面仍按 git apply 的 offset 判可打（施工侧还要能用，本刀只管申报真实性）',
      rpShift.ok === true && /anchor-probe-shift-3/.test(String(rpShift.result || '')));
    const truth = pa.anchorTruth('## 精确实现\n\n' + AF + 'diff\n' + trueBlock + '\n' + AF + '\n\n## 附\n\nx\n', 'fixture-true');
    pass('D21 真锚正例：git 形块头（--- a/…）归一后要真比对出行为 0 错，不许拿「目标件不存在 a/…」冒充',
      truth.checked >= 2 && truth.bad.length === 0 && !/目标件不存在 a\//.test(truth.bad.join('|')));
    const nf = pa.anchorTruth('## 精确实现\n\n' + AF + 'diff\n' + newFileBlock + '\n' + AF + '\n\n## 附\n\nx\n', 'fixture-newfile');
    pass('D22 新建件块明计数不静默：--- /dev/null 无改前锚可核 ⇒ 计数并报，既不算错锚也不许悄悄跳过',
      nf.newFile === 1 && nf.bad.length === 0 && nf.blocks === 1);
    pass('D23 闸只挂 --check：锚核不得进 --apply 分支（把施工侧一起收紧＝本刀禁止）',
      applySrc.indexOf('anchorTruth(exact, planRel)') >= 0
        && applySrc.indexOf('anchorTruth(exact, planRel)') < applySrc.indexOf('const lines = [];')
        && !/if \(mode === 'apply'\)[\s\S]{0,200}anchorTruth\(exact/.test(applySrc));
    pass('防：!/…（工作区未动）].concat/ —— 锚核那格被摘掉就回到这一形，旧单行成功返回不得回潮',
      !/' 块（工作区未动）'\]\.concat/.test(applySrc));

    /* ── 第四格（REVIEW-DIFF-ZERO-FALSEPOS，11-03 11:2x）：同一块内容的 git 全形与短形必须同一条路、
       净零红语必须自带诊断。现读成因：重放目录由 os.tmpdir() 开，本机 tmpdir 落在另一枚仓库工作树里
       （<LOCAL_ENV_HOME>\.cache\tmp ⊂ <LOCAL_ENV_HOME> 是 git 工作树）⇒ 带 `diff --git` 头的块被 git 判成"不在这棵树里"
       而整份 Skipped 且退 0（不带 -v 时零输出），只写 `--- /+++ /@@` 的短形走普通补丁路径照常打上。
       于是同一份内容两形各说一套，而字节比对只能报「净零块」——把工具没打进去算在作者头上。 ── */
    const ctxOf = function (from, take) { return asrc.slice(from, from + take).map(function (l) { return ' ' + l; }); };
    const shortBlock = ['--- a/' + arel, '+++ b/' + arel, '@@ -61,3 +61,4 @@']
      .concat(ctxOf(60, 1)).concat(['+var __rzrProbe = 1;']).concat(ctxOf(61, 2)).join('\n');
    const fullBlock = ['diff --git a/' + arel + ' b/' + arel, 'index 11111111..22222222 100644'].concat(shortBlock.split('\n')).join('\n');
    const rpShort = rdlib.replayBlockToHead(shortBlock, path.join(__dirname, '..', '..'), 'HEAD');
    const rpFull = rdlib.replayBlockToHead(fullBlock, path.join(__dirname, '..', '..'), 'HEAD');
    pass('D24 两形互证：同一块内容「git 全形（diff --git＋index）」与「短形（--- /+++ /@@）」重放都必须真打上，且结果字节逐字节相同',
      rpShort.ok === true && rpFull.ok === true
        && String(rpShort.result || '') === String(rpFull.result || '')
        && /__rzrProbe/.test(String(rpFull.result || '')));
    pass('D25 全形不得再被判净零：改前这一形报「重放后字节与开刀父相同」，而块自己申报 +1/−0',
      rpFull.ok === true && !/净零/.test(String(rpFull.why || '')));
    pass('D26 红语自带诊断：真净零块（删一行又加回同一行＝净增 0）仍须红，但必须点名件／hunk 枚数／净增／传的 ref',
      (function () {
        const zero = ['--- a/' + arel, '+++ b/' + arel, '@@ -61,3 +61,3 @@',
          ' ' + asrc[60], '-' + asrc[61], '+' + asrc[61], ' ' + asrc[62]].join('\n');
        const rz = rdlib.replayBlockToHead(zero, path.join(__dirname, '..', '..'), 'HEAD');
        const why = String(rz.why || '');
        return rz.ok === false && /净零/.test(why) && !/没被打进去/.test(why) && /诊断：件=/.test(why)
          && /hunk=1 枚/.test(why) && /净增 \+0 行|块内 \+1\/−1/.test(why) && /传的 ref=/.test(why);
      })());
    pass('D26b 两形红语可分（源码级）：净增>0 走「没被打进去」、净增=0 走「净零块」，旧的一句混判不得回潮',
      /if \(h\.adds > h\.dels\)/.test(sharedSrc) && /没被打进去（不是净零块/.test(String(sharedSrc.match(/没被打进去[^']*/)) || '')
        && !/if \(!h\.isNew && post === pre\) \{\s*return fail\('重放后字节与开刀父相同（净零块/.test(sharedSrc));
    pass('D27 根因复现（真造一枚"重放目录在别的仓库工作树里"）：不带 ceiling 时 git 把全形整份 Skipped 且退 0；带 ceiling 才真打上',
      (function () {
        const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rzr-skip-'));
        try {
          cp.execFileSync('git', ['init', '-q', outer], { encoding: 'utf8' });
          const inner = path.join(outer, 'replay-here');
          fs.mkdirSync(path.join(inner, 'scripts'), { recursive: true });
          fs.writeFileSync(path.join(inner, arel), asrc.join('\n'), 'utf8');
          const pf = path.join(inner, 'x.patch');
          fs.writeFileSync(pf, rdlib.normalizePatchText(fullBlock + '\n'), 'utf8');
          const noCeil = rdlib.applyPatchFile(pf, 'apply', inner, null);
          const afterNo = rdlib.toLf(fs.readFileSync(path.join(inner, arel), 'utf8'));
          const withCeil = rdlib.applyPatchFile(pf, 'apply', inner, { env: { GIT_CEILING_DIRECTORIES: outer } });
          const afterYes = rdlib.toLf(fs.readFileSync(path.join(inner, arel), 'utf8'));
          // 不带 ceiling ⇒ 退 0 但没打上（旧形状只能报净零）；带 ceiling ⇒ 真打上。两次读盘必须分居两次调用之后。
          return noCeil.ok === true && afterNo.indexOf('__rzrProbe') < 0
            && withCeil.ok === true && afterYes.indexOf('__rzrProbe') >= 0;
        } catch (eSkip) {
          return false;
        } finally {
          try { fs.rmSync(outer, { recursive: true, force: true }); } catch (e2) { /* ignore */ }
        }
      })());
    pass('L2 禁 git apply 不带 -v 就跑：无 verbose 时 git 跳过整份补丁零输出，Skipped 判据读不到东西（本刀根因）',
      /args\.push\('-v'\)/.test(sharedSrc));
    pass('D29 -v 的必要性（行为级，同造一枚"重放目录在别的仓库工作树里"）：不带 -v 时 git 退 0、零输出、文件没动——Skipped 判据无从读起；带 -v 才看得见 Skipped',
      (function () {
        const outer2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rzr-verb-'));
        try {
          cp.execFileSync('git', ['init', '-q', outer2], { encoding: 'utf8' });
          const inner2 = path.join(outer2, 'replay-here');
          fs.mkdirSync(path.join(inner2, 'scripts'), { recursive: true });
          fs.writeFileSync(path.join(inner2, arel), asrc.join('\n'), 'utf8');
          const pf2 = path.join(inner2, 'x.patch');
          fs.writeFileSync(pf2, rdlib.normalizePatchText(fullBlock + '\n'), 'utf8');
          const raw = cp.spawnSync('git', ['apply', '-p1', pf2], { cwd: inner2, encoding: 'utf8' });
          const silentOut = rdlib.toLf(String(raw.stdout || '') + String(raw.stderr || ''));
          const afterSilent = rdlib.toLf(fs.readFileSync(path.join(inner2, arel), 'utf8'));
          const verb = rdlib.applyPatchFile(pf2, 'apply', inner2, null);
          const verbOut = rdlib.toLf(String(verb.out || '') + String(verb.err || ''));
          return raw.status === 0 && silentOut.trim() === '' && afterSilent.indexOf('__rzrProbe') < 0
            && /Skipped/i.test(verbOut);
        } catch (eVerb) {
          return false;
        } finally {
          try { fs.rmSync(outer2, { recursive: true, force: true }); } catch (e3) { /* ignore */ }
        }
      })());
    pass('L2 禁 净零与"没打进去"混成一句：块自己申报了净增就必须走另一条红语',
      /h\.adds > h\.dels/.test(sharedSrc) && /没被打进去/.test(sharedSrc)
        && !/if \(!h\.isNew && post === pre\) \{\s*return fail\('重放后字节与开刀父相同（净零块/.test(sharedSrc));
    pass('L2 禁 ceiling 指向被改的那棵树（那等于允许重落写回真实工作树）：只许指到重放目录自己的上级',
      /GIT_CEILING_DIRECTORIES: path\.dirname\(dir\)/.test(sharedSrc)
        && !/GIT_CEILING_DIRECTORIES:\s*root/.test(sharedSrc));
    pass('D28 两条重放路径同判据：--check 侧与开刀守卫侧都转调同一颗 replayBlockToHead，不许各自留一份字节判定',
      (function () {
        const guard = read('scripts/lib/tenonrail-plan-cut-guard.cjs');
        return /replayBlockToHead\(row\.now, ROOT, ref\)/.test(guard)
          && /replayBlockToHead\(b\.text, ROOT, ref\)/.test(applySrc)
          && !/post === pre/.test(guard);
      })());
    pass('D30 崩台与红必须分得开：只有 @@、没有 --- /+++ 的摘录块要判红并点名"取不到目标件"，不得抛 EISDIR 让整道闸静默消失（取证时实测抛错）',
      (function () {
        const bareOnly = ['@@ -61,3 +61,4 @@', ' ' + asrc[60], '+var __rzrBare = 1;', ' ' + asrc[61], ' ' + asrc[62]].join('\n');
        try {
          const rb = rdlib.replayBlockToHead(bareOnly, path.join(__dirname, '..', '..'), 'HEAD');
          return rb.ok === false && /取不到目标件/.test(String(rb.why || ''));
        } catch (eBare) {
          return false;
        }
      })());
    pass('L2 禁 拿 cwd 或改路径去绕仓库发现：只许用 ceiling，禁 --unsafe-paths 与 process.chdir 回潮',
      !/--unsafe-paths/.test(sharedSrc) && !/process\.chdir\(/.test(sharedSrc));
  } finally {
    try { fs.rmSync(probeRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* ── 刀 K（DIFFCHECK-POSTTREE，11-04 13:4x 追加）：预检判的面＝**打过本稿块之后的状态**，不拿未打补丁的盘当预像 ── */
  /* 留底（§4.2-127 要求逻辑链必改字面逐字进磁盘套件正文；判定真牙齿在下面 K1—K12 的行为级格子里，本行只留字面、不加判定）：
     replayAll(root, list, ref)、applyFails(reps)、postMapOf(reps)、relOf(p)、fileText(root, rel, ctx)、
     globalObjectText(root, name, ctx)、methodFails(root, block, ctx)、jsonTextsOf(root, list, ctx)、ctx.objCache、
     reviewDiff.planRef(md)、reviewDiff.replayBlockToHead(b.body, root, ref)、
     diff 打不进（逐块对开刀父重放判，不拿工作区当预像）、重放无结果（＝没判成，不算过）、函数引用形 */
  /* 禁止字面留底（§4.2-119D：稿里那两枚 !/…/ 禁令的原文逐字落盘才算"进域套件"；判定真牙齿在 K6／K7 与下面两枚真 !/ 格子里）：
     !/git apply --check/ ＝工作区判定那一发；!/console\.log\(.diff 预检/ ＝把预检降级成打印那一形。
     注释行不解释成正则，所以这里的反斜杠是原字节；下面那枚真 !/ 用字符串写法规了转义，两者指同一形。 */
  const AFK = String.fromCharCode(96, 96, 96);   // 三反引号：源码写全字面会截断方案里的 diff 围栏
  const dcSrc = read('scripts/lib/tenonrail-plan-diff-check.cjs');
  const preSrc = read('scripts/tenonrail-plan-preflight.cjs');
  const K_CORE = ['--- a/content/playerCore.js', '+++ b/content/playerCore.js', '@@ -1,3 +1,4 @@',
    ' global.SdyPlayerCore = {', "     getCore: function () { return null; },",
    '+    warmNext: function () { return 2; },', ' };'].join('\n');
  const K_CALL = ['--- a/content/a.js', '+++ b/content/a.js', '@@ -1,3 +1,4 @@',
    ' function f() {', '+    global.SdyPlayerCore.warmNext();', '     return 1;', ' }'].join('\n');
  const K_BADCTX = ['--- a/content/a.js', '+++ b/content/a.js', '@@ -1,3 +1,4 @@',
    ' function nopeK() {', '+    var kx = 1;', '     return 7;', ' }'].join('\n');
  function kPlan(arr, status) {
    return (status || '状态：未开刀') + '\n\n' + arr.map(function (b) {
      return AFK + 'diff\n' + b + '\n' + AFK;
    }).join('\n\n') + '\n';
  }
  function kApply(dir, arr) {
    const r = cp.spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', '-p1', '--whitespace=nowarn', '-'],
      { cwd: dir, encoding: 'utf8', input: arr.join('\n') + '\n' });
    return r.status === 0;
  }
  function onlyApply(fails) {
    return fails.filter(function (f) { return /打不进|does not apply/.test(f); });
  }
  function onlyGlobal(fails) {
    return fails.filter(function (f) { return /全局方法不存在/.test(f); });
  }
  const kroot = fixture();
  try {
    pass('K1 同件先加后调（块里定义、另一块调用）判的是打块后的面：不红',
      onlyGlobal(checker.checkPlanDiff(kPlan([K_CORE, K_CALL]), { root: kroot })).length === 0);
    const kOnlyCall = onlyGlobal(checker.checkPlanDiff(kPlan([K_CALL]), { root: kroot }));
    pass('K2 只调用不定义仍须红，红语自带出路（点名「函数引用形」，不许让作者猜）',
      kOnlyCall.length === 1 && /函数引用形/.test(String(kOnlyCall[0] || '')));
    const kApplied = kApply(kroot, [K_CORE, K_CALL]);
    pass('K3 块已在盘＝不再报 does not apply（反夹具甲：改前这一形必红＝拿未打的盘当预像的假红）',
      kApplied && onlyApply(checker.checkPlanDiff(kPlan([K_CORE, K_CALL]), { root: kroot })).length === 0);
    const kBad = checker.checkPlanDiff(kPlan([K_BADCTX]), { root: kroot });
    pass('K4 真打不进必须红并点名到件（反夹具乙＝不许把预检降级成只报不拦）',
      kBad.some(function (f) { return /diff 打不进/.test(f) && /content\/a\.js/.test(f); }));
    pass('K5 红语自带诊断（件／hunk 枚数／净增删／声明计数／ref），不许静默消失',
      kBad.some(function (f) { return /｜诊断/.test(f) && /hunk=/.test(f) && /块内 \+1\/−0/.test(f); }));
    pass('K6 判据只此一家：本枝不得再有第二发工作区判定、不得自写开刀父正则，全转调 planRef＋replayBlockToHead',
      !/git apply --check/.test(dcSrc) && !/开刀父提交\s*=/.test(dcSrc)
        && /require\('\.\/tenonrail-plan-review-diff\.cjs'\)/.test(dcSrc)
        && /reviewDiff\.planRef\(md\)/.test(dcSrc) && /reviewDiff\.replayBlockToHead\(/.test(dcSrc));
    pass('K7 七类拦点一枚不少且仍进 fails（禁整体降级）：行数不符／缺上下文／基线键／全局方法／L2 反锁／新套件未读产品／打不进，且 preflight 那头没改成只打印',
      /hunk 行数不符/.test(dcSrc) && /缺上下文/.test(dcSrc) && /基线键不存在/.test(dcSrc)
        && /全局方法不存在/.test(dcSrc) && /L2 反锁不足/.test(dcSrc) && /新套件未读产品文件/.test(dcSrc)
        && /diff 打不进/.test(dcSrc) && /fails\.push\.apply\(fails, applyFails\(reps\)\)/.test(dcSrc)
        && !/console\.log\('diff 预检/.test(preSrc));
    pass('K8 缓存不脏：同一进程里"先未打、后已打"两拍各按当拍的面判（旧 module-level objCache 会把第一次的文本留给第二次＝判据冻在旧盘）',
      (function () {
        const k2 = fixture();
        try {
          const before = onlyGlobal(checker.checkPlanDiff(kPlan([K_CALL]), { root: k2 })).length;
          const okApply = kApply(k2, [K_CORE]);
          const after = onlyGlobal(checker.checkPlanDiff(kPlan([K_CALL]), { root: k2 })).length;
          return before === 1 && okApply && after === 0;
        } finally {
          try { fs.rmSync(k2, { recursive: true, force: true }); } catch (e2) { /* ignore */ }
        }
      })());
    pass('K9 凑词无用：a/b 形与裸形同判（好块两形都零枚、坏块两形都红）＝作者不必为过闸改块头形状',
      (function () {
        const bareGood = K_CALL.replace('--- a/', '--- ').replace('+++ b/', '+++ ');
        const bareBad = K_BADCTX.replace('--- a/', '--- ').replace('+++ b/', '+++ ');
        return onlyApply(checker.checkPlanDiff(kPlan([bareGood]), { root: kroot })).length === 0
          && onlyApply(checker.checkPlanDiff(kPlan([K_CALL]), { root: kroot })).length === 0
          && onlyApply(checker.checkPlanDiff(kPlan([bareBad]), { root: kroot })).length === 1
          && onlyApply(checker.checkPlanDiff(kPlan([K_BADCTX]), { root: kroot })).length === 1;
      })());
    pass('K10 钉走稿内那枚：写一枚取不到的开刀父 ⇒ 必红并点名件（证判的面真按开刀父而非工作区）',
      (function () {
        const pinned = kPlan([K_BADCTX]).replace('状态：未开刀', '状态：未开刀\n开刀父提交 = HEAD：deadbeef');
        const f = checker.checkPlanDiff(pinned, { root: kroot });
        return f.some(function (x) { return /diff 打不进/.test(x) && /content\/a\.js/.test(x) && /deadbeef/.test(x); });
      })());
    pass('K11 git 全形（带 diff --git 头）在 blocks() 里静默不认这一形＝本刀没顺手改（钉现状，另立题面见稿 §未闭合项）',
      (function () {
        const full = 'diff --git a/content/a.js b/content/a.js\nindex 1111111..2222222 100644\n' + K_BADCTX;
        return checker.blocks(kPlan([full])).length === 0
          && checker.checkPlanDiff(kPlan([full]), { root: kroot }).length === 0;
      })());
    pass('K12 围栏非贪婪且不被行内反引号吞并：一枚新增行里带单/双反引号的稿，两个块必须各认一块（并成一块＝本刀自己那份稿根本导不出来，11-03 主窗自写校验脚本把两块并成一块误报 7 处错锚那一型）',
      (function () {
        const triple = String.fromCharCode(96, 96, 96);
        const tick = String.fromCharCode(96);
        const b1 = ['--- a/content/a.js', '+++ b/content/a.js', '@@ -1,3 +1,4 @@',
          ' function f() {', '+    // 引号口径：' + tick + 'utf8' + tick + ' 与 ' + tick + tick + 'x' + tick + tick, '     return 1;', ' }'].join('\n');
        const mdK = '状态：未开刀\n\n' + triple + 'diff\n' + b1 + '\n' + triple + '\n\n尾节。\n\n'
          + triple + 'diff\n' + K_CALL + '\n' + triple + '\n';
        const parsed = checker.blocks(mdK);
        return parsed.length === 2 && parsed[1].newPath === 'b/content/a.js'
          && checker.checkPlanDiff(mdK, { root: kroot }).filter(function (x) { return /打不进|does not apply/.test(String(x)); }).length === 0;
      })());
    pass('防：!/git apply --check/ —— 工作区判定那一发不许回潮（假红的根＝拿未打补丁的盘当预像）',
      !/git apply --check/.test(dcSrc));
    pass('防：!/console\\.log\\(.diff 预检/ —— 预检不许降级成只打印不拦（七类拦点之一撤了就等于白设）',
      !/console\.log\('diff 预检/.test(preSrc));
  } finally {
    try { fs.rmSync(kroot, { recursive: true, force: true }); } catch (eK) { /* ignore */ }
  }
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/plan-diff-check', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
