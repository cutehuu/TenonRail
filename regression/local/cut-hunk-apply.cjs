'use strict';

/**
 * regression/local/cut-hunk-apply.cjs
 * 活路动作名：cutHunkApply
 * 闸面刀「落刀 hunk 行号与审核提准」的预写锁件。
 * 方案：docs/鲁班锁-落刀hunk与审核提准实施方案.md（状态：未开刀）。
 *
 * 防：落刀时把精确实现拆成「文件里有没有 + 行」自由发挥。
 * 防：把整块拆成独立 +/- 字面、拿整文件 indexOf 当唯一落地核。
 * 防：!/checkHunkLine/
 * 防：!/parsePatch/
 * 防：!/unsafe-paths/
 * 正锁字面：checkReviewHunks / productChangeRows / checkKeepFailBranch / exactRows
 * 正锁字面：reviewDiff / replayBlockToHead / git apply / tenonrail-plan-apply / tenonrail-plan-review-diff
 *
 * 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面每条断言一字不改。
 * 判据一律真字节 + 真 git 重放；取数面转调 scripts/lib/tenonrail-plan-review-diff.cjs，
 * 本件不写第二份判定（§4.2-634）。
 * 条文号随当轮现查漂移，本件只锁「闸面在位」，不把号写成等值锁。
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const OPENED = true;
const ROOT = require('../lib/repo-root.cjs').repoRoot();
const {productGitRoot,productGitRef}=require('../lib/product-root.cjs');
const {gitAt}=require('../../scripts/lib/tenonrail-project-git.cjs');

const SHARED_PATH = path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-review-diff.cjs');
const rd = fs.existsSync(SHARED_PATH)
  ? require('../../scripts/lib/tenonrail-plan-review-diff.cjs')
  : null;

function read(rel) {
  if (rel===REL_PLAN || rel===REL_AUDIT) {
    const head=productGitRef(ROOT) || 'HEAD';
    if (head!=='HEAD' && !/^[a-f0-9]{40}$/.test(head)) return '';
    const got=gitAt(productGitRoot(ROOT),['show',head+':'+rel]);
    return got.status===0 ? got.stdout.replace(/\r\n/g,'\n') : '';
  }
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return '';
  return String(fs.readFileSync(abs, 'utf8')).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)));
}

const REL_EXACT = 'scripts/lib/tenonrail-plan-exact.cjs';
const REL_GUARD = 'scripts/lib/tenonrail-plan-cut-guard.cjs';
const REL_SHARED = 'scripts/lib/tenonrail-plan-review-diff.cjs';
const REL_GATE = 'scripts/tenonrail-plan-gate.cjs';
const REL_AUDIT = 'docs/鲁班锁-方案审核标准.md';
const REL_APPLY = 'scripts/tenonrail-plan-apply.cjs';
const REL_RUN = 'regression/run.cjs';
const REL_PLAN = 'docs/历史方案/鲁班锁-落刀hunk与审核提准实施方案.md';

/** 共用件未落盘的写作态兜底：只用于「开刀后必须转调共用件」的反锁，判据口径与共用件一致。 */
const LOOK = rd || {
  parseReviewBlocks: function (md) {
    const lines = String(md || '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      if (!/^```diff[ \t]*$/.test(lines[i])) continue;
      const body = [];
      let j = i + 1;
      while (j < lines.length && !/^```[ \t]*$/.test(lines[j])) { body.push(lines[j]); j++; }
      out.push({ text: body.join('\n') + '\n', anchorLine: '' });
      i = j;
    }
    return out;
  },
  blockHeader: function (text) {
    const plus = String(text).match(/^\+\+\+\s+(\S+)/m);
    return {
      file: (plus && plus[1]) || '',
      kind: /@@\s+-\d+/.test(text) ? 'unified' : 'bare',
      countsOk: true,
      badHunks: [],
      hunkN: 0,
      countDetail: '',
    };
  },
  isAllPath: function () { return true; },
  isDocPath: function (p) { return /^docs\//.test(String(p || '')); },
  diffPrefixes: function () { return { wide: false, all: 'content|api|includes|mobile' }; },
  needsHunkLine: function () { return false; },
  checkReviewBlocks: function () { return []; },
};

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

/** 方案 §精确实现 的取数块逐块对开刀父真重放；bad 为不可打、无行锚或 @@ 计数不符的块数。两态同判据。 */
function replayPlanBlocks(mdText) {
  const ver = (String(mdText).match(/文档版本：\s*(\S+)/) || [])[1] || '';
  const sec = (String(mdText).match(/^##\s*精确实现[\s\S]*?(?=^##\s+)/im) || [''])[0];
  const blocks = LOOK.parseReviewBlocks(sec).filter(function (b) {
    return LOOK.isAllPath(LOOK.blockHeader(b.text).file, ver);
  });
  const fails = LOOK.checkReviewBlocks(blocks, {
    root: ROOT,
    ver: ver,
    needLine: true,
    replay: true,
    ref: rd ? rd.planRef(mdText) : 'HEAD',
    docsCarveOut: true,
  });
  return { n: blocks.length, bad: fails.length, first: fails[0] || '' };
}

/** §4.2-634：一份 md 的 diff 块只许共用件拆一处；本件用字符串拼出旧形状，不自建解析。 */
function FENCE3() { return [String.fromCharCode(96), String.fromCharCode(96), String.fromCharCode(96)].join(''); }
function splitShapeCount(src) {
  return (src.match(new RegExp('\\.split\\(/?' + FENCE3() + 'diff', 'g')) || []).length;
}
function keepFailUsesShared(src) {
  const m = /function checkKeepFailBranch[\s\S]*?\n}\n/.exec(src);
  return !!m && m[0].indexOf('reviewDiff.parseReviewBlocks') >= 0;
}

/** 真仓真提交的刀父对账取数：拿「HEAD~1 改过的某件」当块的目标，钉 HEAD~1 必红、钉 HEAD 必绿。 */
function gitOut(args) {
  try {
    const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    return r.status === 0 ? String(r.stdout || '') : null;
  } catch (e) { return null; }
}
function driftBlockText(rel) {
  return '--- a/' + rel + '\n+++ b/' + rel + '\n@@ -1,3 +1,3 @@\n ctx\n-old\n+new\n';
}
function driftPinMd(sha) {
  return '开刀父提交 = HEAD `' + sha + '`\n';
}
function driftGoldPath() {
  if (rd === null || typeof rd.checkParentDrift !== 'function') return { skipped: true };
  const head = rd.resolveRef('HEAD', ROOT);
  const prev = rd.resolveRef('HEAD~1', ROOT);
  if (!head || !prev) return { skipped: true };
  const names = gitOut(['diff', '--name-only', prev, head]);
  if (names === null) return { skipped: true };
  const rel = String(names).split('\n').map(function (s) { return s.trim(); }).filter(function (s) {
    return s && !/^docs\//.test(s) && rd.isAllPath(s, '') && !/\.md$/.test(s);
  })[0];
  if (!rel) return { skipped: true };
  const blocks = [{ text: driftBlockText(rel) }];
  const drifted = rd.checkParentDrift(driftPinMd(prev), blocks, ROOT);
  const repinned = rd.checkParentDrift(driftPinMd(head), blocks, ROOT);
  return {
    skipped: false, rel: rel,
    redWhenDrifted: drifted.ok === false && drifted.exit === 2
      && drifted.lines.some(function (l) { return /整件写盘会回退 \d+ 行（/.test(l) && /\+\d+\/-\d+/.test(l); }),
    greenWhenRepinned: repinned.ok === true && repinned.lines.length === 0
  };
}

/** 两枚钉不一致必红；同一枚写成短号与长号不算不一致（比的是解析后的提交，不是字符串）。 */
function driftTwoPins() {
  if (rd === null || typeof rd.checkParentDrift !== 'function') return { skipped: true };
  const head = rd.resolveRef('HEAD', ROOT);
  const prev = rd.resolveRef('HEAD~1', ROOT);
  if (!head || !prev) return { skipped: true };
  const blocks = [{ text: driftBlockText('scripts/tenonrail-plan-apply.cjs') }];
  const mixed = rd.checkParentDrift(driftPinMd(prev) + '\n另一处又钉成 ' + head + '\n' + driftPinMd(head), blocks, ROOT);
  const sameSha = rd.checkParentDrift(driftPinMd(head.slice(0, 8)) + driftPinMd(head), blocks, ROOT);
  const hasPinRed = function (r) {
    return r.lines.some(function (l) { return /钉不一致/.test(l) && /第 \d+、?\d* 行/.test(l); });
  };
  return { skipped: false, diffRed: hasPinRed(mixed), sameOk: !hasPinRed(sameSha) };
}

function cutHunkApply(bytes) {
  const exact = String(bytes[REL_EXACT] || '');
  const guard = String(bytes[REL_GUARD] || '');
  const shared = String(bytes[REL_SHARED] || '');
  const apply = String(bytes[REL_APPLY] || '');
  const driftBody = extractNamedFn(shared, 'checkParentDrift');
  const applyBeforeReplay = apply.indexOf('checkParentDrift(') >= 0
    && apply.indexOf('checkParentDrift(') < apply.indexOf("mode === 'check'")
    && apply.indexOf('checkParentDrift(') < apply.indexOf('rd.replayBlockToHead(');
  return {
    reviewCallsShared: /reviewDiff\.parseReviewBlocks/.test(extractNamedFn(exact, 'checkReviewHunks')),
    rowsHasKind: /kind: 'hunk'/.test(extractNamedFn(guard, 'exactRows')),
    appliedRoutesHunk: /checkHunkApplied/.test(extractNamedFn(guard, 'checkExactApplied')),
    tokenKept: /function tokenInSrc\(src, tok\)/.test(extractNamedFn(guard, 'tokenInSrc')),
    sharedHasReplay: /function replayBlockToHead\(/.test(shared),
    driftFnOnShared: /function checkParentDrift\(/.test(shared),
    driftNumstatPerFile: /'--numstat'/.test(driftBody),
    driftBody: driftBody,
    driftCalledBeforeReplay: applyBeforeReplay,
    driftExits2: /exit: 2/.test(apply) && /process\.exit\(r\.ok \? 0 : \(r\.exit \|\| 1\)\)/.test(apply),
    wholeFileWriteKept: /writeBlockFile\(abs, rp\.result\)/.test(apply),
    driftNamesWhere: /漂在 hunk 内/.test(driftBody) && /漂在 hunk 外/.test(driftBody) && /区间未知/.test(driftBody),
    driftNamesPinLines: /line: i \+ 1/.test(driftBody) && /钉不一致/.test(driftBody),
    exactKeepBranchUnified: keepFailUsesShared(String(bytes[REL_EXACT] || '')),
    splitShapeCount: splitShapeCount(String(bytes[REL_EXACT] || '')),
    sharedOnDisk: exists(REL_SHARED),
    applyOnDisk: exists(REL_APPLY),
    earlyRegistered: /require\('\.\/local\/cut-hunk-apply\.cjs'\)/.test(String(bytes[REL_RUN] || '')),
    auditHunkRed: /不可 apply|无行号/.test(String(bytes[REL_AUDIT] || '')),
    gatePrefixWide: LOOK.diffPrefixes('2026-10-21h').wide === true,
    gatePrefixNarrowOld: LOOK.diffPrefixes('2026-10-21g').wide === false,
    lineAnchorOff21g: LOOK.needsHunkLine('2026-10-21g') === false,
    planReplay: replayPlanBlocks(String(bytes[REL_PLAN] || '')),
  };
}

function run() {
  const fails = [], passed=[];
  function pass(name, ok) {
    if (!ok) fails.push(name);
    else passed.push('[OK] '+name);
  }
  const bytes = {};
  [REL_EXACT, REL_GUARD, REL_SHARED, REL_GATE, REL_AUDIT, REL_RUN, REL_PLAN, REL_APPLY].forEach(function (rel) {
    bytes[rel] = read(rel);
  });
  const got = cutHunkApply(bytes);
  pass('L1 禁提前注册：未开刀不得挂 run.cjs，开刀必须挂上（注册态与 OPENED 同翻）',
    got.earlyRegistered === OPENED);
  pass('L2 checkReviewHunks 的取数面转调共用件（与 OPENED 同翻）',
    got.reviewCallsShared === OPENED);
  pass('L2 exactRows 产出 hunk 行：kind: hunk 与 OPENED 同翻',
    got.rowsHasKind === OPENED);
  pass('L2 checkExactApplied 把 hunk 行分派给 checkHunkApplied（与 OPENED 同翻）',
    got.appliedRoutesHunk === OPENED);
  pass('L2 共用解析件与 apply CLI 同笔在盘（与 OPENED 同翻）',
    (got.sharedOnDisk && got.applyOnDisk) === OPENED);
  pass('L2 共用件真重放面 replayBlockToHead 在位（与 OPENED 同翻）',
    got.sharedHasReplay === OPENED);
  pass('L2 拆块只此一家：checkKeepFailBranch 转调共用件，旧 split 形状从 2 处降到 1 处（与 OPENED 同翻）',
    got.exactKeepBranchUnified === OPENED &&
    got.splitShapeCount === (OPENED ? 1 : 2));
  pass('L2 取数面并源：productChangeRows 走 rowPathRe(、pathHits 走 pathHitRe(（与 OPENED 同翻）',
    /rowPathRe\(/.test(bytes[REL_EXACT]) === OPENED &&
    /pathHitRe\(/.test(bytes[REL_EXACT]) === OPENED);
  pass('L2 --check 侧执行者挂口：checkReviewBlocksReplay 在位且被 checkExact 调用（与 OPENED 同翻）',
    (/function checkReviewBlocksReplay\(/.test(bytes[REL_EXACT]) &&
      /checkReviewBlocksReplay\(md, exactEarly, fails\)/.test(bytes[REL_EXACT])) === OPENED);
  pass('L2 审核标准「不可 apply／无行号＝审红」句与 OPENED 同笔',
    got.auditHunkRed === OPENED);
  pass('L2 tokenInSrc 仍留给非 hunk 表格行：两态都须在盘（与开刀清单同口径）',
    got.tokenKept === true);
  pass('L2 版本门（共用件在场才硬查）：21h 取数面含闸面件、21g 不追溯',
    rd === null
      ? got.gatePrefixNarrowOld === true && got.gatePrefixWide === false
      : got.gatePrefixWide === true && got.gatePrefixNarrowOld === true && got.lineAnchorOff21g === true);
  pass('L2 方案 §精确实现 至少 5 个取数块，且逐块对开刀父真打得进（两态同判据）',
    got.planReplay.n >= 5 && got.planReplay.bad === 0);
  if (got.planReplay.bad) fails.push('开刀父原例 '+got.planReplay.first);
  const pinned=rd && rd.planRef(bytes[REL_PLAN]);
  const known=pinned && gitAt(productGitRoot(ROOT),['rev-parse','--verify',pinned+'^{commit}']);
  pass('历史方案短钉解析到产品真实对象，缺失提交不得由活树文件冒充',
    !!known && known.status===0 && pinned!=='HEAD' && rd.resolveRef(pinned,ROOT)===known.stdout.trim()
    && rd.headBlob(REL_SHARED,ROOT,'0'.repeat(40))===null);

  /* ── APPLY-PARENT-DRIFT（11-02）：刀父与现 HEAD 漂移的整件写盘对账 ── */
  pass('锚：本件自持判据面（regression/local/cut-hunk-apply.cjs 读得到共用件、落刀 CLI 与 run.cjs 注册面三件）',
    REL_SHARED === 'scripts/lib/tenonrail-plan-review-diff.cjs'
      && REL_APPLY === 'scripts/tenonrail-plan-apply.cjs'
      && REL_RUN === 'regression/run.cjs'
      && /require\('\.\/local\/cut-hunk-apply\.cjs'\)/.test(String(bytes[REL_RUN] || '')));
  pass('L2 刀父对账只此一家：function checkParentDrift( 定义在共用件、CLI 转调（§4.2-634）',
    got.driftFnOnShared && /rd\.checkParentDrift\(/.test(bytes[REL_APPLY]));
  pass('L2 对账在逐块重放之前，且 --check 与 --apply 同一条路（run() 里只有一个调用点，位置先于 replayBlockToHead）',
    got.driftCalledBeforeReplay === true && (bytes[REL_APPLY].match(/checkParentDrift\(/g) || []).length === 1);
  pass('L2 红必退 2：exit 2 从 run() 传到一个出口，不许只 WARN',
    got.driftExits2 === true);
  pass('L2 整件写盘形状不动：writeBlockFile(abs, rp.result) 仍在位（要改成往工作区打补丁须主窗上送主人裁）',
    got.wholeFileWriteKept === true);
  pass('L2 红行点名到件与增删行数，并分「漂在 hunk 内＝重钉块／漂在 hunk 外＝改钉即可／区间未知」',
    got.driftNumstatPerFile === true && got.driftNamesWhere === true && got.driftNamesPinLines === true);
  pass('L2 反锁：对账不得退化成"只比 pin 与 HEAD 相等就放过"（--numstat 必须在体内，禁字面 if (ref === head) 不许出现）',
    !/if \(ref === head\)/.test(got.driftBody) && /'--numstat'/.test(got.driftBody));
  pass('L2 反锁：对账函数不得自己动工作区（不得调 writeBlockFile／applyPatchFile，那是落刀面的手）',
    !/writeBlockFile|applyPatchFile|fs\.writeFileSync/.test(got.driftBody));
  const gold = driftGoldPath();
  pass('L2 金路径（真仓真提交，非夹具）：钉到"同件被后一笔改过"的祖先 ⇒ 必红并报行数；同一块钉现 HEAD ⇒ 必绿',
    gold.skipped === true || (gold.redWhenDrifted === true && gold.greenWhenRepinned === true));
  const twoPins = driftTwoPins();
  pass('L2 两枚钉不一致必红并点名行号（现网形：同一枚钉写成短号与长号＝不算不一致）',
    twoPins.skipped === true || (twoPins.diffRed === true && twoPins.sameOk === true));

  pass('L2 vm 主反锁：@@ 行数判据真跑，声明数不符须判红',
    rd !== null
      ? rd.blockHeader('--- a/x.cjs\n+++ b/x.cjs\n@@ -1,9 +1,9 @@\n-a\n+b\n').countsOk === false
      : LOOK.blockHeader('--- a/x.cjs\n+++ b/x.cjs\n@@ -1,1 +1,1 @@\n-a\n+b\n').kind === 'unified');

  pass('L2 反锁：不许另开第二份行锚闸、也不许自写 patch 解析（§4.2-634）',
    !/function checkHunkLine\s*\(/.test(bytes[REL_EXACT]) &&
      !/function parsePatch\s*\(/.test(String(bytes[REL_SHARED] || '') + bytes[REL_GUARD] + bytes[REL_EXACT]));
  pass('L2 反锁：hunk 行的落地核不得退回「整文件 indexOf(tok) 是唯一判据」',
    !/function checkHunkApplied[\s\S]{0,400}indexOf\(tok\)/.test(bytes[REL_GUARD]));
  pass('L2 导出名仍可转调',
    typeof require('../../scripts/lib/tenonrail-plan-exact.cjs').checkExact === 'function');

  return { ok: fails.length === 0, fails: fails, lines: passed.concat(fails.map(function (f) { return '[FAIL] ' + f; })) };
}

module.exports = {
  id: 'cut-hunk-apply',
  name: 'cut-hunk-apply',
  run: run,
  cutHunkApply: cutHunkApply,
  OPENED: OPENED,
};
