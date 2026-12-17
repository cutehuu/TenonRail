#!/usr/bin/env node
'use strict';
/**
 * 注册表同步机（2026-11-24 主人令：「让表能实时跟，有新套件新清单，必须跟表；
 * 不止用闸，而是成为套件/清单/域的一部分——没有这个，就不判完整」）
 *
 * 病根：套件、清单、域、宿主、桶各有一张表，彼此靠人记着同步。今晚因此红过三次
 * （HOSTS 漏 seal-machine、seal 桶定义缺键、新套件没进 ci-subset）。闸能当场发现，
 * 但那是「事后判红」；这里做的是**登记即同步**：
 *   - `--write`：把能派生的表全部重生成（并给缺登记的套件补 `--add`）；
 *   - `--check`：任何一张表与实际不一致 ⇒ 红，并给唯一一条 `--write`；
 *   - `tenonrail-suite-count --add` 加完套件会**自动**跑一次 `--write`（新套件不再可能"忘了跟表"）；
 *   - clean 里有 `local/registry-sync` 套件跑 `--check` ⇒ 表没跟上时，体检不判完整。
 *
 * 登记表在 `regression/manifests/registry-sync.json`（新增一张表只改这里，不必改代码）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_REL = 'regression/manifests/registry-sync.json';

/** 内置检查：套件文件 ↔ ci-subset / suite-labels（这两张表最容易漏）。 */
function suiteFiles() {
  const dir = path.join(ROOT, 'regression', 'local');
  const files = fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).map(function (f) { return 'regression/local/' + f; });
  const subset = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'ci-subset.json'), 'utf8'));
  const listed = new Set((subset.incloud || []).map(function (x) { return String(x).split('\\').join('/'); })
    .concat((subset.localOnly || []).map(function (x) { return String((x && x.file) || x).split('\\').join('/'); })));
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'));
  /* 冻结件（old-suite-freeze.json ＋ suite-domain-label 的 FREEZE_NAMES）不跑、也不该被 labels 要求。 */
  const frozen = frozenSet();
  const missingSubset = files.filter(function (f) { return !listed.has(f) && !frozen[f]; });
  const runnable = new Set((subset.incloud || []).map(function (x) { return String(x).split('\\').join('/'); }));
  const missingLabels = [];
  files.forEach(function (f) {
    if (!runnable.has(f) || frozen[f]) return;
    const base = path.basename(f, '.cjs');
    let nm = base;
    try { nm = String(require(path.join(ROOT, f)).name || base); } catch (eR) { nm = base; }
    const forms = [nm, 'local/' + nm, base, 'local/' + base];
    if (!forms.some(function (k) { return !!labels[k]; })) missingLabels.push({ file: f, name: nm, forms: forms });
  });
  return { missingSubset: missingSubset, missingLabels: missingLabels, total: files.length };
}

/** 构建产物前缀：这些路径只在**主树/快照构建后**存在，fresh worktree 里没有。
    表里允许出现它们（部署要认），但存在性检查必须跳过——否则 worktree 体检必假红
    （2026-11-24 实测：`mobile/www/app/your-project/js/tenonrailNativeOta.js`）。 */
const GENERATED_PREFIXES = ['mobile/www/', 'dist/', '.build/', 'app/mobile/native/'];

function isGenerated(rel) {
  const p = String(rel).split('\\').join('/');
  return GENERATED_PREFIXES.some(function (x) { return p.indexOf(x) === 0; });
}

/** 冻结名单：`old-suite-freeze.json` 的 files ＋ `suite-domain-label` 的 FREEZE_NAMES（双源合一）。
    冻结=不跑、也不许有 labels 条目（suite-domain-label 会断言这一点）。 */
function frozenSet() {
  const out = {};
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/local/old-suite-freeze.json'), 'utf8'));
    Object.keys(j.files || {}).forEach(function (k) { out[k] = 1; });
  } catch (e1) { /* */ }
  try {
    const src = fs.readFileSync(path.join(ROOT, 'regression/local/suite-domain-label.cjs'), 'utf8');
    const m = /const FREEZE_NAMES\s*=\s*\[([\s\S]*?)\]/.exec(src);
    if (m) {
      (m[1].match(/'([^']+)'/g) || []).forEach(function (q) {
        const nm = q.slice(1, -1);
        if (!nm) return;
        out[nm] = 1;                       /* `local/x` 形态 */
        out['regression/local/' + nm.replace(/^local\//, '') + '.cjs'] = 1; /* 文件形态 */
      });
    }
  } catch (e2) { /* */ }
  return out;
}

/** path-map 的路径是**前缀语义**（`SdyNativePlayer` 匹配 `SdyNativePlayer.java`）；
    存在性检查按前缀判，不当成精确文件名。 */
function pathExistsPrefix(rel) {
  /* 2026-12-10 主人令（拆家后判据要跟改）：path-map 里是**产品相对路径**（content/、docs/…），
     拆家后它们在产品仓，判据却只查机器根 ⇒ 满屏「路径不在盘」（实测 18 个域被误判）。
     正路：机器根优先（机器面路径），再查项目根（产品面路径）。 */
  const rels = String(rel || '').replace(/\\/g, '/');
  const roots = [ROOT];
  try {
    const ph = require('./lib/tenonrail-paths.cjs').projectHome();
    if (ph) roots.push(ph);
  } catch (ePh) { /* 单根照旧 */ }
  for (let i = 0; i < roots.length; i += 1) {
    const abs = path.join(roots[i], rels);
    try { if (fs.existsSync(abs)) return true; } catch (e0) { /* 下一条根 */ }
    const dir = path.dirname(abs);
    const base = path.basename(abs);
    try {
      if (fs.readdirSync(dir).some(function (n) { return n === base || n.indexOf(base) === 0; })) return true;
    } catch (e1) { /* 下一条根 */ }
  }
  return false;
}

/** 新清单/新域三张表的存在性检查（2026-11-24 夜·自查残余项）。 */
function tableFiles() {
  const problems = [];
  /* path-map：域表里每条具体路径必须还在盘上（含 * 的 glob 跳过；前缀语义）。 */
  try {
    const pm = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/domains/path-map.json'), 'utf8'));
    const domains = pm.domains || {};
    Object.keys(domains).forEach(function (d) {
      const ent = domains[d] || {};
      (Array.isArray(ent.paths) ? ent.paths : []).forEach(function (rel) {
        if (typeof rel !== 'string' || rel.indexOf('*') >= 0) return;
        if (isGenerated(rel)) return;
        if (!pathExistsPrefix(rel)) problems.push('path-map 域 ' + (ent.label || d) + ' 的路径不在盘：' + rel);
      });
    });
  } catch (ePm) { problems.push('path-map 读不了：' + String((ePm && ePm.message) || ePm).slice(0, 60)); }
  /* 首包清单：列出的热文件必须都在盘上。 */
  try {
    const h = require(path.join(ROOT, 'regression/manifests/web-hotfiles.cjs'));
    const list = Array.isArray(h) ? h : (h.WEB_HOTFILES || []);
    (list || []).forEach(function (rel) {
      if (typeof rel !== 'string') return;
      /* 2026-12-10：首包清单是**产品件**（index.php/version_*.php/includes/…），拆家后在项目仓；
         旧判据只查机器根 ⇒ 三条恒红、挡住发版前入库。与 path-map 同口径走双根。 */
      if (!pathExistsPrefix(rel)) problems.push('首包清单条目不在盘：' + rel);
    });
  } catch (eH) { problems.push('web-hotfiles 读不了：' + String((eH && eH.message) || eH).slice(0, 60)); }
  /* 零件册：每件 entry 的脚本必须在盘上，id 不许重。 */
  try {
    const ap = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
    const seen = {};
    (ap.parts || []).forEach(function (p) {
      if (!p) return;
      if (seen[p.id]) problems.push('零件册 id 重复：' + p.id);
      seen[p.id] = 1;
      const m = /(?:^|\s)((?:scripts|regression)\/[\w./-]+\.cjs)/.exec(String(p.entry || ''));
      if (m && !fs.existsSync(path.join(ROOT, m[1]))) problems.push('零件册 entry 不在盘：' + p.id + ' → ' + m[1]);
    });
  } catch (eAp) { problems.push('arch-parts 读不了：' + String((eAp && eAp.message) || eAp).slice(0, 60)); }
  /* 清单 JSON 语法（2026-11-25 实测事故：另一窗往 red-prevention-classes.json 写进尾逗号，
     坏 JSON ＝ 所有防红类读成 0，coverage 与 audit 一起红）。坏 JSON 必须当场点名。 */
  (function () {
    const dir = path.join(ROOT, 'regression', 'manifests');
    let files = [];
    try { files = fs.readdirSync(dir).filter(function (f) { return /\.json$/.test(f); }); } catch (eL) { files = []; }
    files.forEach(function (f) {
      try { JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
      catch (e) { problems.push('清单 JSON 非法：regression/manifests/' + f + '（' + String(e.message).slice(0, 70) + '）'); }
    });
    ['regression/ci-subset.json', 'regression/suite-labels.json', 'regression/domains/path-map.json'].forEach(function (rel) {
      try { JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
      catch (e) { problems.push('表 JSON 非法：' + rel + '（' + String(e.message).slice(0, 70) + '）'); }
    });
  })();
  return problems;
}

function run(cmd) {
  return cp.spawnSync(cmd, { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 32 * 1024 * 1024 });
}

function registries() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8')).registries || []; } catch (e) { return []; }
}

function check() {
  const problems = [];
  const s = suiteFiles();
  if (s.missingSubset.length) problems.push('套件没进 ci-subset：' + s.missingSubset.slice(0, 8).join(', '));
  if (s.missingLabels.length) problems.push('套件没进 suite-labels：' + s.missingLabels.map(function (m) { return m.name; }).slice(0, 8).join(', '));
  problems.push.apply(problems, tableFiles());
  registries().forEach(function (r) {
    if (!r || !r.check) { problems.push('登记表条目缺 check：' + JSON.stringify(r && r.id)); return; }
    const x = run(r.check);
    if (x.status !== 0) {
      problems.push('表 ' + (r.id || r.what) + ' 不新鲜：' + String((x.stderr || x.stdout || '')).trim().split(/\r?\n/).slice(0, 2).join('；'));
    }
  });
  return problems;
}

function write() {
  const s = suiteFiles();
  s.missingSubset.forEach(function (f) {
    const x = run('node scripts/tenonrail-suite-count.cjs --add ' + JSON.stringify(f));
    console.log('[registry-sync] 补登记套件 ' + f + '：' + (x.status === 0 ? 'ok' : String(x.stderr || '').trim().slice(0, 80)));
  });
  /* 新套件在 labels 里补一条最小读取记录（reads 空＝不可证，保守归 ship 轨），
     让「表能实时跟」不依赖它第一次被 clean 录到读集。 */
  if (s.missingLabels.length) {
    const p = path.join(ROOT, 'regression', 'suite-labels.json');
    const labels = JSON.parse(fs.readFileSync(p, 'utf8'));
    s.missingLabels.forEach(function (m) {
      labels[m.name] = Object.assign({ reads: [] }, labels[m.name] || {});
      console.log('[registry-sync] 补 labels 条目 ' + m.name + '（reads 空＝不可证，按 ship 轨保守处理）');
    });
    fs.writeFileSync(p, JSON.stringify(labels, null, 2) + '\n', 'utf8');
  }
  registries().forEach(function (r) {
    if (!r || !r.write) return;
    const x = run(r.write);
    console.log('[registry-sync] 重生成 ' + (r.id || r.what) + '：' + (x.status === 0 ? 'ok' : '失败 ' + String(x.stderr || '').trim().slice(0, 100)));
  });
  const after = check();
  return after;
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.indexOf('--help') >= 0) {
    console.log('用法：node scripts/tenonrail-registry-sync.cjs [--check|--write|--json]');
    return 0;
  }
  if (argv.indexOf('--json') >= 0) {
    const s = suiteFiles();
    process.stdout.write(JSON.stringify({ registries: registries().map(function (r) { return r.id; }), suiteFiles: s.total, missingSubset: s.missingSubset.length, missingLabels: s.missingLabels.length }, null, 2) + '\n');
    return 0;
  }
  /* 2026-12-08（P2-9 ③）：--write 会重生成并提交多张派生表，加中控令牌门。
     --check / --json 是只读，不加闸（只挡写、不挡读）。 */
  if (argv.indexOf('--write') >= 0) {
    const gate = require('./lib/tenonrail-console-gate.cjs');
    const v = gate.verify(process.env, 'tenonrail-registry-sync');
    if (!v.ok) {
      console.error('[表同步·令牌门] ' + v.why + '　正路：node scripts/tenonrail-console.cjs "<意图>" --exec');
      return 7;
    }
  }
  if (argv.indexOf('--write') >= 0) {
    const left = write();
    if (left.length) { console.error('[registry-sync] 写后仍红：' + left.join('；')); return 1; }
    console.log('[registry-sync] 绿：所有派生表已跟上');
    return 0;
  }
  const problems = check();
  if (problems.length) {
    console.error('[registry-sync] 红：注册表没跟上');
    problems.forEach(function (p) { console.error('  ' + p); });
    /* 分清两类：派生件漂移 → 一条 --write 可修；表里有**过期条目**（路径已删/改名）→ 必须人改数据。 */
    const stale = problems.filter(function (p) { return /不在盘|读不了|重复/.test(p); });
    if (stale.length) {
      console.error('  其中 ' + stale.length + ' 条是**过期数据**（路径已删/改名）：--write 修不了，要按实物改那张表；');
      console.error('  改完再跑 node scripts/tenonrail-registry-sync.cjs --check');
    }
    if (problems.length > stale.length) console.error('  其余 ' + (problems.length - stale.length) + ' 条是派生件漂移：node scripts/tenonrail-registry-sync.cjs --write');
    return 1;
  }
  console.log('[registry-sync] 绿：套件 ' + suiteFiles().total + ' 件与 ' + (registries().length + 2) + ' 张表一致');
  return 0;
}

module.exports = { check: check, write: write, suiteFiles: suiteFiles, MANIFEST_REL: MANIFEST_REL };
if (require.main === module) process.exit(main());
