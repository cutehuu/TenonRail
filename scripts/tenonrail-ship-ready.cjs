#!/usr/bin/env node
'use strict';
/* 发版五检：ci-subset/A11 计数、clean 报告、ship-spec-lock、handover-auto。只读；--write 才修清单/报告/交接。
 *
 * 2026-11-23（§7.5 两套账）：发版链内（TENONRAIL_DEPLOY_DAEMON=1）**不跑 worktree clean、也不覆核日常账**。
 * 发版的证据只有一份——qa_local 在快照树上跑的那次 clean（ci-clean-smoke.snapshot.json，tree=snapshot）。
 * 链里再验一遍日常账，就是一次发版跑两遍全量（585＋585）；而日常账的树（HEAD 检出）与快照同源，
 * 它能给的信息快照那次都给，且更近（快照含本轮要发的 mobile/www）。
 * 日常口径一行没变：独立入口（发版机 --once／手工 --write，无 DAEMON）照旧跑 worktree clean 刷日常账。 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const countLib = require('./lib/tenonrail-suite-count-lib.cjs');
/* 计数不再写死（2026-11-17 类型四）：EXPECT 由 ci-subset.json 现读。
   旧做法是「一处改、十四处跟」，每加一个套件都要把十几个文件刷一遍，
   漏一处就在 clean 最后一刻红。自洽与登记完整性由 countLib.verify 判。 */
const EXPECT = (function () {
  try { return countLib.counts(countLib.readSub(ROOT)); } catch (e) { return { total: -1, incloud: -1, localOnly: -1 }; }
})();
const SUB = 'regression/ci-subset.json';
const CLEAN = 'regression/manifests/ci-clean-smoke.json';
const STALE = 'manual:stale-gate-n2-batch2-3';

/* 「我在发版链里吗」——只有这一条判据，别再造第二个开关。
   TENONRAIL_DEPLOY_DAEMON=1 是入口硬性要求（没有它编排器直接 exit 3），子步骤全部继承它；
   隔离与否（TENONRAIL_DEPLOY_ISOLATED）不影响这条：非隔离发版同样由 qa_local 验主树，不另跑 clean 账。 */
function inShip() {
  return String(process.env.TENONRAIL_DEPLOY_DAEMON || '') === '1';
}

function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
// Five-check subprocesses use their own verification context. Importing this module
// must preserve the caller's frozen release inputs for the later APK build.
function reviewChildEnv(extra) {
  const env = {...process.env, ...extra};
  delete env.TENONRAIL_SHIP_READ_ROOT;
  delete env.TENONRAIL_SHIP_SNAPSHOT_ISO;
  delete env.TENONRAIL_SHIP_READ_HEAD;
  delete env.TENONRAIL_SHIP_READ_PRODUCT_HEAD;
  delete env.TENONRAIL_SHIP_READ_GENERATED_SHA;
  return env;
}

function run(cmd, args) {
  return cp.spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 900000,
    env: reviewChildEnv({
      TENONRAIL_EVOLVE_RERUN: '1',
      ...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(ROOT, args),
    }),
  });
}
function liveRoot() {
  /* 2026-11-23：隔离发版里本文件从**快照树**跑，快照是目录拷贝、不是 git 仓库 ⇒ 这里的 git 全部失败
     ⇒ `cleanFresh` 永远 false ⇒ `--reuse-clean` 跳过不了全量回归（实测 apk_build 白跑 662 套件 22 分钟）。
     统一打到主仓：`git rev-parse --git-common-dir` 的上一级（快照里也能算出来）。 */
  try {
    const c = cp.spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).stdout;
    const p = String(c || '').trim();
    if (p) {
      const abs = path.resolve(ROOT, p);
      if (path.basename(abs) === '.git') return path.dirname(abs);
    }
  } catch (e) { /* 回落 */ }
  return ROOT;
}
function gitRun(args) {
  return cp.spawnSync('git', ['-c', 'safe.directory=*', '-C', liveRoot()].concat(args), {
    cwd: ROOT, encoding: 'utf8', timeout: 900000,
  });
}
function head() {
  const r = gitRun(['rev-parse', 'HEAD']);
  return String(r.stdout || '').trim();
}
/* clean 报告是否覆盖当前产品树：
   - head 相等 ⇒ 绿；
   - clean.head 是 HEAD 的祖先，且 clean.head..HEAD 之间没有产品件改动 ⇒ 绿；
   - 否则（改了产品 / 报告来自别的树 / 读不到 SHA）⇒ 红，必须重跑全量 clean。
   只认 tenonrail-product-surface.cjs 的产品面（content/download/share/legal/pay/api/includes/mobile/android/app/src），
   与 tenonrail-virus-clock.cjs 的 PRODUCT_RELS 同口径；占位件 .gitkeep 不算产品改动。 */
function cleanFresh(curHead, reportHead, reportFail) {
  /* 红报告永不过期：报告里还有 fail，就不是「可以覆盖当前产品树」的证据。
     2026-11-18 修正：原先只判 head 祖先与产品件改动，不看 fail；发版机挡灯因此会把
     「报告还是红的、但环境类 diagnose 已在盘上」读成 fresh，五盏全灭。 */
  if (Array.isArray(reportFail) && reportFail.length) return false;
  if (!/^[0-9a-f]{7,40}$/i.test(String(curHead || '')) || !/^[0-9a-f]{7,40}$/i.test(String(reportHead || ''))) return false;
  if (String(curHead) === String(reportHead)) return true;
  const anc = gitRun(['merge-base', '--is-ancestor', String(reportHead), String(curHead)]);
  if (anc.status !== 0) return false;
  const diff = String(gitRun(['diff', '--name-only', String(reportHead) + '..' + String(curHead)]).stdout || '');
  const names = diff.split(/\r?\n/).map(function (x) { return x.trim().replace(/\\/g, '/'); }).filter(Boolean);
  /* 产品面单一来源（含 download/share/legal/pay）：见 scripts/lib/tenonrail-product-surface.cjs
     围墙内 content/ 仍是产品面（病毒钟照跑）。S-10：若期间产品件全部落在 claim 围墙，
     不使全量 clean 过期。混改（有围墙外产品件）仍过期。空 claim 名单则任何产品件都过期。 */
  return !productHitsExpireClean(names, loadClaimedWall(ROOT));
}

function loadClaimedWall(root) {
  const abs = path.join(root || ROOT, 'regression', 'suite-labels.json');
  let labels = {};
  try { labels = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { return []; }
  const wall = [];
  Object.keys(labels).forEach(function (k) {
    const lab = labels[k];
    if (!lab || lab.claim !== true) return;
    (lab.reads || []).forEach(function (r) {
      const n = String(r || '').replace(/\\/g, '/');
      /* 2026-11-22 收口归块：围墙不再只认 content/——api/、includes/ 归进块之后同样不使 clean 过期。 */
      if (/^(content|api|includes)\//.test(n) && wall.indexOf(n) < 0) wall.push(n);
    });
  });
  return wall;
}

/** 这些改动要不要让 clean 报告过期。true＝过期须重跑全量。 */
function productHitsExpireClean(names, claimedWall) {
  const surface = require('./lib/tenonrail-product-surface.cjs');
  const prod = (names || []).map(function (x) { return String(x || '').replace(/\\/g, '/'); }).filter(function (rel) {
    return surface.isProductFile(rel);
  });
  if (!prod.length) return false;
  const wall = (claimedWall || []).map(function (x) { return String(x || '').replace(/\\/g, '/'); });
  if (wall.length && prod.every(function (f) { return wall.indexOf(f) >= 0; })) return false;
  return true;
}

function shipLockFailures(result) {
  if (result.status === 0) return [];
  return (String(result.stdout || '') + '\n' + String(result.stderr || '')).split(/\r?\n/)
    .map(line => line.trim()).filter(line => /^\[FAIL\]/.test(line))
    .map(line => line.replace(/^\[FAIL\]\s*/, '')).slice(0, 12);
}

function collect() {
  const sub = readJson(SUB);
  const clean = readJson(CLEAN);
  const shipLock = run(process.execPath, [path.join('regression', 'run.cjs'), 'local', '--only=ship-spec-lock', '--timeout=180000']);
  const curHead = head();
  return {
    head: curHead,
    sub: {
      total: sub.total,
      incloud: sub.incloud.length,
      localOnly: sub.localOnly.length,
      stale: sub.localOnly.some(function (x) { return String(x.reason || '').indexOf(STALE) >= 0; })
    },
    clean: {
      head: clean.head,
      total: clean.total,
      ran: clean.ran,          /* 全轨实跑数（与 ci-subset.incloud 同口径）；total 是 ship-rail 视图 */
      fail: clean.fail,
      /* 时序修复（2026-11-11）：报告 head 与 HEAD 强相等是结构病根——
         clean 报告是入库文件，把「刷到 HEAD」的报告 commit 那一笔本身就推进 HEAD，
         于是报告写完即过期，每轮发版被迫重跑 8-9 分钟全量 clean。
         改判「被测树 = HEAD 祖先/相等，且其间没有产品件改动」：
         报告入库不再自动失效；真动过产品件仍必须重跑。 */
      fresh: cleanFresh(curHead, clean.head, clean.fail),
      diagnose: Array.isArray(clean.diagnose) ? clean.diagnose : []
    },
    shipLockOk: shipLock.status === 0,
    shipLockFailures: shipLockFailures(shipLock)
  };
}
function judge(f) {
  const fails = [];
  if (!f || !f.sub) fails.push('清单读不到');
  else {
    if (f.sub.total !== f.sub.incloud + f.sub.localOnly) {
      fails.push('ci 计数不自洽（total ' + f.sub.total + ' ≠ incloud ' + f.sub.incloud + ' + localOnly ' + f.sub.localOnly + '，跑 tenonrail-suite-count.cjs --check）');
    }
    if (f.sub.stale) fails.push('A11 stale 例外仍在');
  }
  /* 发版链内不覆核日常 clean 账（见文件头）。三条一起让路：新鲜度、total 对账、
     红报告分诊——它们描述的都是「日常账覆盖不覆盖当前产品树」，而本轮发版的证据
     是 qa_local 那份快照账（它红了就是链红，比这里更近）。 */
  if (!inShip()) {
    if (!f.clean || f.clean.fresh !== true) fails.push('clean 报告未覆盖当前产品树（HEAD 过期或期间改过产品件，须 tenonrail-ship-ready.cjs --write 重跑）');
    /* 2026-11-27：口径修正——clean 账的 total 是 ship-rail 视图数（586），
       ran 才是本次全轨实跑数（676，与 ci-subset.incloud 同口径）。
       原来拿 total 比 incloud 永远差一截（ship 轨本来就不跑全部），是假红。 */
    if (f.clean && f.sub && f.clean.ran !== f.sub.incloud) fails.push('clean ran 与 incloud 不符（ran=' + f.clean.ran + ' incloud=' + f.sub.incloud + '）');
    if (f.clean && Array.isArray(f.clean.fail) && f.clean.fail.length) {
      let cls = { env: [], product: [] };
      try { cls = require('./tenonrail-ship-machine.cjs').classify(f.clean.diagnose || []); }
      catch (eCls) { cls = { env: [], product: [] }; }
      if (cls.env.length && !cls.product.length) {
        const jsdomOnly = cls.env.every(function (e) { return e.kind === 'jsdom'; });
        fails.push(jsdomOnly
          ? 'clean 环境失败 ' + cls.env.length + '（缺 jsdom，可修，先 --repair-env，不把产品当失败）'
          : 'clean 环境失败 ' + cls.env.length + '（非 jsdom，需人工看原因列，不自动修）');
      } else if (cls.product.length) {
        fails.push('clean 产品失败 ' + cls.product.length + '（不自动重跑）');
      } else {
        fails.push('clean 有失败 ' + f.clean.fail.length);
      }
    }
  }
  /* 2026-11-12（第 5 座岛跑三轮之后）：加一座岛要往 six 处台账各登记一行，漏一个就是
     「全量 clean 跑 9 分钟、最后红一条」。这一步秒级，且把两类分开：
       记账（能自动补）→ 直接告诉人跑 --write；判断（归哪个域/挂哪把套件）→ 指出改哪个文件。
     所以它排在五检里，红了当场知道补什么，不用等 clean 跑完。 */
  try {
    const ob = require('child_process').spawnSync(process.execPath,
      [path.join('scripts', 'tenonrail-island-onboard.cjs'), '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env: reviewChildEnv() });
    if (ob.status !== 0) {
      let n = 0;
      try { n = (JSON.parse(String(ob.stdout || '{}')).red) || 0; } catch (e) { n = 0; }
      fails.push('岛接入未收口（' + n + ' 项）：node scripts/tenonrail-island-onboard.cjs 看明细，记账类可 --write');
    }
  } catch (eOn) {
    fails.push('岛接入自检跑不起来：' + (eOn && eOn.message));
  }

  if (!f.shipLockOk) {
    const observed = Array.isArray(f.shipLockFailures) ? f.shipLockFailures : [];
    if (observed.length) observed.forEach(line => fails.push('ship-spec-lock：' + line));
    else fails.push('ship-spec-lock 红');
  }
  return fails;
}
function writeAll(f) {
  let r = run(process.execPath, [path.join('scripts', 'tenonrail-ci-subset.cjs'), '--write']);
  if (r.status !== 0) return 'ci-subset --write 失败';
  const sub = readJson(SUB);
  const clean = readJson(CLEAN);
  /* 发版链内不跑 worktree clean（§7.5 两套账）：本轮的全量证据由 qa_local 在快照树上跑，
     写 `ci-clean-smoke.snapshot.json`。这里再跑一次就是一次发版两遍全量（585＋585）。 */
  if (inShip()) {
    console.log('[ship-ready] 发版链内：跳过 worktree clean（证据由 qa_local 的快照账出，tree=snapshot）');
  /* 2026-11-27：口径与 judge 第167行统一——clean.total 是 ship-rail 视图(586)，
     ran 才是全轨实跑数(676，与 ci-subset.incloud 同口径)。原来拿 total 比 incloud
     永远差一截 ⇒ 每次 --write 都白跑一遍全量 clean-smoke，且全量含 machine/hygiene 轨
     假红 ⇒ --write 恒失败、报告永远刷不新鲜。 */
  } else if (!cleanFresh(f.head, clean.head, clean.fail) || clean.ran !== sub.incloud.length || (clean.fail || []).length) {
    /* 2026-11-27：与发版链 qa_local 同口径——只跑 ship 轨（手册 §7.5：machine/hygiene
       归日常 CI，不挡发版）。原来链外 --write 跑全量，把 ship 轨账覆盖成 all-clean，
       又因 machine/hygiene 假红恒失败，报告永远刷不新鲜。 */
    /* 2026-11-28 两修：①旧版 path.join 把 `--only-rail=ship` 当路径段拼进去，命令根本起不来；
       ②主人令「每次跑套件先问套件机」——先拿总调度计划留痕，再跑（执行串同 qa_local）。 */
    try {
      const cp = require('child_process');
      const dr = cp.spawnSync(process.execPath,
        ['scripts/tenonrail-suite-machine.cjs', '--dispatch', '--rail=ship', '--json'],
        { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: reviewChildEnv() });
      let dp = null;
      if (dr.status === 0) dp = JSON.parse(String(dr.stdout || '').trim());
      console.log('[ship-ready] 套件机总调度：' + (dp ? (dp.names.length + ' 把 ship 候选') : '失败⇒fail-closed 全 ship 轨'));
    } catch (eDispatch) { console.log('[ship-ready] 套件机取计划失败（不挡）：' + String(eDispatch && eDispatch.message || eDispatch).slice(0, 80)); }
    r = run(process.execPath, [path.join('scripts', 'tenonrail-ci-clean-smoke.cjs'), '--only-rail=ship']);
    if (r.status !== 0) {
      try {
        const c = readJson(CLEAN);
        (c.diagnose || []).forEach(function (d) {
          console.error('[发版机] ' + d.name + ' exit=' + d.exit);
          (d.fails || []).forEach(function (l) { console.error('  ' + l); });
        });
      } catch (eD) {}
      return 'clean-smoke 失败';
    }
  }
  return '';
}
async function main() {
  let f = collect();
  if (process.argv.indexOf('--write') >= 0) {
    /* 2026-11-12：时钟 bump 原先只在发版链首的 preflight 里做，于是「手工跑一次 clean」
       会绕过它，9 分钟后在 ship-spec-lock 上红一条（第 5 座岛第 2 轮就是这么红的）。
       bump 是记账、幂等、毫秒级；放在这里等于把两条入口并成一条。
       写出的 stamp 会作为工作区改动留着，随本轮提交一起入库。 */
    try {
      const sp = require('child_process').spawnSync;
      const ck = sp(process.execPath, [path.join('scripts', 'tenonrail-virus-clock.cjs'), '--bump'], { encoding: 'utf8', env: reviewChildEnv() });
      if (ck.status === 0) {
        /* 只写文件没用：判据比的是**病毒库文件的最后提交时间**（gitLastCt）。
           所以 bump 必须紧跟一次提交，否则等于没 bump —— 而脏着的 stamp 还会让下一笔提交带错东西。 */
        /* 先看有没有真改动：bump 写入的值与已提交内容相同时（同一毫秒/已是最新），
           直接提交会被 tenonrail-commit 判成「既不是真改动也不是未跟踪新件」而误报失败。 */
        const st = sp('git', ['status', '--porcelain', 'regression/local/virus-stamp.txt'], { encoding: 'utf8' });
        if (!String(st.stdout || '').trim()) {
          /* 2026-11-12：这里原来是 `return` —— 一旦时钟无需提交，整个 main 就结束了，
             后面的 writeAll()（重跑 clean 报告 / ci-subset / handover）**一次都没执行**，
             于是 `--write` 打完一行「跳过提交」就退出，clean 报告仍是旧的，
             ship_ready 继续红，而人以为已经重建过了。只跳过提交，不跳过重建。 */
          console.log('[ship-ready] 病毒库时钟无变化（已是最新提交内容），跳过提交');
        } else {
          const cm = sp(process.execPath, [path.join('scripts', 'tenonrail-commit.cjs'),
            '--file=regression/local/virus-stamp.txt', '--allow-doc',
            '--message=病毒库时钟跟账（ship-ready --write 自动）', '--apply'], { encoding: 'utf8', env: reviewChildEnv() });
          if (cm.status === 0) console.log('[ship-ready] 病毒库时钟已 bump 并提交');
          else {
            /* 别只报「失败」—— 上一版就是这么把原因吞掉的，结果下一轮又在同一个地方红。 */
            const why = String((cm.stdout || '') + (cm.stderr || '')).trim().split(/\r?\n/).slice(-3).join(' | ');
            console.log('[ship-ready] 时钟已 bump 但提交失败（' + why + '），须手工提交 regression/local/virus-stamp.txt');
          }
        }
      }
    } catch (eCk) { /* 时钟工具异常不挡 clean：真红会由 ship-spec-lock 指出 */ }
    const why = writeAll(f);
    if (why) { console.error('[FAIL] ' + why); process.exit(1); }
    f = collect();
  }
  const fails = judge(f);
  /* 结构的错（盘上有套件没登记 / 登记了盘上没有）只有扫盘能看出来，纯 judge 看不到。
     这两类正是 2026-11-16「五个新套件没进 ci-subset，--shards 给假绿灯」的病根。 */
  countLib.verify(ROOT).fails.forEach(function (x) { fails.push('套件清单：' + x); });
  if (process.argv.indexOf('--write') < 0 && f.sub && EXPECT.total >= 0
    && (f.sub.total !== EXPECT.total || f.sub.incloud !== EXPECT.incloud || f.sub.localOnly !== EXPECT.localOnly)) {
    fails.push('开跑时的 EXPECT ' + EXPECT.total + '/' + EXPECT.incloud + '/' + EXPECT.localOnly
      + ' 与现读清单 ' + f.sub.total + '/' + f.sub.incloud + '/' + f.sub.localOnly + ' 不一致');
  }
  const lastBody = JSON.stringify({ at: new Date().toISOString(), head: f.head, fails: fails }, null, 2) + '\n';
  const lastWrite = await require('./lib/tenonrail-write-retry.cjs').writeReleaseManifest(
    liveRoot(), 'regression/manifests/ship-ready-last.json', lastBody);
  if (!lastWrite.ok) {
    fails.push('五检账写不进去：' + ((lastWrite.error && lastWrite.error.message) || 'write'));
  }
  if (fails.length) {
    fails.forEach(function (x) { console.error('[FAIL] ' + x); });
    process.exit(1);
  }
  console.log('[OK] 发版五检全绿：ci=' + f.sub.total + '/' + f.sub.incloud + '/' + f.sub.localOnly + ' clean=' + f.clean.total + ' head=' + f.head.slice(0, 8));
}
if (require.main === module) main().catch(error=>{
  console.error('[FAIL] 发版五检：'+error.message);
  process.exitCode=1;
});
/**
 * 只判「clean 报告是否覆盖当前产品树」，不跑任何子进程。
 *
 * 为什么单拎出来：发版链首的 preflight 要判断「要不要重跑全量 clean」，
 * 而 collect() 顺带会跑 ship-spec-lock 套件与 handover（约 60 秒）——
 * 紧接着的 ship_ready 步骤又要跑一遍，等于每轮白等一分钟。
 * 结论由采集器给：clean 只是一次 git 查询，毫秒级；五检本身留给 ship_ready 那一步。
 */
function cleanOnly() {
  /* 2026-11-23（第四次修同一个症状，这次修到根）：
     `--reuse-clean` 要回答的问题是「**这一轮要发的这棵树**验过了吗」。
     旧实现拿主树 HEAD 与账比、还要看"期间有没有产品件改动"——那套口径适合日常账，
     用在发版上必然 false（发版自己就会收口提交产品件、壳号也会升），于是每次都回落全量回归，
     21 分钟白跑，且在快照里还会撞上 `local/ship-ready` 那几条按主树口径写的断言。
     现在的第一判据是**快照账 + 快照 head 精确相等**：`ci-clean-smoke.snapshot.json` 记的就是
     「这棵树在这个 head 上全量绿过」，这正是发版要的证据。取不到才退回旧的两账比较。 */
  const snapHead = String(process.env.TENONRAIL_SHIP_READ_HEAD || '').trim();
  if (snapHead) {
    /* 最强证据（2026-11-23）：本轮 qa_local 已经在**这同一个快照 head** 上跑过全量 clean 且绿。
       那 `apk_build` 再跑一遍 `regression/run.cjs local`（不分差集、662 把、20 分钟）纯属重复，
       且会撞上按主树口径写的 `local/ship-ready` 断言。状态账是唯一事实源，直接读它。 */
    try {
      const st = require('./lib/tenonrail-deploy-state.cjs').readState({ file: path.join(liveRoot(), 'docs/plan-exec/发布记录/.deploy-state.json') });
      const qaOk = (st.steps || []).some(function (s) { return s.id === 'qa_local' && s.status === 'ok'; });
      if (st && String(st.shipReadHead || '') === snapHead && qaOk) {
        return {
          head: snapHead, fresh: true, total: 0, fail: [], diagnose: [],
          reportHead: snapHead, from: 'deploy-state',
        };
      }
    } catch (eSt2) { /* 没有状态账就往下走 */ }
  }
  if (snapHead) {
    try {
      const rep = readJson('regression/manifests/ci-clean-smoke.snapshot.json');
      if (rep && Array.isArray(rep.fail) && rep.fail.length === 0
        && String(rep.head || '').trim() === snapHead) {
        return {
          head: snapHead, fresh: true, total: rep.total, fail: [],
          diagnose: Array.isArray(rep.diagnose) ? rep.diagnose : [],
          reportHead: rep.head, from: 'snapshot',
        };
      }
    } catch (eSnap) { /* 没有快照账就退回旧口径 */ }
  }
  const pick = (function () {
    const cands = ['regression/manifests/ci-clean-smoke.snapshot.json', CLEAN];
    const curHead = head();
    for (let i = 0; i < cands.length; i += 1) {
      let rep = null;
      try { rep = readJson(cands[i]); } catch (e) { rep = null; }
      if (!rep || !Array.isArray(rep.fail)) continue;
      if (cleanFresh(curHead, rep.head, rep.fail)) return { rep: rep, from: cands[i] };
    }
    return null;
  })();
  let report = null;
  try {
    report = pick ? pick.rep : readJson(CLEAN);
  } catch (e) {
    return { head: head(), fresh: false, total: 0, fail: ['clean 报告读不到'] };
  }
  const cur = head();
  return {
    head: cur,
    fresh: cleanFresh(cur, report.head, report.fail),
    total: report.total,
    fail: Array.isArray(report.fail) ? report.fail : [],
    diagnose: Array.isArray(report.diagnose) ? report.diagnose : [],
    reportHead: report.head,
  };
}

module.exports = {
  judge: judge, collect: collect, cleanOnly: cleanOnly, cleanFresh: cleanFresh,
  productHitsExpireClean: productHitsExpireClean, loadClaimedWall: loadClaimedWall,
  EXPECT: EXPECT
};
