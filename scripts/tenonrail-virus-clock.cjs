'use strict';
/* 2026-11-30 只读哨兵：时钟写戳(regression/**)属受控产出端，写前解锁写后恢复（欠账22） */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);

/**
 * 发版时钟（§4.2-64）。整包回归之前先跑。
 * 产品树最近一次提交不得晚于规范与 ship-spec-lock。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

/* 2026-11-23（接缝普查）：本件判"产品提交不晚于病毒库"，读的是 **git 历史** ⇒ 一律打主仓；
   发版链里它可能在快照上下文被调，快照不是 git 仓库，跑 `git log` 会返回空串、判成"没提交"。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');

const VIRUS_CORE = [
  'docs/鲁班锁-实施方案标准规范.md',
  'regression/local/ship-spec-lock.cjs',
];
const VIRUS_STAMP = 'regression/local/virus-stamp.txt';
const VIRUS_FILES = VIRUS_CORE.concat([VIRUS_STAMP]);

const surface = require('./lib/tenonrail-product-surface.cjs');
const PRODUCT_RELS = [
  ...surface.PRODUCT_PREFIXES.map(prefix=>prefix.replace(/\/$/,'')),
  'scripts/tenonrail-repair-table.cjs',
  ...surface.SITE_ENTRY_FILES,
];

// 历史、提交钩子和点名入库后的索引整理同源。移动端既有全目录带戳口径保留。
function tracksCommitPath(rel) {
  const name = surface.normRel(rel);
  return name.startsWith('mobile/') || matchesHistoryPath(name);
}

function matchesHistoryPath(name) {
  return PRODUCT_RELS.some(rel=>name===rel || name.startsWith(rel+'/'));
}

function gitLastChange(root, rels) {
  /* 2026-12-01 P0-4 根治：worktree 共享 git 历史——发版中主树并行提交的"最新产品提交"
     会被快照里的时钟判据读到，导致产品时间 > 快照旧戳而假红。
     发版链传 TENONRAIL_SHIP_SNAP_HEAD（本轮快照SHA），只查到那一版为止的产品提交；
     主树其后的提交不进本轮判据。非发版场景无此变量，维持原口径。 */
  const snap = String(process.env.TENONRAIL_SHIP_SNAP_HEAD || '').trim();
  const args = ['log', '-1', '--format=%H %ct'];
  if (snap) {
    if (!/^[0-9a-f]{7,40}$/i.test(snap)) throw new Error('冻结时钟缺有效快照 SHA');
    args.push(snap);
  }
  args.push('--');
  args.push.apply(args, rels);
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('时钟读取 Git 历史失败：' + String(r.stderr || '').trim());
  const [sha, ct] = String(r.stdout || '').trim().split(/\s+/);
  return { sha, ct: Number(ct) || 0 };
}

function gitDirtyNames(root) {
  const opts = { cwd: root, encoding: 'utf8' };
  const env = Object.assign({}, process.env, { LANG: 'C.UTF-8' });
  const a = spawnSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only', 'HEAD'], Object.assign({}, opts, { env }));
  const b = spawnSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only', '--cached'], Object.assign({}, opts, { env }));
  if (a.status !== 0 || b.status !== 0) throw new Error('时钟无法读取工作树或暂存面');
  return (a.stdout + '\n' + b.stdout)
    .split(/\r?\n/)
    .map(function (s) {
      return s.trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
    })
    .filter(Boolean);
}

function isProductVirusPath(rel) {
  const n = String(rel || '').replace(/\\/g, '/');
  /* RELEASE-LOOP-GUARD（2026-11-11）：0 字节占位件不是产品改动。今晚
     content/.gitkeep 被删未提交，一个空文件就让 dirtyProd 非空、整条发版链卡死。 */
  const base = n.split('/').pop();
  if (['.gitkeep', '.gitattributes', '.gitignore', '.keep'].indexOf(base) >= 0) return false;
  if (/^mobile\/www\//.test(n)) return false;
  if (n === 'includes/tenonrail_app_version.php') return false;
  if (n === 'mobile/android/app/build.gradle') return false;
  return matchesHistoryPath(n);
}

function clockOk(dirtyProd, dirtyVirus, prodCt, virusCt) {
  /* 2026-11-28 死锁根修：11-24 已把「产品提交当笔带戳」机器化（single-writer hook 在
     pre-commit 里 bump virus-stamp 并 git add 进本次提交）。但旧判定仍要求 VIRUS_CORE
     两件（规范.md/ship-spec-lock.cjs）也同时在脏件里——产品刀没碰它们 ⇒ 恒 false ⇒
     hook 自己把 stamp add 了、自己又判红 ⇒ 所有产品提交卡死。
     正路：stamp 已在脏/暂存面（将随本次提交入库）即视为时钟已带戳。 */
  if (dirtyProd.length) {
    if (dirtyVirus.indexOf(VIRUS_STAMP) >= 0) return true;
    return VIRUS_CORE.every(function (f) { return dirtyVirus.indexOf(f) >= 0; });
  }
  if (prodCt > 0) return virusCt > 0 && prodCt <= virusCt;
  return true;
}

function virusFresh(root) {
  const pinned = String(process.env.TENONRAIL_SHIP_SNAP_HEAD || '').trim();
  const dirty = pinned ? [] : Array.from(new Set(gitDirtyNames(root)));
  const dirtyProd = dirty.filter(isProductVirusPath);
  const dirtyVirus = dirty.filter(function (n) { return VIRUS_CORE.indexOf(n) >= 0 || n === VIRUS_STAMP; });
  const product = gitLastChange(root, PRODUCT_RELS);
  const virus = gitLastChange(root, VIRUS_FILES);
  let ok = clockOk(dirtyProd, dirtyVirus, product.ct, virus.ct);
  if (ok && !dirtyProd.length && product.sha && virus.sha && product.ct === virus.ct && product.sha !== virus.sha) {
    const order = spawnSync('git', ['merge-base', '--is-ancestor', product.sha, virus.sha], { cwd: root });
    if (order.status !== 0 && order.status !== 1) throw new Error('时钟无法判断同秒提交的先后顺序');
    ok = order.status === 0;
  }
  return { ok, prodCt: product.ct, virusCt: virus.ct, dirtyProd };
}

function bumpVirusStamp(root) {
  const rel = VIRUS_STAMP;
  const abs = path.join(root, rel);
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const before = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
  const next = Buffer.from(new Date().toISOString() + '\n', 'utf8');
  try {
    fs.writeFileSync(abs, next);
    const row = ledger.record(root, 'bump', rel, { machine: 'tenonrail-virus-clock', why: 'tenonrail-virus-clock' });
    if (!row || !row.hash || row.hash !== ledger.hashOfFile(root, rel)) throw new Error('新戳未取得有效出身凭据');
  } catch (error) {
    let restored = false;
    try {
      const current = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
      if (current && current.equals(next)) {
        if (before) fs.writeFileSync(abs, before);
        else fs.unlinkSync(abs);
        restored = true;
      } else restored = current === before || (!!current && !!before && current.equals(before));
    } catch (_) { /* 输出待核路径并保留现场 */ }
    throw new Error(rel + '：' + error.message + (restored ? '；旧戳已保留' : '；路径仍待核对'), { cause: error });
  }
  return rel;
}

function stageProductStamp(root) {
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  // Use the calling commit's index: git commit --only gives the hook a private one.
  const git = args=>spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});
  const status = git(['status','--porcelain=v1','--untracked-files=all','--',VIRUS_STAMP]);
  if (status.status !== 0) throw Error('无法核对时钟暂存面');
  if (status.stdout.trim()) {
    const prior = ledger.readLedger(root).filter(row=>row.path===VIRUS_STAMP).at(-1);
    const hash = ledger.hashOfFile(root,VIRUS_STAMP);
    if (prior?.machine !== 'tenonrail-virus-clock' || !hash || prior.hash !== hash) throw Error('病毒戳已有其他改动，保留现场');
    const staged = git(['diff','--cached','--quiet','--',VIRUS_STAMP]);
    if (staged.status !== 0 && (staged.status !== 1 || ledger.hashOfIndex(root,VIRUS_STAMP)!==hash)) throw Error('病毒戳已有不同的暂存内容');
  }
  bumpVirusStamp(root);
  const expected = ledger.hashOfFile(root,VIRUS_STAMP);
  const added = git(['add','--',VIRUS_STAMP]);
  if (added.status !== 0 || !expected || ledger.hashOfIndex(root,VIRUS_STAMP)!==expected) throw Error('本次病毒戳落暂存后回读不符');
  return VIRUS_STAMP;
}

function main() {
  const root = path.join(__dirname, '..');
  const bump = process.argv.indexOf('--bump') >= 0;
  const v = virusFresh(root);
  if (v.ok) {
    console.log('[OK] 发版时钟：产品提交不晚于病毒库');
    return;
  }
  /* RELEASE-LOOP-GUARD（2026-11-11）：点名脏件，给出可执行修法。
     今晚报错只有一句「产品提交不得晚于病毒库」，主窗看不出是哪几件没入库，
     只能反复重发 ⇒ 90 分钟空转。 */
  if (v.dirtyProd && v.dirtyProd.length) {
    console.error('[发版时钟] 未提交的**产品件**共 ' + v.dirtyProd.length + ' 件（逐件点名）：');
    v.dirtyProd.forEach(function (f) { console.error('    - ' + f); });
    console.error('  修法：git commit --only ' + v.dirtyProd.join(' ') + ' -m "发版前收口产品改动"');
    console.error('  然后 node scripts/tenonrail-virus-clock.cjs --bump 并把 virus-stamp.txt 同笔或更晚入库。');
    console.error('  （只准点名提交，禁 git add -A / git add .；重发同一条链不会改变这个结果）');
  } else {
    console.error('[发版时钟] 产品提交时间 ' + v.prodCt + ' 晚于病毒库 ' + v.virusCt
      + '（时钟戳落后，须 bump 并入库，不是工作区脏件问题）');
  }
  if (bump) {
    const stampAbs = path.join(root, VIRUS_STAMP);
    const before = fs.existsSync(stampAbs) ? fs.readFileSync(stampAbs) : null;
    let rel;
    try { rel = bumpVirusStamp(root); }
    catch (error) {
      console.error('[FAIL] 发版时钟产出失败：' + error.message);
      process.exitCode = 2;
      return;
    }
    /* P0-3 样板自收口：写戳后即提交入库（走 tenonrail-commit 内核），不再把「提交」留给调用方；
       提交失败回滚旧戳，不留半成品现场。 */
    const msgFile = path.join(root, '.cache', 'tmp', 'virus-bump-commit-' + process.pid + '.txt');
    try {
      fs.mkdirSync(path.dirname(msgFile), { recursive: true });
      fs.writeFileSync(msgFile, 'release: 时钟戳自收口提交\n', 'utf8');
      const commit = spawnSync(process.execPath,
        ['scripts/tenonrail-commit.cjs', '--apply', '--message-file=' + msgFile, '--file=' + VIRUS_STAMP],
        { cwd: root, encoding: 'utf8', windowsHide: true });
      if (commit.status !== 0) {
        throw new Error(String(commit.stderr || commit.stdout || '').trim().slice(-200));
      }
      console.error('[bump] 已写入并入库 `' + rel + '`（自收口）。');
    } catch (error) {
      try {
        if (before) fs.writeFileSync(stampAbs, before);
        else if (fs.existsSync(stampAbs)) fs.unlinkSync(stampAbs);
      } catch (_) {}
      console.error('[FAIL] 发版时钟自收口失败：' + error.message + '；旧戳已回滚');
      process.exitCode = 2;
      return;
    } finally {
      try { fs.unlinkSync(msgFile); } catch (e) {}
    }
    console.error('[bump] 时钟动作完成；发版前仍须 `node scripts/tenonrail-virus-clock.cjs` 复验绿。');
    process.exit(0);
  }
  console.error('[FAIL] 产品提交不得晚于病毒库');
  console.error('禁止「无新坑就不带病毒库」。产品刀同提交带规范或 ship-spec，或立刻 node scripts/tenonrail-virus-clock.cjs --bump 入库后再发版。整包回归还没开始。');
  process.exit(1);
}

module.exports = {
  VIRUS_FILES: VIRUS_FILES,
  tracksCommitPath,
  clockOk: clockOk,
  virusFresh: virusFresh,
  isProductVirusPath: isProductVirusPath,
  bumpVirusStamp: bumpVirusStamp, stageProductStamp,
};

if (require.main === module) main();
