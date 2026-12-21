#!/usr/bin/env node
'use strict';
/**
 * 发版收尾自动提交（2026-11-11：「发版与提交绑定，防止留债」）
 *
 * 病灶：发版会持续产出「读数件」——page-build 的 build_id/镜像数、clean 报告、
 *   版本清单 baseline、keepset……它们每次发版都变，但没人提交，于是工作区常年挂着
 *   十几件脏文件。更糟的是这些件里混着**真正的产品改动**（download/、share/ 改完忘了提交），
 *   而旧的产品面判定只认 content/api/includes/android，把它们判成「没动产品」，一路放行。
 *
 * 本件只做一件事：**发版链跑完之后，把「这一轮该入库的东西」按白名单点名提交**。
 *   默认干跑（只打印），`--apply` 才真提交；deploy-orchestrator 在 pipeline ok 后调用。
 *
 * 四条硬边界（比「全提交」安全得多）：
 *   1. 只提**已跟踪**文件的 M/D；未跟踪的新件一律不动（别窗的新稿不能被顺手带进来）；
 *   2. 白名单：产品面（scripts/lib/tenonrail-product-surface.cjs）＋ scripts/ ＋ regression/
 *      ——但 scripts/regression 只收「本轮起跑后写过的」（--since），别窗在途件一律不动。
 *      ＋ 反证与册（docs/wip/_int/_*counterproof*.cjs、_counterproof-ledger.json）；
 *      其余 docs/、.workbuddy/、tools/、.tmp* 一个字节都不碰；
 *   3. 幻影件（内容与索引逐字节相同、只是 stat 陈旧）不进提交——它们没有内容变化，
 *      混进去只会让「这笔提交到底改了什么」变得不可读；
 *   4. 点名入库机核本批暂存及 blob，不占用别窗的已暂存路径；本批缺件即报红。
 *
 * 用法：
 *   node scripts/tenonrail-release-commit.cjs                干跑，打印会提交什么
 *   --apply 只接终态页面凭据或升号产生端计划，由上游调用
 *   node scripts/tenonrail-release-commit.cjs --json         机器可读
 *   node scripts/tenonrail-release-commit.cjs --rev=1794... --preset=ota_fast
 *
 * 退出码：0 已提交/无需提交；1 校验红（已停手）；2 前置不满足。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
/* 2026-11-23（接缝普查）：本件要读 git／要提交，一律打**主仓**——隔离发版的快照是目录拷贝、不是 git 仓库，
   在快照里跑 git 会静默返回空串（`assert-syntax-changed` 就吃过这个亏）。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');
const surface = require('./lib/tenonrail-product-surface.cjs');

const ALLOW_EXTRA = ['scripts/', 'regression/'];
/* 2026-11-22：发版起跑时刻（ms）。mtime 晚于它的件视为「在飞」，不进自动提交。 */
const RELEASE_T0 = (function () {
  const raw = Number(process.env.TENONRAIL_RELEASE_T0 || 0);
  if (Number.isFinite(raw) && raw > 0) return raw;
  try {
    const st = require('./lib/tenonrail-deploy-state.cjs').readState();
    const iso = st && (st.startedAt || st.at || '');
    const t = iso ? Date.parse(iso) : 0;
    if (Number.isFinite(t) && t > 0) return t;
  } catch (e) { /* 账读不到，走下面的告警 */ }
  /* 2026-11-29：T0 取不到不再静默"不过滤"（那是外部在飞改动被收口吞进快照的口子）。
     显式告警留痕；调用方（发版链）已把 T0 贯穿进程树，正常路径不会走到这里。 */
  if (process.env.TENONRAIL_DEPLOY_DAEMON === '1' || process.env.TENONRAIL_RELEASE_CHILD === '1') {
    console.error('[release-commit][警告] 未取到发版起跑时刻 T0——在飞改动闸未生效；'
      + '正常发版不应出现，检查 TENONRAIL_RELEASE_T0 是否从 release-auto 透传');
  }
  return 0;
})();
const DENY = ['docs/', '.workbuddy/', 'tools/', '.tmp', 'app/mobile/', 'mobile/www/',
  /* 2026-11-22：heal-loop 每轮重写的修复能力账，不是产品/脚本，不进发版收口——
     否则 preflight 的「产品件收口」每轮选它、tenonrail-commit 提交过不了钩，白卡一条。 */
  'regression/manifests/red-repair-capability.json'];
const DOC_ALLOW = [
  /^docs\/wip\/_int\/_[^/]*counterproof[^/]*\.cjs$/,
  /^docs\/wip\/_int\/_counterproof-ledger\.json$/,
  /* 2026-11-12：发版运行账与网络账。这两份是**机器每轮追加**的读数（每轮一行），
     不提交就永久挂在工作区里，而且「这轮为什么慢/重试了几次」只有它记得。
     过去每轮都要人手提一次；既然是自动追加的，就由自动提交来收。 */
  /^docs\/plan-exec\/发布记录\/[^/]+\.jsonl$/,
];

/* 发版链自己写盘并 add 的件。两处死锁（60022e6da/6bc37156c）都围绕这份白名单。 */
/* 本链自己写的账：这些件留在暂存面不算"别人的面"，可以接着提交。
   2026-11-23 补全（实测挡了 preflight 两次）：`regression/domains/page-build.json` 是 page-build 的账、
   `ci-clean-smoke.snapshot.json`／`ship-concurrent.json`／`red-repair-capability.json` 也是链上产物——
   它们回写主树后如果正躺在暂存面，preflight 的收口会把自己写的账当成"别人的面"而拒提交。

   2026-11-23 夜（主人问「这个情况就没有机器来管吗」）：**不再逐个列文件名**——列一个漏一个，
   今天已经因此挡了两次。改成**按目录判**：`regression/manifests/**`、`regression/domains/**`
   是"账区"（只由工具写，人不手写：59 个 json ＋ 3 个数据模块 ＋ 1 个 README），
   这两个目录下的件一律算链上产物；判据区 `regression/local/**` 仍是"人不该留半成品"的 foreign。 */
const CHAIN_OWNED = /^(regression\/(manifests|domains)\/|regression\/local\/(\.migrate-neg\.json|virus-stamp\.txt)$)/;

function git(args, opts) {
  const o = opts || {};
  return spawnSync('git', ['-c', 'core.quotepath=false'].concat(args), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    /* input 必须透传：`git commit -F -` 靠 stdin 收提交信息，不透传就是空消息，
       报的错还是「Aborting commit due to empty commit message」——本轮第一次跑就踩到了。 */
    input: o.input,
    env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0' }),
  });
}
function out(r) {
  return String((r && r.stdout) || '').split(/\r?\n/).map(function (l) {
    const t = l.trim();
    return t.length > 1 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"' ? t.slice(1, -1) : t;
  }).join('\n').trim();
}
function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function norm(rel) { return surface.normRel(rel); }

/**
 * 纯判据：暂存面两处自锁（60022e6da / 6bc37156c）收在一处，供 ship-machine 套件回归锁住。
 *   - foreign：暂存面里非本链产物 —— 非空 ⇒ **自动撤出暂存**（内容留盘）后继续收口（2026-11-24；原先是 exit 2 整笔拒）
 *   - chainStaged：本链产物并进 want —— 不并就会被算成 extra ⇒ 死锁第二半
 *   - extra/missing：并 want 之后的最终集合差 —— 非空 ⇒ 停手
 * 只吃文本，不碰 git、不碰盘，可在任意时刻测正反两面。
 */
function judgeStaged(stagedBeforeText, candPaths, nowStagedText) {
  const before = String(stagedBeforeText || '').split(/\r?\n/).map(function (x) { return x.trim(); })
    .filter(Boolean);
  const foreign = before.filter(function (p) { return !CHAIN_OWNED.test(p); });
  const nowStaged = String(nowStagedText || '').split(/\r?\n/).filter(Boolean).map(norm);
  let want = (candPaths || []).map(norm);
  const chainStaged = nowStaged.filter(function (p) { return want.indexOf(p) < 0 && CHAIN_OWNED.test(p); });
  want = want.concat(chainStaged);
  const extra = nowStaged.filter(function (p) { return want.indexOf(p) < 0; });
  const missing = want.filter(function (p) { return nowStaged.indexOf(p) < 0; });
  return { foreign: foreign, chainStaged: chainStaged, want: want, extra: extra, missing: missing, nowStaged: nowStaged };
}

/** 已跟踪、非未跟踪、非删除以外的候选（M/D 都算，A 不算——新件不进自动提交） */
function redCleanReason(rel) {
  const p = norm(rel);
  if (p !== 'regression/manifests/ci-clean-smoke.json') return '';
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch (e) {
    return 'clean 报告读不到，不入库';
  }
  const n = j && Array.isArray(j.fail) ? j.fail.length : 0;
  if (n > 0) return '红报告 fail=' + n + '，不入库';
  return '';
}

/* 2026-11-24（实测反复咬人）：`regression/local/virus-stamp.txt` 是 preflight 自己 --bump 写出来的
   运行产物，写完 mtime 必然晚于本轮起跑时刻 ⇒ 被下面的 mtime 边界当成「在飞改动」跳过，
   于是时钟自愈永远提交不进去，每一轮都要人先 bump+提交再发版。运行产物必须放行。 */
const RUNTIME_ARTIFACTS = [
  'regression/local/virus-stamp.txt',
];
function isRuntimeArtifact(rel) {
  const r = String(rel || '').replace(/\\/g, '/');
  return RUNTIME_ARTIFACTS.indexOf(r) >= 0;
}

/* 2026-11-26 主人令「固定账本不算脏件，账都进机器记忆馆」：
   这些是每轮重写、带 at 时间戳的**运行产物**，不是人改的产品/脚本。
   过去它们被发版收口当成脏件提交（今晚9件里8件是它们，白耗219秒），
   而且 git 里只留了一堆无历史价值的快照。正路：不进收口候选、不算脏件——
   它们的真相源是机器账本馆／在盘文件，不靠 git 版本化。
   注意：暂不取消 git 跟踪（内容还没全部收编进记忆馆，直接 untrack 会丢历史）——
   这一步是"发版视角不算脏"，"git status 视角不算脏"等收编完再做。 */
const FIXED_LEDGER = /^regression\/manifests\/(ci-clean-smoke\.snapshot(\.(ship|hygiene))?\.json|ship-concurrent\.json|red-lab\.jsonl|prevention-audit\.json)$/;
function isFixedLedger(rel) {
  return FIXED_LEDGER.test(String(rel || '').replace(/\\/g, '/'));
}

function olderThan(rel, sinceMs) {
  if (!sinceMs) return false;
  try { return fs.statSync(path.join(ROOT, rel)).mtimeMs < sinceMs; } catch (e) { return false; }
}

function select(opts) {
  const o = opts || {};
  const sinceMs = Number(o.sinceMs || 0);
  /* 2026-11-22：先刷索引，清掉「stat 缓存脏但内容已同步」的假脏件；
     否则发版链会把 clean 台账当脏件去提交、tenonrail-commit 报 nothing to commit。 */
  try { git(['update-index', '--refresh']); } catch (eRef) { void eRef; }
  const r = git(['status', '--porcelain', '-z', '--untracked-files=no']);
  const parts = String((r && r.stdout) || '').split('\u0000');
  const rows = [];
  let dataQualityError = '';
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (!rec || rec.length < 4) continue;
    const x = rec[0];
    const y = rec[1];
    const p = norm(rec.slice(3));
    /* 2026-11-22：假路径不许进选择器。A5 反证查到一条 len=3 的残片 `doc`
       （前 5 条都合规，一直被 slice(0,3) 的失败信息挡住）。路径解析出这种
       「无斜杠且过短」的串，只可能是 porcelain 记录被切坏；收口若拿它去提交，
       会提错件或漏件——比跑得慢严重。这里当场隔离，不参与 picked/deny。 */
    if (p.indexOf('/') < 0 && p.length < 5) {
      if (!dataQualityError) dataQualityError = 'porcelain 记录切出假路径：' + JSON.stringify(rec);
      continue;
    }
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') { i += 1; rows.push({ path: p, kind: 'R', staged: x !== ' ' }); continue; }
    if (x === '?' && y === '?') continue;
    rows.push({ path: p, kind: y === 'D' || x === 'D' ? 'D' : 'M', staged: x !== ' ' });
  }
  const picked = [];
  const skipped = [];
  rows.forEach(function (row) {
    /* 固定账先判（2026-11-26）：它是"永远不算脏件"，优先于 mtime 的"这次在飞不算"。
       顺序反了会把固定账记成 in-flight 临时豁免，审计口径误导。 */
    if (isFixedLedger(row.path)) { skipped.push({ path: row.path, why: 'fixed-ledger（运行账，不算脏件）' }); return; }
    const p = row.path;
    const docOk = DOC_ALLOW.some(function (re) { return re.test(p); });
    if (!docOk && DENY.some(function (d) { return p.indexOf(d) === 0; })) { skipped.push({ path: p, why: 'deny' }); return; }
    /* 2026-11-22 mtime 边界：**在飞的改动不进自动提交**。
       「别在发版时改产品」这条人的纪律，改成「机器不会提 mtime 晚于本轮起跑时刻的件」。
       起跑时刻取 TENONRAIL_RELEASE_T0，退而取状态账；都取不到就不过滤（保持原行为）。
       这一条是「下线发版互斥」的前提：没有它，下线互斥＝发版会把别人正在写的半成品发出去。 */
    if (RELEASE_T0 > 0) {
      let mt = 0;
      try { mt = fs.statSync(path.join(ROOT, row.path)).mtimeMs; } catch (eMt) { mt = 0; }
      if (mt > RELEASE_T0 && !isRuntimeArtifact(row.path)) { skipped.push({ path: row.path, why: 'in-flight' }); return; }
    }
    if (!docOk && !surface.isProductFile(p) && !ALLOW_EXTRA.some(function (a) { return p.indexOf(a) === 0; })) {
      skipped.push({ path: p, why: 'not-in-allowlist' });
      return;
    }
    if (row.kind === 'R') { skipped.push({ path: p, why: 'rename' }); return; }
    /* 2026-11-20：别窗在途件不许替它提交。scripts/ 与 regression/ 在白名单里，
       但「白名单内」不等于「这一轮写的」——临窗正在改的脚本 mtime 早于本轮起跑，
       发版成功后把它一起提交，等于替人做了半个决定（而且可能是半成品）。
       规矩：只有本轮起跑之后被写过的（或本链产物）才进自动提交。
       宁可漏提交留在工作树，不可误提交别人的半截改动。 */
    if (!docOk && sinceMs && !CHAIN_OWNED.test(p)
      && (p.indexOf('scripts/') === 0 || p.indexOf('regression/') === 0)
      && olderThan(p, sinceMs)) {
      skipped.push({ path: p, why: 'other-window-edit（本轮起跑前改的，不替别窗提交）' });
      return;
    }
    /* 2026-11-24（主人问「上一轮挡发版的 4 条做机器级防红了吗」）：
       别窗的**稿**（`docs/wip/_drafts/*`、`_claims-*`）永不由发版链代提交——
       那半截稿一旦被卷进收口，pre-commit 的「手改稿」闸会拒整笔提交（实测挡过一次）。 */
    if (/^docs\/wip\/(_drafts\/|_claims-)/.test(p)) {
      skipped.push({ path: p, why: 'other-window-draft（稿不由发版链代提交）' });
      return;
    }
    const red = redCleanReason(p);
    if (red) { skipped.push({ path: p, why: red }); return; }
    picked.push(row);
  });
  return { picked: picked, skipped: skipped };
}

/* Git 的 stat 候选可能在 add 后归一到 HEAD，例如运行产物只有行尾或属性不同。 */
function runtimeAlreadyCommitted(rel) {
  if (!isRuntimeArtifact(rel)) return false;
  const headBlob = git(['rev-parse', '--verify', 'HEAD:' + rel]);
  const indexClean = git(['diff', '--cached', '--quiet', '--', rel]);
  const diskBlob = git(['hash-object', '--path=' + rel, '--', rel]);
  return headBlob.status === 0 && indexClean.status === 0 && diskBlob.status === 0
    && out(headBlob) === out(diskBlob);
}

function phantomsOf(paths) {
  const set = {};
  try {
    const h = require('./tenonrail-git-hygiene.cjs');
    const cls = h.classify();
    (cls.phantom || []).forEach(function (p) { set[norm(p)] = 1; });
  } catch (e) { void e; }
  const res = {};
  paths.forEach(function (p) { if (set[norm(p)] === 1 || runtimeAlreadyCommitted(p)) res[norm(p)] = 1; });
  return res;
}

function crInBlob(rel) {
  const r = spawnSync('git', ['show', ':' + rel], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  if (!r || r.status !== 0) return null;
  return Buffer.isBuffer(r.stdout) ? r.stdout.indexOf(13) >= 0 : false;
}

// 发版收尾的待入库件必须已经由这一轮产生。产品与机器源码不由收尾代提。
function terminalSelection(root, proof) {
  if (!proof || !/^[0-9a-f]{40}$/.test(proof.head || '') || !proof.runId) throw Error('发版收尾缺冻结身份');
  const rel = 'regression/domains/page-build.json';
  if (!proof.page) return {picked: [], skipped: []};
  const {atHead} = require('./tenonrail-island-onboard.cjs');
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const target = path.join(root, rel);
  const text = fs.readFileSync(target, 'utf8');
  const actual = require('node:crypto').createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
  const page = JSON.parse(text);
  if (actual !== proof.page || page.source_commit !== proof.head) throw Error('主仓页面回执与本轮快照实物不符');
  if (atHead(root,target,text)) return {picked:[], skipped:[]};
  const last = ledger.lastFor(ledger.readLedger(root), rel);
  if (!last || last.machine !== 'tenonrail-ship-read-snapshot' || last.hash !== ledger.hashOfFile(root,rel) ||
      last.releaseRun !== proof.runId || last.sourceHead !== proof.head || last.sourceDigest !== proof.page) {
    throw Error('页面回执缺少与本轮实物相符的回写凭据');
  }
  return {picked:[{path:rel,kind:'M'}],skipped:[]};
}

function commitTerminal(root, proof, labels = []) {
  const encoded = Buffer.from(JSON.stringify(proof), 'utf8').toString('base64url');
  return spawnSync(process.execPath, ['scripts/tenonrail-release-commit.cjs', '--apply', '--json', '--terminal=' + encoded, ...labels], {
    cwd:root, env:require('./tenonrail-island-onboard.cjs').gitTargetEnv(),
    encoding:'utf8', windowsHide:true, maxBuffer:8 * 1024 * 1024,
  });
}

function verifyTerminalIndex(root, encoded) {
  const proof=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));
  const rows=terminalSelection(root,proof).picked;
  const {gitAt}=require('./tenonrail-island-onboard.cjs');
  const git=args=>{const r=require('child_process').spawnSync('git',args,{cwd:root,encoding:'utf8'});if(r.status!==0)throw Error('终态归档索引不可读');return r.stdout;};
  const staged=git(['diff','--cached','--name-only','-z','HEAD','--']).split('\0').filter(Boolean);
  if(rows.length!==1 || staged.length!==1 || rows[0].path!==staged[0])throw Error('终态归档仅接受本轮点名的页面输出');
  const blob=git(['show',':'+staged[0]]);
  const digest=require('crypto').createHash('sha256').update(blob.replace(/\r\n/g,'\n')).digest('hex');
  const entry=git(['ls-files','--stage','--',staged[0]]).match(/^(\d+) [0-9a-f]+ 0\t/);
  const tree=gitAt(root,['ls-tree','HEAD','--',staged[0]]);
  if(digest!==proof.page || !entry || tree.status!==0 || !tree.stdout.startsWith(entry[1]+' '))throw Error('终态归档的实际暂存内容或文件模式已变');
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const asJson = argv.indexOf('--json') >= 0;
  const rev = argVal(argv, 'rev');
  const preset = argVal(argv, 'preset');

  const sinceArg = argVal(argv, 'since');
  const sinceMs = sinceArg ? (Date.parse(sinceArg) || 0) : 0;
  // The shell producer has an exact write plan. Its own mtime can be later than the fixed release start.
  let selectedShell = null;
  const shellSide = process.env.TENONRAIL_SHELL_RELEASE_SIDE || 'machine';
  const shellVersion = require('./lib/tenonrail-shell-version.cjs');
  if (preset === 'shell-bump') {
    try {
      const scope = shellVersion.releaseShellScope(ROOT);
      const side = scope.sides?.[shellSide] || (!scope.sides && shellSide === 'machine' ? scope : null);
      if (!side) throw Error('升号入库仓库不在本轮产生端计划');
      selectedShell = {...side,transactionId:scope.transactionId};
    }
    catch (error) { console.error('[release-commit] '+error.message); process.exit(2); }
  }
  const terminal = argv.find(arg=>arg.startsWith('--terminal='));
  if (terminal && selectedShell) {
    console.error('[release-commit] 升号与终态页面由不同产生端逐笔入库');
    process.exit(2);
  }
  if (apply && !terminal && !selectedShell) {
    console.error('[release-commit] 发版入库缺本轮点名产物凭据，让实际产生端入库');
    process.exit(7);
  }
  let exact = null;
  if (terminal !== undefined) {
    try { exact = terminalSelection(ROOT,JSON.parse(Buffer.from(terminal.slice(11),'base64url').toString('utf8'))); }
    catch (error) { console.error('[release-commit] '+error.message); process.exit(2); }
  }
  const sel = exact || (selectedShell ? {picked:(selectedShell.commit ? [] : selectedShell.members).map(path=>({path,kind:'M'})),skipped:[]} : select({sinceMs}));
  const ph = (selectedShell || exact) ? {} : phantomsOf(sel.picked.map(function (r) { return r.path; }));
  let cand = sel.picked.filter(function (r) { return !ph[norm(r.path)]; });
  const phantomList = sel.picked.filter(function (r) { return ph[norm(r.path)]; }).map(function (r) { return r.path; });

  if (!cand.length) {
    /* 空候选也要带 dryRun 标记：反证靠它判「这确实是干跑」，缺了会被当成「跑了但没说清楚」。
       语义上「没东西可提交」也是干跑的一种结果，不该是第三种形态。 */
    const emptyPayload = { ok: true, committed: 0, candidates: [], phantom: phantomList, skipped: sel.skipped };
    if (!apply) emptyPayload.dryRun = true;
    if (asJson) process.stdout.write(JSON.stringify(emptyPayload, null, 2) + '\n');
    else console.log('[release-commit] 没有需要提交的件（幻影 ' + phantomList.length + ' 件已跳过）');
    process.exit(0);
  }

  if (!apply) {
    if (asJson) process.stdout.write(JSON.stringify({ ok: true, dryRun: true, candidates: cand.map(function (r) { return r.path; }), phantom: phantomList, skipped: sel.skipped }, null, 2) + '\n');
    else {
      console.log('[release-commit] 干跑：将提交 ' + cand.length + ' 件（幻影 ' + phantomList.length + ' 件跳过，白名单外 ' + sel.skipped.length + ' 件不动）');
      cand.forEach(function (r) { console.log('  ' + (r.kind === 'D' ? 'D ' : 'M ') + r.path); });
      console.log('[release-commit] 要落盘加 --apply');
    }
    process.exit(0);
  }

  // 点名入库机拥有本批暂存与失败清理。这里不预占共享索引，也不撤出别窗的路径。
  const want = Array.from(new Set(cand.map(row => row.path)));
  const lines = [];
  lines.push('release: ' + (rev ? 'OTA ' + rev + ' ' : '') + '自动提交 ' + want.length + ' 件' + (preset ? '（' + preset + '）' : ''));
  lines.push('');
  lines.push('由 scripts/tenonrail-release-commit.cjs 在发版链收尾自动执行（deploy-orchestrator 调用）。');
  lines.push(exact ? '本轮冻结页面实物与来源、内容、暂存身份相符。' : '只交升号产生端核准的路径。');
  if (phantomList.length) {
    lines.push('');
    lines.push('跳过幻影件 ' + phantomList.length + ' 件（内容与索引逐字节相同，只是 stat 缓存陈旧）：');
    phantomList.slice(0, 8).forEach(function (p) { lines.push('- ' + p); });
  }
  lines.push('');
  lines.push('本轮入库：');
  want.forEach(function (p) { lines.push('- ' + p); });

  const msgPath = path.join(ROOT, '.workbuddy', 'tmp', 'release-commit-msg.txt');
  try {
    fs.mkdirSync(path.dirname(msgPath), { recursive: true });
    fs.writeFileSync(msgPath, lines.join('\n') + '\n', 'utf8');
  } catch (eMsg) {
    console.error('[release-commit] 写提交信息失败');
    process.exit(1);
  }
  /* 2026-12-05：自证命令跟随施工口登记，不再硬编码 node --check。
     病灶：升号写死位含 regression/local/iron-rules.cjs，施工口对该路径登记的是
     `node regression/run.cjs local --only=iron-rules`（跑套件，不是语法检查）。旧的
     `--cmd=node --check` 与登记参数不一致，verify 退 2 ⇒ 升号提交未回读 ⇒ 发版拒绝。
     正路：向 edit-guard 取 suggestVerify 的登记命令，机器件/套件件各按各自的登记自证。 */
  const editGuard = require('./lib/tenonrail-edit-guard.cjs');
  want.forEach(function (p) {
    if (/\.(cjs|js|mjs)$/i.test(p)) {
      const plan = editGuard.suggestVerify(p, { root: ROOT });
      let eg;
      const split = selectedShell && shellSide==='machine' && p==='regression/local/iron-rules.cjs';
      const inputs = split && shellVersion.prepareShellRuleInputs(ROOT,selectedShell.transactionId);
      try {
        eg = spawnSync(process.execPath, [
        'scripts/lib/tenonrail-edit-guard.cjs',
        '--verify',
        '--paths=' + p,
        '--cmd=' + plan.cmd,
        ], { cwd: ROOT, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: 600000,
          env: inputs ? {...process.env,TENONRAIL_PROJECT_HOME:inputs.dir} : process.env });
      } finally {
        if (inputs) inputs.close();
      }
      if (!eg || eg.status !== 0) {
        const output = [eg?.stderr,eg?.stdout,eg?.error?.message].filter(Boolean).join('\n');
        const lines = output.split(/\r?\n/);
        const reds = lines.filter(line=>/\[FAIL\]|Error:|^\[regression\].*(?:CRASH|FAIL|错误)|ENOTFOUND|EACCES|EPERM|ENOENT/.test(line));
        const detail = require('./lib/tenonrail-redact.cjs').redact(
          (reds.length ? reds.slice(0,4).join(' | ') : lines.filter(Boolean).slice(-6).join(' | '))).slice(0,1100);
        console.error('[release-commit] 施工口自证未绿：' + p + '（' + plan.cmd + '） '+detail);
        process.exit(1);
      }
    }
  });
  const cargs = ['scripts/tenonrail-commit.cjs', '--apply', '--message-file=' + msgPath];
  const needDoc = want.some(function (p) {
    return p.indexOf('docs/') === 0 || /\.md$/i.test(p);
  });
  if (needDoc) cargs.push('--allow-doc');
  if (cand.some(row => row.kind === 'D')) cargs.push('--delete');
  want.forEach(function (p) { cargs.push('--file=' + p); });
  if (selectedShell) {
    try { require('./lib/tenonrail-shell-version.cjs').releaseShellScope(ROOT); }
    catch (error) { console.error('[release-commit] '+error.message); process.exit(2); }
  }
  const commitRoot = selectedShell && shellSide === 'product' ? shellVersion.shellProductRoot(ROOT) : ROOT;
  const {gitAt} = require('./lib/tenonrail-project-git.cjs');
  const before = out(gitAt(commitRoot, ['rev-parse', '--verify', 'HEAD']));
  if (!/^[a-f0-9]{40}$/.test(before)) {
    console.error('[release-commit] 无法读取目标仓提交前身份');
    process.exit(1);
  }
  const r = spawnSync(process.execPath, cargs, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    /* 2026-11-22：发版链自己的收口提交必须过「发版互斥」——否则 preflight 自己拦自己
       （tenonrail-deploy-commit-guard 拦「碰发版面 + 发版在跑」，而这次提交正属于发版链）。
       旁路只给 release-commit 的子进程，不外泄。 */
    env: Object.assign({}, process.env, {
      TENONRAIL_DEPLOY_COMMIT_DURING_SHIP: '1',
      TENONRAIL_COMMIT_AUTHORITY: 'release-ship',
      TENONRAIL_SHELL_VERSION_TX: selectedShell ? selectedShell.transactionId : '',
      TENONRAIL_SHELL_RELEASE_SIDE: selectedShell ? shellSide : '',
      /* 2026-11-26：发版收口会提交由工具 --write 重生成的派生账（sweep-hosts 等），
         源（attach 点）早在上次提交里、不在本笔——派生笔 guard 对"人手改派生表"的禁令
         在这里会误伤。旗标只对 release-commit 子进程生效，放行并留痕，不外泄。 */
      TENONRAIL_DERIVED_AUTO: '1',
      ...(exact ? {TENONRAIL_TERMINAL_PAGE_PROOF:terminal.slice(11)} : {}),
    }),
  });
  if (!r || r.status !== 0) {
    console.error('[release-commit] tenonrail-commit 失败：' + String((r && (r.stderr || r.stdout)) || '').slice(0, 300));
    process.exit(1);
  }
  if (exact && terminalSelection(ROOT,JSON.parse(Buffer.from(terminal.slice(11),'base64url').toString('utf8'))).picked.length) {
    console.error('[release-commit] 终态页面实物未入 Git');process.exit(1);
  }
  const after = out(gitAt(commitRoot, ['rev-parse', '--verify', 'HEAD']));
  if (!/^[a-f0-9]{40}$/.test(after)) {
    console.error('[release-commit] 无法读取目标仓提交后身份');
    process.exit(1);
  }
  const files = before === after ? [] : String(gitAt(commitRoot,
    ['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', after]).stdout || '')
    .split('\0').filter(rel => want.includes(rel));
  const sha = files.length ? after.slice(0, 9) : '';
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, committed: files.length, sha, files, phantom: phantomList }, null, 2) + '\n');
  else console.log('[release-commit] ' + (files.length ? '已提交 ' + sha + '（' + files.length + ' 件）' : '点名产物无新增提交'));
  process.exit(0);
}

/** 收敛自证（2026-11-26）：模拟一次瞬时竞态——候选 [a,b]，首轮暂存只有 a（缺 b），
 *  补 add b 后第二轮齐。证明 judgeStaged 的 missing/extra 能被有限轮消化（不是纸面循环）。 */
function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const cand = ['regression/manifests/a.json', 'scripts/tenonrail-b.cjs'];
  const r1 = judgeStaged('', cand, 'regression/manifests/a.json');
  add('首轮识别缺件（竞态现场）', r1.missing.length === 1 && /tenonrail-b/.test(r1.missing[0]));
  const r2 = judgeStaged('', cand, cand.join('\n'));
  add('补加后收敛为齐（有限轮可消化）', r2.missing.length === 0 && r2.extra.length === 0);
  const r3 = judgeStaged('', cand, cand.concat('content/js/foreign.js').join('\n'));
  add('多出的外来件仍被识别（不放宽）', r3.extra.length === 1 && /foreign/.test(r3.extra[0]));
  /* 2026-11-26：固定运行账不算脏件（主人令）——正例6份全跳、反例产品件/判据件仍进。 */
  add('固定运行账不算脏件（6份全识别）',
    ['regression/manifests/ci-clean-smoke.snapshot.json', 'regression/manifests/ci-clean-smoke.snapshot.ship.json',
      'regression/manifests/ci-clean-smoke.snapshot.hygiene.json', 'regression/manifests/ship-concurrent.json',
      'regression/manifests/red-lab.jsonl', 'regression/manifests/prevention-audit.json'].every(isFixedLedger));
  add('固定账筛选不误伤产品/判据件',
    !isFixedLedger('content/js/a.js') && !isFixedLedger('regression/manifests/arch-parts.json')
      && !isFixedLedger('regression/local/ship-rail.cjs'));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { commitTerminal, terminalSelection, verifyTerminalIndex, select: select, redCleanReason: redCleanReason, judgeStaged: judgeStaged,
  CHAIN_OWNED: CHAIN_OWNED, selfCheck: selfCheck };

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  main();
}
