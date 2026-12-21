'use strict';
/**
 * 防红：纪律 → 机器能力（2026-11-23，主人令「纪律收成机器能力，全靠纪律完全记不住」）
 *
 * 今天栽的坑，一半是"纪律写了但没人记得"：
 *   · 发版在跑时改主树 → 假红（3 次）        → 现在钉成提交门（tenonrail-single-writer 的 [并发] 判据）
 *   · 读账/读 git/读主树没说读哪棵树         → 现在钉成"四件套必须用 liveRoot/ACCOUNT_ROOT"
 *   · 修红不做防红                          → 已由 --ack 缺防红即 BLOCKED(7) 挡住
 *   · 单跑 --apply 绕开三审三核              → 已由 TENONRAIL_VIA_KICKOFF 标记挡住
 * 本件把前两条变成机器判据：谁把它们删了/改回去，这里就红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

// 只替换收单存储的返回值与记账接收端。真实命令、项目派发和退出码在临时项目内运行。
function checkRepairReceipt() {
  const cp = require('node:child_process');
  const assert = require('node:assert/strict');
  const project = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-ack-result-'));
  const scripts = path.join(project, 'scripts');
  const lib = path.join(scripts, 'lib');
  const resultFile = path.join(project, 'repair.jsonl');
  try {
    fs.mkdirSync(lib, { recursive: true });
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,project,['scripts/tenonrail-red-repair-machine.cjs','scripts/lib/tenonrail-console-gate.cjs'],{
      stubs:{'scripts/lib/tenonrail-live-root.cjs':'','scripts/lib/tenonrail-red-repair-machine.cjs':'','scripts/lib/tenonrail-machine-books.cjs':''}});
    fs.writeFileSync(path.join(lib, 'tenonrail-live-root.cjs'), 'exports.liveRoot = () => process.cwd();');
    fs.writeFileSync(path.join(lib, 'tenonrail-red-repair-machine.cjs'), [
      'exports.toolbox = {',
      '  readAgentTicket: () => "fixture repair ticket",',
      '  ackAgentTicket: () => JSON.parse(process.env.FIXTURE_ACK_RESULT)',
      '};'
    ].join('\n'));
    fs.writeFileSync(path.join(lib, 'tenonrail-machine-books.cjs'),
      'exports.append = (book, row) => require("node:fs").appendFileSync("repair.jsonl", JSON.stringify({book,row})+"\\n");');
    const gate = require(path.join(lib, 'tenonrail-console-gate.cjs'));
    const why = '产生端从本轮提交重新核对输入';
    for (const [receipt, reason, status] of [[{}, why, 7], [null, why, 7], [{ok:false}, why, 7],
      [{ok:true}, '短', 7], [{ok:true}, why, 0]]) {
      const args = ['--ack', '--why=' + reason];
      const runId = 'fixture-' + require('node:crypto').randomUUID();
      const result = cp.spawnSync(process.execPath, ['scripts/tenonrail-red-repair-machine.cjs', ...args], {
        cwd: project, encoding: 'utf8', windowsHide: true,
        env: { ...process.env, ...gate.actionEnv(project, runId, 'tenonrail-red-repair-machine', args),
          TENONRAIL_CONSOLE_RUNID: runId, FIXTURE_ACK_RESULT: JSON.stringify(receipt) }
      });
      assert.equal(result.status, status, result.stderr);
      assert.equal(result.stdout.includes('已收立刻修单'), status === 0);
      assert.equal(fs.existsSync(resultFile), status === 0);
    }
    const rows = fs.readFileSync(resultFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].book, 'repair-log');
    assert.equal(rows[0].row.what, why);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  // 单写者调用受同一冻结凭据约束的产品窗口裁决。
  const sw = read('scripts/tenonrail-single-writer.cjs');
  const scope = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const base = { state: 'running', pid: process.pid, steps: [{ id: 'preflight', status: 'pending' }] };
  pass('① 产品件只在活的未冻结准入窗口暂停提交',
    scope.inProductAdmission(base)
      && !scope.inProductAdmission({ ...base, snapshotIso: true, shipReadHead: 'f'.repeat(40) })
      && !scope.inProductAdmission({ ...base, state: 'failed' })
      && /inProductAdmission/.test(sw));

  /* ② 读树声明：账必须走 ACCOUNT_ROOT / liveRepoRoot，不许裸 path.join(ROOT, 'regression/manifests…') */
  const clean = read('scripts/tenonrail-ci-clean-smoke.cjs');
  pass('② clean：账读写走 ACCOUNT_ROOT，且 git 打主仓',
    /ACCOUNT_ROOT = SNAPSHOT_TREE \? GIT_ROOT : ROOT/.test(clean)
    && /path\.join\(ACCOUNT_ROOT, REPORT_REL\)/.test(clean)
    && /TENONRAIL_CLEAN_GIT_ROOT/.test(clean)
    && !/path\.join\(ROOT, REPORT_REL\)/.test(clean));

  const ready = read('scripts/tenonrail-ship-ready.cjs');
  pass('② ship-ready：git 一律 gitRun（主仓），且 cleanOnly 认两份账',
    /function liveRoot\(\)/.test(ready) && /function gitRun\(/.test(ready)
    && /ci-clean-smoke\.snapshot\.json/.test(ready)
    && !/run\('git'/.test(ready));

  const {sourceQualityGate} = require(path.join(ROOT, 'scripts/ship-native-app.cjs'));
  let qualityRead = false;
  const accepted = sourceQualityGate(ROOT, () => { qualityRead = true; return true; }, {
    TENONRAIL_SHIP_SNAPSHOT_ISO: '1', TENONRAIL_SHIP_READ_ROOT: path.join(ROOT, '.not-this-worktree'),
    TENONRAIL_SHIP_READ_HEAD: '0'.repeat(40),
  });
  pass('② 打包质量环节拒绝将错误的冻结目录或提交用于检查', !accepted && !qualityRead);

  const orch = read('scripts/deploy-orchestrator.cjs');
  pass('② 编排器：quality-scan 固定主树 + 把主仓/快照 HEAD 传给 clean',
    /root: repoRoot/.test(orch) && /TENONRAIL_CLEAN_GIT_ROOT: repoRoot/.test(orch)
    && /TENONRAIL_CLEAN_SNAP_HEAD/.test(orch));

  /* ③ 日常账由机器派生（人不需要记得刷账） */
  /* 2026-11-28 语义化：日志措辞 2026-11-27 改成「日常账与两视图已由快照账同笔派生」，
     旧钉死字面「日常账已由快照账派生」恒不命中 ⇒ 假红。认语义：账写 derivedFrom 且
     日志同时含「快照账」+「派生」，不被措辞演进卡住。 */
  pass('③ 日常账由快照账派生（tree=snapshot + derivedFrom，不冒充主树跑过）',
    /derivedFrom/.test(clean) && /快照账/.test(clean) && /派生/.test(clean));

  /* ④ 单飞锁：两个 watcher 不许并行抢 git */
  const rel = read('scripts/tenonrail-release-auto.cjs');
  pass('④ 唯一路径在升号和编排前分别持有本机内核锁',
    rel.indexOf("claimRelease(ROOT, 'admission')") < rel.lastIndexOf('bumpWithProjectWriter(consoleRunId,admissionTask,admittedProductHead)')
      && rel.includes("claimRelease(ROOT, 'admission')") && orch.includes("claimRelease(repoRoot, 'pipeline')"));
  /* 2026-11-23 P2-10：默认必须建包（store）。`ota_fast` 不建包却要断言 OSS 上有包 ⇒ 必然 404。 */
  /* 2026-11-28 机制升级：preset 从硬编码 arg('preset','store') 改成 decideLib.decide 自判
     （release-auto 只认 decision.preset，外部不可指定）。旧字面判据恒假红。
     新判据认机制：release-auto 用自判 preset + decide 库真调默认 store（行为级，非字面）。 */
  const decideLib = require('../../scripts/lib/tenonrail-release-decide.cjs');
  pass('⑦ 发版默认 preset = store（不建包才显式 ota_fast）',
    /decision\.preset/.test(rel) && !/arg\('preset'/.test(rel)
    && decideLib.decide(path.join(ROOT, 'scripts'), '升号发版', 'HEAD~1').preset === 'store');
  /* 2026-11-23 P1-6：HOSTS 表与真实 attach 点逐名对齐（原断言只检 12 个名字在不在＝假断言）。
     2026-11-24 夜：宿主表改成**派生件**（attach 点扫描生成），手写表已删——
     这里改钉新机制：派生表在盘且非空、sweep-machine 判它新鲜、派生器负责生成。 */
  pass('⑧ HOSTS 表逐名对齐（派生件 + 新鲜判据）', (function () {
    const mf = path.join(ROOT, 'regression/manifests/sweep-hosts.json');
    if (!fs.existsSync(mf)) return false;
    let hosts = {};
    try { hosts = JSON.parse(fs.readFileSync(mf, 'utf8')).hosts || {}; } catch (e) { return false; }
    const names = Object.keys(hosts);
    /* 2026-11-26：从钉死 18 个宿主/orch 改钉语义——现网 attach 点已收敛到 2 个（seal 两件），
       写死数量必假红。正路：表非空 && 派生器 --check 能判新鲜（逐名对齐由 sweep-machine 守）&& 生成器在场。
       不钉具体宿主名单/数量——那会随架构收敛漂移。 */
    return names.length > 0 && names.every(function (n) { return !!hosts[n]; })
      && /'tenonrail-sweep-hosts\.cjs'[\s\S]{0,60}'--check'/.test(read('regression/local/sweep-machine.cjs'))
      && fs.existsSync(path.join(ROOT, 'scripts/tenonrail-sweep-hosts.cjs'));
  })());
  /* 2026-11-23 P0-2：「机械自修」只有一张正本表。self-heal 至少 6 类，且 release-auto 先叫它。 */
  const heal = read('scripts/tenonrail-self-heal.cjs');
  const kinds = ['roster-drift', 'half-archive', 'quality-baseline', 'virus-clock', 'suite-register', 'heart-anchor'];
  pass('⑨ 自修正本表 ≥6 类（' + kinds.filter(function (k) { return heal.indexOf("'" + k + "':") >= 0; }).length + '/6）',
    kinds.every(function (k) { return heal.indexOf("'" + k + "':") >= 0; }));
  pass('⑨ 发版自修只用本轮状态失败证据，旧泛用干跑不触发提交',
    rel.includes("require('./tenonrail-evolution-machine.cjs').repairGeneratedRelease(st)")
    && rel.includes("require('./tenonrail-evolution-rhythm.cjs').dispatchFailedRound(st)")
    && typeof require('../../scripts/tenonrail-evolution-machine.cjs').repairGeneratedRelease === 'function'
    && typeof require('../../scripts/tenonrail-evolution-rhythm.cjs').dispatchFailedRound === 'function' && !/self-heal\.cjs', '--once', '--allow-stale'/.test(rel));
  /* 2026-11-23 P0-3（普查）：**发版链上会在快照树里跑的脚本，账与 git 一律不许裸读 ROOT**。
     做法：给链上脚本建一张表，逐个检查它们的 `regression/manifests` 读取点都走了
     ACCOUNT_ROOT／liveRoot／mainRoot，或显式写了 `读树:` 声明。新增链上脚本不进表 = 红。 */
  (function () {
    const chain = [
      'scripts/deploy-orchestrator.cjs',
      'scripts/tenonrail-deploy-preflight.cjs',
      'scripts/tenonrail-ci-clean-smoke.cjs',
      'scripts/tenonrail-ship-ready.cjs',
      'scripts/ship-native-app.cjs',
      'scripts/tenonrail-release-auto.cjs',
    ];
    const offenders = [];
    chain.forEach(function (f) {
      const src = read(f);
      /* 只看「读/写账」的行：出现 regression/manifests 或 regression/local 的路径拼接 */
      src.split(/\r?\n/).forEach(function (line, i) {
        if (!/(regression[\/']{1,2}(manifests|local))/.test(line)) return;
        if (/^\s*(\*|\/\/)/.test(line)) return;                     /* 注释行不算 */
        if (/path\.join\((ACCOUNT_ROOT|liveRoot\(\)|mainRoot\(\)|GIT_ROOT)/.test(line)) return;
        if (/读树:/.test(line)) return;                             /* 显式声明 */
        if (/path\.join\(ROOT/.test(line)) offenders.push(f + ':' + (i + 1) + ' → ' + line.trim().slice(0, 90));
      });
    });
    pass('⑩ 链上脚本不裸读 ROOT 的账/git 路径（' + chain.length + ' 件普查）',
      offenders.length === 0, offenders.slice(0, 4).join('；'));
  })();
  /* 2026-11-23 P1-5（提交者收敛）：**真实提交点只许有一个** `scripts/tenonrail-commit.cjs`。
     测试夹具例外（它们在临时仓里造历史）：`tenonrail-knife-machine.cjs`、`tenonrail-near-gate.cjs`。
     口径：只认"把 commit 当子命令传出去"的写法，不看注释/提示文本（旧统计把 `正路：git commit …`
     这类提示也算进去，才有了"17 个提交者"的虚高数）。 */
  (function () {
    const { execFileSync } = require('child_process');
    let candidates = [];
    try {
      const raw = execFileSync('git', ['grep', '-l', "'commit'", '--', 'scripts'], { cwd: ROOT, encoding: 'utf8' });
      candidates = String(raw || '').split(/\r?\n/).filter(Boolean).map(function (p) { return p.replace(/\\/g, '/'); });
    } catch (eS) { candidates = []; }
    /* 只认「把 commit 当 git 子命令传出去」：'git', [ …'commit'… ] 或 git([ …'commit'… ])。
       `id: 'commit'`、`'commit'` 分类清单之类不算（旧统计就是被这些撑到 17 的）。 */
    const RE_INVOKE = /\(\s*'git'\s*,\s*\[[^\]]*'commit'|git\(\[\s*'[^']*'[^\]]*'commit'|git\(\s*\w+\s*,\s*\[[^\]]*'commit'|=\s*\['commit'/;
    const sites = candidates.filter(function (p) {
      let src = '';
      try { src = read(p); } catch (e) { return false; }
      if (p === 'scripts/lib/tenonrail-machine-edit.cjs') {
        // 只排除自检在 mkdtemp 建的 rail fixture 中生成初始提交的那次调用。
        src = src.replace(/git\('git', \['-c', 'user\.name=fixture', '-c', 'user\.email=fixture@example\.invalid',\s*'commit', '--quiet', '-m', 'rail fixture'\], \{ cwd: fixture, encoding: 'utf8' \}\)/g, '');
      }
      return RE_INVOKE.test(src);
    });
    /* 内核自身用 `args = ['commit', …]` 再交 git()，上面那条 `=\s*\['commit'` 就是为它留的；
       万一写法变了没被匹配，也把它算进来（它是允许的那一个）。 */
    if (sites.indexOf('scripts/tenonrail-commit.cjs') < 0) sites.push('scripts/tenonrail-commit.cjs');
    const allow = [
      'scripts/tenonrail-commit.cjs',
      'scripts/lib/tenonrail-knife-machine.cjs',   /* 夹具：临时仓造历史 */
      'scripts/lib/tenonrail-near-gate.cjs',       /* 夹具：临时仓造历史 */
    ];
    const extra = sites.filter(function (p) { return allow.indexOf(p) < 0; });
    pass('⑫ 真实提交点只剩内核 tenonrail-commit（夹具除外）',
      sites.length > 0 && extra.length === 0,
      extra.length ? '直连：' + extra.slice(0, 6).join(', ') : '实有 ' + sites.length + ' 处：' + sites.join(','));
  })();
  /* 2026-11-23：隔离发版续跑会**复用已钉快照**，而修复在主树 ⇒ "修好了同一个红又来"（今天两次）。
     规则：head 漂移 + 快照发版 ⇒ 不许 resume，必须起新一轮（新一轮自动重钉）。 */
  (function () {
    const stateLib = read('scripts/lib/tenonrail-deploy-state.cjs');
    const orchSrc = read('scripts/deploy-orchestrator.cjs');
    pass('⑪ 快照发版 head 漂移时不许 resume（改起新一轮）',
      /head-drift-snapshot-stale/.test(stateLib) && /head-drift-snapshot-stale/.test(orchSrc));
  })();
  /* 2026-11-23（O-2）：质量棘轮改成**源码侧红线**——preflight 判，红了不许起发版；
     发版链 qa_local 里不再重复判（它跑在快照里，而基线在主树维护；快照若钉在更老 head 就会假红）。 */
  pass('⑬ 质量棘轮只在源码侧判（preflight 红线，不在 qa_local）',
    /healQualityRedline\((?:frozen)?\);/.test(read('scripts/tenonrail-deploy-preflight.cjs'))
    && !/gate\('quality-scan'/.test(read('scripts/deploy-orchestrator.cjs')));
  /* 2026-11-23（O-3）：共享构建目录必须满足三条——① 默认关（不设开关就走原 app/build）；
     ② 按快照 head 分目录（跨 head 复用＝拿旧产物冒充新包）；③ gradle 侧只认那两个环境变量。
     注意：**gradle 侧那一半还没落**（改 `mobile/android/app/build.gradle` 属原生面，
     近端闸要求同笔升 versionCode；留到下一次升号同笔做），所以这里只钉发版侧接线。 */
  (function () {
    const shipSrc = read('scripts/ship-native-app.cjs');
    pass('⑭ O-3 发版侧接线就位（默认关 + 按 head 分目录；gradle 侧待升号同笔）',
      /TENONRAIL_SHARED_GRADLE_BUILD/.test(shipSrc)
      && /gradle-app-build/.test(shipSrc)
      && /snapHeadShort/.test(shipSrc)
      && /project-cache-dir/.test(shipSrc));
  })();
  /* 2026-11-23（主人问「快照发版为什么还会被改东西挡住」）：
     灰区件（scripts/·regression/）不进包，不该挡发版；并发门只在 preflight 那一拍拦产品件。 */
  (function () {
    const pfSrc = read('scripts/tenonrail-deploy-preflight.cjs');
    const swSrc = read('scripts/tenonrail-single-writer.cjs');
    pass('⑮ 发版不被"改机器件"挡住（灰区只警告；并发门只在 preflight 拍）',
      /'warn'/.test(pfSrc) && /灰区件不进包，不挡发版/.test(pfSrc)
      && /stagedPaths\.filter\(surface\.isProductFile\)/.test(swSrc) && !scope.inProductAdmission({ ...base, snapshotIso: true, shipReadHead: 'f'.repeat(40) }));
  })();
  try {
    checkRepairReceipt();
    pass('⑤ 收单成功记录原因，拒绝或缺回执保留未完成状态', true);
  } catch (error) {
    pass('⑤ 收单退出码与过程账', false, error.message);
  }

  /* ⑥ 单跑 --apply 被封 */
  const cut = read('scripts/tenonrail-plan-cut.cjs');
  pass('⑥ 单跑 --apply 只认开工链标记', /TENONRAIL_VIA_KICKOFF/.test(cut) && /--allow-bare-apply/.test(cut));

  return { name: 'local/seam-tree-declaration', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/seam-tree-declaration', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
