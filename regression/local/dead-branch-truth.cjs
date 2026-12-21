/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
'use strict';
/**
 * 死枝真跑底数（七项：崩因／四档承接／承接面自证／整枝真跑／十条处置／取数的流／缓存回放）· 预写闸
 * （docs/鲁班锁-死枝真跑底数实施方案.md，纯闸刀 0 产品码）
 *
 * 三态：写稿期（phase='before'）目标锁现红——六项旧形都真在码里；
 *   契约锁任何时候真读现网与真跑命令（不写死结论）；
 *   落刀后翻 phase='after'，同一批断言转正锁，并保持锁（既有判据一条不许被削弱）。
 *
 * 活路标改 scripts/lib/tenonrail-plan-live.cjs 动作 checkActs
 * 活路标改 scripts/lib/tenonrail-plan-live.cjs 动作 specCiteRe
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 leakedBranchInventory
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 leakOnlyCovered
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 printLeakInventory
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 checkCallSig
 * 活路标改 regression/local/dead-branch-truth.cjs 动作 dead-branch-truth
 * 活路标改 docs/鲁班锁-实施方案标准规范.md 动作 规范规则至
 * 活路标改 scripts/lib/tenonrail-evolve-skip.cjs 动作 requireClosure
 * 活路标改 regression/local/cut-guard.cjs 动作 TENONRAIL_EVOLVE_RERUN
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/catch \(e\) \{ \/\* \*\/ \}[\s\S]{0,40}checkActs/
 *   !/无人跑（去留须人判）/
 * 防：把「我没扫到」印成「没人跑」（第四档与死枝范围剔除都是为这一条）
 *   !/const at = ws\.indexOf\('function checkPlanLeakOnly\('\)/
 *   !/dryRunDeadBranch\(\)[\s\S]{0,80}catch\s*\([^)]*\)\s*\{\s*\}/
 *   !/checkBehaviorTable\(md, leakFails\)/
 *   !/readFileSync\(path\.join\(root, 'regression', 'run\.cjs'\)/
 *   !/规范规则至：2026-10-19c。/
 *   !/out\.push\(m\[0\]\);\s*\}\s*\}\);\s*return out;/
 * 防：用空 catch 把崩吞掉（崩必须响）
 * 防：把「我没扫到」印成「没人跑」
 * 防：承接面只认 write-shell 那一段（自己挂进去的判据认不出）
 * 防：dry-run 被包一层空 catch 静默
 * 防：把行为表类判据无门搬进 leak-only（纯闸刀落笔即红）
 * 防：读工作树 run.cjs 把他窗未提交注册行算成"已有人跑"
 * 防：失效指纹扫完字面路径就直接 return（require 图必须并进扫描面）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-死枝真跑底数实施方案.md';
const phase = 'after';

const FORBIDS = [
  "!/catch \\(e\\) \\{ \\/\\* \\*\\/ \\}[\\s\\S]{0,40}checkActs/",
  "!/无人跑（去留须人判）/",
  "!/const at = ws\\.indexOf\\('function checkPlanLeakOnly\\('\\)/",
  "!/dryRunDeadBranch\\(\\)[\\s\\S]{0,80}catch\\s*\\([^)]*\\)\\s*\\{\\s*\\}/",
  "!/checkBehaviorTable\\(md, leakFails\\)/",
  "!/readFileSync\\(path\\.join\\(root, 'regression', 'run\\.cjs'\\)/",
  "!/规范规则至：2026-10-19c。/",
  "!/out\\.push\\(m\\[0\\]\\);\\s*\\}\\s*\\}\\);\\s*return out;/",
];
const ACTS = [
  'checkActs', 'specCiteRe', 'leakedBranchInventory', 'leakOnlyCovered', 'printLeakInventory',
  'checkCallSig', 'checkRevealState', 'checkNumberedRows', 'checkRepairPlanIron', 'checkPreShipStrict',
  'dead-branch-truth', '规范规则至', 'dryRunDeadBranch', 'forcedEntrySources', 'registeredSuiteRels',
  'isCallLine', 'forcedIndex', 'leak-only 已跑', '全仓零调用（真死）', '强制入口已跑', 'TENONRAIL_EVOLVE_RERUN',
  '只在自家 selfTest', 'trackedScriptFiles', 'sliceNamedFnBody', 'leakBranchRange',
  'requireClosure', 'watchedRaw', 'watched',
];
const FILES = [
  'scripts/lib/tenonrail-plan-live.cjs', 'scripts/tenonrail-plan-gate.cjs', 'scripts/lib/tenonrail-plan-write-shell.cjs',
  'scripts/lib/tenonrail-plan-reveal.cjs', 'scripts/lib/tenonrail-plan-rows.cjs', 'scripts/tenonrail-plan-preflight.cjs',
  'scripts/lib/tenonrail-plan-lint-draft.cjs', 'regression/local/ship-spec-lock.cjs',
  'regression/local/gate-self-hole.cjs', 'regression/local/dead-branch-truth.cjs',
  'scripts/lib/tenonrail-evolve-skip.cjs', 'regression/local/cut-guard.cjs',
  'docs/鲁班锁-实施方案标准规范.md', PLAN_REL,
  'content/js/tenonrailLoadCut.js', 'content/js/home/home-recommend.js', 'content/js/tenonrailAudioAccess.js',
];

const LIVE = 'scripts/lib/tenonrail-plan-live.cjs';
const GATE = 'scripts/tenonrail-plan-gate.cjs';
const SPEC = 'docs/鲁班锁-实施方案标准规范.md';
const EVOLVE = 'scripts/lib/tenonrail-evolve-skip.cjs';
const CGUARD = 'regression/local/cut-guard.cjs';

/** 盖章只许「不小于当轮落地那一档」：等值锁＝后面每一把抬章的刀都假红（⑦ 的洞，本刀抬章前在自己套件里又抓出一次） */
function stampAtLeast(specText, day, letter) {
  const m = /^规范规则至：(\d{4}-\d{2}-\d{2})([a-z]*)。/m.exec(String(specText || ''));
  if (!m) return false;
  if (m[1] !== day) return m[1] > day;
  return String(m[2] || '') >= letter;
}

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function count(src, re) { return (String(src).match(re) || []).length; }
/** leak-only 早退枝的正文，按符号现算边界（§4.2-666 不许写死行号） */
function leakBranchBody(text) {
  const lines = String(text).split(/\r?\n/);
  const at = lines.findIndex(function (l) { return /if \(writeShell\.needsLeakOnlyCheck\(planDocVer\(md\)\)\) \{/.test(l); });
  const ret = at < 0 ? -1 : lines.findIndex(function (l, i) { return i > at && /return \{ ok: leakFails\.length === 0, fails: leakFails \};/.test(l); });
  if (at < 0 || ret < 0) return null;
  return lines.slice(at, ret + 1).join('\n');
}
function lineOf(rel, needle) {
  const lines = read(rel).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) return i + 1;
  return 0;
}
/** 真跑一次 `--check`，把两条流分开计数（N6 的取证面） */
function runCheck(absPlan) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs'), '--check', absPlan], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
  });
  const so = String(r.stdout || ''), se = String(r.stderr || '');
  const numOf = function (t) { return (t.match(/^\[FAIL\]/gm) || []).length; };
  const crash = (se.match(/(ReferenceError|TypeError|RangeError)[^\n]*/) || [null])[0];
  return { status: r.status, out: so, err: se, soFails: numOf(so), seFails: numOf(se), allFails: numOf(so) + numOf(se), crash: crash };
}
/** 在仓外临时目录造一份夹具稿（仓内不产生文件） */
function fixture(name, docVer, body) {
  const dir = path.join(os.tmpdir(), 'tenonrail-deadbranch-' + process.pid);
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, name);
  fs.writeFileSync(abs, '对照标准：docs/鲁班锁-实施方案标准规范.md\n文档版本：' + docVer + '\n状态：未开刀\n' + body, 'utf8');
  return abs;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const own = read('regression/local/dead-branch-truth.cjs');
  const src = {};
  FILES.forEach(function (rel) { if (!src[rel]) src[rel] = read(rel); });
  const live = src[LIVE];
  src[EVOLVE] = src[EVOLVE] || read(EVOLVE);
  src[CGUARD] = src[CGUARD] || read(CGUARD);
  const gate = src[GATE];

  // ---- 契约：方案面（任何时候真读，不写死结论）----
  pass('契约：方案在盘、纯闸刀（产品清单写「无」）、闸清单点名 8 件',
    /死枝真跑底数/.test(plan)
      && /本刀产品文件清单：无（纯闸刀）/.test(plan)
      && (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 8);
  pass('契约：本刀不动产品面（三条产品件在方案里只作被量对象，不进闸清单）',
    !/content\//.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1])
      && !/includes\//.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1]));
  pass('契约：死枝边界由源码现算（⑦ 的形状不改），行号不写死',
    /if \(writeShell\.needsLeakOnlyCheck\(planDocVer\(md\)\)\) \{/.test(gate)
      && /return \{ ok: leakFails\.length === 0, fails: leakFails \};/.test(gate)
      && /function leakedBranchInventory\(\) \{/.test(gate));

  // ---- N6：取数的流（写稿期就该实测，且两态都成立）----
  const badFix = fixture('n6-bad.md', '2026-10-19e', '## 对照标准\n\n本稿故意缺一堆必有节，逼 --check 出红。\n');
  const rBad = runCheck(badFix);
  pass('契约：--check 的 [FAIL] 走 stderr 不走 stdout（只数 stdout 必得假零）',
    rBad.seFails > 0 && rBad.soFails === 0);
  pass('契约：合并两侧才看见真数（本刀预写闸自己一律用合计数）',
    rBad.allFails === rBad.soFails + rBad.seFails && rBad.allFails > 0);

  // ---- N1：整枝跑不动（真跑，不读文案）----
  const oldFix = fixture('n1-old.md', '2026-10-15c',
    '## 逻辑链\n\n| 环 | 文件 | 必改 | 禁止岔路 |\n|---|---|---|---|\n'
    + '| 1 | `content/js/tenonrailLoadCut.js` | `core._cutPending` | x |\n\n'
    + '## 实现细节\n\n| 刀 | 要改的赋值 | 禁止的错赋值 |\n|---|---|---|\n'
    + '| A | `content/js/tenonrailLoadCut.js:23` `core._cutPending = core._usingNative ? 1 : 0;` | `core._cutPending = 0;` |\n\n'
    + '## 活路\n\n| 站 | 路径:行号 | 动作 | 落地 |\n|---|---|---|---|\n'
    + '| 1 | `content/js/tenonrailLoadCut.js:23` | 改 | 不改 |\n');
  const rOld = runCheck(oldFix);
  try { fs.unlinkSync(badFix); fs.unlinkSync(oldFix); } catch (e) { }
  if (phase === 'before') {
    pass('洞1 证据：整枝一真跑就 ReferenceError（40 份稿里 39 份崩，本轮实测）',
      /ReferenceError: md is not defined/.test(rOld.err) && /checkActs/.test(rOld.err));
    pass('洞1 定位：形参表里没有第四位、体内却用 md',
      /function checkActs\(cites, how, fails\) \{/.test(live)
        && /const cited = spec\.match\(specCiteRe\(md\)\);/.test(live)
        && lineOf(LIVE, 'function checkActs(cites, how, fails) {') > 0);
  } else {
    pass('洞1 已修：整枝真跑不再崩（崩就不该绿）', !rOld.crash);
    pass('洞1 形态：checkActs 收第四形参并由调用方传入',
      /function checkActs\(cites, how, fails, docText\) \{/.test(live)
        && /specCiteRe\(docText\)/.test(live)
        && /checkActs\(cites, how, fails, md\)/.test(live));
    pass('洞1 强度未降：§4.2-173 两条文案一字不动',
      /规范 §4\.2-173/.test(live) && count(live, /标了改的|不改的 `'/g) >= 2);
  }

  // ---- N2／N3：承接分档与承接面自证 ----
  if (phase === 'before') {
    pass('洞2 证据：承接方只有两档（leak-only 已跑／无人跑），入口级与自家级都不存在',
      /无人跑（去留须人判）/.test(gate) && !/全仓零调用/.test(gate) && !/强制入口已跑/.test(gate));
    pass('洞3 证据：leakOnlyCovered 的扫描面只有 write-shell 那一段',
      /const at = ws\.indexOf\('function checkPlanLeakOnly\('\);/.test(gate)
        && !/gateLeakBranchBody/.test(gate));
  } else {
    pass('洞2 已修：by 四档齐，且来源点名到 文件:行号',
      /leak-only 已跑/.test(gate) && /强制入口已跑/.test(gate)
        && /只在自家 selfTest/.test(gate) && /全仓零调用（真死）/.test(gate)
        && !/无人跑（去留须人判）/.test(gate));
    pass('洞2 第三犯同病的常设锁（行为式）：任何一档点名的调用行都不许落在死枝范围内',
      (function () {
        const inv2 = require('../../scripts/tenonrail-plan-gate.cjs').leakedBranchInventory();
        if (inv2.absent) return false;
        // 索引化重构之后，源码字面变了形状；把锁写成"断言输出里没有 :N ∈ (ret, to]"，
        // 就不再依赖某一行代码长什么样（§4.2-672：两档共用一份索引，靠输出口径核，不靠文本口径核）。
        return inv2.rows.every(function (r) {
          const m2 = /@:(\d+)/g;
          let k;
          const s = String(r.by);
          while ((k = m2.exec(s))) {
            const n = Number(k[1]);
            if (n > inv2.ret && n <= inv2.to) return false;
          }
          return true;
        }) && inv2.rows.some(function (r) { return /^全仓零调用/.test(r.by) && r.name === 'checkBehaviorTable'; });
      })());
    pass('洞2 第四犯同病的常设锁：来源清单含 write-shell（与方案 §已拍板 3 的承诺一致），且两档共用同一份索引',
      /tenonrail-plan-write-shell\.cjs' \},/.test(gate) && /function forcedIndex\(/.test(gate)
        && /function trackedScriptFiles\(/.test(gate)
        && (gate.match(/forcedIndex\(deadFrom, deadTo\)|forcedIndex\(r\.ret \+ 1, end\)/g) || []).length >= 2
        && !/function definerOf\(/.test(gate));
    pass('洞2 强度未降：注册套件从 git HEAD 现取，不读工作树',
      /'show',\s*'HEAD:regression\/run\.cjs'/.test(gate)
        && !/readFileSync\(path\.join\(root, 'regression', 'run\.cjs'\)/.test(gate));
    pass('洞3 已修：gate 自己的 leak-only 枝并入承接面（新挂判据认得出）',
      /function leakBranchRange\(\)/.test(gate) && /function leakBranchBodyText\(\)/.test(gate)
        && /const bodies = \[sliceNamedFnBody\(ws, 'checkPlanLeakOnly'\), leakBranchBodyText\(\)\]/.test(gate)
        && /bodies\.forEach\(function \(body\)/.test(gate));
    pass('洞2b 已修：调用点识别排除定义行与注释行（本刀第一版探针就栽在把定义当调用）——真跑判据',
      (function () {
        const g = require('../../scripts/tenonrail-plan-gate.cjs');
        if (typeof g.isCallLine !== 'function') return false;
        return g.isCallLine('function checkFoo(md, fails) {', 'checkFoo') === false
          && g.isCallLine('  // checkFoo(md) 老规矩', 'checkFoo') === false
          && g.isCallLine('  checkFoo(md, fails);', 'checkFoo') === true;
      })());
    pass('洞2 实测：四档之和 === 死枝总条数，且真死档留在写稿期底数的量级（1..10，不再被误判成 37）',
      (function () {
        const inv = require('../../scripts/tenonrail-plan-gate.cjs').leakedBranchInventory();
        if (inv.absent) return false;
        const bys = {};
        inv.rows.forEach(function (r) {
          const i = String(r.by).indexOf('：');
          const k = i > 0 ? String(r.by).slice(0, i) : String(r.by);
          bys[k] = (bys[k] || 0) + 1;
        });
        const dead = (bys['全仓零调用（真死）'] || 0);
        return inv.rows.length > 0
          && Object.keys(bys).length === 4
          && inv.rows.length === Object.keys(bys).reduce(function (a, k) { return a + bys[k]; }, 0)
          && dead >= 1 && dead <= 10;  // 上界＝写稿期重算的 10 条；越界就说明又有一档被塞错东西
      })());
  }

  // ---- N4：dry-run 与十条处置 ----
  if (phase === 'before') {
    pass('洞4 证据：没有任何一处把整枝真跑过（早退直接 return）',
      /return \{ ok: leakFails\.length === 0, fails: leakFails \};/.test(gate)
        && !/dryRunDeadBranch/.test(gate));
    pass('洞5 证据：五条该搬的只在死枝里，leak-only 真跑枝一条都没挂',
      (function () {
        const b = leakBranchBody(gate);
        if (b === null) return false;
        return ['checkRevealState', 'checkNumberedRows', 'checkRepairPlanIron', 'checkCallSig', 'checkPreShipStrict']
          .every(function (n) { return b.indexOf(n + '(') < 0; })
          && /checkCallSig\(md, fails\);/.test(gate);
      })());
  } else {
    pass('洞4 已修：早退前真跑整枝，崩＝硬拦、红＝只报',
      /function dryRunDeadBranch\(\)/.test(gate)
        && /死枝跑不动/.test(gate)
        && /只报不拦/.test(gate));
    pass('洞4 边界：夹具写在仓外，仓内不产生文件',
      /os\.tmpdir\(\)/.test(gate) && !/path\.join\(REPO_ROOT, 'docs', 'wip'/.test(gate));
    pass('洞5 已修：四条既有判据第一次挂进 leak-only',
      /checkRevealState\(md\)/.test(gate) && /checkNumberedRows\(md\)/.test(gate)
        && /checkRepairPlanIron\(md, leakFails\)/.test(gate)
        && /checkCallSig\(md, leakFails\)/.test(gate));
    pass('洞5 第五个候选当轮退回：checkPreShipStrict 没挂进真跑枝，且挂载点原地写了为什么',
      !/checkPreShipStrict\(md, leakFails\)/.test(gate) && /checkPreShipStrict 不搬/.test(gate));
    pass('洞5 门：新挂载下门 2026-10-19e，不追溯在途稿',
      /function needsMountedChecks\(ver\)/.test(gate)
        && /day === '2026-10-19' && letter >= 'e'/.test(gate)
        && require('../../scripts/tenonrail-plan-gate.cjs').needsMountedChecks('2026-10-19d') === false
        && require('../../scripts/tenonrail-plan-gate.cjs').needsMountedChecks('2026-10-19e') === true);
    pass('洞5 退役不删体：三条函数体与调用位一字不动（他刀有名字存在核）',
      /function checkArgue\(md, fails\) \{/.test(gate) && /function checkBehaviorTable\(md, fails\) \{/.test(gate)
        && /checkBehaviorTable\(md, fails\);/.test(gate) && /checkTaskGate\(md\)/.test(gate)
        && /只标不删体/.test(gate) && (gate.match(/只标不删体/g) || []).length >= 3);
  }

  // ---- 洞6：条文与盖章同笔 ----
  pass(phase === 'before'
    ? '洞6 证据：盖章还在 2026-10-19c，本刀五条条文未入库'
    : '洞6 已修：§4.2-669..674 六条与盖章 ≥ 2026-10-19f 同笔',
    phase === 'before'
      ? /规范规则至：2026-10-19c。/.test(src[SPEC]) && !/§4\.2-673/.test(src[SPEC])
      : stampAtLeast(src[SPEC], '2026-10-19', 'f')
        && ['669', '670', '671', '672', '673', '674'].every(function (n) { return src[SPEC].indexOf('4.2-' + n) >= 0; }));
  // 反向：等值锁的教训——盖章退到本刀落地那一档之前必须红，抬档不许红
  pass('洞6 反向：盖章锁是 ≥ 比较（退档即红、抬档不假红）',
    stampAtLeast('规范规则至：2026-10-19e。', '2026-10-19', 'f') === false
      && stampAtLeast('规范规则至：2026-10-19f。', '2026-10-19', 'f') === true
      && stampAtLeast('规范规则至：2026-10-20a。', '2026-10-19', 'f') === true
      && stampAtLeast('规范规则至：2026-10-19g。', '2026-10-19', 'f') === true);

  // ---- N7：缓存把「这条没跑」印成「这条跑过了」（全量 local 抓出来的邻刀缺陷，方案 §现网缺口清单 第 7 行）----
  const evolve = require(path.join(ROOT, 'scripts/lib/tenonrail-evolve-skip.cjs'));
  const fpCmd = 'scripts/tenonrail-plan-gate.cjs --check ' + PLAN_REL;
  const fp = evolve.watched(fpCmd);
  pass('洞7 已修：缓存失效面并上 require 闭包（Z1 那颗崩正住在一个旧指纹看不见的 lib 里）',
    typeof evolve.watched === 'function'
      && fp.indexOf('scripts/lib/tenonrail-plan-live.cjs') >= 0
      && /function requireClosure\(/.test(src[EVOLVE])
      && /requireClosure\(out, seen\)/.test(src[EVOLVE]));
  pass('洞7 前提未失效：那条 lib 在 gate 源码里只以相对 require 出现（旧的字面扫描确实认不出它）',
    !/scripts\/lib\/tenonrail-plan-live\.cjs/.test(gate));
  pass('洞7 记忆化只在单进程内：同一条命令两次取到同一张表',
    evolve.watched(fpCmd) === fp && /const watchedMemo = \{\}/.test(src[EVOLVE]));
  pass('洞7 已修：spawn 带缓存 CLI 的邻件自己关掉缓存（否则它核的是缓存的形状而不是判据）',
    /env: Object\.assign\(\{\}, process\.env, \{ TENONRAIL_EVOLVE_RERUN: '1' \}\)/.test(src[CGUARD]));
  pass('反锁：失效指纹不许扫完字面路径就直接 return',
    !/out\.push\(m\[0\]\);\s*\}\s*\}\);\s*return out;/.test(src[EVOLVE]));

  // ---- 邻刀契约：抬盖章确实把 ⑦ 撞红过一次，但原因不是档位文案，而是它把盖章写成**等值**锁 ----
  pass('契约：⑦ 的盖章锁已改成 ≥ 比较（本刀抬 19e 实测把它撞红过一次，等值锁＝后续每一刀都假红）',
    /function stampAtLeast\(/.test(src['regression/local/gate-self-hole.cjs'])
      && !/\/规范规则至：2026-10-19c。\//.test(src['regression/local/gate-self-hole.cjs']));
  pass('契约：⑦ 那条正锁的判据面仍成立（清单照旧打印、条数仍由源码现算）',
    /function printLeakInventory\(/.test(gate) && /inv\.rows\.length/.test(gate)
      && !/const LEAK_ROWS = \d+/.test(gate));
  pass('契约：ship-spec-lock 的四处名字存在核仍在（§已拍板 6 的依据，本刀不删体）',
    ['checkCallSig', 'checkIronRoot', 'checkBehaviorTable', 'checkSelfTest'].every(function (nm) {
      return new RegExp('/' + nm + '/').test(src['regression/local/ship-spec-lock.cjs']);
    }));

  // ---- 反锁 ----
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0; }));
  pass('反锁：崩不许被空 catch 吞掉',
    !/catch \(e\) \{ \/\* \*\/ \}[\s\S]{0,40}checkActs/.test(live));
  pass('反锁：dry-run 不许被套一层空 catch 静默',
    !/dryRunDeadBranch\(\)[\s\S]{0,80}catch\s*\([^)]*\)\s*\{\s*\}/.test(gate));
  if (phase === 'after') {
    pass('反锁：承接面不许退回只认 write-shell 那一段',
      !/const at = ws\.indexOf\('function checkPlanLeakOnly\('\)/.test(gate));
  }
  pass('反锁：行为表判据不许被挂进 leak-only（纯闸刀落笔即红＝§4.2-630）',
    !/checkBehaviorTable\(md, leakFails\)/.test(gate));
  pass('反锁：注册表不许读工作树（他窗未提交行会冒领"已有人跑"）',
    !/readFileSync\(path\.join\(root, 'regression', 'run\.cjs'\)/.test(gate));

  // ---- 动作字面与路径（§4.2-174）----
  ACTS.forEach(function (tok) { pass('act ' + tok, own.indexOf(tok) >= 0); });
  FILES.forEach(function (rel) {
    pass('path ' + rel, own.indexOf(rel) >= 0 && fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep))));
  });

  if (!ok) return { ok: false, lines: lines.concat(['dead-branch-truth FAIL']) };
  const inv = (function () { try { return require('../../scripts/tenonrail-plan-gate.cjs').leakedBranchInventory(); } catch (e) { return { rows: [] }; } })();
  lines.push('dead-branch-truth suite OK（七项；实测：死枝 ' + (inv.rows || []).length
    + ' 条分档 ' + JSON.stringify((function () {
        const b = {};
        (inv.rows || []).forEach(function (r) { const i = String(r.by).indexOf('：'); const k = i > 0 ? String(r.by).slice(0, i) : String(r.by); b[k] = (b[k] || 0) + 1; });
        return b;
      })())
    + ' 条、N6 流对比 stdout ' + rBad.soFails + '／stderr ' + rBad.seFails
    + '、老枝真跑 ' + (rOld.crash ? '崩：' + rOld.crash.slice(0, 40) : '不崩') + '）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'dead-branch-truth', run: run, phase: phase, FORBIDS: FORBIDS, HOLE_COUNT: 7 };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
