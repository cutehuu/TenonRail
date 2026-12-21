#!/usr/bin/env node
'use strict';
/**
 * 发版前自动收口（2026-11-12）
 *
 * 一句话：把发版链里「靠人记得先跑一下」的动作，全部收进一个步骤，按顺序自己跑。
 *
 * 为什么要有这一步：这条链已经稳到「八步全绿」，但每轮发版仍然会被人忘掉的三四件小事卡住——
 * 忘了提交产品件（时钟判红）、忘了 --bump（时钟判红）、忘了同步三镜像（mirror-sync 红）、
 * 忘了刷 clean 报告（ship_ready 红）、忘了灌数（maturity-ledger 红）、忘了重取 keepset（19 条红）。
 * 这些**都不是判断，是记账**。判断该红就红，记账不该让人记。
 *
 * 边界（这是这个脚本最重要的设计约束）：
 *   只做「不改变业务含义」的收口。凡是需要判断的（某个文件该归哪个域、某个 baseline 该不该升、
 *   某处代码是不是真 bug），一律不碰 —— 它们该红，红了由人定。
 *   所以这里的每个 healer 都只写两类东西：① 机器算出来的读数（clean 报告/keepset/灌数/时钟戳）；
 *   ② 把已跟踪的、白名单内的改动提交掉（tenonrail-release-commit 自己的四道边界原样生效）。
 *
 * 幂等：全绿时什么都不做，只打一行「无需收口」。可以随时单跑：
 *   node scripts/tenonrail-deploy-preflight.cjs            查看用法
 *   node scripts/tenonrail-deploy-preflight.cjs --dry-run  只报会做什么
 *   node scripts/tenonrail-deploy-preflight.cjs --apply --json  经发版编排授权执行
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
/* 2026-11-21：收口与复核都在主树做。继承发版只读快照会让「主树 run.cjs + 快照读盘」两轨混用，
   复核假红（docs-fallback-audit log=[]、queue-state Q67/Q68）从此而来。
   但快照窗判定（healSnapshotWindow）仍要用它们——先存一份再删，判定读 SNAP_ENV。 */
const SNAP_ENV = {
  read: process.env.TENONRAIL_SHIP_READ_ROOT,
  iso: process.env.TENONRAIL_SHIP_SNAPSHOT_ISO,
  head: process.env.TENONRAIL_SHIP_READ_HEAD,
  productHead: process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD,
};
// The CLI owns its process. Consumers of frozenSource and healMirror own theirs.
if (require.main === module) {
  delete process.env.TENONRAIL_SHIP_READ_ROOT;
  delete process.env.TENONRAIL_SHIP_SNAPSHOT_ISO;
  delete process.env.TENONRAIL_SHIP_READ_HEAD;
  delete process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD;
  delete process.env.TENONRAIL_SHIP_READ_GENERATED_SHA;
}
const ARGS = process.argv.slice(2);
const DRY = ARGS.indexOf('--dry-run') >= 0;
const JSON_OUT = ARGS.indexOf('--json') >= 0;

/* 「我在发版链里吗」：与 tenonrail-ship-ready.cjs 同一条判据（入口硬性要求，子步骤全继承）。
   §7.5 两套账：链内的 clean 证据由 qa_local 在快照树上出，preflight 不再跑 worktree clean。 */
function inShip() {
  return String(process.env.TENONRAIL_DEPLOY_DAEMON || '') === '1';
}

function run(cmd, args, opts) {
  const o = opts || {};
  const r = spawnSync(cmd, args, {
    cwd: o.cwd || ROOT,
    encoding: 'utf8',
    timeout: o.timeout || 900000,
    maxBuffer: 32 * 1024 * 1024,
    env: Object.assign({}, process.env, o.env || {}),
  });
  return {
    status: r.status == null ? 1 : r.status,
    stdout: String(r.stdout || ''),
    stderr: String(r.stderr || ''),
    tail: (String(r.stdout || '') + String(r.stderr || '')).trim().split(/\r?\n/).slice(-4).join(' | '),
  };
}
function node(args, opts) { return run(process.execPath, args, opts); }
function say(line) { if (!JSON_OUT) console.log(line); }

const report = [];

function frozenSource(root,snapshot,admitted) {
  const productHome=snapshot.productHead && snapshot.productHead!==snapshot.head
    ? require('./lib/tenonrail-paths.cjs').projectHome() : undefined;
  return require('./lib/tenonrail-ship-frozen-source.cjs').frozenSource(root, snapshot, admitted,
    require('./lib/tenonrail-product-surface.cjs'), require('./tenonrail-island-onboard.cjs').gitAt, productHome);
}

function sourceCommitWindow(frozen,action) {
  if (!frozen) return action();
  return record('source-ownership','冻结后的源侧提交','ok','本轮使用 '+frozen.head.slice(0,12)+'，主树各件留给实际产出端',0);
}

function record(id, title, status, detail, ms) {
  report.push({ id: id, title: title, status: status, detail: detail || '', ms: ms || 0 });
  const mark = status === 'ok' ? '无需' : (status === 'healed' ? '已收口' : (status === 'warn' ? '警告（不挡）' : '待人工'));
  say('[preflight] ' + (status === 'blocked' ? '! ' : '') + title + ' → ' + mark
    + (detail ? '：' + detail : ''));
  return report[report.length - 1];
}

/* ---------------- 0. 发版零件必须已入库（先于快照 / 全量体检） ---------------- */
function healRequiredTracked(frozen) {
  const started = Date.now();
  let lib;
  try { lib = require('./lib/tenonrail-ship-required-tracked.cjs'); } catch (e) {
    return record('required-tracked', '发版零件入库', 'blocked', String(e && e.message || e), Date.now() - started);
  }
  const chk = lib.check(frozen ? frozen.root : ROOT,frozen?.head);
  if (chk.ok) {
    return record('required-tracked', '发版零件入库', 'ok', lib.summary(chk), Date.now() - started);
  }
  if (DRY || frozen) {
    return record('required-tracked', '发版零件入库', 'blocked',
      (frozen ? '冻结版本缺件：' : '干跑：') + lib.summary(chk), Date.now() - started);
  }
  const h = lib.heal({
    root: ROOT,
    allowDuringShip: process.env.TENONRAIL_DEPLOY_DAEMON === '1' || process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1',
    message: 'machine: 发版零件入库（防快照假红）',
  });
  if (!h.ok) {
    return record('required-tracked', '发版零件入库', 'blocked', h.why || lib.summary(chk), Date.now() - started);
  }
  return record('required-tracked', '发版零件入库', 'healed',
    (h.sha || '') + ' ' + (h.committed || []).length + ' 件', Date.now() - started);
}

/* ---------------- 0b. 发版窗快照父 SHA ---------------- */
function healSnapshotWindow() {
  const started = Date.now();
  /* 第三段：回归读 worktree 快照时，主树 HEAD 漂移不拦发版窗 */
  if (SNAP_ENV.iso === '1' && SNAP_ENV.head) {
    const h = String(SNAP_ENV.head);
    return record('snapshot-window', '发版窗快照父 SHA', 'ok',
      '窗内回归读快照 ' + h.slice(0, 12) + '（主树可改/入库/修机器）', Date.now() - started);
  }
  const snap = require('./lib/tenonrail-ship-snapshot.cjs');
  const j = snap.judgeWindowHead({ allowDrift: false });
  if (j.skip) return record('snapshot-window', '发版窗快照父 SHA', 'ok', '无运行账', Date.now() - started);
  if (j.ok) {
    const d = j.drift ? '（已环境放行漂移）' : '';
    return record('snapshot-window', '发版窗快照父 SHA', 'ok', j.startHead.slice(0, 12) + '＝当前 HEAD' + d, Date.now() - started);
  }
  /* 隔离模式：本轮发的是收口后钉的快照，主树 HEAD 漂移只影响下一轮，不拦本轮。 */
  if (String(process.env.TENONRAIL_DEPLOY_ISOLATED || '') !== '0' && j.startHead) {
    return record('snapshot-window', '发版窗快照父 SHA', 'ok',
      '隔离模式按快照发（' + String(j.startHead).slice(0, 12) + '→' + String(j.curHead || '').slice(0, 12)
      + '，主树漂移只进下一轮）', Date.now() - started);
  }
  return record('snapshot-window', '发版窗快照父 SHA', 'blocked', j.why || '', Date.now() - started);
}

/* ---------------- 1. 已跟踪脏件收口 ---------------- */
/**
 * 发版前工作区常有「改完忘了提交」的产品件。它们会让发版时钟判红（产品提交晚于病毒库），
 * 也会让「发出去的东西」和仓库不一致。tenonrail-release-commit 已经有四道硬边界
 * （只提已跟踪、只提白名单、幻影件跳过、暂存集逐字回核），直接复用它比另写一套安全。
 */
/**
 * 灰区脏件：不走 IDE 钩，preflight 自己走 edit-tail 收口（与 release-commit 互补）。
 */
function healGrayTail() {
  const started = Date.now();
  let tail;
  try { tail = require('./lib/tenonrail-edit-tail.cjs'); } catch (e) {
    return record('gray-tail', '灰区改件尾（机器收口）', 'blocked', String(e && e.message || e), Date.now() - started);
  }
  /* 2026-11-22：账本（regression/manifests、regression/domains 等）由各自 --write 或链尾
     release-commit 入库，不走灰区尾——clean／发版链每轮重写它，灰区尾若把它当「裸改」会挡住整条 preflight。 */
  const editGuard = require('./lib/tenonrail-edit-guard.cjs');
  const dirty = tail.filterTailPaths(tail.listDirty()).filter(function (f) {
    return editGuard.whoOwns(f).owner !== 'ledger';
  });
  if (!dirty.length) {
    return record('gray-tail', '灰区改件尾（机器收口）', 'ok', '', Date.now() - started);
  }
  if (DRY) {
    return record('gray-tail', '灰区改件尾（机器收口）', 'blocked',
      '干跑：' + dirty.length + ' 件（' + dirty.slice(0, 3).join('、') + '）', Date.now() - started);
  }
  const r = tail.sealGrayEdit({
    source: 'preflight-gray-tail',
    allowDuringShip: process.env.TENONRAIL_DEPLOY_DAEMON === '1' || process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1',
  });
  if (r.skipped) {
    return record('gray-tail', '灰区改件尾（机器收口）', 'ok', r.why || '无待收口', Date.now() - started);
  }
  if (!r.ok) {
    /* 2026-11-23（主人问「快照发版为什么还会被"改东西"挡住」）：
       灰区文件是 `scripts/`／`regression/`，**不进 APK/OTA 包**；而本轮快照在下一步才钉。
       所以它们没自证/没入库，既不影响这一版发出去的东西，也不影响判据（判据跑的是快照）。
       原来的 `blocked` 让"另一个窗口正在写机器件"直接挡住整条发版 —— 那是把提交期卫生
       当成了发版门。现在降级为 warn：打出来、进账，但不挡发版。真正的门仍在 pre-commit
       （自证/记账不过就提交不了），那才是它该在的地方。 */
    return record('gray-tail', '灰区改件尾（机器收口）', 'warn',
      (r.why || r.code || 'verify-fail') + '（灰区件不进包，不挡发版；提交期由 pre-commit 判）'
      + (r.next ? ' → ' + r.next : '') + ' 件数=' + dirty.length, Date.now() - started);
  }
  return record('gray-tail', '灰区改件尾（机器收口）', 'healed',
    (r.sha || 'ok') + ' ' + dirty.length + ' 件', Date.now() - started);
}


/** 升号和归档在起链前完成。预检只读该轮冻结提交的 Gradle、PHP 和正式版本锁。 */
function healShellBump() {
  const start = Date.now();
  const sv = require('./lib/tenonrail-shell-version.cjs');
  let head = SNAP_ENV.head || process.env.TENONRAIL_RELEASE_ADMITTED_HEAD;
  if (!head && DRY) {
    const r = require('./tenonrail-island-onboard.cjs').gitAt(ROOT,['rev-parse','HEAD']);
    if (r.status===0) head = r.stdout.trim();
  }
  let productHead=SNAP_ENV.productHead || process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD;
  if (!productHead && DRY && !SNAP_ENV.head) {
    const home=require('./lib/tenonrail-paths.cjs').projectHome();
    if (home) {
      const r=require('./tenonrail-island-onboard.cjs').gitAt(home,['rev-parse','HEAD']);
      if (r.status===0) productHead=r.stdout.trim();
    }
  }
  const proof = sv.verifyFrozenShell(ROOT,head,productHead);
  return record('shell-bump','核对冻结版本',proof.ok ? 'ok' : 'blocked',
    proof.ok ? proof.code+' / '+proof.name+' @ '+proof.head.slice(0,12)+' + '+proof.productHead.slice(0,12) : proof.why,Date.now()-start);
}

function healDirty() {
  const started = Date.now();
  const dry = node(['scripts/tenonrail-release-commit.cjs', '--json']);
  let j = {};
  try { j = JSON.parse(dry.stdout || '{}'); } catch (eJ) { j = {}; }
  const cand = Array.isArray(j.candidates) ? j.candidates : [];
  if (!cand.length) return record('dirty', '产品件收口（已跟踪脏件提交）', 'ok', '', Date.now() - started);
  if (DRY) {
    return record('dirty', '产品件收口（已跟踪脏件提交）', 'blocked', '干跑：待提交 ' + cand.length + ' 件（' + cand.slice(0, 4).join('、') + '）', Date.now() - started);
  }
  const r = node(['scripts/tenonrail-seal-commit.cjs', '--intent=ship', '--apply', '--preset=preflight']);
  let out = {};
  try { out = JSON.parse(r.stdout || '{}'); } catch (eO) { out = {}; }
  if (r.status !== 0) {
    return record('dirty', '产品件收口（已跟踪脏件提交）', 'blocked',
      '提交未完成：' + (r.tail || '见 tenonrail-release-commit 输出').slice(0, 200), Date.now() - started);
  }
  return record('dirty', '产品件收口（已跟踪脏件提交）', 'healed',
    (out.committed || cand.length) + ' 件 → ' + (out.sha || '').slice(0, 8), Date.now() - started);
}

/* ---------------- 2. 发版时钟 ---------------- */
/**
 * 时钟红有两种形状：
 *   a. 有未提交产品件 —— 上面那步已收口，正常不会再红；
 *   b. 产品提交时间晚于病毒库 —— 这不是问题，是「戳没跟上」，--bump 写戳再提交即可。
 * 只处理 b；a 仍红就如实报，因为那意味着有产品件提交不进去（新文件/被 ignore）。
 */
function healClock() {
  const started = Date.now();
  /* 2026-12-01 P0-4：worktree 共享 git 历史，时钟判据的 git log 会读到主树并行提交（快照钉死之后），
     把"没发的内容"当成"已提交的产品"比时间戳 → 假红。传本轮快照SHA，判据只查到那一版为止。
     SNAP_ENV.head 是编排器注入的 TENONRAIL_SHIP_READ_HEAD（= ctx.shipReadHead，单一真相源）。 */
  const snapEnv = SNAP_ENV.head ? { TENONRAIL_SHIP_SNAP_HEAD: SNAP_ENV.head } : {};
  const clockEnv = Object.assign({}, process.env, snapEnv);
  const scoped = { env: clockEnv };
  const check = node(['scripts/tenonrail-virus-clock.cjs'], scoped);
  const title = '发版时钟（产品提交不晚于病毒库）';
  if (check.status === 0) return record('clock', title, 'ok', '', Date.now() - started);
  if (SNAP_ENV.head) {
    return record('clock', title, 'blocked', '冻结树校验未过，需要在主树修复并重钉。' + check.tail, Date.now() - started);
  }
  if (DRY || !check.tail.includes('产品提交不得晚于病毒库')) {
    return record('clock', title, 'blocked', check.tail, Date.now() - started);
  }
  const bump = node(['scripts/tenonrail-virus-clock.cjs', '--bump'], scoped);
  const stamp = path.join(ROOT, 'regression', 'local', 'virus-stamp.txt');
  if (bump.status !== 0 || !fs.existsSync(stamp)) {
    return record('clock', title, 'blocked', '时钟产出失败：' + bump.tail, Date.now() - started);
  }
  const commit = node(['scripts/tenonrail-release-commit.cjs', '--apply', '--json', '--preset=preflight-clock']);
  if (commit.status !== 0) {
    return record('clock', title, 'blocked', '时钟未入库：' + commit.tail, Date.now() - started);
  }
  const again = node(['scripts/tenonrail-virus-clock.cjs'], scoped);
  return record('clock', title, again.status === 0 ? 'healed' : 'blocked',
    again.status === 0 ? '时钟戳已入库并复验' : again.tail, Date.now() - started);

}

/* ---------------- 3. 三镜像 ---------------- */
/**
 * content → B(mobile/www) → C(app/mobile/native)。B/C 是构建产物、不入库，
 * 所以「改了 content 没重建」是每轮都在发生的事，而它红了以后最坏的结果不是红，
 * 是 WebView 加载旧文件：单测读 content 全绿、线上不动。
 *
 * 修法只能是走唯一驱动（sync-content-bundle → tenonrail-page-build --write），
 * 不能只 cp 几个文件：C 还有 manifest.json 要按文件重算，手抄会造出「清单与盘不一致」。
 *
 * 但 page-build 会 rmrf(C)，把 publish_ota 放在 C 里的 OTA zip 一起删掉。
 * 那些 zip 是站点 zip_url 指向的实体，删了就是 404。所以先备份、重建后原样还回去。
 */
function healMirror(frozen) {
  const started = Date.now();
  const check = require('./tenonrail-mirror-check.cjs').check(frozen ? frozen.root : ROOT);
  if (check.ok) return record('mirror', '三镜像（content → www → native）', 'ok', '', Date.now() - started);

  const drift = [];
  ['missingAB', 'extraB', 'diffAB', 'missingBC', 'extraC', 'diffBC'].forEach(function (k) {
    if (Array.isArray(check[k]) && check[k].length) drift.push(k + '=' + check[k].length);
  });
  const detail = drift.join(' ') || '差异未分类';
  if (frozen) return record('mirror','冻结页面镜像','blocked',drift.join('、'),Date.now()-started);
  if (DRY) return record('mirror', '三镜像（content → www → native）', 'blocked', '干跑：' + detail, Date.now() - started);

  /* 备份 C 里的 OTA zip（publish_ota 的产物，不在 page-build 的管辖范围） */
  const cDir = path.join(ROOT, 'app', 'mobile', 'native');
  const zips = [];
  if (fs.existsSync(cDir)) {
    fs.readdirSync(cDir).forEach(function (name) {
      if (/\.zip$/i.test(name)) zips.push({ name: name, buf: fs.readFileSync(path.join(cDir, name)) });
    });
  }

  const build = node(['scripts/sync-content-bundle.cjs'], { timeout: 900000 });
  if (build.status !== 0) {
    return record('mirror', '三镜像（content → www → native）', 'blocked',
      '重建失败：' + (build.tail || '').slice(0, 300), Date.now() - started);
  }
  let restored = 0;
  zips.forEach(function (z) {
    const dest = path.join(cDir, z.name);
    if (!fs.existsSync(dest)) { fs.writeFileSync(dest, z.buf); restored += 1; }
  });

  const after = require('./tenonrail-mirror-check.cjs').check(ROOT);
  if (!after.ok) {
    return record('mirror', '三镜像（content → www → native）', 'blocked',
      '重建后仍有差异：' + detail + '（多半是 B/C 里有 content 不该有的件，需人看）', Date.now() - started);
  }
  return record('mirror', '三镜像（content → www → native）', 'healed',
    detail + (restored ? '，并还回 OTA zip ' + restored + ' 件' : ''), Date.now() - started);
}

/* ---------------- 4. clean 报告 ---------------- */
/**
 * clean 报告是入库文件，「刷到 HEAD」那一笔提交本身会推进 HEAD，于是报告写完即过期。
 * 判据已经放宽成「被测树是 HEAD 祖先且其间没改产品件」，但只要真改了产品件，
 * 就必须重跑一遍全量（8-9 分钟）。这件事过去靠人记，红一次白等一轮。
 * 现在：过期就自己跑，跑不过就如实红（那是真红，不是记账问题）。
 *
 * 2026-11-12 提速：判断只用 cleanOnly()（一次 git 查询，毫秒级），
 * 不再跑完整五检——完整五检紧接着的 ship_ready 步骤就会跑，重复一次纯属白等 60 秒。
 * 本步的职责是「该不该重跑」，不是「判红」；判红归 ship_ready。
 */
/* ---------------- 岛接入台账 ---------------- */
function healIslands(frozen) {
  const started = Date.now();
  const check = node(['scripts/tenonrail-island-onboard.cjs'],{timeout:60000,cwd:frozen?.root});
  if (check.status === 0) return record('islands', '岛接入自检（六处台账）', 'ok', '', Date.now() - started);
  if (DRY || frozen) {
    return record('islands', '岛接入自检（六处台账）', 'blocked', frozen ? '冻结版本内有未收口登记：'+check.tail.slice(0,220) : '干跑：有未收口的项', Date.now() - started);
  }
  const w = node(['scripts/tenonrail-island-onboard.cjs', '--write'], { timeout: 60000 });
  if (w.status !== 0) {
    const first = String(w.stdout || '').split(/\r?\n/).filter(function (l) {
      return l.indexOf('[需判断]') >= 0;
    }).slice(0, 2).join('；');
    return record('islands', '岛接入自检（六处台账）', 'blocked',
      (first || '自动补后仍有项未收口：' + (w.tail || '').slice(0, 220)), Date.now() - started);
  }
  return record('islands', '岛接入自检（六处台账）', 'healed', '记账类已自动补（判断类已清零）', Date.now() - started);
}

/* 2026-11-23（O-2）：质量棘轮的**源码侧红线**。
   为什么要挪到 preflight：这条判据以前在 qa_local 的快照里跑，而快照的 `content/js` 是
   快照可能钉在比基线更老的 head（基线在主树维护）；实测差异只是行尾（CRLF vs LF），没有内容改写
   （今天实测 186>184／165>163／164>85，白跑三轮、每轮 20 分钟）。
   现在的口径：**源码树不绿就不许起发版**；发版链里不再重复判这一条（它验的东西与包无关）。 */
function healQualityRedline(frozen) {
  const started = Date.now();
  /* 2026-11-27：凭据优先——落刀成功后已扫过且产品指纹没变 ⇒ 秒过，不再发版时全量重扫
     （11-23 把这步塞进 preflight，preflight 从20秒涨到4分钟）。凭据旧/缺 ⇒ 回落全扫，安全不降级。 */
  const source = frozen ? frozen.root : ROOT;
  const receipt = require(path.join(source,'scripts/tenonrail-quality-receipt.cjs'));
  if (receipt.isFresh(source)) {
    return record('quality-redline', '源码侧红线（质量棘轮）', 'ok',
      '质量绿凭据新鲜（产品指纹未变），跳过重扫', Date.now() - started);
  }
  const args = ['scripts/tenonrail-quality-scan.cjs','--changed','--all','--strict'];
  if (!frozen && !DRY) args.push('--write-baseline-if-better');
  const r = node(args,{cwd:source});
  const out = String((r && (r.stdout || r.stderr)) || '');
  if (r && r.status === 0) {
    return record('quality-redline', '源码侧红线（质量棘轮）', 'ok', '本轮源树质量棘轮未下降', Date.now() - started);
  }
  const line = out.split(/\r?\n/).filter(function (l) { return /\[FAIL\]/.test(l); }).slice(0, 3).join(' | ');
  return record('quality-redline', '源码侧红线（质量棘轮）', 'blocked',
    '本轮源树质量棘轮红 ⇒ 拒起发版（不是包的问题）：' + (line || String(out).slice(0, 160)), Date.now() - started);
}

function healClean() {
  const started = Date.now();
  /* 2026-11-23（§7.5 两套账）：发版链内这一格整支让路。
     本轮的全量证据只有一份——qa_local 在快照树上那次 clean（ci-clean-smoke.snapshot.json，
     tree=snapshot）。preflight 再刷一遍日常账，就是一次发版跑两遍全量（585＋585）：
     worktree 那棵树（HEAD 检出）与快照同源，它能给的信息快照那次都给，而且快照还含
     「本轮要发的 mobile/www」。日常/发版机 --once 不在链内（无 TENONRAIL_DEPLOY_DAEMON），一字未变。 */
  if (inShip()) {
    return record('clean', '发版五检（clean 报告）', 'ok',
      '发版链内：clean 由 qa_local 在快照树上跑（账 ci-clean-smoke.snapshot.json，tree=snapshot）',
      Date.now() - started);
  }
  /** clean 报告的红 → 收工账（按根因归并；抬顶类只上报不自动）。 */
  function reportCleanReds(lightIn) {
    try {
      const cr = require('./lib/tenonrail-clean-reds.cjs');
      const wr = require('./lib/tenonrail-work-report.cjs');
      const r = cr.toSignals(lightIn);
      wr.end({
        machine: 'deploy', phase: 'preflight-clean', ok: r.failN === 0,
        head: (lightIn && lightIn.head) || '',
        runId: 'clean-' + String((lightIn && lightIn.reportHead) || '').slice(0, 9) + '-' + r.failN,
        signals: r.signals,
        next: cr.nextOf(lightIn),
      }, {});
    } catch (e) { /* 账写不下不影响发版判断 */ }
  }

  let light = null;
  try {
    light = require('./tenonrail-ship-ready.cjs').cleanOnly();
  } catch (eLight) {
    return record('clean', '发版五检（clean 报告）', 'blocked',
      '新鲜度查询失败：' + ((eLight && eLight.message) || eLight), Date.now() - started);
  }
  const failN = light && Array.isArray(light.fail) ? light.fail.length : 0;
  /* 旧红不是当前的红（2026-11-20j）。
     实测：12:04 的报告 head=9ea6de239，之后拆掉 13 个套件的重复五格断言、把跨域边改成带宽——
     报告里那 34 条 fail 里有一批早就不存在了，可发版仍被「产品失败 32」挡死，红修好了也发不出去。
     做法分两段，先便宜后贵：
       ① 报告 head ≠ 当前 HEAD 时，**只复核失败名单**（几十秒），不跑全量 527 套件；
       ② 复核还有红 ⇒ 红是真的，如实报（并进账），省掉 20 分钟全量；
          复核全绿 ⇒ 旧报告作废，跑全量出正式报告。
     为什么不会循环：重跑出来的报告 head=当前，下一轮 behind=false，走下面原有分支。 */
  const reportBehind = String(light.reportHead || '') !== String(light.head || '');
  /* 2026-11-25（主人令：发版就是 ship 链，机器和产品分开算，否则是过度审查）：
     旧 clean 报告过期、复核后仍红时，先过三轨——**只有 ship 轨红才挡五检**；
     machine／hygiene 轨红记债（老化 24h 自动升回 ship），这里只 warn 不拦。
     判不动（轨道件读不到）时按整红处理，绝不默认放行。 */
  const railJudge = function (failNames) {
    try {
      const railLib = require('./tenonrail-ship-rail.cjs');
      const man = JSON.parse(fs.readFileSync(path.join(ROOT, railLib.OUT_REL), 'utf8'));
      const names = (failNames || []).map(function (n) { return String(n).replace(/^local\//, ''); });
      const v = railLib.judge(names, man);
      return { ship: v.ship || [], soft: v.soft || [] };
    } catch (eRail) { return null; }
  };
  const softOnlyWarn = function (failNames) {
    const rv = railJudge(failNames);
    if (!rv || rv.ship.length) return null;
    return { soft: rv.soft };
  };
  if (failN > 0 && reportBehind) {
    const shortHead = function (x) { return String(x || '').slice(0, 8); };
    if (DRY) {
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '干跑：红报告已过期（' + shortHead(light.reportHead) + ' → ' + shortHead(light.head)
        + '，fail=' + failN + '），会先复核失败名单再决定是否重跑全量', Date.now() - started);
    }
    const recheck = node(['regression/run.cjs', 'local', '--only=' + light.fail.join(',')],
      { timeout: 1200000 });
    const rcText = String(recheck.stdout || '') + String(recheck.stderr || '');
    const stillRed = rcText.split(/\r?\n/).filter(function (l) {
      return l.indexOf('[FAIL]') >= 0 || l.indexOf('suite FAIL') >= 0 || l.indexOf('FAIL list') >= 0;
    });
    if (recheck.status !== 0 && !stillRed.length) {
      stillRed.push('点名复核退出 ' + recheck.status + '：' + recheck.tail);
    }
    if (stillRed.length) {
      reportCleanReds(light);
      const swAll = softOnlyWarn(light.fail);
      if (swAll) {
        return record('clean', '发版五检（clean 报告）', 'warn',
          '过期报告复核仍有红，但全在非发版轨（' + swAll.soft.slice(0, 6).join(',') + '）——记债不挡发版',
          Date.now() - started);
      }
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '报告已过期（' + shortHead(light.reportHead) + ' → ' + shortHead(light.head)
        + '），复核失败名单仍有 ' + stillRed.length + ' 条红——红是真的，不是旧账：'
        + stillRed.slice(0, 3).map(function (l) { return String(l).trim().slice(0, 60); }).join('；'),
        Date.now() - started);
    }
    /* 失败名单全绿 ⇒ 旧报告作废，跑全量出正式报告 */
    const w2 = node(['scripts/tenonrail-ship-ready.cjs', '--write'], { timeout: 1800000 });
    if (w2.status !== 0) {
      const f2 = (w2.stdout + w2.stderr).trim().split(/\r?\n/)
        .filter(function (l) { return l.indexOf('[FAIL]') >= 0; }).slice(0, 3).join('；');
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '旧报告 fail=' + failN + ' 复核全绿，但重跑全量未过：' + (f2 || (w2.tail || '').slice(0, 300)),
        Date.now() - started);
    }
    return record('clean', '发版五检（clean 报告）', 'healed',
      '旧报告（' + shortHead(light.reportHead) + '，fail=' + failN + '）复核全绿 → 重跑全量并写报告',
      Date.now() - started);
  }
  /* 逐组进账（2026-11-20e）：以前 34 条红只落 1 条摘要进红账，进化机只看到「产品失败 32」。
     这里按受影响的账本键归并写收工账，保留原红给发版终态交进化机。 */
  if (failN > 0) reportCleanReds(light);
  let envFixed = false;
  if (failN > 0) {
    const ship = require('./tenonrail-ship-machine.cjs');
    const cls = ship.classify(light.diagnose || []);
    const envOnly = cls.env.length > 0 && cls.product.length === 0;
    if (envOnly && !ship.jsdomMissing()) envFixed = true;
    else if (envOnly) {
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '红报告是环境（缺 jsdom），先 --repair-env，不把产品当失败', Date.now() - started);
    } else if (cls.product.length) {
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '红报告是产品失败 ' + cls.product.length + '，保留套件及红因供原轮进化机诊断', Date.now() - started);
    } else {
      return record('clean', '发版五检（clean 报告）', 'blocked',
        '红报告 fail=' + failN + ' 且没有 diagnose，分不出环境或产品，不自动重跑', Date.now() - started);
    }
  }
  const stale = envFixed || !light.fresh;
  if (!stale) return record('clean', '发版五检（clean 报告）', 'ok', '', Date.now() - started);

  const why = envFixed
    ? '红报告是环境且盘上依赖已在，重跑全量'
    : ('clean 报告 head=' + String(light.reportHead || '').slice(0, 8)
      + ' 未覆盖当前产品树（HEAD=' + String(light.head || '').slice(0, 8) + '）');
  if (DRY) return record('clean', '发版五检（clean 报告）', 'blocked', '干跑：' + why, Date.now() - started);

  /* --write 会跑全量 clean 并重写报告；它自己也会复核五检，失败即真红 */
  const w = node(['scripts/tenonrail-ship-ready.cjs', '--write'], { timeout: 1800000 });
  if (w.status !== 0) {
    const redLines = (w.stdout + w.stderr).trim().split(/\r?\n/)
      .filter(function (l) { return l.indexOf('[FAIL]') >= 0 || l.indexOf('FAIL list') >= 0; });
    const fails = redLines.slice(0, 3).join('；');
    return record('clean', '发版五检（clean 报告）', 'blocked',
      '重跑全量未过：' + (fails || (w.tail || '').slice(0, 300)), Date.now() - started);
  }
  return record('clean', '发版五检（clean 报告）', 'healed', why + ' → 重跑全量并写报告', Date.now() - started);
}

/* ---------------- 5. 成熟度文档灌数 ---------------- */
/**
 * 文档里有锚点包住的机器读数（判据数、跨域边、包体…）。代码一动它们就过期，
 * maturity-ledger 判红，人去跑 --write。这是纯记账：只改锚内的数字，正文一个字不碰。
 */
function healDocs() {
  const started = Date.now();
  return record('docs', '成熟度文档灌数', 'ok', '下线，不再灌数', Date.now() - started);
}

/* ---------------- 6. OTA keepset ---------------- */
/**
 * keepset 是「剪枝时哪些对象不许删」的引用集。号一变它就过期，
 * 而 verify 里已经有一次自动 --write（2026-11-11）；这里提前跑，是为了让
 * qa_local 的反证不必等到 verify 才发现引用集是旧的。
 */
function healKeepset() {
  const started = Date.now();
  const check = node(['scripts/tenonrail-ota-keepset-refresh.cjs', '--check'], { timeout: 180000 });
  if (check.status === 0) return record('keepset', 'OTA keepset 引用集', 'ok', '', Date.now() - started);

  const text = (check.stdout + check.stderr).trim();
  /* 「线上 latest 缺 <rev>.zip」不能靠 --write 收口：写了就是把 probe_status 记成 mismatch，
     而反证/校验是按 probed 判的，等于用一条假红换掉另一条假红。
     这种缺件只有两种真修法：把那个 zip 补上，或让新修订号取代它。
     本步不猜——报出来，给下一版发布去取代（publish 之后 verify 里的 refresh 会记新号）。 */
  /* 只认「缺 <rev>.zip / 线上包已残」这一种：其余漂移（号变了、站点腿旧）都是读数，--write 就能收。
     注意别用「不含号已变」这类反向条件——漂移头行本身就会写「号已变，须 --write」，
     反向条件会把真缺件也一起排除掉（第一版就是这么写错的）。 */
  const orphanZip = /缺\s*<rev>\.zip|线上包已残|mismatch 不许落盘/.test(text);
  if (DRY) return record('keepset', 'OTA keepset 引用集', 'blocked', '干跑：引用集漂移', Date.now() - started);

  if (orphanZip) {
    return record('keepset', 'OTA keepset 引用集', 'ok',
      '线上 latest 缺同级 <rev>.zip —— 本步不写 keepset（写了只会把 probed 改成 mismatch）；'
      + '本版 publish 出新修订号后由 verify 里的 refresh 记新号并自动取代', Date.now() - started);
  }

  const w = node(['scripts/tenonrail-ota-keepset-refresh.cjs', '--write'], { timeout: 300000 });
  if (w.status !== 0) {
    return record('keepset', 'OTA keepset 引用集', 'blocked', (w.tail || '').slice(0, 300), Date.now() - started);
  }
  const again = node(['scripts/tenonrail-ota-keepset-refresh.cjs', '--check'], { timeout: 180000 });
  if (again.status !== 0) {
    return record('keepset', 'OTA keepset 引用集', 'blocked', '重取后仍漂移：' + (again.tail || '').slice(0, 260), Date.now() - started);
  }
  return record('keepset', 'OTA keepset 引用集', 'healed', '按 OSS 实测重取', Date.now() - started);
}

/* ---------------- 主流程 ---------------- */
function main() {
  const help = () => console.log('用法：node scripts/tenonrail-deploy-preflight.cjs --check | --verify-frozen-shell | --dry-run [--json]；正式预检由发版编排派发');
  if (!ARGS.length || (ARGS.length === 1 && ARGS[0] === '--help')) { help(); return; }
  if (ARGS.length===1 && ARGS[0]==='--verify-frozen-shell') {
    if (![SNAP_ENV.head,SNAP_ENV.productHead].every(sha=>/^[0-9a-f]{40}$/.test(sha || ''))) {
      console.error('[BLOCKED] 冻结版本复验缺少机器或产品提交');
      process.exitCode=7;
      return;
    }
    const check=healShellBump();
    if (check.status!=='ok') {
      console.error('[FAIL] '+check.detail);
      process.exitCode=1;
    } else console.log('[OK] 冻结版本已核对 '+SNAP_ENV.head+' '+SNAP_ENV.productHead);
    return;
  }
  if (ARGS.length === 1 && ARGS[0] === '--check') {
    const result = node(['scripts/tenonrail-virus-clock.cjs'], { env: SNAP_ENV.head ? { TENONRAIL_SHIP_SNAP_HEAD: SNAP_ENV.head } : {} });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    process.exitCode = result.status;
    return;
  }
  const apply = ARGS.includes('--apply');
  if (ARGS.some(arg => !['--dry-run', '--apply', '--json'].includes(arg)) || apply === DRY) {
    help();
    process.exitCode = 2;
    return;
  }
  if (apply) {
    const auth = require('./lib/tenonrail-console-gate.cjs').verify(process.env, 'release-pipeline');
    if (!auth.ok) {
      console.error('[preflight] 正式预检需要发版编排授权');
      process.exitCode = 7;
      return;
    }
  }
  const started = Date.now();
  say('[preflight] 发版前自动收口' + (DRY ? '（干跑）' : ''));

  /* 顺序有讲究：
     ① 先收口脏件 —— 否则时钟必红、后面每一步都在脏树上做；
     ② 时钟 —— 它是后面所有步骤的前置（禁止带红时钟启动）；
     ③ 镜像 —— 重建会把 C 的 zip 备份还原，越早做，后面的报告算在干净树上；
     ④ clean 报告 —— 最贵的一步（8-9 分钟），放在前面几步都做完之后跑一次；
     ⑤ 灌数 —— 判据数/边数会因本轮改动变化，必须在 clean 之后再刷；
     ⑥ keepset —— 要连 OSS，放最后；
     ⑦ 再提交一次 —— 把 ③④⑤⑥ 产出的读数件一并入库。 */
  let frozen = null;
  if (apply || SNAP_ENV.head || SNAP_ENV.iso==='1') {
    try { frozen=frozenSource(ROOT,SNAP_ENV,process.env.TENONRAIL_RELEASE_ADMITTED_HEAD); }
    catch (error) { console.error('[preflight] '+error.message);process.exitCode=1;return; }
  }
  healRequiredTracked(frozen);
  healSnapshotWindow();
  /* 起链前已经升号并入库，按本轮核准提交核对。 */
  healShellBump();
  sourceCommitWindow(frozen,()=>{healDirty();healGrayTail();});
  healClock();
  healMirror(frozen);
  /* ⑦ 岛接入 —— 加一座岛要往六处台账各登记一行（域/契约/VIP 产物/版本清单/reads/反证册）。
     记账类在这里自动补；判断类（归哪个域、挂哪把套件）留给人工，并在这里就红出来，
     不等到 9 分钟后的 clean 才因为一条台账红。 */
  healIslands(frozen);
  healClean();
  /* 2026-11-23（O-2）：质量棘轮改成**源码侧红线**——在发版起跑前（主树）判一次；
     红就拒起，不再让它在快照里判（快照若钉在更老 head，会被读成"包内 JS 变长"的假红）。
     `ship-native-app` 里那条同样跑主树，是给 `deploy:fast` 单跑通道留的兜底。 */
  healQualityRedline(frozen);
  healDocs();
  healKeepset();
  const last = frozen ? report.at(-1) : healDirty();

  const blocked = report.filter(function (r) { return r.status === 'blocked'; });
  const healed = report.filter(function (r) { return r.status === 'healed'; });
  const warned = report.filter(function (r) { return r.status === 'warn'; });
  const ms = Date.now() - started;

  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: blocked.length === 0, ms: ms, items: report }, null, 2));
  } else {
    say('[preflight] 收口 ' + healed.length + ' 项，待人工 ' + blocked.length + ' 项'
      + (warned.length ? '，警告 ' + warned.length + ' 项（不挡发版）' : '') + '，'
      + (ms / 1000).toFixed(1) + 's'
      + (last && last.status === 'healed' ? '（末尾再提交：' + last.detail + '）' : ''));
    blocked.forEach(function (b) { say('[preflight] ! ' + b.title + '：' + b.detail); });
  }
  process.exit(blocked.length ? 1 : 0);
}

if (require.main === module) main();

module.exports = { main, healShellBump, frozenSource, sourceCommitWindow, healRequiredTracked, healMirror, healIslands, healQualityRedline };
