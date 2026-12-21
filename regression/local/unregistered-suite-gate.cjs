'use strict';
/* 防：!/phase = 'before'/（回潮锁：after 态不得退回 before） */
/**
 * 未注册锁件挂表 · 预写闸（docs/鲁班锁-未注册锁件挂表实施方案.md，纯闸刀 0 产品码）
 *
 * 锁的现网态（11-02 起）：「存量锁件 − 注册表锁件」这个差集存在，且**每个差项都要有当前文件印证的非运行身份，已经开刀的锁件进入运行面**；
 * 修红类：suite-register-gap —— 本件就是该类的判据件（差集>0 且无有效例外即红，due 过期不再豁免）。
 *   只上榜不红是这把闸原来的病（N3 那轮实测：新套件忘了注册，榜打一行 BOARD，ok 仍 true）。
 * 两个分母都当轮现算，不写死名单也不写死条数：
 *   存量面 = `git ls-files regression/local`（跟踪件清单，跟他窗未跟踪在途件无关；注释与实物 11-02 起一致）
 *   注册面 = `git show HEAD:regression/run.cjs`（只认 HEAD 那一笔，工作树未提交行不冒领，规范 §4.2-670）
 * 自动装载面（`regression/locks`，由 run.cjs 的 loadLockSuites 目录扫）另立一档：
 *   那一面「看不见」的形状不是「没写注册行」，而是 `filter` 把缺 run 或缺 name 的 .cjs 静默丢掉，
 *   丢掉的件不进套件列表、不印 FAIL、全量照绿 —— 同一条病，两种形，都必须上榜。
 *
 * 三态：写稿期（phase='before'）差集非空，榜逐条点名；
 *   落刀后（刀 B 挂注册行、刀 C 把榜并进现网计数面）差集归零，
 *   同一批断言仍成立（注册数 + 差集数 = 存量数、三档之和 = 差集数），不是永不红的死锁；
 *   有人新加一把不注册的锁件而榜没接住 ⇒ 当场红。
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同形）：
 *   !/pass\([^\n]*\|\|\s*true/
 * 防：为了让这一把绿而在判据里写恒真桩（规范 §4.2-668 专扫这一形；跟踪件里那两条已红的是别人那把）
 *   !/if \(!gaps\.length\) return/
 * 防：把「本轮没数出差集」当成「已经查过」——差集为零也要走完分档与榜，不许留短路逃生口
 *   !/return \{ failed: 0, allLines: \[\], failNames: \[\] \}/
 * 防：runner 把「零套件」印成「全绿」（规范 §4.2-673 同族：空榜不许当没病）
 *
 * UNREG-SUITE-GATE（11-02 追加的五把，逐条与方案同形）：
 *   !/\.test\(l\); \}\)\.length === gaps\.length/
 * 防：拿「[BOARD] 行数凑成差集条数」当注册缺口的验收——榜只管「有没有静默消失」，不管「该不该红」
 *   !/return\s+'待注册'/
 * 防：处置词回到「记一笔就算过」（11-02 那 14 件就是靠这个词常年绿着）
 *   !/\|\|\s*gaps\.length\s*===\s*0/
 * 防：差集 >0 仍返回 ok:true 的或真逃生口
 *   !/\(sub\.incloud \|\| \[\]\)\.slice\(\)/
 * 防：存量面退回 incloud——被排除进 localOnly 不等于被注册（14 件全在 localOnly，0 件进过注册面）
 *   !/console\.warn\([^\n]*matched/
 * 防：把 run.cjs 的「--only 点名取不到件」降成 WARN 或静默少跑
 *
 * 红面与榜面的分工（本刀改的就是这一条）：结构缺口（未注册、且没登记例外）进红面；
 *   榜面列逐条档位和探针结果。身份证据落在该提交的套件与登记册，已经注册的行须随入口同步撤下。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const docsRel = require('../../scripts/lib/tenonrail-docs-rel.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-未注册锁件挂表实施方案.md';
const RUN_REL = 'regression/run.cjs';
const SUITE_REL = 'regression/local/unregistered-suite-gate.cjs';
const FALLBACK_REL = 'scripts/lib/tenonrail-docs-rel.cjs';
const LOCKS_DIR = path.join(ROOT, 'regression', 'locks');
const phase = 'after';

/* 与方案 §自测回归 同一组裸字面：差集怎么算、榜怎么上、档位怎么自证 */
const ACTS = [
  'git show HEAD:regression/run.cjs',
  'ls-files regression/local',
  'unregistered-suite-gate',
  'loadLockSuites',
  'readDocsMd',
  'UNREG_EXCEPTIONS',
  'uncovered',
  'boardCount',
  'localOnlyUnaccounted',
  '--only 点名取不到件',
];
const FORBIDS = [
  '!/pass\\([^\\n]*\\|\\|\\s*true/',
  '!/if \\(!gaps\\.length\\) return/',
  '!/return \\{ failed: 0, allLines: \\[\\], failNames: \\[\\] \\}/',
  '!/\\.test\\(l\\); \\}\\)\\.length === gaps\\.length/',
  "!/return\\s+'待注册'/",
  '!/\\|\\|\\s*gaps\\.length\\s*===\\s*0/',
  '!/\\(sub\\.incloud \\|\\| \\[\\]\\)\\.slice\\(\\)/',
  '!/console\\.warn\\([^\\n]*matched/',
];

/* UNREG_EXCEPTIONS 是原施工方案的段名，实际身份与证据由现有套件登记册管理。 */
const REGISTRY_REL = 'regression/manifests/local-suite-registry.json';
const NON_RUNNING = new Set(['retired', 'prewrite', 'fixture']);
function loadRegistry() {
  const bytes = git(['show', 'HEAD:' + REGISTRY_REL]);
  try {
    const book = JSON.parse(bytes);
    const rows = book.entries;
    const valid = Array.isArray(rows) && rows.length <= book.maxEntries && rows.every(row =>
      /^[\w.-]+\.cjs$/.test(String(row.file)) && typeof row.evidence === 'string' && row.evidence.length > 0
      && typeof row.why === 'string' && row.why.trim().length >= 10
      && (NON_RUNNING.has(row.status) || row.status === 'stage-lock'));
    if (valid && new Set(rows.map(row => row.file)).size === rows.length) return rows;
  } catch (error) { /* 无可核登记册时留在红面。 */ }
  return null;
}

function nonRunningEvidence(entry, src) {
  if (typeof src !== 'string' || !src.includes(entry.evidence)) return false;
  if (entry.status === 'fixture') return !suiteShape(src).hasRun;
  if (entry.status === 'prewrite') return !/^\s*const (?:phase|PHASE) = ['"]after['"];$/m.test(src);
  return entry.status === 'retired';
}

function read(rel) {
  return docsRel.readDocsMd(rel, ROOT);
}
function base(rel) {
  return path.basename(String(rel), '.cjs');
}
function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 60000 });
  } catch (e) {
    return null;
  }
}
function headSha() {
  const s = git(['rev-parse', '--short', 'HEAD']);
  return s ? String(s).trim() : '';
}

/** 取实际运行的 MODES.local 注册行，支持真套件及运行器补名旧件。 */
function registeredBases(headText) {
  const set = {};
  const section = /^\s{2}local:\s*\[([\s\S]*?)^\s{2}\],\s*$/m.exec(String(headText || ''));
  if (!section) return set;
  const plain = /^\s*require\('\.\/local\/([\w.-]+)\.cjs'\),\s*$/;
  const named = /^\s*Object\.assign\(require\('\.\/local\/([\w.-]+)\.cjs'\), \{ name: '[\w./-]+' \}\),\s*$/;
  section[1].split(/\r?\n/).forEach(function (ln) {
    const m = plain.exec(ln) || named.exec(ln);
    if (m) set[m[1]] = true;
  });
  return set;
}

/**
 * HEAD 树实体面：worktree 从 HEAD 检出时真会存在的 local 套件。
 * 与注册面**同源**（都取 HEAD），不用 `git ls-files`（index 含已 add 未 commit，会跟 HEAD 注册面错配出假绿）。
 * 11-19 交的学费：注册行提交了、件没提交 ⇒ 存量面（index/ls-files）看不见它、差集恒空、本闸绿；
 *   而 clean-smoke 从 HEAD 建 worktree 时文件不存在 ⇒ run.cjs 顶层 require 崩 ⇒ 每个 chunk 的 --list 全失败
 *   ⇒ 519 个套件整批 exit=1、diagnose 却是空的。反向那一半不装，全量可以绿着崩。
 */
function headLocalFiles() {
  const out = git(['ls-tree', '-r', '--name-only', 'HEAD', 'regression/local']);
  if (out === null) return null;
  const set = {};
  String(out).split(/\r?\n/).map(function (s) { return s.trim().replace(/\\/g, '/'); })
    .forEach(function (s) { if (/\.cjs$/.test(s)) set[base(s)] = true; });
  return set;
}

/** 手工注册面里一把件的形状：有没有 run 出口、有没有 name 出口（按字节静态认，不 require 别人那把） */
function suiteShape(src) {
  const exp = (String(src || '').match(/module\.exports\s*=\s*\{([\s\S]{0,400})/) || [, ''])[1];
  return { hasRun: /\brun\b/.test(exp), hasName: /\bname\b/.test(exp) };
}

/** 方案引用落点：走现网回落面认三态（根 / 历史方案或待核夹 / 三处都查无） */
function planRefState(src) {
  const m = String(src || '').match(/PLAN_REL = '([^']+)'/);
  if (!m) return '无引用';
  const rel = m[1];
  const direct = path.join(ROOT, rel.replace(/\//g, path.sep));
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return '在根';
  const resolved = docsRel.resolveDocsMd(rel, ROOT);
  if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return '走回落';
  return '悬空';
}

/** 假绿实测：子进程里真调 run()，比「打印的 ok」与「进程退出码」；调用处不接拒绝的那一把会在这里现形 */
function probeSuite(rel) {
  const code = [
    'var m=require(process.argv[1]);',
    'var r=m.run?m.run({}):void 0;',
    'if(r&&typeof r.then===\'function\'){',
    'r.then(function(x){process.stdout.write(\'PRESULT=\'+(x&&x.ok));},function(e){process.stdout.write(\'PRESULT=reject\');});',
    '}else{process.stdout.write(\'PRESULT=\'+(r&&r.ok));}',
  ].join('');
  const r = spawnSync(process.execPath, ['-e', code, path.join(ROOT, rel.replace(/\//g, path.sep))], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 32 * 1024 * 1024,
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
  });
  /* 只吃 stdout 那一条流取结论（规范 §4.2-673：判定读的流必须声明清楚，stderr 只当崩因证据） */
  const so = String(r.stdout || '');
  const se = String(r.stderr || '');
  const printed = /PRESULT=([^\r\n]*)/.exec(so);
  return {
    status: r.status,
    printed: printed ? printed[1] : '',
    hasResult: !!printed,
    crashed: r.error ? true : (r.status !== 0 && !printed),
    why: se.split(/\r?\n/).filter(Boolean)[0] || '',
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function board(row) { lines.push('[BOARD] ' + row); }
  function evid(row) { lines.push('[EVID] ' + row); }
  /* 榜行数只用来核「有没有静默消失在榜外」；注册缺口由红面判（见 pass('红面：…')） */
  function boardCount(prefix) {
    return lines.filter(function (l) {
      return l.indexOf('[BOARD] ' + prefix) === 0;
    }).length;
  }
  const registry = loadRegistry();
  const registryByPath = new Map((registry || []).map(row => ['regression/local/' + row.file, row]));
  function exceptionFor(rel) { return registryByPath.get(rel); }
  const covered = new Map();
  function liveException(entry, rel) {
    if (!entry || !NON_RUNNING.has(entry.status)) return false;
    if (!covered.has(rel)) covered.set(rel, nonRunningEvidence(entry, git(['show', 'HEAD:' + rel])));
    return covered.get(rel);
  }

  const headText = git(['show', 'HEAD:' + RUN_REL]);
  const subText = fs.existsSync(path.join(ROOT, 'regression/ci-subset.json'))
    ? fs.readFileSync(path.join(ROOT, 'regression/ci-subset.json'), 'utf8')
    : '';
  let sub = null;
  try { sub = JSON.parse(subText); } catch (eSub) { sub = null; }
  const lsOut = git(['-c', 'core.quotepath=false', 'ls-files', 'regression/local']);
  const tracked = lsOut === null ? [] : String(lsOut)
    .split(/\r?\n/)
    .map(function (s) { return s.trim().replace(/\\/g, '/'); })
    .filter(function (s) { return /\.cjs$/.test(s); })
    .sort();
  const taken = headText !== null && !!sub && Array.isArray(sub.localOnly) && tracked.length > 0;
  pass('契约：取数面并列（git 跟踪存量面、subset localOnly 与 HEAD run.cjs 注册面；取不到即红，禁止静默跳过）',
    taken && /MODES/.test(String(headText || '')));

  const stock = tracked.slice();
  const regSet = registeredBases(headText);
  /* 反向那一维：注册面里点了名、HEAD 树里却没有实物（昨晚整批假红的形状） */
  const headFiles = headLocalFiles();
  const ghostReg = headFiles === null ? []
    : Object.keys(regSet).filter(function (b) { return !headFiles[b]; }).sort();
  /* 在途预警（不判红）：工作区 run.cjs 已写注册行、HEAD 还没收，且该件也没进 HEAD 树
     ⇒ 这行一旦提交就是下一批幽灵。在途态合法，故只印 EVID，交给提交前的人看。 */
  const wsRunner = fs.existsSync(path.join(ROOT, RUN_REL.replace(/\//g, path.sep)))
    ? fs.readFileSync(path.join(ROOT, RUN_REL.replace(/\//g, path.sep)), 'utf8') : '';
  const wsRegSet = registeredBases(wsRunner);
  const pendingReg = headFiles === null ? []
    : Object.keys(wsRegSet).filter(function (b) { return !regSet[b] && !headFiles[b]; }).sort();
  /* 2026-11-19 · 在途有效期。这条豁免本意是「这一笔提交之前允许」，可 11-18 那三个幽灵件
     从 11-18 躺到 11-19 没人提交，豁免就成了永久放行；直到 clean 报 total≠incloud 才暴露。
     规则：在途超过 24 小时仍在途（或文件读不到）⇒ 判红点名，提示 git add 或撤销注册。 */
  const STALE_MS = 24 * 60 * 60 * 1000;
  const pendingStale = pendingReg.filter(function (b) {
    const abs = path.join(ROOT, 'regression', 'local', String(b) + '.cjs');
    try {
      return (Date.now() - fs.statSync(abs).mtimeMs) > STALE_MS;
    } catch (e) {
      return true;
    }
  });
  const regN = stock.filter(function (rel) { return !!regSet[base(rel)]; });
  const gaps = stock.filter(function (rel) { return !regSet[base(rel)]; });
  const uncovered = gaps.filter(function (rel) { return !liveException(exceptionFor(rel), rel); });
  const zombieRows = [...registryByPath.keys()].filter(rel => !gaps.includes(rel));
  const invalidRows = [...registryByPath].filter(([rel, entry]) => NON_RUNNING.has(entry.status) && !liveException(entry, rel));
  const subsetOnly = (sub ? sub.localOnly || [] : []).map(function (x) {
    return String(x && (x.path || x.file) || x);
  }).filter(function (rel) { return /\.cjs$/.test(rel) && !regSet[base(rel)]; });
  const localOnlyUnaccounted = subsetOnly.filter(function (rel) { return !liveException(exceptionFor(rel), rel); });

  const srcCache = {};
  gaps.forEach(function (rel) {
    const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
    srcCache[rel] = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  });

  const 手工 = [];
  const 非套件 = [];
  gaps.forEach(function (rel) {
    const shape = suiteShape(srcCache[rel]);
    if (shape.hasRun) 手工.push(Object.assign({ rel: rel, shape: shape }, { ref: planRefState(srcCache[rel]) }));
    else 非套件.push({ rel: rel, shape: shape, ref: planRefState(srcCache[rel]) });
  });
  const 其它 = gaps.filter(function (rel) {
    return !手工.some(function (x) { return x.rel === rel; }) && !非套件.some(function (x) { return x.rel === rel; });
  });

  const refRoot = 手工.concat(非套件).filter(function (x) { return x.ref === '在根'; }).length;
  const refFall = 手工.concat(非套件).filter(function (x) { return x.ref === '走回落'; }).length;
  const refNull = 手工.concat(非套件).filter(function (x) { return x.ref === '悬空'; }).length;
  const refNone = 手工.concat(非套件).filter(function (x) { return x.ref === '无引用'; }).length;

  /* 自动装载面：run.cjs 的 loadLockSuites 按目录扫，缺 run 或缺 name 的那一把会被 filter 静默丢掉 */
  let lockFiles = [];
  try {
    lockFiles = fs.readdirSync(LOCKS_DIR).filter(function (f) {
      return /\.cjs$/.test(f) && f !== 'README.cjs';
    });
  } catch (e) { lockFiles = []; }
  const lockLoaded = [];
  const lockDropped = [];
  lockFiles.forEach(function (f) {
    const rel = 'regression/locks/' + f;
    const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
    const shape = suiteShape(fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '');
    if (shape.hasRun && shape.hasName) lockLoaded.push(rel);
    else lockDropped.push(rel);
  });

  /* 假绿实测：只探「有 run 出口且件内做 vm 取证」的差项（其余件不替别人跑判据，跨窗不代跑） */
  const probed = {};
  手工.filter(function (x) { return /runInNewContext|vm\.createContext/.test(srcCache[x.rel] || ''); })
    .forEach(function (x) { probed[x.rel] = probeSuite(x.rel); });
  const fakeGreen = Object.keys(probed).filter(function (rel) {
    const p = probed[rel];
    return p.hasResult && p.printed === 'true' && p.status !== 0;
  });
  const reqThrow = Object.keys(probed).filter(function (rel) { return !probed[rel].hasResult; });
  /* 第四档（11-02 现读补）：打 PRESULT=false 且退出 0 ＝诚实红。三档穷举漏了它，差集一非零就必然「三档之和≠探针面」，
     而诚实红恰恰是「它真跑过、红着」的证据——没有这一档，localOnly 的 reason 就反查不出「跑没跑过」。 */
  const honestRed = Object.keys(probed).filter(function (rel) {
    const p = probed[rel];
    return p.hasResult && p.printed !== 'true';
  });
  function probeVerdict(rel) {
    if (!probed[rel]) return '不在探针面（件内无 vm 取证，不替别人跑判据）';
    if (fakeGreen.indexOf(rel) >= 0) return '命中(打印 true 但退出非 0)＝假绿';
    if (honestRed.indexOf(rel) >= 0) return '打印 false＝诚实红（真跑过）';
    if (reqThrow.indexOf(rel) >= 0) return 'require 期即抛（跑不起来）';
    return '打印 true 且退出 0＝健康';
  }

  /* 榜：差集每一项逐条印出，处置由现算的档得到，不写死任何一条名单 */  function disposeOf(row) {
    const exc = exceptionFor(row.rel);
    if (exc && liveException(exc, row.rel)) {
      return '登记身份 ' + exc.status + '，凭据与对应文件已核对';
    }
    if (exc) return '登记身份 ' + exc.status + '，需入运行面或修正证据';
    if (!row.shape.hasRun) {
      return row.ref === '悬空' ? '非套件不注册（引用悬空，另笔修件）＝红面项' : '非套件无 run 出口（共享件或自跑脚本）＝红面项';
    }
    if (row.ref === '悬空') return '先修取数面再注册＝红面项';
    if (row.ref === '走回落') return '同笔撤归档判据再注册＝红面项';
    if (fakeGreen.indexOf(row.rel) >= 0) return '假绿先修再注册＝红面项';
    if (reqThrow.indexOf(row.rel) >= 0) return 'require 期即抛先修＝红面项';
    return '未登记例外＝红面项';
  }
  手工.concat(非套件).forEach(function (row) {
    const shape = row.shape || {};
    board(row.rel
      + ' 档=' + (shape.hasRun ? '套件形未注册' : '非套件无 run 出口')
      + ' name出口=' + (shape.hasName ? '有' : '无')
      + ' 方案引用=' + row.ref
      + ' 假绿实测=' + probeVerdict(row.rel)
      + ' 处置=' + disposeOf(row));
  });
  lockDropped.forEach(function (rel) { board(rel + ' 档=自动装载面被 filter 静默丢弃 处置=补 run 与 name 出口'); });

  /* 红面（本刀新增的一维）：结构缺口进红面，不进榜面 */
  pass('红面：HEAD 注册面 − HEAD 树实体 = 0（注册行必须有实物同笔入库；差一件即 worktree 检出 require 崩、整批 clean 假红而不点名）',
    headFiles !== null && ghostReg.length === 0);
  pass('红面：无有效非运行身份的活动套件必须全部登记',
    uncovered.length === 0);
  const pending = { status: 'prewrite', evidence: 'archive note' };
  pass('反证：已开刀的锁件不能沿用预写身份',
    nonRunningEvidence(pending, "// archive note\nconst phase = 'before';")
    && !nonRunningEvidence(pending, "// archive note\nconst phase = 'after';"));
  pass('红面：非运行件由现役登记册和提交文件的实际证据共同确认', registry !== null && invalidRows.length === 0);
  pass('红面：例外表不留僵尸（表里每条今天仍真在差集中；注册好了就删这行，否则豁免在盖新缺口）',
    zombieRows.length === 0);
  pass('红面：localOnly 的 reason 要能反查到跑面（每件要么在注册面，要么在有提交证据的非运行身份；否则＝没跑过且未处置）',
    localOnlyUnaccounted.length === 0);
  pass('口径：存量面取自 git 跟踪清单，并与 subset 两本账同数（被排除不等于被注册）',
    stock.length === tracked.length
      && stock.length === ((sub && sub.incloud ? sub.incloud.length : 0) + (sub && sub.localOnly ? sub.localOnly.length : 0)));
  /* CLI 守卫读工作区那份（与 ci-subset.json 同面）：注册面仍只认 HEAD，§4.2-670 那一维不动 */
  const runnerCli = fs.existsSync(path.join(ROOT, RUN_REL.replace(/\//g, path.sep)))
    ? fs.readFileSync(path.join(ROOT, RUN_REL.replace(/\//g, path.sep)), 'utf8') : '';
  pass('红面：run.cjs 的 --only 名↔件对账守卫在位（混点名少跑一把即红并点名，不降 WARN）',
    /--only 点名取不到件/.test(runnerCli)
      && /unmatched\.length/.test(runnerCli)
      && /matched 0 suites/.test(runnerCli));

  pass('计数：注册数加差集数等于存量数（分母自证，一条不漏也不双计）',
    regN.length + gaps.length === stock.length && stock.length > 0);
  pass('计数：差集每一项逐条上榜（榜行数与差集数一致，一条不许静默消失在榜外；一致性核，不是注册缺口的验收）',
    gaps.length === 手工.length + 非套件.length + 其它.length
      && boardCount('regression/local/') === gaps.length);
  pass('计数：榜上点名的件当轮都读得到字节（无幽灵项）',
    gaps.every(function (rel) { return String(srcCache[rel] || '').length > 0; }));
  pass('计数：手工注册面三档之和等于差集数（套件形／非套件／其它未分类＝0）',
    其它.length === 0 && 手工.length + 非套件.length === gaps.length);
  pass('计数：方案引用四档之和等于差集数（在根／走回落／悬空／无引用）',
    refRoot + refFall + refNull + refNone === gaps.length);
  pass('计数：自动装载面「装载到的加被静默丢弃的」等于目录件数（丢弃项逐条上榜）',
    lockLoaded.length + lockDropped.length === lockFiles.length
      && lines.filter(function (l) { return /^\[BOARD\] regression\/locks\//.test(l); }).length === lockDropped.length);
  /* 探针面四档穷举：假绿（打印 true 但退出非 0）／诚实红（打印 false）／require 期即抛（无 PRESULT）／健康（打印 true 且退出 0）。
     四档之和必须等于探针面条数，且每条都要在榜上带「假绿实测=」结论（§自测回归 5 的原意：逐条在榜）。 */
  const healthyProbe = Object.keys(probed).filter(function (rel) {
    const p = probed[rel];
    return p.hasResult && p.printed === 'true' && p.status === 0;
  });
  pass('计数：假绿、诚实红与 require 期即抛三类实测数都落在榜上（探针面内每条都有结论，四档之和等于探针面）',
    Object.keys(probed).length === fakeGreen.length + honestRed.length + reqThrow.length + healthyProbe.length
      && Object.keys(probed).every(function (rel) {
        return lines.some(function (l) {
          return l.indexOf('[BOARD] ' + rel + ' ') === 0 && /假绿实测=/.test(l);
        });
      }));
  const ownBytes = fs.readFileSync(path.join(ROOT, SUITE_REL.replace(/\//g, path.sep)), 'utf8');
  pass('落点二契约：本件读方案路径只转调现网回落面（不自己拼 docs/历史方案、不落第三份实现）',
    fs.existsSync(path.join(ROOT, FALLBACK_REL.replace(/\//g, path.sep)))
      && /require\('\.\.\/\.\.\/scripts\/lib\/tenonrail-docs-rel\.cjs'\)/.test(ownBytes)
      && !/path\.join\(ROOT, 'docs', '历史方案'/.test(ownBytes));
  pass('落点二契约：本稿清单里点名本件且单行裸路径（闸读得到才算挂上，规范 §4.2-629）',
    /本刀闸\/规范文件清单：[^\n]*regression\/local\/unregistered-suite-gate\.cjs/.test(read(PLAN_REL)));
  /* 形态红面（2026-11-19 事故新增的这一维）：
     原来这一把只管「有没有注册」，不管「注册进来的东西是什么形态」。
     于是 d5e8ddaca 那把负锁写成「模块顶层跑断言 + 顶格 process.exit」也能过全部纪律——
     它确实注册了、文件也入库了，可 run.cjs 第 548 行 require 它的瞬间整个进程就退出：
     TENONRAIL_LIST 打不出来 ⇒ clean-smoke 9 个 chunk 全 LIST-FAIL ⇒ 521 把全判红、pass=0，
     而逐套件诊断却全是 exit=0（谁也看不出是「根本没跑」还是「跑了全过」）。
     判据两条：① 顶格 process.exit 必须有 require.main 守卫；② 注册件必须导出 run。 */
  function topExitUnguarded(src) {
    const s = String(src || '');
    return /^process\.exit\(/m.test(s) && !/require\.main\s*===\s*module/.test(s);
  }
  function exportsRun(src) {
    /* 只认顶格的 module.exports（m 旗标），且窗口取 4000 字符：
       600 字符会被 reads 长数组截断（lyric-display-slim / lyric-release-flush 就栽在这），
       不限顶格则会被正文里提到的 `module.exports = {};` 字符串骗过去（release-single-source 栽在这）。
       两处都是「按字面扫被写对的字骗过」，与 §4.2 那族同形。 */
    const m = String(src || '').match(/^module\.exports\s*=\s*\{[\s\S]{0,4000}/m);
    return !!m && /\brun\b/.test(m[0]);
  }
  const shapeBad = [];
  const noRun = [];
  Object.keys(regSet).sort().forEach(function (b) {
    const abs = path.join(ROOT, 'regression', 'local', String(b) + '.cjs');
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { src = ''; }
    if (!src) return;                       /* 树实体缺失由 ghostReg 那条红面管，不在这里重复点名 */
    if (topExitUnguarded(src)) shapeBad.push(b);
    if (!exportsRun(src)) noRun.push(b);
  });
  pass('红面：注册面每件都不许在模块顶层直接退出（顶格 process.exit 必须有 require.main 守卫；否则 require 即杀进程，整批假红）',
    shapeBad.length === 0);
  pass('红面：注册面每件都导出 run（注册了却调不动 run＝在 run.cjs 里是个空壳）',
    noRun.length === 0);
  /* 变异自证：判据必须能把坏样本判真、好样本判假——否则它可能是个永假桩 */
  pass('L2 形态判据自证：坏样本（顶格 exit 无守卫）判真，好样本（有守卫或纯模块）判假',
    topExitUnguarded('process.exit(0);\n') === true
      && topExitUnguarded('if (require.main === module) { process.exit(0); }\n') === false
      && topExitUnguarded('function run(){}\nmodule.exports = { name: "x", run: run };\n') === false
      && exportsRun('module.exports = { name: "x", run: run };\n') === true
      && exportsRun('module.exports = { ok: ok };\n') === false);

  pass('契约：差集每一项都有处置结论（无「未知」档，未知即红）',
    手工.concat(非套件).every(function (row) { return !!disposeOf(row); }));

  const fixture = [
    "  local: [",
    "    require('./local/owned.cjs'),",
    "    Object.assign(require('./local/wrapped.cjs'), { name: 'local/wrapped' }),",
    "    // require('./local/comment.cjs'),",
    "  ],",
    "  login: [",
    "    require('./local/outside.cjs'),",
    "  ],",
  ].join('\n');
  pass('注册面只认本地清单中的直接和补名装载，注释和登录分支均不算',
    Object.keys(registeredBases(fixture)).sort().join() === 'owned,wrapped');

  const own = ownBytes;
  const runner = read('regression/lib/suite-runner.cjs');
  pass('L2 禁恒真桩：本件判据里不写「或真」逃生形（规范 §4.2-668 专扫）',
    !/pass\([^\n]*\|\|\s*true/.test(own));
  pass('L2 禁短路：本件不得留「差集为空就提前返回」的逃生口',
    !/if \(!gaps\.length\) return/.test(own));
  pass('L2 禁空榜当全绿：runner 里不得出现「零套件直接返回成功」那一形',
    !/return \{ failed: 0, allLines: \[\], failNames: \[\] \}/.test(runner));
  /* 本刀新增的五把反锁（真 !/re/.test()，§4.2-119D 只认这个形） */
  pass('L2 禁或真回潮：差集 >0 仍放行那一形不许回来',
    !/\|\|\s*gaps\.length\s*===\s*0/.test(own));
  pass('L2 禁凑榜当验收：拿 [BOARD] 行数凑成差集条数当注册缺口判据那一形不许回来',
    !/\.test\(l\); \}\)\.length === gaps\.length/.test(own));
  pass('L2 禁处置词回潮：「记一笔就算过」那一形（return 待注册）不许回到本件正文',
    !/return\s+'待注册'/.test(own));
  pass('L2 禁存量面退回 incloud：把「被排除进 localOnly」当「已注册」那一形不许回来',
    !/\(sub\.incloud \|\| \[\]\)\.slice\(\)/.test(own));
  pass('L2 禁降级：CLI 的「点名取不到件」不许改成 WARN 或静默少跑',
    !/console\.warn\([^\n]*matched/.test(runnerCli));

  pass('在途待提交注册不超过 24 小时（超时须入库或撤销注册）',
    pendingStale.length === 0, pendingStale.join(','));

  evid('形态面：注册 ' + Object.keys(regSet).length + ' 件／顶层直接退出 ' + shapeBad.length
    + '（' + (shapeBad.join(' ') || '无') + '）／无 run 出口 ' + noRun.length + '（' + (noRun.join(' ') || '无') + '）');
  evid('注册↔实体：HEAD 注册 ' + Object.keys(regSet).length + ' 件／HEAD 树实体 '
    + (headFiles === null ? '取不到' : Object.keys(headFiles).length) + ' 件／注册了但未入库 '
    + ghostReg.length + ' 件（' + (ghostReg.join(' ') || '无') + '）'
    + '；在途待提交注册 ' + pendingReg.length + ' 件（' + (pendingReg.join(' ') || '无') + '）');
  evid('取数面：HEAD=' + headSha() + ' git 跟踪存量 regression/local .cjs=' + stock.length
    + ' HEAD 注册=' + regN.length + ' 差集=' + gaps.length
    + '（套件形 ' + 手工.length + '／非套件 ' + 非套件.length + '）；例外在册 '
    + (gaps.length - uncovered.length) + '／未登记红面项 ' + uncovered.length);
  evid('方案引用档：在根 ' + refRoot + '／走回落（归档脱检面）' + refFall + '／悬空 ' + refNull + '／无引用 ' + refNone);
  evid('自动装载面 regression/locks：目录 ' + lockFiles.length + '／装载 ' + lockLoaded.length + '／静默丢弃 ' + lockDropped.length);
  evid('假绿实测：探针面 ' + Object.keys(probed).length + ' 把＝假绿 ' + fakeGreen.length + '／诚实红 ' + honestRed.length
    + '／require 期即抛 ' + reqThrow.length + '／健康 ' + healthyProbe.length + '（假绿 ' + fakeGreen.join(' ') + '）');
  evid('登记册在册 ' + registryByPath.size + ' 条，证据缺失 ' + invalidRows.length + '，活动缺口 ' + uncovered.length);

  lines.push((ok ? 'unregistered-suite-gate OK' : 'unregistered-suite-gate RED')
    + '（phase=' + phase + '；差集 ' + gaps.length + ' 项逐条上榜，未登记例外 ' + uncovered.length + ' 项进红面）');
  return {
    ok: ok, lines: lines, gaps: gaps.map(base), phase: phase,
    uncovered: uncovered.map(base), exceptions: Math.max(0, gaps.length - uncovered.length),
  };
}

module.exports = {
  name: 'unregistered-suite-gate',
  run: run,
  phase: phase,
  PLAN_REL: PLAN_REL,
  FORBIDS: FORBIDS,
  ACTS: ACTS,
};

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
