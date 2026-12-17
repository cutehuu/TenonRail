#!/usr/bin/env node
'use strict';
/**
 * 「发版与提交绑定」的反证（2026-11-11）
 *   node docs/wip/_int/_release-commit-counterproof.cjs
 *
 * 反的是什么：
 *   1. 产品面判定又把 download/share/legal/pay 漏掉 —— 那四个目录是 DEPLOY_TREES 里
 *      真正会上线的，改它们等于改线上内容，却一度被判成「没动产品」，于是常年挂着不提交；
 *   2. 自动提交把不该提的东西提了 —— 别窗没写完的 docs、未跟踪的新稿、幻影件；
 *   3. 自动提交排在写 ship-base 之前 —— 那样发版基准 sha 会记成提交后的 HEAD，账就错了。
 *
 * 本件不真提交：只用 select() 做选择判定，干跑复核 HEAD 不变。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}
function head() {
  return String(cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
}

/* ---------- 1. 产品面 ---------- */
const surface = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-product-surface.cjs'));
const mustBeProduct = [
  'content/js/tenonrailProfileAdminUsers.js',
  'download/index.html',
  'share/share.js',
  'legal/privacy.php',
  'pay/index.php',
  'api/version_tenonrail.php',
  'includes/tenonrail_share_meta.php',
  'mobile/android/app/src/main/AndroidManifest.xml',
];
const mustNotBeProduct = [
  'docs/wip/某稿.md',
  'scripts/tenonrail-release-commit.cjs',
  'regression/local/ship-ready.cjs',
  '.workbuddy/memory/2026-11-11.md',
  'tools/vue-contact/vite.config.js',
  'content/.gitkeep',
];
ok('A1 产品面覆盖 DEPLOY_TREES 的五个内容目录 + api/includes + 壳源码',
  mustBeProduct.every(function (f) { return surface.isProductFile(f); }),
  mustBeProduct.filter(function (f) { return !surface.isProductFile(f); }).join(', '));
ok('A2 产品面不吞 docs/scripts/regression/tools/占位件（否则每改一条判据都触发时钟闸）',
  mustNotBeProduct.every(function (f) { return !surface.isProductFile(f); }),
  mustNotBeProduct.filter(function (f) { return surface.isProductFile(f); }).join(', '));

/* ---------- 2. 两个闸引用同一份，且旧的内联列表已经消失 ---------- */
const guardSrc = read('scripts/tenonrail-release-guard.cjs');
const shipSrc = read('scripts/tenonrail-ship-ready.cjs');
ok('A3 守卫与五检都改成引用 tenonrail-product-surface（不再各写一份前缀）',
  guardSrc.indexOf("require('./lib/tenonrail-product-surface.cjs')") >= 0
  && shipSrc.indexOf("require('./lib/tenonrail-product-surface.cjs')") >= 0);
ok('A4 五检的 cleanFresh 已改走 surface.isProductFile（不再维护第二份前缀列表）',
  shipSrc.indexOf('surface.isProductFile') >= 0);

/* ---------- 3. 自动提交的选择边界 ---------- */
const rc = require(path.join(ROOT, 'scripts', 'tenonrail-release-commit.cjs'));
const sel = rc.select();
const pickedPaths = sel.picked.map(function (r) { return r.path; });
const denied = sel.skipped.filter(function (s) { return s.why === 'deny'; }).map(function (s) { return s.path; });
/* 2026-11-22：拆成三条独立断言。原来是一条复合布尔，红了只打印数据、不打印「哪一条假」，
   今晚因此被截断输出和复合条件挡了两轮。拆开后哪一条假一眼可见。 */
const pickedOk = pickedPaths.every(function (p) {
  if (p.indexOf('docs/') !== 0) return true;
  if (/_int\/_[^/]*counterproof[^/]*\.cjs$/.test(p)) return true;
  if (p === 'docs/wip/_int/_counterproof-ledger.json') return true;
  /* 2026-11-12：发版运行账/网络账是机器每轮追加的读数，放行入库。
     它们不是「别窗在途稿」——没有任何人会手改这两个文件。 */
  if (/^docs\/plan-exec\/发布记录\/[^/]+\.jsonl$/.test(p)) return true;
  return false;
});
ok('A5a 选择器的 picked 只含机器账本与反证（docs 普通稿/别窗件一件都不许进）',
  pickedOk, 'picked=' + pickedPaths.join(','));

/* 2026-11-22：拒掉的件必须落在**声明过的 DENY 形状**里。
   原来写死 docs/ .workbuddy/ tools/ 三处，但 DENY 里后来按设计加了一条
   `regression/manifests/red-repair-capability.json`（heal-loop 每轮重写的账，
   进收口会卡 tenonrail-commit 钩），于是断言过时、把正确行为判成红。
   这里改成镜像 DENY 的形状，判据仍钉着「不许拒声明外的件」。 */
const DENY_SHAPES = [/^docs\//, /^\.workbuddy\//, /^tools\//, /^\.tmp/, /^app\/mobile\//, /^mobile\/www\//,
  /^regression\/manifests\/red-repair-capability\.json$/];
const deniedOk = denied.every(function (p) {
  return DENY_SHAPES.some(function (re) { return re.test(p); });
});
const deniedBad = denied.filter(function (p) {
  return !DENY_SHAPES.some(function (re) { return re.test(p); });
});
ok('A5b 选择器拒掉的件都落在声明过的 DENY 形状里',
  deniedOk, '违规=' + deniedBad.join(',') + ' 全量denied=' + denied.join(','));

/* G2 防红（2026-11-22）：反证件**不许硬抄**被反证对象的常量。
   原来 A5 写死「docs/ .workbuddy/ tools/ 三处」，而 `tenonrail-release-commit.cjs` 的 DENY
   后来按设计加了 `regression/manifests/red-repair-capability.json` → 断言变成假红，
   今晚因此白查两轮。这里直接拿源码里的 DENY 数组比对，两边不同步就红。 */
const denySrc = read('scripts/tenonrail-release-commit.cjs');
const denyBlock = (String(denySrc).match(/const DENY = \[([\s\S]*?)\];/) || [])[1] || '';
const denyEntries = (denyBlock.match(/'[^']+'/g) || []).map(function (s) { return s.slice(1, -1); });
const missingShape = denyEntries.filter(function (d) {
  return !DENY_SHAPES.some(function (re) { return re.test(d); });
});
ok('A5d 反证的 DENY_SHAPES 与源码 DENY 数组同步（反证不许硬抄常量）',
  denyEntries.length > 0 && missingShape.length === 0,
  '源码DENY=' + denyEntries.length + ' 未覆盖=' + missingShape.join(','));

/* 放宽一条就要钉一条反例：普通 docs 稿必须仍然被拒（否则这条判据等于放开 docs/）。
   2026-11-22 二次修正：原来的条件「picked+skipped>0 就必须有一条 docs 被拒」是错的——
   快照是干净树，唯一被挑中的是机器账本（picked=1 skipped=0），压根没有 docs 脏件，
   于是断言假红。
   正确条件：**树上有普通 docs 脏件**时，必须至少有一条被拒；树没有 docs 脏件时不硬造。
   「有」的判法：工作区的 docs 路径里，存在不属于 DOC_ALLOW 的。 */
const ALLOW_DOC = [
  /^docs\/wip\/_int\/_[^/]*counterproof[^/]*\.cjs$/,
  /^docs\/wip\/_int\/_counterproof-ledger\.json$/,
  /^docs\/plan-exec\/发布记录\/[^/]+\.jsonl$/,
];
const dirtyDocs = require('child_process')
  .spawnSync('git', ['-c', 'core.quotepath=false', 'status', '--porcelain', '-z', '--untracked-files=no'], { encoding: 'utf8' })
  .stdout.split('\u0000').filter(Boolean)
  .map(function (rec) { return rec.slice(3); })
  .filter(function (p) { return /^docs\//.test(p) && !ALLOW_DOC.some(function (re) { return re.test(p); }); });
const counterOk = dirtyDocs.length === 0
  || denied.some(function (p) { return /^docs\//.test(p); });
ok('A5c 树上有普通 docs 脏件时，至少有一条被拒（树无 docs 脏件则不硬造反例）',
  counterOk, 'dirtyDocs=' + dirtyDocs.length + ' denied=' + denied.length);

/* 未跟踪新件必须被排除（造一个临时件再删，不动既有文件） */
const probe = path.join(ROOT, 'scripts', '_probe-untracked-release-commit.cjs');
let untrackedExcluded = false;
try {
  fs.writeFileSync(probe, "'use strict';\n", 'utf8');
  const sel2 = require(path.join(ROOT, 'scripts', 'tenonrail-release-commit.cjs')).select();
  untrackedExcluded = sel2.picked.every(function (r) { return r.path !== 'scripts/_probe-untracked-release-commit.cjs'; });
} finally {
  try { fs.unlinkSync(probe); } catch (eDel) { void eDel; }
}
ok('A6 未跟踪的新件不进自动提交（别窗刚写一半的新稿不会被顺手提交）', untrackedExcluded);

/* ---------- 4. 干跑不改 HEAD ---------- */
const h0 = head();
const dry = cp.spawnSync(process.execPath, ['scripts/tenonrail-release-commit.cjs', '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
const h1 = head();
let dryJson = {};
try { dryJson = JSON.parse(String(dry.stdout || '{}')); } catch (eDry) { dryJson = {}; }
ok('A7 默认干跑：不传 --apply 时 HEAD 不变，且输出可机器读', h0 === h1 && dry.status === 0 && dryJson.dryRun === true,
  'h0=' + h0.slice(0, 8) + ' h1=' + h1.slice(0, 8) + ' status=' + dry.status);

/* ---------- 5. 提交信息与挂载位置 ---------- */
const rcSrc = read('scripts/tenonrail-release-commit.cjs');
ok('A8 提交信息带 revision 与 preset（事后能对上「这笔代码是给哪一版发的」）',
  rcSrc.indexOf("'release: '") >= 0 && rcSrc.indexOf('--rev') >= 0 && rcSrc.indexOf('--preset') >= 0);
/* 2026-12-03 产生端根治：不再靠 indexOf 源码字符串猜顺序（换写法/加参数就假红）。
   收尾顺序由 deploy-orchestrator 导出的 CLOSEOUT_ORDER 单一真相源给出，调用也由它驱动。 */
const orchSrc = read('scripts/deploy-orchestrator.cjs');
const CLOSEOUT_ORDER = require(path.join(ROOT,'scripts/deploy-orchestrator.cjs')).CLOSEOUT_ORDER || [];
const iWrite = CLOSEOUT_ORDER.indexOf('writeShipBase');
const iCommit = CLOSEOUT_ORDER.indexOf('autoCommitAfterRelease');
ok('A9 自动提交排在 writeShipBase 之后（先提交会把 ship-base 记成提交后的 HEAD，账就错了）',
  iWrite >= 0 && iCommit > iWrite, 'CLOSEOUT_ORDER=' + JSON.stringify(CLOSEOUT_ORDER));
ok('A10 自动提交失败不挡发版（只告警；TENONRAIL_NO_AUTO_COMMIT=1 可关）',
  orchSrc.indexOf('TENONRAIL_NO_AUTO_COMMIT') >= 0 && orchSrc.indexOf('不挡发版') >= 0);

/* ---------- 6. 反证在册 ---------- */
let led = null;
try { led = JSON.parse(read('docs/wip/_int/_counterproof-ledger.json')); } catch (eLed) { led = null; }
ok('A11 本件已登记进反证册 active（否则 --check 会红）',
  !!led && (led.active || []).some(function (x) { return x.file === '_release-commit-counterproof.cjs'; }));

console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
process.exit(bad === 0 ? 0 : 1);
