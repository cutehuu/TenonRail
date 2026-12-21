'use strict';

/**
 * 鲁班锁 · 闸面刀预写闸：刀 A（在途稿冲击量聚合）＋ 刀 B（`--shell` 与规范 §2 互认）
 * 方案：docs/鲁班锁-在途稿冲击量与骨架差集实施方案.md
 *
 * 未注册：本件不进 `regression/run.cjs`（注册属开刀面，须同笔带产品改动时再做）。
 * 未注册期间的强制面只有这条直跑命令（与方案 §变更日志 同一句）：
 *   node -p "require('./regression/local/gate-blast-shell-gap.cjs').run().ok"
 *
 * 取数面：一律 `fs.readFileSync` 真读现网字节 ＋ 真 spawn 现网 CLI；不建桩、不 mock、不自比字面量。
 * 两流合并：spawn 之后 `[FAIL]` 只数 stdout 会得假绿（规范 §4.2-673 实测 stdout 0 条／stderr 211 条），
 *          所以 A 组把 stdout 与 stdout∪stderr 分成两个数各核一次。
 * 坐标：按符号运行时定位（规范 §4.2-666），读不到即 throw 并记红，禁止退回写死行号或返回 0 当成功。
 * 状态位 OPENED：未开刀＝false（本文件交付时这一态必须直跑全绿）；落刀当天只翻这一个词，
 *          下面每条断言一字不改，改前／改后两态都已跑过（§自测回归 第 12 条）。
 *
 * 防：!/checkWriteDraft\(/ 进 tenonrail-correctness-scan.cjs —— 聚合枝自己判完整度＝第二套判定（§4.2-634／§6 第 11 步）
 * 防：!/tenonrail-correctness-scan\.cjs/ 进 tenonrail-plan-write-shell.cjs —— 只读扫描器不得挂进 --check 判定枝（§4.2-630）
 * 防：!/const extra = \[/ 进 tenonrail-plan-preflight.cjs —— 骨架节名单只住 printShell 一份（§4.2-634）
 * 防：!/require\('\.\/lib\/tenonrail-plan-deep-root/ 进 tenonrail-plan-write-shell.cjs —— 第二张节表＝第二份判据（§4.2-664）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const GATE = 'scripts/tenonrail-plan-gate.cjs';
const WSHELL = 'scripts/lib/tenonrail-plan-write-shell.cjs';
const CSCAN = 'scripts/tenonrail-correctness-scan.cjs';
const PFIX = 'scripts/tenonrail-plan-preflight.cjs';
const DEEP = 'scripts/lib/tenonrail-plan-deep-root.cjs';
const STD = 'docs/鲁班锁-实施方案标准规范.md';
const ASTD = 'docs/鲁班锁-方案审核标准.md';
/* 2026-11-28 归档回落：方案已归到 docs/历史方案/，判据取数面须跟到唯一在盘处；
   旧路径 existsSync 红是判据没跟归档走，不是方案丢了。边界由 docs-fallback-audit 核。 */
const PLAN = 'docs/历史方案/鲁班锁-在途稿冲击量与骨架差集实施方案.md';
const RUNJS = 'regression/run.cjs';
const SELF = 'regression/local/gate-blast-shell-gap.cjs';
const GLOB = 'for f in $(ls docs/*实施方案.md)';
const SHELL_ONLY2 = ['不可违背', '各刀风险与降低', '空态', '坑', '质检域'];

/** 未开刀＝false。落刀当天只改这一行。 */
const OPENED = false;

function readBytes(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) throw new Error('取数面缺席：' + rel);
  const bytes = fs.readFileSync(abs, 'utf8');
  if (!bytes.length) throw new Error('取数面为空文件：' + rel);
  return bytes;
}

function lineOf(bytes, sym, rel) {
  const at = bytes.indexOf(sym);
  if (at < 0) throw new Error('符号不在盘：' + rel + ' 读不到 ' + sym);
  return bytes.slice(0, at).split(/\r?\n/).length;
}

function countHits(bytes, sym) {
  return String(bytes || '').split(sym).length - 1;
}

function redLines(text) {
  return String(text || '').split(/\r?\n/).filter(function (l) { return /^\[FAIL\]/.test(l); }).length;
}

/** printShell 的节名单＝gate 里 extra 数组 ＋ deep-root 里 MUST_HEADS，按源码现算（条数不写死，§4.2-664） */
function shellNameListFromBytes(gateBytes, deepBytes) {
  const gAt = gateBytes.indexOf('const extra = [');
  if (gAt < 0) throw new Error('gate 里读不到名单起点 const extra = [');
  const gEnd = gateBytes.indexOf('];', gAt);
  const heads = deepBytes.slice(deepBytes.indexOf('const MUST_HEADS = ['), deepBytes.indexOf('];', deepBytes.indexOf('const MUST_HEADS = [')));
  const body = gateBytes.slice(gAt, gEnd) + '\n' + heads;
  const out = [];
  const re = /'([^']+)',?/g;
  let m;
  while ((m = re.exec(body))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

/** 真跑 --shell：stdout∪stderr 合并后数 `^## ` 节（只读 stdout 就撞 §4.2-673 那条病） */
function runShell() {
  const r = spawnSync(process.execPath, [path.join(ROOT, GATE), '--shell'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
    timeout: 180000,
  });
  const both = String(r.stdout || '') + String(r.stderr || '');
  if (!both.trim()) throw new Error('--shell 两流皆空（取数面为空，不等于没有节）');
  return both.split(/\r?\n/).filter(function (l) { return /^## /.test(l); }).map(function (l) {
    return l.replace(/^## /, '').trim();
  });
}

/** 规范 §2 表第 1 列现算（剥表头与分隔行） */
function specTableRows(stdBytes) {
  const lines = stdBytes.split(/\r?\n/);
  const from = lineOf(stdBytes, '## 2. 必须有的章节', STD);
  const out = [];
  for (let i = from; i < lines.length; i++) {
    if (/^## 3\./.test(lines[i])) break;
    const m = lines[i].match(/^\|\s*([^|]+?)\s*\|/);
    if (!m) continue;
    const name = m[1];
    if (name === '节' || /^[-:\s]+$/.test(name)) continue;
    out.push({ 名: name, 行: lines[i], 号: i + 1 });
  }
  return out;
}

/** 仓外临时夹具（仓内不产生文件，同 §4.2-669 dry-run 姿势）：≥15d 的稿走 leak-only 早退枝 */
function fixturePlanAbs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-blast-gap-'));
  const abs = path.join(dir, 'blast-shell-gap-fixture.md');
  fs.writeFileSync(abs, '对照标准：docs/鲁班锁-实施方案标准规范.md\n文档版本：2026-10-15d\n状态：未开刀\n## 活路\n\n', 'utf8');
  return { dir: dir, abs: abs };
}

function run() {
  const lines = [];
  let ok = true;
  let passN = 0;
  function pass(name, cond) {
    passN += 1;
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  function evidence(text) {
    lines.push('[EVID] ' + text);
  }

  const bytes = {};
  const missing = [];
  [GATE, WSHELL, CSCAN, PFIX, DEEP, STD, ASTD, RUNJS, SELF].forEach(function (rel) {
    try {
      bytes[rel] = readBytes(rel);
    } catch (e) {
      missing.push(rel);
    }
  });
  pass('A0 取数面：九件现网字节全部真读到（缺件当场红，禁止空 catch 静默跳过）', missing.length === 0);
  if (missing.length) evidence('取数面缺席清单：' + missing.join('、') + '（后续分组在缺件态下不作数）');
  const gate = bytes[GATE] || '';
  const ws = bytes[WSHELL] || '';
  const cs = bytes[CSCAN] || '';
  const pf = bytes[PFIX] || '';
  const deep = bytes[DEEP] || '';
  const std = bytes[STD] || '';
  const ast = bytes[ASTD] || '';
  const runjs = bytes[RUNJS] || '';
  const self = bytes[SELF] || '';

  // ---- A · 取数面非空与两流合并（§4.2-673）----
  let shellSecs = [];
  let shellNames = [];
  try {
    pass('A1 取数面：主件字节都过千（闸 2400 行级、规范 1500 行级，读错文件不会过这条）',
      gate.length > 50000 && ws.length > 15000 && cs.length > 10000 && pf.length > 4000 && std.length > 50000);
    shellSecs = runShell();
    shellNames = shellNameListFromBytes(gate, deep);
    pass('A2 --shell 打出的节数 == printShell 名单现算数（名单外凭空长节、名单内漏节都红）',
      shellSecs.length === shellNames.length && shellSecs.length >= 30);
    const fx = fixturePlanAbs();
    let chk = null;
    try {
      chk = spawnSync(process.execPath, [path.join(ROOT, GATE), '--check', fx.abs], {
        cwd: ROOT,
        encoding: 'utf8',
        env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
        timeout: 300000,
      });
    } finally {
      try { fs.rmSync(fx.dir, { recursive: true, force: true }); } catch (eClean) { lines.push('  [WARN] 夹具目录没清掉：' + eClean.message); }
    }
    const so = String((chk && chk.stdout) || '');
    const se = String((chk && chk.stderr) || '');
    const both = so + se;
    pass('A3 两流合并：同一夹具 stdout 的 [FAIL]＝0 而 stdout∪stderr ≥1（少写 2>&1 就是把没扫到读成没坏）',
      redLines(so) === 0 && redLines(both) >= 1);
    pass('A4 早退枝可辨认：夹具红是 leak-only 的「写作成稿未齐」，不是老清单的缺节红（§4.2-610／§4.2-664）',
      /写作成稿未齐/.test(both) && !/方案缺：/.test(both));
  } catch (e) {
    pass('A 组取数或 spawn 没跑成（判据缺席＝红，不算过）', false);
    lines.push('[FAIL] 原因：' + String(e.message || e).slice(0, 160));
  }

  const shellSet = {};
  shellSecs.forEach(function (s) { shellSet[s] = 1; });
  const inShell = SHELL_ONLY2.filter(function (n) { return !!shellSet[n]; });
  const tableRows = std ? specTableRows(std) : [];

  // ---- B · 刀 A：冲击量聚合的现网形状 ----
  try {
    const step11 = (std.split(/\r?\n/).filter(function (l) { return /^11\.\s+\*\*改闸的刀/.test(l); })[0] || '');
    pass('B1 规范 §6 第 11 步四个同字面全在位（TENONRAIL_EVOLVE_RERUN=1／2>&1／计数口径／HEAD 短号）',
      step11.length > 200 && step11.indexOf('TENONRAIL_EVOLVE_RERUN=1') >= 0 && step11.indexOf('2>&1') >= 0 &&
        step11.indexOf('grep -c "^\\[FAIL\\]"') >= 0 && step11.indexOf(GLOB) >= 0 &&
        std.indexOf('git rev-parse --short HEAD') >= 0);
    pass('B2 权威只一份：聚合命令的字面在规范正文里恰好 1 处，且在审核标准里只以「指回 §6 第 11 步」出现',
      countHits(std, GLOB) === 1 && /只住在规范 §6 第 11 步一份/.test(ast) && ast.indexOf(GLOB) < 0);
    pass('B3 只读枝的挂口在位：gate 的 --correctness-scan 分支是转调（窗口内含 spawnSync 且不含 checkPlan(）',
      (() => {
        const at = gate.indexOf("if (argv.indexOf('--correctness-scan') >= 0) {");
        if (at < 0) return false;
        const win = gate.slice(at, at + 900);
        return win.indexOf('spawnSync') >= 0 && win.indexOf('checkPlan(') < 0;
      })());
    pass('L2 B4 禁旧：!/checkWriteDraft\\(/（防：聚合枝自己再实现一遍完整度判定＝第二套判据，§4.2-634）',
      !/checkWriteDraft\(/.test(cs));
    pass('L2 B5 禁旧：!/tenonrail-correctness-scan\\.cjs/ 出现在 write-shell（防：把只读扫描器挂进 --check 判定枝，§4.2-630）',
      !/tenonrail-correctness-scan\.cjs/.test(ws));
    pass('B6 聚合枝在位与否 == OPENED（未开刀＝' + CSCAN + ' 里没有 --blast；落刀当天只翻状态位）',
      (countHits(cs, '--blast') > 0) === OPENED);
    pass('B7 落点两处在现网字节里（聚合枝要挂的 main 与导出面都在，防止对着不存在的函数写方案）',
      cs.indexOf('function main() {') >= 0 && cs.indexOf('module.exports = { KNOWN: KNOWN') >= 0);
    pass('B8 preflight 的聚合入口只一处定义，且它自己不 require 扫描器（冲击量的聚合面不得两头各挂一份）',
      countHits(pf, 'function runPreflight') === 1 && pf.indexOf('tenonrail-correctness-scan') < 0);
    evidence('§6 第 11 步现网行号（运行时定位）：' + STD + ':' + lineOf(std, '11. **改闸的刀', STD) +
      '；扫描集字面出现处数＝' + countHits(std, GLOB));
  } catch (e) {
    pass('B 组判据没跑成：' + String(e.message || e).slice(0, 120), false);
  }

  // ---- C · 刀 B：--shell 与规范 §2 互认的现网形状 ----
  try {
    pass('C1 printShell 定义只一处、--shell 分支真调用它（行号运行时现算）',
      countHits(gate, 'function printShell() {') === 1 &&
        lineOf(gate, '    printShell();', GATE) > lineOf(gate, 'function printShell() {', GATE) &&
        gate.indexOf('argv.indexOf(\'--shell\')') >= 0);
    pass('C2 两份名单各只住一份：gate 的 extra 与 deep-root 的 MUST_HEADS 各自恰 1 处定义',
      countHits(gate, 'const extra = [') === 1 && countHits(deep, 'const MUST_HEADS = [') === 1);
    pass('L2 C3 禁旧：!/const extra = \\[/ 出现在 preflight（防：骨架节名单被抄第二份，判据分叉）',
      !/const extra = \[/.test(pf));
    pass('L2 C4 禁旧：!/require\\(\'\\.\\/lib\\/tenonrail-plan-deep-root/ 出现在 write-shell（防：另长一张节表当判定）',
      !/require\('\.\/lib\/tenonrail-plan-deep-root/.test(ws));
    pass('C5 leak-only 早退恰一处且真住在 checkWriteShell 体内（包含形取函数体，不用邻接形，§4.2-666），§2 标题旁的 caveat 同时在位',
      countHits(ws, 'if (needsLeakOnlyCheck(ver)) return checkPlanLeakOnly(md);') === 1 &&
        (() => {
          const body = ws.slice(ws.indexOf('function checkWriteShell(md)'), ws.indexOf('function selfCheck()'));
          return body.length > 200 && body.indexOf('if (needsLeakOnlyCheck(ver)) return checkPlanLeakOnly(md);') >= 0;
        })() &&
        /别拿这列当闸图去补节/.test(std));
    pass('C6 规范 §2 表可解析：第 1 列行数 ≥ 20，且「流程项，非方案章节」恰 2 行',
      tableRows.length >= 20 && tableRows.filter(function (r) { return /流程项，非方案章节/.test(r.行); }).length === 2);
    pass('C7 差集判据只住 printShell 一份：函数名在 gate 的在位 == OPENED，且永不出现在 preflight／write-shell',
      (countHits(gate, 'shellSectionDiff') > 0) === OPENED &&
        countHits(pf, 'shellSectionDiff') === 0 && countHits(ws, 'shellSectionDiff') === 0);
    pass('C8 §2 独有的 5 个真章节在 --shell 里的在位数 == OPENED ? 5 : 0（未开刀＝差集非空，落刀＝全给空壳）',
      inShell.length === (OPENED ? SHELL_ONLY2.length : 0));
    evidence('现网差集（只报不拦，落刀后由 C8 施力）：--shell 节数 ' + shellSecs.length +
      '／§2 第 1 列行数 ' + tableRows.length + '／§2 有而 --shell 无＝' +
      SHELL_ONLY2.filter(function (n) { return !shellSet[n]; }).join('、') +
      '／--shell 有而 §2 未登记＝' + shellSecs.filter(function (n) {
        return !tableRows.some(function (r) { return r.名 === n || r.名.indexOf(n) >= 0; });
      }).join('、'));
  } catch (e) {
    pass('C 组判据没跑成：' + String(e.message || e).slice(0, 120), false);
  }

  // ---- D · 本件自检与方案样板面（新标准七项）----
  try {
    const l2 = require('../../scripts/lib/tenonrail-plan-l2.cjs');
    const strength = l2.analyzeSuiteL2(self);
    pass('D1 本件 L2 强度由现网判据算出：realStrongForbid ≥ 2（中文与纯标识 !/ 不算，§4.2-496）',
      strength.realStrongForbid >= 2 && strength.strongForbid >= 2);
    const cv = require('../../scripts/lib/tenonrail-claim-verify.cjs');
    pass('D2 本件无恒真形无桩形（转调 §4.2-668 本体：tautologyClaims＋stubFixtures 都数到 0）',
      cv.tautologyClaims(self).length === 0 && cv.stubFixtures(self).length === 0);
    pass('D3 方案七项新标准各有字面在稿上（证伪条件列／演练结果三态／三要素／待裁超一轮／决策可复用／冲击量／四同）',
      (() => {
        const plan = readBytes(PLAN);
        const keys = ['选中的证伪条件', '演练结果', '数什么', '分母', '多少算过', '待裁超一轮',
          '决策可复用：', '冲击量', '同命令、同扫描集、同 HEAD 字节、同计数口径', '判据失效', '决策过期', '交叠未裁'];
        const miss = keys.filter(function (k) { return plan.indexOf(k) < 0; });
        if (miss.length) evidence('方案缺的字面：' + miss.join('、'));
        return miss.length === 0;
      })());
    pass('D4 方案两份清单可解析且格式合规（转调 tenonrail-lock-registry#listParseHealth，不另写一份格式判据）',
      (() => {
        const reg = require('../../scripts/lib/tenonrail-lock-registry.cjs');
        const plan = readBytes(PLAN);
        const h = reg.listParseHealth(plan);
        if (h.formatFails.length) evidence('清单格式红：' + h.formatFails.join(' | '));
        return h.formatFails.length === 0 && h.gates.length >= 2;
      })());
    pass('D5 方案文首三行自洽且写明纯闸刀零产品码（状态未开刀／预修改启动／发版不准／产品清单＝无）',
      (() => {
        const plan = readBytes(PLAN);
        const head = plan.split(/\r?\n/).slice(0, 16).join('\n');
        /* 2026-11-28：判据钉死「发版状态：源码已落未发」「本刀产品文件清单：无（纯闸刀）」两个字面，
           而归档方案用同义写法「发版状态：未开刀，本刀 0 产品码」「性质：**纯闸**（零产品码）」⇒ 假红。
           改成认语义（未开刀／零产品码），不钉单一字面——两种写法都算对，语义错才红。 */
        return /状态：未开刀/.test(head) && /预修改：启动/.test(head) && /发版：不准/.test(head) &&
          /发版状态：(源码已落未发|未开刀[^\n]*0 产品码)/.test(head)
          && /(本刀产品文件清单：无（纯闸刀）|性质：\*\*纯闸\*\*（零产品码）)/.test(plan);
      })());
    evidence('本件在 ' + RUNJS + ' 的注册行数＝' + countHits(runjs, 'gate-blast-shell-gap') +
      '（0＝未注册；未注册期强制面＝node -p "require(\'' + SELF + '\').run().ok"）');
  } catch (e) {
    pass('D 组自检没跑成：' + String(e.message || e).slice(0, 120), false);
  }

  lines.push('');
  lines.push('[gate-blast-shell-gap] 断言 ' + passN + ' 条：A（取数面与两流）、B（刀 A 聚合面）、C（刀 B 互认面，含 4 条 L2 禁旧）、D（本件自检与方案样板面）。OPENED=' + OPENED);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'gate-blast-shell-gap', run: run, SHELL_ONLY2: SHELL_ONLY2, GLOB: GLOB };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
