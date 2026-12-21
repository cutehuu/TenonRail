/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
'use strict';
/**
 * 闸面死枝与自证夹具（六洞：完成度对状态／死枝清单／区间复算／夹具写死行号／子调用缓存／恒真断言）· 预写闸
 * （docs/鲁班锁-闸面死枝与自证夹具实施方案.md，纯闸刀 0 产品码）
 *
 * 三态：写稿期（phase='before'）目标锁现红——六洞的旧形都真在码里；
 *   契约锁任何时候真读现网（读 scripts/ 与 regression/ 本体，不写死结论）；
 *   落刀后翻 phase='after'，同一批断言转正锁，并保持锁（既有判据一条不许被削弱）。
 *
 * 活路标改 docs/鲁班锁-实施方案标准规范.md 动作 规范规则至
 * 活路标改 regression/local/plan-authoring-accel.cjs 动作 spawnSync
 * 活路标改 regression/local/cut-retro-evolve.cjs 动作 execFileSync
 * 活路标改 regression/local/plan-gate-semantics.cjs 动作 spawnSync
 * 活路标改 regression/local/cut-abort-align.cjs 动作 noteFlushMiss
 * 活路标改 regression/local/gate-self-hole.cjs 动作 gate-self-hole
 * 活路标改 scripts/lib/tenonrail-impl-audit.cjs 动作 checkImplAudit
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 needsLeakOnlyCheck
 * 活路标改 scripts/tenonrail-cut-retro.cjs 动作 verifyCutRetro
 * 活路标改 scripts/lib/tenonrail-root-layer.cjs 动作 checkRootClaim
 * 活路标改 scripts/lib/tenonrail-claim-verify.cjs 动作 silencingRisk
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/未落刀[\s\S]{0,60}needsPreAudit\(ver\)/
 *   !/leakedBranchInventory\(\)[\s\S]{0,60}catch\s*\([^)]*\)\s*\{\s*\}/
 *   !/range: String\(rangeLine\[1\][\s\S]{0,200}\.split\('\.\.'\)/
 *   !/content\/js\/tenonrailAudioAccess\.js:157/
 *   !/spawnSync\(process\.execPath, \[GATE\]\.concat\(args\), \{ encoding: 'utf8', cwd: ROOT \}\);/
 *   !/tautologyClaims[\s\S]{0,200}readdirSync/
 *   !/规范规则至：2026-10-19a。/
 * 防：把「已开刀才可能为真」的判据挂进写作期预演枝（§4.2-630 原病）
 * 防：死枝清单被套一层空 catch 静默跳过
 * 防：区间串在复算侧又被拆成笔列表（写出与复算各解一次）
 * 防：夹具继续写死现网行号（别人插一行就假红）
 * 防：套件 spawn 带缓存的 CLI 时不带重跑变量（绿变假红）
 * 防：恒真判据按目录扫，把他窗未跟踪在途件钉红
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-闸面死枝与自证夹具实施方案.md';
const phase = 'after';

const FORBIDS = [
  "!/未落刀[\\s\\S]{0,60}needsPreAudit\\(ver\\)/",
  "!/leakedBranchInventory\\(\\)[\\s\\S]{0,60}catch\\s*\\([^)]*\\)\\s*\\{\\s*\\}/",
  "!/range: String\\(rangeLine\\[1\\][\\s\\S]{0,200}\\.split\\('\\.\\.'\\)/",
  "!/content\\/js\\/tenonrailAudioAccess\\.js:157/",
  "!/spawnSync\\(process\\.execPath, \\[GATE\\]\\.concat\\(args\\), \\{ encoding: 'utf8', cwd: ROOT \\}\\);/",
  "!/tautologyClaims[\\s\\S]{0,200}readdirSync/",
  "!/规范规则至：2026-10-19a。/",
];
const ACTS = [
  'checkImplAudit', 'statusIsOpened', 'needsLeakOnlyCheck', 'checkPlanLeakOnly', 'verifyCutRetro',
  'rangeLine', 'checkRootClaim', 'selfTest', 'spawnSync', 'GATE', 'checkPlan', 'silencingRisk',
  '规范规则至', 'noteFlushMiss', 'gate-self-hole', 'lineOfSymbol', 'leakedBranchInventory',
  'tautologyClaims', 'stubFixtures', 'TENONRAIL_EVOLVE_RERUN', 'git ls-files', '判据缺席', '未落刀',
  'execLogFiles', 'citeFiles',
];
const FILES = [
  'scripts/lib/tenonrail-impl-audit.cjs', 'scripts/tenonrail-plan-gate.cjs', 'scripts/tenonrail-cut-retro.cjs',
  'scripts/lib/tenonrail-root-layer.cjs', 'scripts/lib/tenonrail-claim-verify.cjs', 'scripts/lib/tenonrail-evolve-skip.cjs',
  'scripts/tenonrail-plan-retro.cjs', 'regression/local/plan-authoring-accel.cjs',
  'regression/local/cut-abort-align.cjs', 'regression/local/gate-self-hole.cjs',
  'regression/local/cut-retro-evolve.cjs', 'regression/local/plan-gate-semantics.cjs',
  'docs/鲁班锁-实施方案标准规范.md', 'docs/鲁班锁-真正确性检查实施方案.md',
  'content/js/tenonrailAudioAccess.js', 'content/js/tenonrailPrefetchArm.js',
  'content/js/tenonrailCutAlign.js', 'content/js/home/home-recommend.js',
  'regression/local/poetry-lyric-break.cjs', PLAN_REL,
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function count(src, re) { return (String(src).match(re) || []).length; }
/** 盖章是否 ≥ 指定同日字母——等值锁会让后续任何一刀抬章就假红（§4.2-664 同族：别把量规刻度写死） */
function stampAtLeast(specText, day, letter) {
  const m = /^规范规则至：(\d{4}-\d{2}-\d{2})([a-z]*)。/m.exec(String(specText || ''));
  if (!m) return false;
  if (m[1] !== day) return m[1] > day;
  return String(m[2] || '') >= letter;
}
function gitTracked(rel) {
  try {
    const out = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '--', rel], { cwd: ROOT, encoding: 'utf8' });
    return String(out).trim().length > 0;
  } catch (e) { return false; }
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const own = read('regression/local/gate-self-hole.cjs');
  const src = {};
  FILES.forEach(function (rel) { if (!src[rel]) src[rel] = read(rel); });

  const AUDIT = 'scripts/lib/tenonrail-impl-audit.cjs';
  const GATE = 'scripts/tenonrail-plan-gate.cjs';
  const CUTR = 'scripts/tenonrail-cut-retro.cjs';
  const ROOTL = 'scripts/lib/tenonrail-root-layer.cjs';
  const CLAIM = 'scripts/lib/tenonrail-claim-verify.cjs';
  const ACCEL = 'regression/local/plan-authoring-accel.cjs';
  const ALIGNLOCK = 'regression/local/cut-abort-align.cjs';
  const SPEC = 'docs/鲁班锁-实施方案标准规范.md';

  // ---- 契约：方案面与文件面（任何时候真读，不写死结论）----
  pass('契约：方案在盘、纯闸刀（产品清单写「无」）、闸清单点名 11 件',
    /闸面死枝与自证夹具/.test(plan)
      && /本刀产品文件清单：无（纯闸刀）/.test(plan)
      && (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 11);
  pass('契约：路线图 ②③④ 当轮实测不可开（② 已落地、③④ 被他窗认领）',
    /var lists = \[state\.recommendState\.items, state\.slideshowItems\];/.test(src['content/js/home/home-recommend.js'])
      && /活路标改 content\/js\/tenonrailAheadProbeExtra\.js/.test(read('regression/local/halfhour-open-faults.cjs')));
  pass('契约：本刀不动产品面（六件产品件在方案里只作证据，不进闸清单）',
    !/content\//.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1])
      && !/includes\//.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1]));

  // ---- 契约：六洞的旧形／新判据按相位各断一面（两态都真读现网，不写死结论）----
  pass(phase === 'before'
    ? '洞1 证据：完成度只核词在、不核值与文首状态同值'
    : '洞1 已修：完成度词核保留，且已开刀侧追加了值核',
    /if \(!\/完成度\/\.test\(sec\)\) fails\.push\('实现审计必须写完成度'\);/.test(src[AUDIT])
      && (phase === 'before'
        ? !/未落刀/.test(src[AUDIT])
        : /未落刀/.test(src[AUDIT]) && /function needsAuditValueGate\(ver\)/.test(src[AUDIT])
          && /function execLogFiles\(md\)/.test(src[AUDIT])));
  pass('洞2 证据：leak-only 早退枝直接 return，死枝里的判据对现代稿不执行',
    /if \(writeShell\.needsLeakOnlyCheck\(planDocVer\(md\)\)\) \{/.test(src[GATE])
      && /return \{ ok: leakFails\.length === 0, fails: leakFails \};/.test(src[GATE])
      && /checkExact\(md, fails\)/.test(src[GATE]) && /套件未挂 run\.cjs local/.test(src[GATE]));
  pass(phase === 'before'
    ? '洞3 证据：写出侧两枝与复算侧各解一次区间串'
    : '洞3 已修：写出侧两枝语义未动，复算侧改成原样吃区间串',
    /range = parent \+ '\.\.' \+ opened;/.test(src[CUTR])
      && /range = ids\.length \? \(ids\[0\] \+ '\^\.\.' \+ ids\[ids\.length - 1\]\) : '';/.test(src[CUTR])
      && (phase === 'before'
        ? /const ends = String\(rangeLine\[1\]\)\.split\('\.\.'\)/.test(src[CUTR])
        : !/const ends = String\(rangeLine\[1\]\)\.split\('\.\.'\)/.test(src[CUTR])
          && /range: String\(rangeLine\[1\] \|\| ''\)/.test(src[CUTR])));
  pass(phase === 'before'
    ? '洞4 证据：夹具写死现网行号（三处），且邻接形锁要求 noteFlushMiss 紧跟 tid 门'
    : '洞4 已修：夹具按符号定位、写死坐标消失，邻接形换成包含形且带两条反向断言',
    phase === 'before'
      ? (count(src[ROOTL], /content\/js\/tenonrailAudioAccess\.js:157/g) >= 2
        && /content\/js\/tenonrailAudioAccess\.js:153/.test(src[ROOTL])
        && /if \\\(!ok && packCueN >= 1 && tid === want\\\) \\\{\\s\*noteFlushMiss/.test(src[ALIGNLOCK]))
      : (count(src[ROOTL], /content\/js\/tenonrailAudioAccess\.js:15[37]/g) === 0
        && /function lineOfSymbol\(rel, needle\)/.test(src[ROOTL])
        && /function lineWithoutSymbol\(rel, needle\)/.test(src[ROOTL])
        && /function gatedByTid\(src\)/.test(src[ALIGNLOCK])
        && count(src[ALIGNLOCK], /反向：/g) >= 2));
  pass(phase === 'before'
    ? '洞5 证据：套件 spawn 带缓存的 CLI 时不带重跑变量'
    : '洞5 已修：三处 spawn/exec 带缓存 CLI 的站点都自带重跑变量',
    /process\.env\.TENONRAIL_EVOLVE_RERUN === '1'/.test(src['scripts/lib/tenonrail-evolve-skip.cjs'])
      && (phase === 'before'
        ? /spawnSync\(process\.execPath, \[GATE\]\.concat\(args\), \{ encoding: 'utf8', cwd: ROOT \}\);/.test(src[ACCEL])
        : (/TENONRAIL_EVOLVE_RERUN: '1'/.test(src[ACCEL])
          && /TENONRAIL_EVOLVE_RERUN: '1'/.test(read('regression/local/cut-retro-evolve.cjs'))
          && /TENONRAIL_EVOLVE_RERUN: '1'/.test(read('regression/local/plan-gate-semantics.cjs')))));
  pass(phase === 'before'
    ? '洞6 证据：仓内真有恒真断言，且没有一道闸拦它'
    : '洞6 已修：恒真与 vm 桩两个具名判据落地并挂进 leak-only 真跑枝（硬拦／只报两档）',
    /\|\| true\)/.test(read('regression/local/poetry-lyric-break.cjs'))
      && (phase === 'before'
        ? (!/tautologyClaims|恒真/.test(src[CLAIM]) && !/tautologyClaims/.test(src[GATE]))
        : (/function tautologyClaims\(src\)/.test(src[CLAIM])
          && /function stubFixtures\(src\)/.test(src[CLAIM])
          && /function trackedSuites\(root\)/.test(src[CLAIM])
          && /checkSuiteClaims\(REPO_ROOT\)/.test(src[GATE]))));
  pass('洞6 边界：那两处恒真在他窗**未跟踪**在途件里（本刀只报不改的依据）',
    gitTracked('regression/local/poetry-lyric-break.cjs') === false
      && gitTracked('regression/local/plan-authoring-accel.cjs') === true);
  pass('契约：采纳锚的活体判据要求函数体已存在（写作期写不成「采纳」的依据）',
    /function checkSpecLive\(spec, needle\) \{/.test(src['scripts/tenonrail-plan-retro.cjs'])
      && /src\.indexOf\('function ' \+ fn\)/.test(src['scripts/tenonrail-plan-retro.cjs']));
  pass('契约：噪声串孪生面字节相同（本刀一字不碰它的依据）',
    /jsBlob !== '' && jsBlob === phpBlob/.test(read('regression/local/log-rest-fix.cjs')));

  // ---- 反锁：任何时候都不许出现这些走法（四处同形）----
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0; }));
  pass('反锁：洞1 的新判据不得挂进写作期预演枝',
    !/未落刀[\s\S]{0,60}needsPreAudit\(ver\)/.test(src[AUDIT]));
  pass('反锁：洞2 的死枝清单不得被套一层空 catch 静默跳过',
    !/leakedBranchInventory\(\)[\s\S]{0,60}catch\s*\([^)]*\)\s*\{\s*\}/.test(src[GATE]));
  pass('反锁：洞3 的复算侧不得把区间串又拆成笔列表',
    !/range: String\(rangeLine\[1\][\s\S]{0,200}\.split\('\.\.'\)/.test(src[CUTR]));
  pass('反锁：洞6 的恒真判据不得按目录扫（会钉红他窗未跟踪在途件）',
    !/tautologyClaims[\s\S]{0,200}readdirSync/.test(src[CLAIM]));

  // ---- 目标态：三态位 ----
  if (phase === 'before') {
    pass('目标：六洞旧形仍在（＝本刀未开工）',
      !/未落刀/.test(src[AUDIT])
        && !/leakedBranchInventory/.test(src[GATE])
        && /const ends = String\(rangeLine\[1\]\)\.split\('\.\.'\)/.test(src[CUTR])
        && /content\/js\/tenonrailAudioAccess\.js:157/.test(src[ROOTL])
        && /spawnSync\(process\.execPath, \[GATE\]\.concat\(args\), \{ encoding: 'utf8', cwd: ROOT \}\);/.test(src[ACCEL])
        && !/tautologyClaims/.test(src[CLAIM])
        && stampAtLeast(src[SPEC], '2026-10-19', 'c') === false);
  } else {
    pass('目标：洞1 已开刀态追加值核，且没挂进预演枝',
      /未落刀/.test(src[AUDIT]) && /statusIsOpened\(md\)/.test(src[AUDIT])
        && !/未落刀[\s\S]{0,60}needsPreAudit\(ver\)/.test(src[AUDIT]));
    pass('目标：洞1 的执行记录取数读得穿 ### 子标题（本稿翻面时实测被截断成空清单）',
      (function () {
        const audit = require('../../scripts/lib/tenonrail-impl-audit.cjs');
        const fx = '文档版本：2026-10-19c\n状态：已开刀\n\n## 执行记录\n\n### 三角色 SHA\n\n'
          + '已 Read `scripts/tenonrail-cut-retro.cjs:556` 与方案 diff 逐字一致。\n\n## 术语词典\n\n'
          + '`scripts/tenonrail-plan-gate.cjs:1087`\n';
        const got = audit.execLogFiles(fx);
        return got.indexOf('scripts/tenonrail-cut-retro.cjs') >= 0;
      })());
    pass('反向：洞1 的取数边界仍在——下一节的路径不许被算进落刀件（不是全文扫）',
      (function () {
        const audit = require('../../scripts/lib/tenonrail-impl-audit.cjs');
        const fx = '## 执行记录\n\n### 子标题\n\n已 Read `scripts/tenonrail-cut-retro.cjs:556`\n\n'
          + '## 术语词典\n\n`scripts/tenonrail-plan-gate.cjs:1087`\n';
        const got = audit.execLogFiles(fx);
        return got.indexOf('scripts/tenonrail-plan-gate.cjs') < 0
          && got.indexOf('scripts/tenonrail-cut-retro.cjs') >= 0;
      })());
    pass('目标：洞2 早退前打印死枝清单，且清单不是写死条数',
      /leakedBranchInventory/.test(src[GATE]) && /\[死枝清单\]/.test(src[GATE]));
    pass('目标：洞3 复算侧原样吃区间串',
      /range: String\(rangeLine\[1\] \|\| ''\)/.test(src[CUTR])
        && !/const ends = String\(rangeLine\[1\]\)\.split\('\.\.'\)/.test(src[CUTR]));
    pass('目标：洞4 夹具按符号定位，写死行号消失，且反向断言在位',
      !/content\/js\/tenonrailAudioAccess\.js:157/.test(src[ROOTL])
        && /lineOfSymbol/.test(src[ROOTL]) && /反向/.test(src[ROOTL])
        && !/noteFlushMiss\\\//.test(src[ALIGNLOCK]) && /gatedByTid/.test(src[ALIGNLOCK]));
    pass('目标：洞5 spawn 自带重跑变量，且穷扫面按四个带缓存 CLI 收',
      /TENONRAIL_EVOLVE_RERUN: '1'/.test(src[ACCEL])
        && !/spawnSync\(process\.execPath, \[GATE\]\.concat\(args\), \{ encoding: 'utf8', cwd: ROOT \}\);/.test(src[ACCEL]));
    pass('目标：洞6 恒真与假夹具两个具名判据落地并挂进真跑枝',
      /function tautologyClaims/.test(src[CLAIM]) && /function stubFixtures/.test(src[CLAIM])
        && /checkSuiteClaims/.test(src[CLAIM]) && /checkSuiteClaims/.test(src[GATE])
        && !/tautologyClaims[\s\S]{0,200}readdirSync/.test(src[CLAIM]));
    pass('目标：洞7 六条新条文在位，且盖章 ≥ 2026-10-19c（后续刀抬章不该假红——⑧ 抬 19e 实测撞红过本件一次）',
      stampAtLeast(src[SPEC], '2026-10-19', 'c')
        && ['663', '664', '665', '666', '667', '668'].every(function (n) {
          return src[SPEC].indexOf('§4.2-' + n) >= 0;
        }));
    pass('反向：盖章退到 2026-10-19b 本件即红（改成 ≥ 不是把锁削成恒绿）',
      stampAtLeast(src[SPEC].replace(/^规范规则至：\S+?。/m, '规范规则至：2026-10-19b。'), '2026-10-19', 'c') === false
        && stampAtLeast(src[SPEC].replace(/^规范规则至：\S+?。/m, '规范规则至：2026-10-19c。'), '2026-10-19', 'c') === true);
  }

  // ---- 动作字面与路径（§4.2-174：套件正文须同时含完整相对路径与朴素动作字面）----
  ACTS.forEach(function (tok) { pass('act ' + tok, own.indexOf(tok) >= 0); });
  FILES.forEach(function (rel) {
    pass('path ' + rel, own.indexOf(rel) >= 0 && fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep))));
  });

  if (!ok) return { ok: false, lines: lines.concat(['gate-self-hole FAIL']) };
  lines.push('gate-self-hole suite OK（六洞；旧形实测：夹具写死行号 '
    + count(src[ROOTL], /content\/js\/tenonrailAudioAccess\.js:15[37]/g) + ' 处、恒真断言 '
    + count(read('regression/local/poetry-lyric-break.cjs'), /\|\| true\)/g)
    + ' 处（他窗未跟踪，只报不改）、盖章 ' + ((src[SPEC].match(/^规范规则至：(\S+?)。/m) || [, '?'])[1]) + '）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'gate-self-hole', run: run, phase: phase, FORBIDS: FORBIDS, HOLE_COUNT: 6 };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
