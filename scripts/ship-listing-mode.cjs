'use strict';

/**
 * 鲁班锁 · 双发版：免费 / 付费频道切换（方案刀 E）
 *
 * 约定（频道粘住 / channel-sticky）：
 * - 只在人写「发免费版」/「发付费版」时跑本脚本改 flag。
 * - 日常 deploy:ota-only / deploy:fast **不碰** flag → 延续本态。
 * - 从未切过：缺 flag = 付费。切到免费后，后续迭代一直免费，直到「发付费版」。
 *
 *   node scripts/ship-listing-mode.cjs free
 *   node scripts/ship-listing-mode.cjs paid
 *
 * 本脚本写开关、升壳号，并过全套 regression:local（含 listing-switch-gate 病毒库）。
 * free/paid 全套绿了就自己跑 deploy:fast（APK+OTA），不切稳定渠道。禁止只 ota-only。
 * 全套红了不准打包。修红后续发走 ship：不再写开关、不再升号。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const virus = require('./lib/tenonrail-listing-switch-virus.cjs');
const sv = require('./lib/tenonrail-shell-version.cjs');

const ROOT = path.join(__dirname, '..');
const PRODUCT = require('../regression/lib/product-root.cjs')(ROOT);
const FLAG = path.join(PRODUCT, 'includes', 'tenonrail_listing_free.flag');
const LISTING_PHP = path.join(PRODUCT, 'includes', 'tenonrail_listing_free.php');

/** 频道切换必须升壳号，已装旧壳会被要求更新。日常发版不走这里。号只由唯一入口写盘。 */
function bumpShellNumber() {
  const r = sv.bumpShell(ROOT, {});
  if (!r.ok) {
    console.error('[ship-listing] ' + r.error);
    process.exit(2);
  }
  console.log('[ship-listing] version ' + r.from.code + ' / ' + r.from.name + ' → '
    + r.to.code + ' / ' + r.to.name + '，一次带齐 ' + r.changed.length + ' 个文件，旧壳必须更新');
}

function assertShellAligned() {
  const gradle = fs.readFileSync(path.join(PRODUCT, 'mobile/android/app/build.gradle'), 'utf8');
  const php = fs.readFileSync(path.join(PRODUCT, 'includes/tenonrail_app_version.php'), 'utf8');
  const iron = fs.readFileSync(path.join(ROOT, 'regression/local/iron-rules.cjs'), 'utf8');
  if (!virus.versionsAligned(gradle, php, iron)) {
    console.error('[ship-listing] version mismatch after bump (gradle/php/iron)');
    process.exit(2);
  }
}

function writeFlag(on) {
  if (!fs.existsSync(LISTING_PHP)) {
    console.error('[ship-listing] missing includes/tenonrail_listing_free.php');
    process.exit(2);
  }
  // 始终写文件：付费写 0，避免线上残留 flag=1 粘不住切回
  fs.writeFileSync(FLAG, on ? '1\n' : '0\n', 'utf8');
  console.log('[ship-listing] flag=' + (on ? '1 (free)' : '0 (paid)') + ' · 此后日常发版延续本态，直到下次口令');
}

function syncMirrors() {
  console.log('[ship-listing] 同步三镜像（content → www → native）…');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sync-content-bundle.cjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error('[ship-listing] 三镜像没同步完，不准跑全套');
    process.exit(r.status == null ? 1 : r.status);
  }
}

function commitSwitch() {
  console.log('[ship-listing] 提交本轮白名单脏件（含壳号与频道开关）…');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-release-commit.cjs'), '--apply', '--json', '--preset=listing'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.status !== 0) {
    process.stderr.write(r.stderr || '');
    console.error('[ship-listing] 切换件没入库，不准跑全套');
    process.exit(r.status == null ? 1 : r.status);
  }
}

function bumpClock() {
  console.log('[ship-listing] 产品件入库后再拨病毒库时钟…');
  const bump = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-virus-clock.cjs'), '--bump'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (bump.stdout) process.stdout.write(bump.stdout);
  if (bump.stderr) process.stderr.write(bump.stderr);
  const commit = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-release-commit.cjs'), '--apply', '--json', '--preset=listing-clock'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (commit.stdout) process.stdout.write(commit.stdout);
  if (commit.status !== 0) {
    process.stderr.write(commit.stderr || '');
    console.error('[ship-listing] 病毒库时钟没入库');
    process.exit(commit.status == null ? 1 : commit.status);
  }
  const again = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-virus-clock.cjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (again.stdout) process.stdout.write(again.stdout);
  if (again.status !== 0) {
    process.stderr.write(again.stderr || '');
    console.error('[ship-listing] 时钟仍红，不准跑全套');
    process.exit(again.status == null ? 1 : again.status);
  }
}

const FACT_DOC = 'docs/参考/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md';

function refreshDocFacts() {
  console.log('[ship-listing] 成熟度下线，不再刷锚（仍走 --write/--check，脚本自身空转）');
  const w = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-doc-facts.cjs'), '--write'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (w.stdout) process.stdout.write(w.stdout);
  if (w.stderr) process.stderr.write(w.stderr);
  if (w.status !== 0) {
    console.error('[ship-listing] 成熟度锚没刷上，不准跑全套');
    process.exit(w.status == null ? 1 : w.status);
  }
  const again = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-doc-facts.cjs'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (again.stdout) process.stdout.write(again.stdout);
  if (again.status !== 0) {
    process.stderr.write(again.stderr || '');
    console.error('[ship-listing] 成熟度锚对不上机器，不准跑全套');
    process.exit(again.status == null ? 1 : again.status);
  }
}

function commitFactAnchors() {
  const diff = spawnSync('git', ['diff', '-U0', '--', FACT_DOC], { cwd: ROOT, encoding: 'utf8' });
  if (!diff || diff.status !== 0) {
    console.error('[ship-listing] 读不到成熟度文档差异');
    process.exit(diff && diff.status != null ? diff.status : 1);
  }
  if (!String(diff.stdout || '').trim()) {
    console.log('[ship-listing] 成熟度锚没有新差异');
    return;
  }
  if (!virus.factAnchorDiffOnly(diff.stdout)) {
    console.error('[ship-listing] 成熟度文档里还有锚以外的改动，不自动入库。全套仍读工作区。');
    return;
  }
  console.log('[ship-listing] 只提交成熟度文档里的锚…');
  /* 2026-11-23（P1-5 收敛）：提交只走唯一内核 tenonrail-commit（点名校验/CR 检查/HEAD 复核都在它那儿）。 */
  const _msgFile = path.join(ROOT, '.cache', 'tmp', 'listing-facts-' + process.pid + '.txt');
  try {
    fs.mkdirSync(path.dirname(_msgFile), { recursive: true });
    fs.writeFileSync(_msgFile, '成熟度锚改成机器现读。\n', 'utf8');
  } catch (eM) { /* 内核会报 */ }
  const r = spawnSync(process.execPath, ['scripts/tenonrail-commit.cjs', '--apply', '--message-file=' + _msgFile,
    '--allow-doc', '--file=' + FACT_DOC], {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      TENONRAIL_COMMIT_AUTHORITY: 'listing-facts',
      TENONRAIL_COMMIT_ALLOW_FILE: FACT_DOC,
    }),
  });
  try { fs.unlinkSync(_msgFile); } catch (eU) { /* 残件无害 */ }
  if (r.stdout) process.stdout.write(r.stdout);
  if (!r || r.status !== 0) {
    process.stderr.write((r && r.stderr) || '');
    console.error('[ship-listing] 成熟度锚没入库');
    process.exit(r && r.status != null ? r.status : 1);
  }
}

function deployRelease() {
  console.log('[ship-listing] 全套已绿，开始 deploy:fast（APK+OTA）。不切稳定渠道。');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'deploy-release.cjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error('[ship-listing] 完整发版没走完');
    process.exit(r.status == null ? 1 : r.status);
  }
}

function failSuite() {
  console.error('[ship-listing] 全量 local 未过，不准打包。修红后只跑 node scripts/ship-listing-mode.cjs ship');
  console.error('[ship-listing] 禁止再跑 free 或 paid，那会再升一号。');
  process.exit(1);
}

function runSuite() {
  console.log('[ship-listing] 过全套 regression:local（含 listing-switch-gate）…');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'), 'local'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: false,
    // 进化缓存会让同一命令早退成 0；频道切换必须真跑
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  process.stdout.write(out);
  /* 假绿闸：runner 真红会打 [regression] FAILED: 与 FAIL list 并 exit 非 0。
     中间夹具（fixture-red 等）也会打印 FAIL list，不能当整轮红。 */
  /* 2026-11-23 实测：`all passed` 打完全套还会跟一大段告警（git 长路径、CRLF 提示等），
     1.2KB 的尾巴窗口切不到它 ⇒ 明明全绿却判「未过」、连挡两轮发版（假红）。
     判据改成「整段里出现 all passed 且没有 FAILED」——比窗口稳，仍然 fail-closed。 */
  const allPassed = /\[regression\] all passed/.test(out);
  const failed = /\[regression\] FAILED/.test(out);
  return r.status === 0 && allPassed && !failed;
}

function switchThenShip(mode) {
  writeFlag(mode === 'free');
  bumpShellNumber();
  assertShellAligned();
  syncMirrors();
  commitSwitch();
  bumpClock();
  refreshDocFacts();
  commitFactAnchors();
  console.log('[ship-listing] 全套绿之后本脚本自己跑 deploy:fast（APK+OTA）。禁止只 ota-only。不切稳定渠道。');
  console.log('[ship-listing] 全套红时不准打包。修红后只跑 node scripts/ship-listing-mode.cjs ship。之后日常迭代延续本态，直到下次口令。');
  if (!runSuite()) failSuite();
  deployRelease();
}

function resumeShip() {
  syncMirrors();
  refreshDocFacts();
  commitFactAnchors();
  if (!runSuite()) failSuite();
  deployRelease();
}

function main() {
  const mode = String(process.argv[2] || '').toLowerCase();
  if (mode === 'ship' || mode === 'paid') {
    console.error('[ship-listing] 发版请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
    process.exit(7);
  }
  if (mode === 'ship') {
    resumeShip();
    process.exit(0);
  }
  /* 2026-11-23 主人口径：「以后只打带开关的付费版，由站长控制开关」——打包侧不再出免费版。
     `free` 这个口子作废：真跑会把全站打回免费包、把付费件剥掉（本次 APP 端付费态失效的根因之一）。
     开关只由站长后台（api/admin/listing-free.php）在**运行期**切，不再需要重新打包。 */
  if (mode === 'free') {
    console.error('[ship-listing] 口径已改：只打带开关的付费版，不再有「打免费版」这个口令。');
    console.error('[ship-listing] 要切免费/付费请在站长后台切开关（api/admin/listing-free.php）；');
    console.error('[ship-listing] 需要在包内同步运行态时，重跑 node scripts/ship-listing-mode.cjs ship 即可（flag 不动）。');
    process.exit(2);
  }
  if (mode !== 'paid') {
    console.error('Usage: node scripts/ship-listing-mode.cjs paid|ship');
    console.error('paid 只在首次确立「带开关的付费版」时用（写 flag=0 并升壳号）。');
    console.error('ship 不再升号：同步镜像、刷锚、全套绿了才打包。');
    console.error('日常发版请直接 npm run deploy:ota-only / deploy:fast（延续当前 flag，不要跑本脚本）。');
    process.exit(2);
  }
  switchThenShip(mode);
  process.exit(0);
}

main();
