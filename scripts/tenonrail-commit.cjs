#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 点名提交（2026-11-11：把「一手一手敲 git commit --only」的纪律做成机器）
 *
 * 为什么要机器：仓库里同时有多个窗口在写，工作区常年 90+ 脏件。人肉点名提交有三类翻车：
 *   ① 漏点 → 该进的没进，下一轮发版名单缺域；
 *   ② 多点 → 把别窗没写完的稿带进来（`git add -A` 时代的老病）；
 *   ③ 点了幻影件 → 内容根本没变，commit 空转或把别人的改动带进来（`tenonrail-git-hygiene` 那一类）。
 *
 * 本件把纪律固定成四道：
 *   1. 暂存面必须先空（不许在别人的暂存面上叠）；
 *   2. 点名的每件必须真的「有内容改动」（幻影件直接拒，附修法）；
 *   3. 落暂存后**逐字回核**：暂存集合必须等于点名集合，多一件少一件都停手；
 *   4. 入库 blob 必须 CR=0（CRLFLOCK），提交后回核 HEAD 的 --stat 与点名一致。
 *
 * 用法：
 *   node scripts/tenonrail-commit.cjs --file=a.cjs --file=b.json --message-file=.tmp-msg.txt
 *   node scripts/tenonrail-commit.cjs ... --apply        真提交（默认干跑）
 *   node scripts/tenonrail-commit.cjs --file=docs/x.md --allow-doc    文档件须显式放行
 *   node scripts/tenonrail-commit.cjs --file=old.cjs --delete         删件
 *   node scripts/tenonrail-commit.cjs ... --reuse-staged              暂存面已与点名集合一致时直接 commit（交付重试）
 *
 * 退出码：0＝已提交/干跑通过；1＝校验红；2＝前置条件不满足（拒绝动手）。
 */
const fs = require('fs');
/* 钩子当笔自加的合法件：pre-commit 的病毒戳/心脏锁 + 新零件自动登记（arch-parts/技术手册/工具册）。
   放在模块顶层，判据与 isSanctionedHookAdd 共用——避免两处正则漂移。 */
const SANCTIONED_AUTO_ADD = /^regression\/local\/virus-stamp\.txt$/;
/* 2026-12-10 主人令（改名要跟判据）：总纲已改名 `鲁班锁技术手册-<日期>.md`（机器独立于项目，
   sdy 前缀退役中）。旧白名单只认「鲁班锁-架构机技术手册」⇒ --self-check 判假红、所有提交被死锁。
   两份命名都认，新名在前。 */
const AUTO_REGISTERED_BY_HOOK = /^(?:regression\/manifests\/arch-parts\.json|docs\/鲁班锁技术手册(?:-\d{4}-\d{2}-\d{2})?\.md|docs\/鲁班锁-架构机技术手册-\d{4}-\d{2}-\d{2}\.md|regression\/manifests\/tenonrail-tools\.json)$/;
/* 2026-12-08：钩子在提交时写的运行时账本（机器账本目录、机器写账、红修复能力册、
   发版挡位灯、稿状态事件账）。它们原来不在上面两条白名单里 ⇒ 每次提交都被判「点名之外的文件」
   ⇒ 触发 MISMATCH_ROLLBACK ⇒ 工作树永远脏 ⇒ 中控拒绝派发（撤稿实测就是这样被挡住的）。 */
const RUNTIME_LEDGER = /^(?:docs\/_机器账本\/|docs\/wip\/_机器写账\.jsonl$|regression\/manifests\/(?:red-repair-capability|ship-block-lights)\.json$|regression\/manifests\/red-lab\.jsonl$|docs\/wip\/_稿状态事件账\.jsonl$)/;
const path = require('path');
const { spawnSync } = require('child_process');

const MACHINE_ROOT = path.resolve(__dirname, '..');
const releaseProduct = process.env.TENONRAIL_COMMIT_AUTHORITY === 'release-ship' &&
  process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1' && process.env.TENONRAIL_SHELL_RELEASE_SIDE === 'product' &&
  /^[a-f0-9]{16}$/.test(process.env.TENONRAIL_SHELL_VERSION_TX || '');
const planProduct = process.env.TENONRAIL_COMMIT_FROM_SEAL==='1' && process.env.TENONRAIL_COMMIT_AUTHORITY==='plan-cut'
  && process.env.TENONRAIL_COMMIT_PRODUCT==='1';
const ROOT = releaseProduct || planProduct ? require('./lib/tenonrail-paths.cjs').projectHome() : MACHINE_ROOT;

function git(args) {
  /* core.quotepath=false 必须给：不给的话中文路径会被吐成 "docs/\345..." 八进制转义，
     于是「暂存集合 = 点名集合」的逐字回核永远不等（本轮第一次跑自己就踩到：
     多出 `docs/wip//345/217/221...`、少了真名，工具把自己的提交拦下来了）。 */
  return spawnSync('git', ['-c', 'core.quotepath=false'].concat(args), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    env: require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),
  });
}
function out(r) {
  return String((r && r.stdout) || '')
    .split(/\r?\n/)
    .map(function (l) {
      const t = l.trim();
      return t.length > 1 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"' ? t.slice(1, -1) : t;
    })
    .join('\n')
    .trim();
}
const DERIVED_FILES = ['regression/domains/page-build.json', 'regression/local/virus-stamp.txt'];

function commitBlob(runGit, spec) {
  const result = runGit(['rev-parse', '--verify', '--end-of-options', spec]);
  const value = out(result);
  return result.status === 0 && /^[0-9a-f]{40,64}$/i.test(value) ? value : '';
}

function settleDerivedIndex(runGit, previous, landed, oldBlobs, generatedHearts = []) {
  if (commitBlob(runGit, 'HEAD') !== landed || commitBlob(runGit, 'HEAD^') !== previous) return [];
  const stale = DERIVED_FILES.concat(generatedHearts).filter(rel => {
    const older = oldBlobs[rel];
    if (older === undefined || commitBlob(runGit, ':' + rel) !== older) return false;
    // 首次生成也会留下暂存删除。仅对齐旧提交、旧索引均无此件的情况。
    if (!older && commitBlob(runGit, previous + ':' + rel)) return false;
    if (generatedHearts.includes(rel) && runGit(['diff','--cached','--quiet',previous,'--',rel]).status !== 0) return false;
    const after = commitBlob(runGit, landed + ':' + rel);
    if (!after || after === older) return false;
    if (older) return runGit(['diff', '--quiet', landed, '--', rel]).status === 0;
    // 私有索引首次带入的文件在原索引里未跟踪，git diff 会把它报成删除。
    // 仅在工作树实际内容经 Git 换行规范化后仍与本次提交逐字一致时补回索引。
    const working = runGit(['hash-object','--path='+rel,'--',rel]);
    return working.status===0 && out(working)===after;
  });
  if (!stale.length) return stale;
  const restored = runGit(['restore', '--staged', '--source=' + landed, '--'].concat(stale));
  if (restored.status !== 0) throw new Error('派生物已提交，索引待核对：' + String(restored.stderr || 'restore failed').trim());
  if (stale.some(rel=>commitBlob(runGit, ':'+rel)!==commitBlob(runGit, landed+':'+rel))) throw new Error('派生物索引与已提交版本不符');
  return stale;
}

function argVals(argv, name) {
  const p = '--' + name + '=';
  const vals = [];
  argv.forEach(function (a) { if (a.indexOf(p) === 0) vals.push(a.slice(p.length)); });
  return vals;
}
function argVal(argv, name) {
  const v = argVals(argv, name);
  return v.length ? v[v.length - 1] : '';
}
/* 2026-11-25b（第四轮自查）：与 seal-bucket 同口径——点名路径先 normalize，
   ../ 越界路径在分桶闸就挡掉，不让 fs.existsSync 探测仓库外文件。 */
function norm(p) {
  const s = String(p || '').replace(/\\/g, '/');
  if (!s) return '';
  return path.posix.normalize(s);
}

function stageNamedFiles(runGit, files, beforeHead, waits = [40, 80, 160, 320, 640]) {
  const snapshot = runGit(['ls-files', '--stage', '--', ...files]);
  if (snapshot.status !== 0) return snapshot;
  for (let attempt = 0; ; attempt += 1) {
    // git add 可在整体失败时先写入部分点名件。先用相同路径做无写入预演，拒绝忽略目录和无效来源。
    const probe = runGit(['add', '--dry-run', '-A', '--', ...files]);
    const staged = probe.status === 0 ? runGit(['add', '-A', '--', ...files]) : probe;
    if (staged.status === 0 || attempt === waits.length
        || !/index\.lock[^\r\n]*File exists/i.test(String(staged.stderr || ''))) return staged;
    // Git 未取得索引锁时没有暂存副作用，只核过同一 HEAD 和点名索引仍在才有限重试。
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[attempt]);
    const current = runGit(['ls-files', '--stage', '--', ...files]);
    if (out(runGit(['rev-parse', 'HEAD'])) !== beforeHead || current.status !== 0 || current.stdout !== snapshot.stdout) {
      return { status: 2, stderr: '等待索引锁期间 HEAD 或点名暂存已变，保留现场' };
    }
  }
}

function waitForIndexRelease(lock, deadline) {
  return new Promise(resolve => {
    let watcher, timer;
    function finish(ok) {
      clearTimeout(timer);
      if (watcher) watcher.close();
      resolve(ok);
    }
    try {
      watcher = fs.watch(path.dirname(lock), (_event, name) => {
        if ((!name || String(name) === path.basename(lock)) && !fs.existsSync(lock)) finish(true);
      });
      watcher.once('error', () => finish(false));
      timer = setTimeout(() => finish(false), Math.max(0, deadline - Date.now()));
      if (!fs.existsSync(lock)) finish(true);
    } catch { finish(false); }
  });
}

function workingIdentities(root,files) {
  const crypto = require('node:crypto');
  return files.map(rel => {
    try {
      const file = path.join(root, rel);
      const stat = fs.lstatSync(file);
      const bytes = stat.isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file);
      return stat.mode + '/' + crypto.createHash('sha256').update(bytes).digest('hex');
    }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  });
}

/** 正常产生端遇另一笔暂存时，可等这笔自行交付。任何点名输入变化均放弃。 */
async function waitForProducerIndex(root, files, runGit, timeoutMs = 120000) {
  if (!files.length || files.some(rel => !rel || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..'))) return false;
  const pathResult = runGit(['rev-parse','--absolute-git-dir']);
  const headResult = runGit(['rev-parse','HEAD']);
  if (pathResult.status !== 0 || headResult.status !== 0) return false;
  const gitDir = out(pathResult), before = out(headResult);
  const staged = () => runGit(['diff','--cached','--quiet','--',...files]).status;
  if (staged() !== 0) return false;
  const expected = JSON.stringify(workingIdentities(root,files));
  return new Promise(resolve => {
    let watcher, timer;
    function done(result) { clearTimeout(timer); watcher?.close(); resolve(result); }
    function inspect() {
      try {
        const status = runGit(['diff','--cached','--quiet']).status;
        if (status === 1) { if (staged() !== 0) done(false); return; }
        done(status === 0 && runGit(['diff','--quiet',before,'HEAD','--',...files]).status === 0
          && JSON.stringify(workingIdentities(root,files)) === expected);
      } catch { done(false); }
    }
    try {
      watcher=fs.watch(gitDir,(_event,name)=>{ if (!name || /^(?:index|index\.lock|HEAD)$/.test(String(name))) inspect(); });
      watcher.once('error',()=>done(false));
      timer=setTimeout(()=>done(false),timeoutMs);
      inspect();
    } catch { done(false); }
  });
}

async function stageWhenAvailable(root, runGit, files, beforeHead, waitForRelease = waitForIndexRelease) {
  // 等待另一笔完成时只认本轮字节，不能拿变过的工作树或暂存面续交。
  const work = () => workingIdentities(root,files);
  const expected = work();
  const index = runGit(['ls-files', '--stage', '--', ...files]);
  if (index.status !== 0) return index;
  const deadline = Date.now() + 45000;
  let base = beforeHead;
  for (;;) {
    const result = stageNamedFiles(runGit, files, base, []);
    if (result.status === 0) return { ...result, base };
    if (Date.now() >= deadline || !/index\.lock[^\r\n]*File exists|等待索引锁期间/.test(String(result.stderr))) return result;
    const pathResult = runGit(['rev-parse', '--path-format=absolute', '--git-path', 'index.lock']);
    if (pathResult.status !== 0 || !out(pathResult) || !await waitForRelease(out(pathResult), deadline)) return result;
    const head = runGit(['rev-parse', 'HEAD']);
    const current = runGit(['ls-files', '--stage', '--', ...files]);
    if (head.status !== 0 || current.status !== 0 || current.stdout !== index.stdout
        || runGit(['diff', '--quiet', beforeHead, out(head), '--', ...files]).status !== 0
        || JSON.stringify(work()) !== JSON.stringify(expected)) {
      return { status: 2, stderr: '等待另一笔提交时点名内容已变化，保留原暂存和工作树' };
    }
    base = out(head);
  }
}

function stagedList() {
  return out(git(['diff', '--cached', '--name-only'])).split(/\r?\n/).filter(Boolean).map(norm);
}
function crInBlob(rel) {
  const r = spawnSync('git', ['show', ':' + rel], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  if (!r || r.status !== 0) return null;
  return Buffer.isBuffer(r.stdout) ? r.stdout.indexOf(13) >= 0 : false;
}
const editGuard = require('./lib/tenonrail-edit-guard.cjs');

function isDoc(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  /* 2026-11-25o：与 edit-guard ROUTES owner=ledger 同源，盖住 _delivered / evidence / knife-test 等 */
  if (editGuard.isMachineLedgerPath(p)) return false;
  return p.indexOf('docs/') === 0 || p.indexOf('.workbuddy/') === 0 || /\.md$/i.test(p);
}

async function main() {
  const argv = process.argv.slice(2);
  /* 2026-12-08：中控按槽位映射成 --apply=<值>，本件原来只认裸 --apply ⇒ flush 干跑通过但落不了盘。
   两种形态都收（今天第三次撞同一个坑：draft-rollback / tenonrail-takeover / tenonrail-commit）。 */
const apply = argv.some(function (a) { return a === '--apply' || a.indexOf('--apply=') === 0; });
  const allowDoc = argv.indexOf('--allow-doc') >= 0;
  const allowDelete = argv.indexOf('--delete') >= 0;
  const reuseStaged = argv.indexOf('--reuse-staged') >= 0;
  const releaseScope = process.env.TENONRAIL_COMMIT_AUTHORITY === 'release-ship' && !reuseStaged;
  const files = argVals(argv, 'file').map(norm).filter(Boolean);
  const msgFile = argVal(argv, 'message-file');
  const msgInline = argVal(argv, 'message');
  const problems = [];

  if (!files.length) {
    console.error('[commit] 缺 --file=<路径>（可重复）。本工具不接受「全提交」这种点法。');
    process.exit(2);
  }
  if (!msgFile && !msgInline) {
    console.error('[commit] 缺 --message-file=<文件> 或 --message=<一行标题>');
    process.exit(2);
  }

  if (releaseProduct) {
    const sv = require('./lib/tenonrail-shell-version.cjs');
    try {
      const scope = sv.releaseShellScope(MACHINE_ROOT);
      const side = scope.sides?.product;
      if (!side || side.commit || scope.transactionId!==process.env.TENONRAIL_SHELL_VERSION_TX ||
          JSON.stringify([...new Set(files)].sort())!==JSON.stringify([...side.members].sort())) {
        throw Error('产品仓点名不等于已校验的升号检查点');
      }
    } catch (error) { console.error('[commit] '+error.message); process.exit(2); }
  }
  let stagedEarly = stagedList();
  const uniq = [];
  const skipped = [];
  files.forEach(function (f) { if (uniq.indexOf(f) < 0) uniq.push(f); });

  if (releaseScope) {
    const clashes = uniq.filter(rel => stagedEarly.includes(rel)
      && git(['diff', '--quiet', '--', rel]).status !== 0);
    if (clashes.length) {
      console.error('[commit] 本轮点名件已有不同的暂存版本，保留两份：' + clashes.join('、'));
      process.exit(2);
    }
  }
  if (apply && argv.includes('--wait-producer') && process.env.TENONRAIL_COMMIT_FROM_SEAL === '1'
      && !reuseStaged && !releaseScope && stagedEarly.length) {
    if (!await waitForProducerIndex(ROOT,uniq,git)) {
      console.error('[commit] 产生端等候结束，暂存未释放或点名内容已变化，保留现场');
      process.exit(2);
    }
    stagedEarly=stagedList();
  }
  if (stagedEarly.length && !reuseStaged && !releaseScope) {
    console.error('[commit] 拒绝：暂存面非空（' + stagedEarly.length + ' 件）——先把别人的面落下或撤回，别在上面叠：');
    stagedEarly.slice(0, 10).forEach(function (f) { console.error('  - ' + f); });
    console.error('[commit] 若暂存面已与 --file 点名一致（如交付重试），加 --reuse-staged --apply');
    process.exit(2);
  }
  if (reuseStaged && stagedEarly.length) {
    const xs = stagedEarly.slice().sort();
    const ys = uniq.slice().sort();
    if (xs.length !== ys.length || xs.some(function (f, i) { return f !== ys[i]; })) {
      console.error('[commit] --reuse-staged 要求暂存面与点名集合逐字一致');
      const extra = xs.filter(function (f) { return ys.indexOf(f) < 0; });
      const miss = ys.filter(function (f) { return xs.indexOf(f) < 0; });
      if (extra.length) console.error('  暂存多出：' + extra.join(', '));
      if (miss.length) console.error('  点名未暂存：' + miss.join(', '));
      process.exit(2);
    }
  }

  /* 逐件验：存在性 / 是否幻影 / 文档放行 */
  const hygiene = require('./tenonrail-git-hygiene.cjs');
  // 暂存检查始终覆盖全部路径。下方三张表只按 uniq 查询，不缓存跨调用的 Git 状态。
  const c = hygiene.classify({root:ROOT},ROOT===MACHINE_ROOT ? uniq : undefined);
  const phantom = {};
  c.phantom.forEach(function (p) { phantom[norm(p)] = true; });
  const realMap = {};
  c.real.forEach(function (r) { realMap[norm(r.path)] = r.kind; });
  const untracked = {};
  c.untracked.forEach(function (p) { untracked[norm(p)] = true; });

  uniq.forEach(function (f) {
    const nf = norm(f);
    const abs = path.join(ROOT, f);
    const exists = fs.existsSync(abs);
    /* 2026-12-05 批量撤稿：已跟踪、已从盘上删除的 _drafts 稿，视为撤稿删除，不要求逐件 --delete。 */
    const voidDraft = !exists
      && require('child_process').spawnSync('git', ['cat-file', '-e', 'HEAD:' + nf], { cwd: ROOT, stdio: 'ignore' }).status === 0;
    if (!exists && !allowDelete && !voidDraft) {
      problems.push(f + '：文件不存在（若是删件请加 --delete）');
      return;
    }
    /* 暂存后工作区与索引相同会误判幻影；--reuse-staged 时以暂存面为准 */
    const ownerForPhantom = editGuard.whoOwns(nf);
    const machineNoopPhantom = ownerForPhantom
      && (ownerForPhantom.owner === 'machine' || ownerForPhantom.owner === 'ledger' || ownerForPhantom.owner === 'suite');
    if (exists && phantom[nf] && !((reuseStaged || releaseScope) && stagedEarly.includes(nf))) {
      /* 2026-11-25（进化清单 S2）：机器件幻影＝no-op，与无改动件同口径跳过；
         产品/稿即使没改也仍拒，不能靠「恰好没改」洗白。 */
      if (machineNoopPhantom) {
        console.warn('[commit] 跳过幻影机器件（no-op）：' + f);
        skipped.push(f);
        return;
      }
      problems.push(f + '：幻影脏件（内容与索引逐字节相同）——修法 node scripts/tenonrail-git-hygiene.cjs --fix-phantom');
      return;
    }
    if (exists && !realMap[nf] && !untracked[nf] && !((reuseStaged || releaseScope) && stagedEarly.includes(nf))) {
      /* 2026-11-22：clean 件（无 diff）不是红——空提交是 no-op，不是失败。
         发版链选到「stat 缓存脏但内容已同步」的台账时会走到这里；跳过，不判红。 */
      console.warn('[commit] 跳过无改动件：' + f);
      skipped.push(f);
      return;
    }
    if (isDoc(f) && !allowDoc) {
      problems.push(f + '：文档件须显式 --allow-doc（防止把别窗没写完的稿顺手带进来）');
    }
  });

  /* 2026-11-22：把跳过的无改动件从点名集里剔除，否则 --apply 时 git add 无变化
     → 暂存集合与点名不一致 → 停手（发版链的台账就卡在这）。 */
  if (skipped.length) {
    for (let i = uniq.length - 1; i >= 0; i--) { if (skipped.indexOf(uniq[i]) >= 0) uniq.splice(i, 1); }
  }

  if (problems.length) {
    console.error('[commit] 校验红 ' + problems.length + ' 条：');
    problems.forEach(function (p) { console.error('  - ' + p); });
    process.exit(1);
  }

  /* 2026-11-22：全部点名件都无改动时，--apply 按 no-op 收口（发版链的 clean 台账不再卡链）。 */
  if (!uniq.length && apply) {
    console.log('[commit] 无可提交件（全部无改动），按 no-op 收口');
    process.exit(0);
  }

  if (apply) {
    const kGate = require('./lib/tenonrail-commit-kernel-gate.cjs').checkKernelApply(uniq, process.env);
    if (!kGate.ok) {
      (kGate.lines || [kGate.msg || '内核权威闸红']).forEach(function (ln) { console.error(ln); });
      process.exit(kGate.status || 2);
    }
  }

  if (!apply) {
    console.log('[commit] 干跑通过：将点名提交 ' + uniq.length + ' 件');
    uniq.forEach(function (f) {
      const kind = realMap[f] || (untracked[f] ? 'new' : 'deleted');
      console.log('  ' + (kind === 'new' ? 'A' : kind === 'deleted' ? 'D' : 'M') + ' ' + f);
    });
    console.log('[commit] 要落盘加 --apply');
    process.exit(0);
  }

  const toStage = releaseScope ? uniq.filter(rel => !stagedEarly.includes(rel))
    : (reuseStaged && stagedEarly.length ? [] : uniq);
  let beforeCommit = out(git(['rev-parse', 'HEAD']));
  if (toStage.length) {
    const added = await stageWhenAvailable(ROOT, git, toStage, beforeCommit);
    if (added.base) beforeCommit = added.base;
    if (!added || added.status !== 0) {
      const details=String(added?.stderr || added?.error?.message || '').trim().split(/\r?\n/);
      const errors=details.filter(line=>!/^warning:.*(?:LF|CRLF) will be replaced|^hint:/i.test(line));
      console.error('[commit] 点名落暂存失败：' + (errors.length?errors:details).join(' ').slice(0, 520));
      process.exit(2);
    }
  }
  const ours = toStage.length ? git(['ls-files', '--stage', '--'].concat(toStage)) : null;
  function undoOwnStaging() {
    if (!ours || ours.status !== 0 || !beforeCommit || out(git(['rev-parse', 'HEAD'])) !== beforeCommit) return;
    const current = git(['ls-files', '--stage', '--'].concat(toStage));
    if (current.status !== 0 || current.stdout !== ours.stdout) {
      console.error('[commit] 点名暂存已变化，保留现场');
      return;
    }
    if (git(['reset', '-q', beforeCommit, '--'].concat(toStage)).status !== 0) {
      console.error('[commit] 本轮点名暂存还原失败');
    }
  }
  const nowStaged = stagedList();
  const extra = nowStaged.filter(function (f) { return uniq.indexOf(f) < 0; });
  const missing = uniq.filter(function (f) { return nowStaged.indexOf(f) < 0; });
  /* 2026-11-23（实测撞了三次）：别人（主会话/另一台机器）在我点名之后往索引里放了别的件，
     这段原来直接「停手不提交」⇒ 发版 preflight 的自动收口被无关的暂存件搞红。
     `git commit --only <点名>` 本来就不会带走别的件，所以"多出"只需**警告并放行**；
     "少了"才是真问题（点名的件没进暂存），仍然停手。 */
  if (extra.length) {
    console.warn('[commit] 提示：索引里还有 ' + extra.length + ' 件不在点名集合（不会被本次提交带走）：'
      + extra.slice(0, 6).join(', '));
  }
  if (missing.length) {
    console.error('[commit] 点名集合里有件没进暂存，已停手（不提交）：');
    console.error('  少了：' + missing.join(', '));
    undoOwnStaging();
    process.exit(2);
  }
  const crBadArr = [];
  uniq.forEach(function (f) { if (crInBlob(f) === true) crBadArr.push(f); });
  const crBad = crBadArr;
  if (crBad.length) {
    console.error('[commit] 入库 blob 含 CR（CRLFLOCK），已停手：' + crBad.join(', '));
    undoOwnStaging();
    process.exit(2);
  }

  if (releaseProduct) {
    try {
      require('./lib/tenonrail-shell-version.cjs').verifyShellIndex(MACHINE_ROOT,process.env.TENONRAIL_SHELL_VERSION_TX,'product');
    } catch (error) {
      console.error('[commit] 产品仓升号暂存验证：'+error.message);
      undoOwnStaging();
      process.exit(2);
    }
  }
  const touchesProduct = uniq.some(require('./tenonrail-virus-clock.cjs').tracksCommitPath);
  const previous = touchesProduct ? commitBlob(git, 'HEAD') : '';
  const oldBlobs = touchesProduct
    ? Object.fromEntries(DERIVED_FILES.map(rel => [rel, commitBlob(git, ':' + rel)])) : {};
  const args = ['commit', '-q', '--only'];
  if (msgFile) args.push('-F', msgFile); else args.push('-m', msgInline);
  args.push('--');
  const r = git(args.concat(uniq));
  if (!r || r.status !== 0) {
    /* 2026-11-30 诊断根治：旧版 slice(0,300) 只截到 LF→CRLF 的 warning，真实的 pre-commit 闸红
       全被淹在后面（实测直写者"收口红"只显示 warning、看不到哪把闸）。过滤 warning 后取正文。 */
    const rawErr = String((r && (r.stderr || r.stdout)) || '');
    const meaningful = rawErr.split(/\r?\n/).filter(function (l) { return !/LF will be replaced|CRLF will be replaced/.test(l); }).join('\n');
    console.error('[commit] git commit 失败：' + (meaningful || rawErr).slice(0, 500));
    undoOwnStaging();
    process.exit(1);
  }
  const sha = out(git(['rev-parse', '--short', 'HEAD']));
  const stat = out(git(['show', '--name-only', '--pretty=format:', 'HEAD'])).split(/\r?\n/).filter(Boolean).map(norm);
  const extraStat = stat.filter(f => !uniq.includes(f));
  const {isGeneratedHeartCommit} = require('./tenonrail-heart-drift-fix.cjs');
  const generatedHearts = extraStat.filter(f => isGeneratedHeartCommit(ROOT, f, uniq));
  const hooked = extraStat.filter(f => isSanctionedHookAdd(f) || generatedHearts.includes(f));
  let pendingIndex = false;
  if (previous) {
    try {
      for (const file of generatedHearts) oldBlobs[file] = commitBlob(git, previous + ':' + file);
      const adjusted = settleDerivedIndex(git, previous, commitBlob(git, 'HEAD'), oldBlobs, generatedHearts);
      if (adjusted.length) console.log('[commit] 派生物索引已对齐本次提交：' + adjusted.join(', '));
    } catch (error) { pendingIndex = true; console.error('[commit] ' + error.message); }
  }
  const mismatch = extraStat.filter(f => !hooked.includes(f));
  console.log('[commit] 已提交 ' + sha + '（' + stat.length + ' 件）');
  if (hooked.length) {
    console.log('[commit] 钩子当笔自加 ' + hooked.length + ' 件（病毒戳／心脏锁／新件联动登记，合法）：' + hooked.join(', '));
  }
  if (mismatch.length) {
    console.error('[commit] ! HEAD 里出现点名之外的文件：' + mismatch.join(', '));
    /* MISMATCH_ROLLBACK_20261208：不留下不合规的提交。
       旧行为只报错退出，提交已经落地——"一笔只含点名件"这条纪律被永久破坏（12-08 实测三次）。
       现在：回退【本次提交】（用 sha 而不是 HEAD，因为钩子可能在它之后又提交了一笔），
       改动退回暂存区，重提交前必须先把非点名件清掉。 */
    try {
      git(['reset', '--soft', sha + '~1']);
      console.error('[commit] 已回退本次提交 ' + sha + '（改动回到暂存区）；请先清掉非点名件再提交');
    } catch (eRoll) {
      console.error('[commit] 回退失败（提交 ' + sha + ' 仍在）：' + String(eRoll && eRoll.message).slice(0, 120));
    }
    process.exit(1);
  }
  process.exit(pendingIndex ? 3 : 0);
}

/* 纯函数：判据是否把该文件识别为钩子合法自加（供 self-check 与非恒绿验证）。 */
function isSanctionedHookAdd(f) {
  return SANCTIONED_AUTO_ADD.test(String(f || '')) || AUTO_REGISTERED_BY_HOOK.test(String(f || '')) || RUNTIME_LEDGER.test(String(f || ''));
}
module.exports = { settleDerivedIndex, stageNamedFiles, stageWhenAvailable, waitForIndexRelease, waitForProducerIndex, isSanctionedHookAdd };

if (require.main === module && (process.argv.indexOf('--self-check-extra') >= 0
  || process.argv.indexOf('--self-check') >= 0)) {   /* 2026-12-07：--self-check 与 --self-check-extra 同义，供六边形真跑 SSOT */
  const cases = [
    ['regression/local/virus-stamp.txt', true],
    ['regression/local/foreign-heart.cjs', false],
    ['regression/local/foreign-suite.cjs', false],
    ['regression/manifests/arch-parts.json', true],
    ['docs/鲁班锁技术手册.md', true],
    ['regression/manifests/tenonrail-tools.json', true],
    ['content/js/tenonrailStatusBar.js', false],
    ['docs/_机器账本/账/machine-write.jsonl', true],
    ['docs/wip/_机器写账.jsonl', true],
    ['regression/manifests/ship-block-lights.json', true],
    ['regression/manifests/red-lab.jsonl', true],
    ['scripts/lib/tenonrail-host-bridge.cjs', false]
  ];
  let ok = true;
  cases.forEach(function (c) { const got = isSanctionedHookAdd(c[0]); if (got !== c[1]) { ok = false; console.error('[FAIL] ' + c[0]); } else console.log('[OK] ' + c[0] + ' → ' + got); });
  process.exit(ok ? 0 : 1);
}

if (require.main === module) main().catch(error => { console.error('[commit] ' + error.message); process.exitCode = 2; });
