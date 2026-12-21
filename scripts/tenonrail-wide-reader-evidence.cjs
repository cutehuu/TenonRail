'use strict';
/**
 * 宽读者取证件（C1，2026-11-22）
 *
 * 为什么有这件：C1 要把「读 4000+ 条」的套件收窄，前五件手工做过，用的是
 * 「`read()` 字面 + `require()` 目标」——**不完备**：require 的库自己也有读，
 * 那些叶子文件抓不到，砍了就是漏验（`plan-gate-semantics` 15 个闸库传递读全树、
 * `hotupdate-guards` 的 version-js/mobile-native-ota-index 同理）。
 *
 * 本件算的是完备形态：
 *   窄集 = 字面读 ∪（requires 的传递闭包 ∩ 记录读集）
 * 并额外报出「闭包里有、记录集里没有」的分支——那是可能漏验的地方，要人看一眼。
 *
 * 用法：
 *   node scripts/tenonrail-wide-reader-evidence.cjs <套件名> [--json] [--dump=<读数.json>]
 *   node scripts/tenonrail-wide-reader-evidence.cjs --all [--dump=<读数.json>]   列出所有宽读者（>400 条）及分类建议
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
/* 默认用一次全量的 dump；`--dump=<路径>` 换成分套件 / 分批录的读数 */
const DUMP = (function () {
  const a = process.argv.slice(2).filter(function (x) { return x.indexOf('--dump=') === 0; })[0];
  return a ? path.resolve(ROOT, a.slice('--dump='.length)) : path.join(ROOT, '.tmp-reads', 'full.json');
})();

function norm(p) { return String(p).replace(/\\/g, '/'); }

function readText(abs) {
  try { return fs.readFileSync(abs, 'utf8'); } catch (e) { return ''; }
}

/** 从一条相对 spec 解析成仓内相对路径（不带 ./, 带扩展名） */
function resolveSpec(fromRel, spec) {
  const baseDir = path.posix.dirname(norm(fromRel));
  const joined = path.posix.normalize(path.posix.join(baseDir, spec));
  const cands = [joined, joined + '.cjs', joined + '.js', path.posix.join(joined, 'index.cjs'), path.posix.join(joined, 'index.js')];
  for (let i = 0; i < cands.length; i++) {
    if (fs.existsSync(path.join(ROOT, cands[i]))) return norm(cands[i]);
  }
  return null;
}

function literals(fileRel) {
  const src = readText(path.join(ROOT, fileRel));
  const reads = new Set();
  const requires = new Set();
  let m;
  /* 两种 read 都在用：read(root, 'x') 与 read('x')（后者被原正则漏掉——ci-subset 实际 8 条却报 0，
     按 0 字面去判它「扫描型」，判据从入口就是错的）。 */
  const HELPER = '(?:read|readText|readJson|loadJson|readSrc)';
  const reReadRoot = new RegExp(HELPER + '\\(\\s*root\\s*,\\s*[\'"]([^\'"]+)[\'"]', 'g');
  while ((m = reReadRoot.exec(src))) reads.add(norm(m[1]));
  const reReadPlain = new RegExp('(?<![.\\w$])' + HELPER + '\\(\\s*[\'"]([^\'"]+)[\'"]', 'g');
  while ((m = reReadPlain.exec(src))) reads.add(norm(m[1]));
  const reReq = /require\('([^']+)'\)/g;
  while ((m = reReq.exec(src))) {
    if (m[1].charAt(0) !== '.') continue;
    const r = resolveSpec(fileRel, m[1]);
    if (r) requires.add(r);
  }
  return { reads: Array.from(reads).sort(), requires: Array.from(requires).sort() };
}

/** 源码级的「扫描面」事实（不是从记录条数猜的）：扫目录 / 跑外部命令 */
function scanCalls(fileRel) {
  const src = readText(path.join(ROOT, fileRel));
  const scan = [];
  let m;
  const reScan = /(readdirSync|walkDir|walk\(|readdir\(|execSync\(|spawnSync\(|git status|git ls-files)/g;
  while ((m = reScan.exec(src))) scan.push(m[1]);
  const uniq = {};
  scan.forEach(function (x) { uniq[x] = (uniq[x] || 0) + 1; });
  return uniq;
}

/** requires 的传递闭包（BFS，按 require 字面递归） */
function closure(entryFiles, limit) {
  const seen = new Set();
  const queue = entryFiles.slice();
  let guard = 0;
  while (queue.length && guard < (limit || 20000)) {
    guard += 1;
    const f = queue.shift();
    if (!f || seen.has(f)) continue;
    seen.add(f);
    const src = readText(path.join(ROOT, f));
    const re = /require\('([^']+)'\)/g;
    let m;
    while ((m = re.exec(src))) {
      if (m[1].charAt(0) !== '.') continue;
      const r = resolveSpec(f, m[1]);
      if (r && !seen.has(r)) queue.push(r);
    }
  }
  return Array.from(seen).sort();
}

/** 套件 spawn/exec 的目标（字面出现的 .cjs/.js/.php 路径），用来区分「子进程读」与「自己的依赖」 */
function subprocessTargets(fileRel) {
  const src = readText(path.join(ROOT, fileRel));
  const out = new Set();
  let m;
  /* spawnSync('php' | execSync('node ...') 这类：把命令串里出现的仓内路径收进来 */
  const re = /(?:spawnSync|execSync|spawn|exec)\(\s*[^,)]{0,80}?['"]([^'"]{3,120})['"]/g;
  while ((m = re.exec(src))) {
    const s = m[1];
    const p = s.match(/((?:scripts|regression|content|api|includes|mobile|tools)\/[A-Za-z0-9_./-]+)/);
    if (p) out.add(norm(p[1]));
  }
  return Array.from(out).sort();
}

/** 记录读集里有多少条落在「子进程目标」的目录下——那批不该算本套件自己的依赖 */
function subprocessReads(recorded, targets) {
  const dirs = Array.from(new Set(targets.map(function (t) { return path.posix.dirname(t) + '/'; })));
  return recorded.filter(function (p) {
    return dirs.some(function (d) { return norm(p).indexOf(d) === 0; });
  });
}

function fileOf(name) {
  const b = String(name).replace(/^(local|locks)\//, '');
  const cands = ['regression/local/' + b + '.cjs', 'regression/locks/' + b + '.cjs'];
  for (let i = 0; i < cands.length; i++) if (fs.existsSync(path.join(ROOT, cands[i]))) return cands[i];
  return null;
}

function loadDumpFull() {
  try { return JSON.parse(fs.readFileSync(DUMP, 'utf8')); } catch (e) { return {}; }
}

function loadDump() {
  const j = loadDumpFull();
  return j.suites || j;
}

function evidence(name) {
  const f = fileOf(name);
  if (!f) return { name: name, err: '找不到套件文件' };
  const lit = literals(f);
  const clo = closure(lit.requires);
  const full = loadDumpFull();
  const dump = full.suites || full;
  const base = name.replace(/^(local|locks)\//, '');
  const keyOf = function (bag) {
    const b = bag || {};
    /* dump 的键有两种形态：`local/x` 与 `local/x.cjs`（run.cjs --list 给的是带后缀名），
       只按一种查会静默取到空集，然后被误判成「没有可归因的目录」。 */
    const names = [name, base, 'local/' + base, 'locks/' + base,
      name + '.cjs', base + '.cjs', 'local/' + base + '.cjs', 'locks/' + base + '.cjs'];
    for (let i = 0; i < names.length; i++) {
      if (Object.prototype.hasOwnProperty.call(b, names[i])) return b[names[i]] || [];
    }
    return [];
  };
  const rec = keyOf(dump);
  /* 2026-11-23：dump 里有 `read`（内容读）就别拿并集判。并集混进两类噪声：
     ① require 解析的存在性探查（5 个候选试 4 个不存在的）；② 被 require 的库整树 walk 的内容读
     （`apk-version-source` 的 4308 条属这类，探查 0）。老 dump 没有 read 就退回并集。 */
  const hasSplit = !!full.read;
  const recRead = hasSplit ? keyOf(full.read) : rec;
  const recProbe = hasSplit ? keyOf(full.probe) : [];
  const recSet = new Set(recRead.map(norm));
  const narrow = new Set(lit.reads);
  clo.forEach(function (x) { if (recSet.has(x)) narrow.add(x); });
  const missed = clo.filter(function (x) { return !recSet.has(x); });
  const dropped = recRead.filter(function (x) { return !narrow.has(x); });
  /* 子进程读：记录集里落在 spawn/exec 目标目录下的那批。JS 套件自己不可能读它们
     （例：plan-gate-semantics 的记录里有 api/_session.php，那是 php -l 读的），
     所以它们不能当本套件的依赖，也不能当「宽」的证据。 */
  const srcFiles = [f].concat(clo);
  const subTargetSet = new Set();
  const scan = {};
  const scanByFile = [];
  srcFiles.forEach(function (sf) {
    subprocessTargets(sf).forEach(function (t) { subTargetSet.add(t); });
    const s = scanCalls(sf);
    const n = Object.keys(s).reduce(function (a, k) { return a + s[k]; }, 0);
    if (n) {
      scanByFile.push({ file: sf, calls: s, n: n });
      Object.keys(s).forEach(function (k) { scan[k] = (scan[k] || 0) + s[k]; });
    }
  });
  scanByFile.sort(function (a, b) { return b.n - a.n; });
  /* 子进程：dump.spawn 是运行时实录的命令行（静态抽目标抽不到——路径多在变量里）。
     命令行里出现的仓内路径 = 该子进程的操作目标；落在这些目录下的记录读才值得怀疑。 */
  const spawnLines = keyOf(full.spawn);
  const spawnPaths = new Set();
  spawnLines.forEach(function (ln) {
    const mm = String(ln).match(/(?:scripts|regression|content|api|includes|mobile|docs|tools|pay)\/[A-Za-z0-9_./-]+/g) || [];
    mm.forEach(function (p) { spawnPaths.add(norm(p)); });
  });
  spawnPaths.forEach(function (t) { subTargetSet.add(t); });
  const subTargets = Array.from(subTargetSet).sort();
  const subDirs = Array.from(new Set(subTargets.map(function (t) { return path.posix.dirname(t) + '/'; }))).sort();
  const subReads = subprocessReads(recRead, subTargets);
  const subExact = subTargets.filter(function (t) { return recSet.has(t); });
  return {
    name: name, file: f,
    recorded: rec.length,
    contentReads: recRead.length,
    probeOnly: recProbe.length,
    hasSplit: hasSplit,
    literals: lit.reads.length,
    requires: lit.requires.length,
    closure: clo.length,
    narrow: Array.from(narrow).sort().length,
    /** 闭包里有、记录集里没有：说明这条分支本套件没走到，或 dump 不全 */
    closureNotRecorded: missed.slice(0, 10),
    /** 会被砍掉的：必须逐条能解释 */
    droppedSample: dropped.slice(0, 12),
    droppedCount: dropped.length,
    /** 扫描面（源码事实，覆盖本件＋闭包：多数「宽」是库在扫，不是套件在扫） */
    scan: scan,
    scanByFile: scanByFile.slice(0, 6),
    /** 子进程面：目标目录 + 落在其下的记录读条数 */
    subprocess: {
      targets: subTargets,
      dirs: subDirs,
      reads: subReads.length,
      exact: subExact,
      sample: subReads.slice(0, 12),
      spawnCount: spawnLines.length,
      spawnLines: spawnLines.slice(0, 8),
      spawnTargets: Array.from(spawnPaths).sort(),
    },
  };
}

function main() {
  const argv = process.argv.slice(2);
  const json = argv.indexOf('--json') >= 0;
  const all = argv.indexOf('--all') >= 0;
  const dump = loadDump();
  const wide = Object.keys(dump).filter(function (k) { return (dump[k] || []).length > 400; }).sort();
  if (all) {
    const rows = wide.map(evidence);
    rows.forEach(function (r) {
      if (r.err) { console.log('  ? ' + r.name + ' ' + r.err); return; }
      const scanN = Object.keys(r.scan).reduce(function (a, k) { return a + r.scan[k]; }, 0);
      console.log('  ' + r.name.padEnd(34)
        + ' 记录' + String(r.recorded).padStart(5) + '（内容' + String(r.contentReads).padStart(4)
        + ' 探查' + String(r.probeOnly).padStart(5) + '）'
        + ' 字面' + String(r.literals).padStart(3) + ' 闭包' + String(r.closure).padStart(4)
        + ' → 窄集' + String(r.narrow).padStart(4) + ' 将砍' + String(r.droppedCount).padStart(5)
        + ' 扫描' + String(scanN).padStart(2) + ' 子进程' + String(r.subprocess.reads).padStart(5)
        + '/' + String(r.subprocess.targets.length).padStart(2));
    });
    return 0;
  }
  const name = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!name) { console.log('用法：node scripts/tenonrail-wide-reader-evidence.cjs <套件名> [--json] | --all'); return 2; }
  const r = evidence(name);
  if (json) { console.log(JSON.stringify(r, null, 2)); return 0; }
  if (r.err) { console.log(r.err); return 2; }
  console.log('[宽读者取证] ' + r.name);
  console.log('  记录读集 ' + r.recorded + '（内容读 ' + r.contentReads + ' · 只探查 ' + r.probeOnly
    + (r.hasSplit ? '' : '（旧 dump 无拆分，内容读按并集算）') + '）');
  console.log('  字面读 ' + r.literals + ' · require ' + r.requires + ' · 闭包 ' + r.closure
    + ' · 建议窄集 ' + r.narrow + '（将砍 ' + r.droppedCount + ' 条）');
  const scanList = Object.keys(r.scan);
  console.log('  扫描面（源码事实，含闭包）：' + (scanList.length ? scanList.map(function (k) { return k + '×' + r.scan[k]; }).join(' ') : '无'));
  if (r.scanByFile.length) {
    console.log('    谁在扫：' + r.scanByFile.map(function (x) { return x.file + '(' + x.n + ')'; }).join(' '));
  }
  console.log('  子进程：实录命令 ' + r.subprocess.spawnCount + ' 条，目标 ' + r.subprocess.targets.length
    + ' 个，落在其目录下的记录读 ' + r.subprocess.reads + ' 条（其中目标文件本身 ' + r.subprocess.exact.length + ' 条）');
  if (r.subprocess.spawnLines.length) console.log('    跑过：' + r.subprocess.spawnLines.join(' ｜ '));
  if (r.subprocess.dirs.length) console.log('    目标目录：' + r.subprocess.dirs.join(' '));
  if (r.subprocess.sample.length) console.log('    样本：' + r.subprocess.sample.join(' '));
  if (r.closureNotRecorded.length) console.log('  闭包有但记录里没有（可能是没走到的分支，也可能 dump 不全）：' + r.closureNotRecorded.slice(0, 5).join(' '));
  console.log('  将砍掉的样本（每条都要能解释）：');
  r.droppedSample.forEach(function (x) { console.log('    - ' + x); });
  return 0;
}

module.exports = { evidence: evidence, literals: literals, closure: closure, fileOf: fileOf };
if (require.main === module) process.exit(main() || 0);
