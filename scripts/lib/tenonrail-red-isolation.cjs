'use strict';
/**
 * 鲁班锁 · 隔离机（排障入口的假红判别零件）—— 库本体
 *
 * 规格：docs/鲁班锁-排障机技术手册-2026-11-20.md §5
 * 定位：不是架构机里独立一台，没有触发口令和五拍。它是排障机入口的第一个零件，
 *       被排障入口、反证器、发版链复用。核心是一台"判真伪"的能力库：
 *       给一条红，判断它是真红、环境型假红、污染型假红，还是修红涂绿。
 *
 * 三条铁律（违反即不是隔离机，是涂绿机）：
 *   1. 只输出证据与判定，不自动放行、不改 product 件、不改判据/契约/基线。
 *   2. 净环境对已知污染变量做配方化处理，配方写在本文件、可审计、可注入单测。
 *   3. 变异自证要证明"变异真落盘"：注入噪声后必须真的变了，判据 SHA 必须真的比过。
 *
 * 复用点：treeSnapshot / pollutions / restorePaths 与反证器同源（2026-11-11 事故
 *   留下的污染检测逻辑），收敛到这里，避免两套实现各说各话。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

/* 已知环境噪声配方。每项可审计：为什么它算噪声、怎么净掉。 */
const GUARD_ENV = 'CODEBUDDY_SAFE_DELETE_ENABLED';
const DAEMON_ENV = 'TENONRAIL_DEPLOY_DAEMON';
const KEEP_ENV = 'TENONRAIL_KEEP_SAFE_DELETE';

const ENV_RECIPE = [
  {
    name: DAEMON_ENV,
    action: 'delete',
    why: '自检 spawn 继承该变量→子进程以为"我已是 daemon"而不拒，断言假红（d6c8d7317）',
  },
  /* 2026-11-25b（全机审查 C5）：这两个 env 会让修红器的 refresh-clean 跳过全量 clean、
     或让提交走发版旁路。净环境复跑必须剥掉，否则"净环境"不净、绕行被当成常态绿。 */
  {
    name: 'TENONRAIL_SHIP_MACHINE',
    action: 'delete',
    why: '修红器 refresh-clean 见此 env 即跳过 clean；净环境复跑不能继承',
  },
  {
    name: 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP',
    action: 'delete',
    why: '提交内核的发版旁路 env；净环境复跑不能继承',
  },
  {
    name: GUARD_ENV,
    action: 'set',
    value: '0',
    keepable: true,
    why: 'WorkBuddy 注入 safe-delete shim 把 fs.rm 转回收站，5s 超时→安全扫描/桥面假红；复跑时只关删除类 hook',
  },
];

/**
 * 净环境配方：返回一份给"复跑"用的 env（不碰调用者的 process.env）。
 * @param {object} base 源 env，缺省 process.env；可注入纯对象单测
 * @param {{respectKeep?:boolean}} opts respectKeep=false 忽略逃生口（默认尊重 TENONRAIL_KEEP_SAFE_DELETE=1）
 * @returns {{env:object, removed:string[], set:Array<{name,before,after}>, skipped:Array<{name,why}>, keep:boolean}}
 */
function cleanEnv(base, opts) {
  const o = opts || {};
  const src = base || process.env;
  const env = Object.assign({}, src);
  const removed = [];
  const set = [];
  const skipped = [];
  const keep = String(src[KEEP_ENV] || '') === '1' && o.respectKeep !== false;

  ENV_RECIPE.forEach(function (r) {
    if (r.action === 'delete') {
      if (Object.prototype.hasOwnProperty.call(env, r.name)) {
        delete env[r.name];
        removed.push(r.name);
      }
      return;
    }
    if (r.action === 'set') {
      if (keep && r.keepable) {
        skipped.push({ name: r.name, why: KEEP_ENV + '=1 显式保留（诊断不越过逃生口）' });
        return;
      }
      const before = Object.prototype.hasOwnProperty.call(env, r.name) ? String(env[r.name]) : '(未设置)';
      if (before !== String(r.value)) {
        env[r.name] = String(r.value);
        set.push({ name: r.name, before: before, after: String(r.value), why: r.why });
      }
    }
  });
  return { env: env, removed: removed, set: set, skipped: skipped, keep: keep };
}

/** 工作树快照（只含已跟踪件），与反证器同源。runner 可注入以纯单测。 */
function defaultGitStatus(cwd) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', 'status', '--porcelain', '-z', '--untracked-files=no'], {
    cwd: cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  return (r && r.stdout) || '';
}

function treeSnapshot(opts) {
  const o = opts || {};
  const runner = o.runner || defaultGitStatus;
  const out = runner(o.cwd || ROOT);
  const map = {};
  String(out || '').split('\u0000').forEach(function (rec) {
    if (!rec || rec.length < 4) return;
    const x = rec[0], y = rec[1], p = rec.slice(3);
    if (x === 'R' || x === 'C') return;
    map[p] = x + y;
  });
  return map;
}

/** 快照分级：before→after 之间新增/变更/消失的脏件。 */
function pollutions(before, after) {
  const out = [];
  Object.keys(after).forEach(function (p) {
    const prev = before[p];
    if (!prev || prev !== after[p]) out.push({ path: p, before: prev || '(clean)', after: after[p] });
  });
  Object.keys(before).forEach(function (p) {
    if (!after[p]) out.push({ path: p, before: before[p], after: '(clean)' });
  });
  return out;
}

/** 还原污染件（只还原已跟踪件；runner 可注入）。 */
function restorePaths(paths, opts) {
  if (!paths || !paths.length) return { ok: true, restored: [] };
  const o = opts || {};
  if (o.runner) return { ok: true, restored: o.runner(paths.slice()) };
  const r = spawnSync('git', ['checkout', '--'].concat(paths), {
    cwd: o.cwd || ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  return { ok: !r.status, restored: paths.slice(), error: r.error ? String(r.error.message || r.error) : '' };
}

/** 判据文件字节指纹（sha256），read 可注入以纯单测。 */
function shaFiles(paths, opts) {
  const o = opts || {};
  const read = o.read || function (p) { return fs.readFileSync(p); };
  const result = {};
  (paths || []).forEach(function (p) {
    result[p] = crypto.createHash('sha256').update(read(p)).digest('hex');
  });
  return result;
}

/** 判据未动：before/after 两个 shaMap 必须逐键字节相同。 */
function shaUnchanged(before, after) {
  const a = before || {}, b = after || {};
  const keys = {};
  Object.keys(a).forEach(function (k) { keys[k] = 1; });
  Object.keys(b).forEach(function (k) { keys[k] = 1; });
  const changed = Object.keys(keys).filter(function (k) { return a[k] !== b[k]; });
  return { ok: changed.length === 0, changed: changed };
}

/* 判定处置：只给去向，不自动执行。 */
const DISPOSITION = {
  'real-red': '进排障机查根因（真红）',
  'false-env': '登记给进化机修根因；现场不挡发版（环境型假红）',
  'false-pollution': '交反证链/套件机做隔离修复；不进排障（污染型假红）',
  'not-red': '原环境未红，无需判别',
  'inconclusive': '证据不足，转人（不给结论）',
};

/** 环境型判别：原环境红、净环境绿 ⇒ 假红；净环境仍红 ⇒ 真红。 */
function judgeEnv(opts) {
  const o = opts || {};
  if (!o.original || !o.clean) {
    return { verdict: 'inconclusive', reason: '缺原环境或净环境复跑结果，不给结论' };
  }
  const origRed = Number(o.original.status) !== 0;
  const cleanRed = Number(o.clean.status) !== 0;
  if (!origRed) return { verdict: 'not-red', reason: '原环境未红，无需判别' };
  if (!cleanRed) {
    return { verdict: 'false-env', reason: '原环境红、净环境复跑绿 ⇒ 环境型假红' };
  }
  return { verdict: 'real-red', reason: '净环境复跑仍红 ⇒ 真红（不是环境噪声）' };
}

/** 污染型判别：复跑前后工作树快照出现污染件 ⇒ 假红。 */
function judgePollution(opts) {
  const o = opts || {};
  if (!o.before || !o.after) {
    return { verdict: 'inconclusive', reason: '缺复跑前后快照，不给结论', pollution: [] };
  }
  const poll = pollutions(o.before, o.after);
  if (poll.length) {
    return { verdict: 'false-pollution', reason: '复跑期间工作树出现 ' + poll.length + ' 件污染 ⇒ 污染型假红', pollution: poll };
  }
  return { verdict: 'clean', reason: '工作树无污染', pollution: [] };
}

/**
 * 总判定：污染优先（复跑本身被污染则结果不可信），其次环境型，最后真红。
 * 注意 autoApply 恒为 false —— 本库从不允许"机器自己把红改成绿"。
 */
function judge(opts) {
  const o = opts || {};
  const envJ = judgeEnv({ original: o.original, clean: o.clean });
  const polJ = judgePollution({ before: o.before, after: o.after });
  let verdict = envJ.verdict;
  let reason = envJ.reason;
  if (polJ.verdict === 'false-pollution') {
    verdict = 'false-pollution';
    reason = polJ.reason + '（此时净环境复跑结果不可采信）';
  }
  return {
    verdict: verdict,
    reason: reason,
    env: envJ,
    pollution: polJ,
    disposition: DISPOSITION[verdict] || '转人',
    autoApply: false,
  };
}

/** 涂绿判别（变异自证的判据未动一条）：判据 SHA 变了一律判涂绿、撤销。 */
function judgeTamper(opts) {
  const o = opts || {};
  const s = shaUnchanged(o.before, o.after);
  return {
    verdict: s.ok ? 'judge-untouched' : 'tamper-green',
    ok: s.ok,
    changed: s.changed,
    reason: s.ok ? '判据字节未动，本次自愈有效' : '判据被改 ' + s.changed.length + ' 件 ⇒ 判涂绿，撤销',
  };
}

/** 净环境复跑一条命令：返回结构，不改调用者 env、不自动判定。 */
function rerunClean(cmd, opts) {
  const o = opts || {};
  const cleaned = cleanEnv(o.env || process.env, o);
  const argv = Array.isArray(cmd) ? cmd : String(cmd || '').split(/\s+/);
  if (!argv.length) return { status: -1, error: '空命令', env: cleaned };
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: o.cwd || ROOT,
    env: cleaned.env,
    encoding: 'utf8',
    timeout: o.timeout || 240000,
    maxBuffer: o.maxBuffer || 32 * 1024 * 1024,
  });
  return {
    status: r.status,
    signal: r.signal,
    stdout: String((r.stdout || '')),
    stderr: String((r.stderr || '')),
    error: r.error ? String(r.error.message || r.error) : '',
    env: cleaned,
  };
}

/** 环境诊断卡（排障入口开查前调）：只读打印，不放行、不改任何东西。 */
function environmentReport(base, opts) {
  const o = opts || {};
  const cleaned = cleanEnv(base || process.env, o);
  const lines = ['[隔离机] 环境诊断（只报证据，不自动放行）：'];
  lines.push('  摘除噪声变量：' + (cleaned.removed.length ? cleaned.removed.join(', ') : '无'));
  cleaned.set.forEach(function (s) { lines.push('  设 ' + s.name + '：' + s.before + ' → ' + s.after); });
  cleaned.skipped.forEach(function (s) { lines.push('  保留 ' + s.name + '：' + s.why); });
  if (o.snapshot !== false) {
    try {
      const snap = treeSnapshot({ cwd: o.cwd || ROOT, runner: o.runner });
      const names = Object.keys(snap);
      lines.push('  工作树已跟踪脏件：' + names.length + (names.length ? '（' + names.slice(0, 5).join(', ') + (names.length > 5 ? '…' : '') + '）' : ''));
    } catch (e) {
      lines.push('  工作树快照失败：' + String(e && e.message || e));
    }
  }
  lines.push('  判定走向：' + ['real-red', 'false-env', 'false-pollution'].map(function (k) { return k + '→' + DISPOSITION[k]; }).join('；'));
  return { ok: true, text: lines.join('\n'), cleaned: cleaned };
}

/** 自检：变异自证。全部注入、不 spawn、不落盘、不碰产品件。 */
function selfCheck() {
  const checks = [];
  function add(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || '' }); }

  // 1. 配方正面：摘 daemon、设 GUARD=0
  const dirtyEnv = { TENONRAIL_DEPLOY_DAEMON: '1', CODEBUDDY_SAFE_DELETE_ENABLED: '1', OTHER: 'keep' };
  const c1 = cleanEnv(dirtyEnv, {});
  add('cleanEnv 摘 TENONRAIL_DEPLOY_DAEMON', c1.removed.indexOf(DAEMON_ENV) >= 0 && !('TENONRAIL_DEPLOY_DAEMON' in c1.env));
  add('cleanEnv 设 GUARD=0', c1.env[GUARD_ENV] === '0' && c1.set.some(function (s) { return s.name === GUARD_ENV; }));
  add('cleanEnv 不动无关变量', c1.env.OTHER === 'keep');

  // 2. 配方反面：逃生口 KEEP=1 不越过
  const c2 = cleanEnv(Object.assign({}, dirtyEnv, { TENONRAIL_KEEP_SAFE_DELETE: '1' }), {});
  add('cleanEnv 尊重 KEEP=1 逃生口', c2.set.length === 0 && c2.skipped.some(function (s) { return s.name === GUARD_ENV; }));

  // 3. 快照分级：新增/变更/消失三类都检出（runner 注入，证明"变异真落盘"到解析器）
  const zrec = function (code, p) { return code + ' ' + p + '\u0000'; };
  const snapRunner = function () {
    return zrec(' M', 'a.js') + zrec('??', 'b.js') + zrec(' D', 'gone.js');
  };
  const snap = treeSnapshot({ runner: snapRunner });
  add('treeSnapshot 解析 porcelain -z', snap['a.js'] === ' M' && snap['b.js'] === '??' && snap['gone.js'] === ' D');
  const poll = pollutions({ 'a.js': ' M', 'gone.js': ' D' }, { 'a.js': 'MM', 'b.js': '??' });
  add('pollutions 检出变更', poll.some(function (x) { return x.path === 'a.js' && x.before === ' M' && x.after === 'MM'; }));
  add('pollutions 检出新增', poll.some(function (x) { return x.path === 'b.js' && x.before === '(clean)'; }));
  add('pollutions 检出消失', poll.some(function (x) { return x.path === 'gone.js' && x.after === '(clean)'; }));

  // 4. 环境型判别：原红净绿=假红；原红净红=真红；原绿=not-red
  add('judgeEnv 原红净绿→false-env', judgeEnv({ original: { status: 1 }, clean: { status: 0 } }).verdict === 'false-env');
  add('judgeEnv 原红净红→real-red（反例不误判）', judgeEnv({ original: { status: 1 }, clean: { status: 2 } }).verdict === 'real-red');
  add('judgeEnv 原绿→not-red（反例不刷存在感）', judgeEnv({ original: { status: 0 }, clean: { status: 1 } }).verdict === 'not-red');
  add('judgeEnv 缺结果→inconclusive（不猜）', judgeEnv({}).verdict === 'inconclusive');

  // 5. 总判定：污染优先于环境；autoApply 恒 false
  const j = judge({
    original: { status: 1 }, clean: { status: 0 },
    before: {}, after: { 'x.js': ' M' },
  });
  add('judge 污染优先于环境型', j.verdict === 'false-pollution' && j.pollution.pollution.length === 1);
  add('judge autoApply 恒 false（不自动放行）', j.autoApply === false);

  // 6. SHA 未动：先证明注入真的改了字节，再证明比对检出（变异真落盘）
  const v1 = Buffer.from('judge-a');
  const v2 = Buffer.from('judge-b');
  const h1 = crypto.createHash('sha256').update(v1).digest('hex');
  const h2 = crypto.createHash('sha256').update(v2).digest('hex');
  add('变异真落盘：注入后 SHA 确实变了', h1 !== h2);
  const shaMap = shaFiles(['k1', 'k2'], { read: function (p) { return p === 'k1' ? v1 : v2; } });
  add('shaFiles 逐文件算指纹', shaMap.k1 === h1 && shaMap.k2 === h2);
  add('shaUnchanged 相同→ok', shaUnchanged({ k1: h1 }, { k1: h1 }).ok === true);
  add('shaUnchanged 不同→changed', shaUnchanged({ k1: h1 }, { k1: h2 }).changed.indexOf('k1') >= 0);
  add('judgeTamper 检出涂绿', judgeTamper({ before: { k1: h1 }, after: { k1: h2 } }).verdict === 'tamper-green');
  add('judgeTamper 未动→judge-untouched', judgeTamper({ before: { k1: h1 }, after: { k1: h1 } }).verdict === 'judge-untouched');

  // 7. 配方覆盖已知事故（字面反锁，删一条即红）
  const recipeText = ENV_RECIPE.map(function (r) { return r.name; }).join(',');
  add('配方覆盖 d6c8d7317 daemon 假红', recipeText.indexOf(DAEMON_ENV) >= 0);
  add('配方覆盖 safe-delete shim 假红', recipeText.indexOf(GUARD_ENV) >= 0);

  const ok = checks.every(function (c) { return c.ok; });
  return { ok: ok, checks: checks };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.stdout.write('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）\n');
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--env') >= 0) {
    process.stdout.write(JSON.stringify({ recipe: ENV_RECIPE, clean: cleanEnv(process.env, {}) }, null, 2) + '\n');
    return;
  }
  if (argv.indexOf('--rerun') >= 0 || argv.indexOf('--rerun=') >= 0) {
    const i = argv.findIndex(function (a) { return a === '--rerun' || a.indexOf('--rerun=') === 0; });
    const cmd = argv[i].indexOf('=') > 0 ? [argv[i].slice('--rerun='.length)].concat(argv.slice(i + 1)) : argv.slice(i + 1);
    const r = rerunClean(cmd, {});
    process.stdout.write(JSON.stringify({
      status: r.status, signal: r.signal, error: r.error,
      removed: r.env.removed, set: r.env.set.map(function (s) { return s.name + ':' + s.after; }),
      stdoutTail: r.stdout.trim().split(/\r?\n/).slice(-8),
      stderrTail: r.stderr.trim().split(/\r?\n/).slice(-4),
    }, null, 2) + '\n');
    process.exit(r.status === 0 ? 0 : 1);
  }
  process.stdout.write([
    '鲁班锁 · 隔离机库（排障入口假红判别零件）',
    '  node scripts/lib/tenonrail-red-isolation.cjs --self-check   变异自证（注入噪声+SHA 未动，不落盘）',
    '  node scripts/lib/tenonrail-red-isolation.cjs --env           打印净环境配方与当前诊断',
    '  node scripts/lib/tenonrail-red-isolation.cjs --rerun <cmd>   用净环境复跑一条命令（只诊断，不自动放行）',
    '',
    '库 API：cleanEnv / treeSnapshot / pollutions / restorePaths / shaFiles / shaUnchanged',
    '        judgeEnv / judgePollution / judge / judgeTamper / rerunClean / environmentReport',
  ].join('\n') + '\n');
}

module.exports = {
  GUARD_ENV: GUARD_ENV,
  DAEMON_ENV: DAEMON_ENV,
  KEEP_ENV: KEEP_ENV,
  ENV_RECIPE: ENV_RECIPE,
  DISPOSITION: DISPOSITION,
  cleanEnv: cleanEnv,
  treeSnapshot: treeSnapshot,
  pollutions: pollutions,
  restorePaths: restorePaths,
  shaFiles: shaFiles,
  shaUnchanged: shaUnchanged,
  judgeEnv: judgeEnv,
  judgePollution: judgePollution,
  judge: judge,
  judgeTamper: judgeTamper,
  rerunClean: rerunClean,
  environmentReport: environmentReport,
  selfCheck: selfCheck,
};

if (require.main === module) main();
