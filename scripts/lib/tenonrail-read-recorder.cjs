#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 套件「读过哪些文件」自录（2026-11-11 域收窄失效的机器化修法）
 *
 * 病灶：本地 450 个套件里，`suite-labels.json` 只有 321 条标注，其中
 *   精确文件级 `reads` **0 条**、按域 289 条、恒跑 32 条；域标签普遍一挂 10–14 个域。
 *   于是今早一次 `changed=102` 的改动，`selectShipSuites` 选出 **419/450**（93%）——
 *   域收窄名义存在，实际等于全量，发版十几分钟全耗在 qa_local。
 *
 * 修法：套件读文件都走 fs（每个套件自己写一个 `function read(rel)`），
 *   所以在进程层把 fs 的读入口包一层，按「当前正在跑哪个套件」记账，
 *   跑一轮全量就能得到**每个套件真实读过哪些文件**，再机器写进 labels 的 `reads`。
 *
 * 边界（不许影响被测对象）：
 *   - 只旁听，不改变任何返回值/异常/时序；包装失败一律回退原函数；
 *   - 只记仓库内路径，`node_modules/.git/.tmp/.cache/dist/.build` 一律不记；
 *   - 关闭时零开销（每个入口第一行判 active）。
 *
 * 2026-11-23（C1 仪器修正）：把「内容读」与「存在性探查」分开记，并记下跑过的子进程命令。
 *   探查噪声的来路是解析：一条 `require` 会试 5 个候选路径（4 个不存在），一次 `walk()`
 *   会探上千个目录——这些都进过并集，让「读集条数」失去意义。
 *   注意：探查**不是**唯一噪声。实测 `locks/apk-version-source` 录到 4308 条、探查只 0，
 *   那 4308 全是被 require 的库（`tenonrail-shell-version` → `syncFromShell`）整树 walk 时的内容读。
 *   两种噪声要分开看，所以这里只负责「拆开记」，不替判据下结论。
 *   处置：`map`（对外 `summary()`，语义不变＝并集）之外另记 `readMap`（内容读＋require）与
 *   `probeMap`（存在性探查）；dump 里 `suites` 仍是并集（老消费者不变），新增 `read`/`probe`。
 *
 *   子进程另记 `spawnMap`：静态解析 spawn 的参数抽不出目标（调用时路径多在变量里，实测 38 个
 *   宽读者抽到的目标是 0），所以在运行时把 spawnSync/spawn/execSync/exec 的命令记下来。
 *   dump 里是 `spawn`：套件名 → [命令行]。这是「子进程读」唯一可证的来源。
 *
 * 用法（由 regression/run.cjs 挂载，一般不手调）：
 *   TENONRAIL_RECORD_READS=<out.json> node regression/run.cjs local
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
/* 2026-11-25（2c 盲区③）：构建产物/依赖仍全排除；但 `app/mobile/native`、`mobile/www`
   不再一丢了之——它们是产品侧生成目录，改记到 generated（只用于 ship 判定，不进增量读集）。 */
const SKIP = /(?:^|\/)(?:node_modules|\.git|\.tmp[^/]*|\.cache|dist|\.build)(?:\/|$)/;
const GENERATED_RE = /^(?:app\/mobile\/native(?:-stable)?|mobile\/www)(?:\/|$)/;
const PRODUCT_RE = /^(?:content|api|includes|mobile|pay|download|share|legal)\//;
const PROBE_CAP = 50;

/* 回滚开关（2c 图纸）：任一盲区回潮可单独关掉，不动套件、不动 rail。 */
const SPAWN_ON = String(process.env.TENONRAIL_RECORD_SPAWN || '1') !== '0';
const PROBE_ON = String(process.env.TENONRAIL_RECORD_PROBE || '1') !== '0';

let active = false;
let current = '(outside)';
let patched = false;
const map = new Map();
/* 内容读（readFileSync/readFile/createReadStream/require）与存在性探查（existsSync）分开记 */
const readMap = new Map();
const probeMap = new Map();
/* 子进程：跑过什么命令（运行时实测，不靠静态猜 spawn 的参数） */
const spawnMap = new Map();
/* 2c 三字段（旁听，rail 暂不读）：
   productProbes＝命中的产品路径（探询入轨，≤50）；generated＝生成目录读；
   childReads＝子进程经 TENONRAIL_RECORD_PARENT 回写的产品路径。 */
const productProbeMap = new Map();
const generatedMap = new Map();
const childReadMap = new Map();
const outFile = String(process.env.TENONRAIL_RECORD_READS || '');
const parentDump = String(process.env.TENONRAIL_RECORD_PARENT || '');
const childSuite = String(process.env.TENONRAIL_RECORD_SUITE || '');

/** 原始相对路径（不套 SKIP/GENERATED 过滤）——给两处分流用。 */
function rawRelOf(p) {
  if (typeof p === 'string') {
    const abs = path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);
    let rel = '';
    try { rel = path.relative(ROOT, abs); } catch (e) { return ''; }
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
    return rel.split(path.sep).join('/');
  }
  if (Buffer.isBuffer(p)) return rawRelOf(p.toString('utf8'));
  return '';
}

function relOf(p) {
  const rel = rawRelOf(p);
  if (!rel || SKIP.test(rel) || GENERATED_RE.test(rel)) return '';
  return rel;
}

function pushInto(m, key, rel) {
  let set = m.get(key);
  if (!set) { set = new Set(); m.set(key, set); }
  set.add(rel);
}

function record(p, kind) {
  if (!active) return;
  let raw = rawRelOf(p);
  /* 2026-11-25：目录读（readdirSync）以 / 结尾保存，前缀判据才能用（"读了这棵子树"）。 */
  if (raw && kind === 'dir' && raw.slice(-1) !== '/') raw += '/';
  if (!raw || SKIP.test(raw)) return;

  /* 盲区③：生成目录（app/mobile/native、mobile/www）的读不丢，另记 generated。
     它只用于 rail 判 ship；不进 map/readMap ⇒ 不会触发「读集变了」的增量重跑。 */
  if (GENERATED_RE.test(raw)) {
    pushInto(generatedMap, current, raw);
    return;
  }

  /* 盲区④：existsSync/statSync 命中的产品路径才算探询入轨（≤50 条）；
     require 解析时试 5 个候选路径那种噪声不入——只记 PROBE_ON 下的产品路径。 */
  if (kind === 'probe' && PROBE_ON && PRODUCT_RE.test(raw)) {
    const set = productProbeMap.get(current) || [];
    if (set.indexOf(raw) < 0 && set.length < PROBE_CAP) { set.push(raw); productProbeMap.set(current, set); }
  }

  pushInto(map, current, raw);
  pushInto(kind === 'probe' ? probeMap : readMap, current, raw);
}

function wrap(mod, name, argIndex, kind) {
  const orig = mod && mod[name];
  if (typeof orig !== 'function' || orig.__tenonrailWrapped) return;
  function wrapped() {
    if (active) {
      try { record(arguments[argIndex], kind); } catch (e) { void e; }
    }
    return orig.apply(this, arguments);
  }
  wrapped.__tenonrailWrapped = true;
  try { mod[name] = wrapped; } catch (e) { /* 只读属性就跳过 */ }
}

/** 记一条跑过的子进程命令。只旁听，不改 spawn 的任何参数/返回值。 */
/* 2026-11-25：子进程读（最先的盲区）——git 命令能解析出阅读对象的，直接记成读。 */
function recordGitReads(line) {
  const cmd = String(line || '');
  let m;
  const showRe = /git\s+(?:show|cat-file\s+-p)\s+[^:\s]+:([^\s'"]+)/g;
  while ((m = showRe.exec(cmd)) !== null) record(m[1]);
  const lsRe = /git\s+ls-files\s+([^|;&]+)/g;
  while ((m = lsRe.exec(cmd)) !== null) {
    String(m[1]).split(/\s+/).forEach(function (arg) {
      if (!arg || arg.charAt(0) === '-') return;
      if (!/^(content|api|includes|mobile|pay|download|share|legal|regression|scripts|docs)\//.test(arg)) return;
      record(arg, 'dir');
    });
  }
}

function recordSpawn(line) {
  if (!active || !line) return;
  const s = String(line).replace(/\s+/g, ' ').slice(0, 300);
  try { recordGitReads(line); } catch (e) { /* 解析失败不影响记账 */ }
  let arr = spawnMap.get(current);
  if (!arr) { arr = []; spawnMap.set(current, arr); }
  if (arr.indexOf(s) < 0) arr.push(s);
}

/** 盲区①：给子进程的 options.env 注入回写变量；不改命令、不改 stdio、不改返回值。
    只旁听——env 是复制后注入，绝不动调用方传进来的对象。 */
function injectChildEnv(opts) {
  if (!SPAWN_ON || !outFile || !active) return opts;
  const o = Object.assign({}, opts || {});
  const env = Object.assign({}, o.env || process.env);
  env.TENONRAIL_RECORD_PARENT = outFile;
  env.TENONRAIL_RECORD_SUITE = current;
  /* 子进程不再往下传，避免孙进程重复回写同一 dump（一层足够）：清掉自己的 dump 变量 */
  delete env.TENONRAIL_RECORD_READS;
  o.env = env;
  return o;
}

function wrapCp(name, mode) {
  const orig = cp && cp[name];
  if (typeof orig !== 'function' || orig.__tenonrailWrapped) return;
  function wrapped() {
    if (active) {
      try {
        const a0 = arguments[0];
        const a1 = arguments[1];
        if (mode === 'line') {
          /* execSync('cmd') / exec('cmd')：第二个参数是 options，不是 argv */
          if (typeof a0 === 'string') recordSpawn(a0);
          if (SPAWN_ON && typeof a0 === 'string' && a1 && typeof a1 === 'object') {
            arguments[1] = injectChildEnv(a1);
          }
        } else if (typeof a0 === 'string') {
          const argv = Array.isArray(a1) ? a1.map(function (x) { return String(x); }) : [];
          recordSpawn([a0].concat(argv).join(' '));
          if (SPAWN_ON) arguments[1] = injectChildEnv(a1);
        } else if (a0 && typeof a0 === 'object' && a0.file) {
          const argv = Array.isArray(a0.args) ? a0.args.map(function (x) { return String(x); }) : [];
          recordSpawn([a0.file].concat(argv).join(' '));
          if (SPAWN_ON) arguments[0] = injectChildEnv(a0);
        }
      } catch (e) { void e; }
    }
    return orig.apply(this, arguments);
  }
  wrapped.__tenonrailWrapped = true;
  try { cp[name] = wrapped; } catch (e) { /* 只读属性就跳过 */ }
}

/** 盲区①（子进程侧）：本进程是子进程时，退出把读到的产品路径一行一 JSON 追加到父 dump。 */
function appendToParent() {
  if (!parentDump || !childSuite) return;
  const reads = Array.from(readMap.get(childSuite) || []).filter(function (x) { return PRODUCT_RE.test(x); });
  const probes = (productProbeMap.get(childSuite) || []).slice();
  if (!reads.length && !probes.length) return;
  try {
    fs.appendFileSync(parentDump, JSON.stringify({
      child: { suite: childSuite, read: reads, productProbes: probes },
    }) + '\n', 'utf8');
  } catch (e) { /* 追加失败不抛：回写是旁听，不能影响子进程退出 */ }
}

function enable() {
  if (patched) { active = true; return; }
  wrap(fs, 'readFileSync', 0);
  wrap(fs, 'readFile', 0);
  wrap(fs, 'createReadStream', 0);
  wrap(fs, 'existsSync', 0, 'probe');
  wrap(fs, 'statSync', 0, 'probe');
  wrap(fs, 'readdirSync', 0, 'dir');
  try { wrap(fs.promises, 'readdir', 0, 'dir'); } catch (e) { /* 老 node */ }
  try { wrap(fs.promises, 'stat', 0, 'probe'); } catch (e) { /* 老 node */ }
  try { wrap(fs.promises, 'readFile', 0); } catch (e) { /* 老 node */ }
  wrapCp('spawnSync', 'argv');
  wrapCp('spawn', 'argv');
  wrapCp('execSync', 'line');
  wrapCp('exec', 'line');
  patched = true;
  active = true;
  if (!enable.__hooked) {
    enable.__hooked = true;
    /* 父进程：退出写完整 dump；子进程：退出只追加自己的产品读（一行一 JSON） */
    process.on('exit', function () {
      try {
        if (parentDump && childSuite) appendToParent();
        else if (outFile) dump(outFile);
      } catch (e) { /* 退出阶段不抛 */ }
    });
  }
}

function disable() { active = false; }

/** 套件 require 进来的模块也算读：Node 的模块加载走内部 fs 绑定，不经过上面那几个入口 */
function add(name, paths) {
  if (!active) return;
  const key = String(name || '(unnamed)');
  (paths || []).forEach(function (p) {
    const rel = relOf(p);
    if (!rel) return;
    pushInto(map, key, rel);
    pushInto(readMap, key, rel);
  });
}

function setSuite(name) {
  current = String(name || '(unnamed)');
}

function summaryOf(m) {
  const out = {};
  m.forEach(function (set, k) { out[k] = Array.from(set).sort(); });
  return out;
}

/** 并集（语义与 2026-11-22 之前一致：内容读 ∪ 探查 ∪ require） */
function summary() { return summaryOf(map); }

/** 拆开的两套：read＝内容读＋require；probe＝仅探查（去掉同路径已内容读的）＋spawn＝跑过的命令 */
function summaryByKind() {
  const read = summaryOf(readMap);
  const probeRaw = summaryOf(probeMap);
  const probe = {};
  Object.keys(probeRaw).forEach(function (k) {
    const rset = new Set(read[k] || []);
    probe[k] = probeRaw[k].filter(function (p) { return !rset.has(p); });
  });
  const spawn = {};
  spawnMap.forEach(function (arr, k) { spawn[k] = arr.slice(); });

  /* 2c 三字段。reads2＝内容读 ∪ 子进程回写（旁听口径，rail 暂不读）；
     productProbes／generated 各自独立，不并进 suites ⇒ 不触发增量重跑。 */
  const child = {};
  childReadMap.forEach(function (set, k) { child[k] = Array.from(set); });
  const reads2 = {};
  Object.keys(read).forEach(function (k) {
    reads2[k] = Array.from(new Set((read[k] || []).concat(child[k] || []))).sort();
  });
  Object.keys(child).forEach(function (k) {
    if (!reads2[k]) reads2[k] = child[k].slice().sort();
  });
  const productProbes = {};
  productProbeMap.forEach(function (arr, k) { productProbes[k] = arr.slice(); });
  const generated = summaryOf(generatedMap);
  return { read: read, probe: probe, spawn: spawn, reads2: reads2, productProbes: productProbes, generated: generated };
}

/** 读回子进程追加行（一行一 JSON 的 {child:{suite,read,productProbes}}）。 */
function readChildLines(p) {
  const out = [];
  try {
    const txt = fs.readFileSync(p, 'utf8');
    txt.split(/\r?\n/).forEach(function (line) {
      if (!line || line.charAt(0) !== '{') return;
      try {
        const j = JSON.parse(line);
        if (j && j.child && j.child.suite) out.push(j.child);
      } catch (e) { /* 半截行：子进程还没写完，跳过 */ }
    });
  } catch (e) { /* dump 还没有：子进程先于本次 dump */ }
  return out;
}

function dump(file) {
  const p = file || outFile;
  if (!p) return null;
  const kinds = summaryByKind();
  /* 合并子进程回写：同一个套件下追加产品读与探询 */
  if (SPAWN_ON) {
    readChildLines(p).forEach(function (c) {
      const k = c.suite;
      const extra = (c.read || []).concat(c.productProbes || []).filter(function (x) { return PRODUCT_RE.test(x); });
      if (!extra.length) return;
      if (!kinds.reads2[k]) kinds.reads2[k] = [];
      extra.forEach(function (x) { if (kinds.reads2[k].indexOf(x) < 0) kinds.reads2[k].push(x); });
      kinds.reads2[k].sort();
    });
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    root: ROOT,
    suites: summary(),
    /* 2026-11-23：read＝内容读；probe＝只探查；spawn＝跑过的子进程命令（老消费者只认 suites）。 */
    read: kinds.read,
    probe: kinds.probe,
    spawn: kinds.spawn,
    /* 2026-11-25 §2c 旁听版：三字段只记录、rail 暂不读。
       reads2＝内容读∪子进程回写；productProbes＝命中产品路径（≤50）；generated＝生成目录读。 */
    reads2: kinds.reads2,
    productProbes: kinds.productProbes,
    generated: kinds.generated,
  };
  fs.writeFileSync(p, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return p;
}

module.exports = {
  enable: enable,
  disable: disable,
  setSuite: setSuite,
  add: add,
  isActive: function () { return active; },
  summary: summary,
  summaryByKind: summaryByKind,
  dump: dump,
  relOf: relOf,
  /* 2c 判据取用（纯函数，便于负向夹具直接钉） */
  readChildLines: readChildLines,
  lineOfReads: function (reads) {
    return (reads || []).some(function (x) { return PRODUCT_RE.test(x); });
  },
  constants: { PROBE_CAP: PROBE_CAP, SPAWN_ON: SPAWN_ON, PROBE_ON: PROBE_ON },
};
