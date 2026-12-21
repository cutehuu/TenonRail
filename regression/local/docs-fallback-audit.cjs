'use strict';

/**
 * docs-fallback-audit · 方案档「静默回落」的边界与登记闸
 *
 * 背景（2026-11-17 实测）：清册 P2 记着「缺方案档一族 13＋9＋6 把」，但装上归档回落后
 * 这一族 28 把全绿了。逐把探针一查才发现：**它们不是方案档补回来了，是改读了 `docs/历史方案/` 里的归档件**。
 * 回落本身是正当机制（`tenonrail-plan-archive` 设计：已开刀正文只留在 `-待核文件/`，结案后进归档夹），
 * 但它有两个静默点：
 *   ① 读的那一刻不吭声 —— 同一句 `readFileSync('docs/某方案.md')` 可能读到另一个文件；
 *   ② 边界过宽 —— 只要同名就回落。`docs/README.md`（docs 入口）与 `docs/历史方案/README.md`
 *      （归档夹说明）是**两篇完全不同的文档**，回落到后者纯属串味。
 *
 * 本书不禁止回落，只要求它**可见、有边界、可核**：
 *   - 记录：每次替换进 `fallbackLog()`（库侧已做），本闸断言「回落必然被记录」；
 *   - 边界：README 这类非方案件不许回落；
 *   - 登记：根与归档**同名但内容不同**的双份必须逐条登记，且登记里的 `readBy` 必须与现网引用逐字相符
 *     （登记会过期：今天没人读，明天有人读了，这条必须红，否则理由变成摆设）；
 *   - 注册面：靠回落读档的套件必须都在 `run.cjs` 里跑，否则「在归档件上判」的闸本身没人跑。
 *
 * 登记表：regression/manifests/docs-twin-register.json
 * 复核：node scripts/tenonrail-suite-stats.cjs --only=docs-fallback-audit
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { repoRoot } = require('../lib/repo-root.cjs');
const dr = require(path.join(repoRoot(), 'scripts', 'lib', 'tenonrail-docs-read.cjs'));

const ROOT = repoRoot();
const LIB_REL = 'scripts/lib/tenonrail-docs-read.cjs';
const REG_REL = 'regression/manifests/docs-twin-register.json';
const RUN_REL = 'regression/run.cjs';
const DOCS = path.join(ROOT, 'docs');
const HIST = path.join(DOCS, '历史方案');

/* 引用面：套件里出现的 docs/*.md。夹具路径（docs/x.md 这种）解析不到任何双份，不会误报。 */
const REF_RE = /docs\/[^\s'"`),;]+?\.md/g;

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

// 文本回落按 Git 文本语义比较。保留 BOM、行尾空格和末尾换行，非 UTF-8 一律按原字节。
function docHash(raw) {
  const text=raw.toString('utf8');
  const body=Buffer.from(text,'utf8').equals(raw) ? Buffer.from(text.replace(/\r\n/g,'\n'),'utf8') : raw;
  return crypto.createHash('sha256').update(body).digest('hex');
}
function fileDigest(abs) {
  return docHash(fs.readFileSync(abs));
}

function mdNames(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) { return /\.md$/i.test(f) && fs.statSync(path.join(dir, f)).isFile(); });
}

/* 根与归档同名、内容不同的双份（内容相同＝真副本，回落无害，不必登记）。
   只算「回落真会生效」的名字：README 这类非方案件已由库侧排除，不算风险。 */
function divergentTwins() {
  const hist = mdNames(HIST);
  const out = [];
  mdNames(DOCS).forEach(function (base) {
    if (hist.indexOf(base) < 0) return;
    if (!dr.isDocsPlanPath(path.join(DOCS, base))) return;
    const a = path.join(DOCS, base);
    const b = path.join(HIST, base);
    if (fileDigest(a) === fileDigest(b)) return;
    out.push({ base: base, rootBytes: fs.statSync(a).size, histBytes: fs.statSync(b).size });
  });
  return out;
}

/* 现网引用面：每个 docs 名被哪些套件引用 */
function readersOf(base) {
  const dir = path.join(ROOT, 'regression', 'local');
  const needle = 'docs/' + base;
  return fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).filter(function (f) {
    return fs.readFileSync(path.join(dir, f), 'utf8').indexOf(needle) >= 0;
  }).map(function (f) { return f.replace(/\.cjs$/, ''); }).sort();
}

/* 靠回落读档的套件：引用的 docs 路径在根上没有、靠回落才解析出来 */
function fallbackReaders() {
  const dir = path.join(ROOT, 'regression', 'local');
  const out = {};
  dr.resetFallbackLog();
  fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    let m;
    REF_RE.lastIndex = 0;
    while ((m = REF_RE.exec(src))) {
      const abs = path.resolve(ROOT, m[0]);
      const got = dr.resolveDocsPath(abs);
      if (got === abs) continue;
      const name = f.replace(/\.cjs$/, '');
      out[name] = out[name] || [];
      out[name].push({ asked: m[0], got: path.relative(ROOT, got).replace(/\\/g, '/') });
    }
  });
  return out;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name + (detail ? ' :: ' + detail : ''));
    }
  }

  /* 幂等：run.cjs 与统计器都会装，独立直跑时自己兜一下 */
  dr.installFsFallback();

  const libSrc = read(LIB_REL);
  const regRaw = read(REG_REL);
  const runSrc = read(RUN_REL);

  /* ---- 零、反锁先行：闸自己坏了就别往后跑，后面每条都会失真 ----
     这三条是「坏形态不许出现」，必须先于行为断言执行：把非方案件过滤置空会让
     isDocsPlanPath 直接抛 TypeError，那时报的就不是「过滤被删了」而是崩栈。 */
  const lf=docHash(Buffer.from('样例\n第二段\n'));
  pass('Git 文本签出规则只等价处理 CRLF 和 LF，内容、空格、末尾换行和非法字节继续区分',
    lf===docHash(Buffer.from('样例\r\n第二段\r\n'))
    && ['样例\n第二行\n','样例 \n第二段\n','样例\n第二段','样例\r第二段\n','\ufeff样例\n第二段\n'].every(s=>docHash(Buffer.from(s))!==lf)
    && docHash(Buffer.from([255,13,10]))!==docHash(Buffer.from([255,10])));
  pass('反锁：非方案件过滤不得被置空', !/NON_PLAN_BASE\s*=\s*null/.test(libSrc));
  pass('反锁：回落记录不得被写成空函数', !/function\s+note\s*\(\s*[a-z, ]*\s*\)\s*\{\s*\}/.test(libSrc));
  pass('反锁：登记表不得被清空（清空＝等于放行所有双份）', !/"twinAllowed"\s*:\s*\[\s*\]/.test(regRaw));
  if (/NON_PLAN_BASE\s*=\s*null/.test(libSrc)) {
    lines.push('[FAIL] 闸自检：非方案件过滤已被置空，行为断言无法执行（先恢复过滤再复跑）');
    return { ok: false, lines: lines };
  }

  /* ---- 一、边界：非方案件不许回落 ---- */
  pass('docs/README.md 不在回落范围（它与归档夹 README 是两篇不同文档）',
    dr.isDocsPlanPath(path.join(DOCS, 'README.md')) === false);
  pass('普通方案名仍在回落范围', dr.isDocsPlanPath(path.join(DOCS, '某实施方案.md')) === true);
  pass('已在 -待核文件 夹内的路径不再二次回落',
    dr.isDocsPlanPath(path.join(DOCS, '甲-待核文件', '甲.md')) === false);

  /* ---- 二、记录：回落必须留痕 ---- */
  const ghost = path.join(DOCS, '鲁班锁-三类车道收口实施方案.md');
  dr.resetFallbackLog();
  const resolved = dr.resolveDocsPath(ghost);
  const log = dr.fallbackLog();
  pass('回落必须被记录（不许静默替换）',
    log.length === 1 && log[0].via === 'hist' && resolved !== ghost,
    'log=' + JSON.stringify(log).slice(0, 160));

  /* ---- 三、回落源顺序：已开刀过渡态（待核夹）优先于结案归档 ---- */
  const body = (libSrc.split('function resolveDocsPath')[1] || '').split('function installFsFallback')[0];
  const iRev = body.indexOf('reviewTwin');
  const iHist = body.indexOf('histTwin');
  pass('回落顺序：待核夹（已开刀过渡态）先于归档夹', iRev >= 0 && iHist > iRev, 'review@' + iRev + ' hist@' + iHist);

  /* ---- 四、登记表 ---- */
  let reg = null;
  try { reg = JSON.parse(regRaw); } catch (e) { reg = null; }
  pass('同名双份登记表可解析', !!reg, REG_REL);
  if (!reg) return { ok: false, lines: lines };

  const allowed = Array.isArray(reg.twinAllowed) ? reg.twinAllowed : [];
  const reviewAllowed = Array.isArray(reg.reviewAllowed) ? reg.reviewAllowed : [];
  pass('登记条目数在上限内', allowed.length <= Number(reg.maxEntries || 0),
    '条目 ' + allowed.length + ' > maxEntries ' + reg.maxEntries);
  pass('每条登记都有 base／readBy／note 且非空', allowed.every(function (e) {
    return e && typeof e.base === 'string' && e.base && Array.isArray(e.readBy)
      && typeof e.note === 'string' && e.note.trim().length >= 20;
  }), JSON.stringify(allowed.filter(function (e) { return !e || !e.base || !e.note || String(e.note).trim().length < 20; }).map(function (e) { return e && e.base; })));

  /* 双向核：盘上有几对内容不同的双份，就得登记几条；登记的每一条也必须仍然成立 */
  const disk = divergentTwins();
  const diskBases = disk.map(function (d) { return d.base; }).sort();
  const regBases = allowed.map(function (e) { return e.base; }).sort();
  const unreg = diskBases.filter(function (b) { return regBases.indexOf(b) < 0; });
  const zombie = regBases.filter(function (b) { return diskBases.indexOf(b) < 0; });
  pass('内容不同的同名双份全部登记', unreg.length === 0, unreg.join(' , '));
  pass('登记无僵尸（已不再双份/内容已一致的条目必须销账）', zombie.length === 0, zombie.join(' , '));

  /* 登记里的 readBy 必须与现网引用逐字相符——今天没人读、明天有人读，这条要红 */
  const readByDrift = [];
  allowed.forEach(function (e) {
    if (!e || !e.base) return;
    const now = readersOf(e.base);
    const claim = (e.readBy || []).slice().sort();
    if (now.join(',') !== claim.join(',')) {
      readByDrift.push(e.base + '：登记 [' + claim.join(',') + '] ≠ 现网 [' + now.join(',') + ']');
    }
  });
  pass('登记的 readBy 与现网引用逐字相符', readByDrift.length === 0, readByDrift.join(' ; '));

  /* ---- 五、回落进 -待核文件：现网零命中，一旦出现必须登记 ---- */
  const fb = fallbackReaders();
  const reviewHits = [];
  Object.keys(fb).forEach(function (suite) {
    fb[suite].forEach(function (h) { if (/-待核文件\//.test(h.got)) reviewHits.push(suite + ' -> ' + h.got); });
  });
  const reviewUnreg = reviewHits.filter(function (h) {
    return !reviewAllowed.some(function (r) { return h.indexOf(String((r && r.got) || '\u0000')) >= 0; });
  });
  pass('回落到 -待核文件 的每一处都已登记', reviewUnreg.length === 0, reviewUnreg.join(' ; '));

  /* ---- 六、靠回落读档的套件必须有人管：注册在 run.cjs，或在未注册件登记表里有条目 ---- */
  const regTable = (function () {
    try {
      const j = JSON.parse(read('regression/manifests/local-suite-registry.json'));
      const set = {};
      (j.entries || []).forEach(function (e) { if (e && e.file) set[String(e.file).replace(/\.cjs$/, '')] = true; });
      return set;
    } catch (e) { return {}; }
  })();
  const notRegistered = Object.keys(fb).filter(function (s) {
    if (regTable[s]) return false;
    return !new RegExp("require\\(\\s*'\\./local/" + s + "\\.cjs'\\s*\\)").test(runSrc);
  });
  pass('靠回落读档的套件全部有人管（run.cjs 注册，或在未注册件登记表里）',
    notRegistered.length === 0, notRegistered.join(' , '));

  // 读数的归档地址必须本身存在。按原项目的 Git 对象核对，拒绝同名回落和机器仓散件。
  const { gitAt, historyRoot } = require('../../scripts/lib/tenonrail-project-git.cjs');
  const project = historyRoot(ROOT, [], 'product');
  const performance = JSON.parse(read('regression/manifests/perf-readings.json')).readings;
  const hasSource = rel => typeof rel === 'string' && /^docs\/[^\\\r\n]+\.md$/u.test(rel)
    && !rel.split('/').some(p=>!p || p==='.' || p==='..')
    && gitAt(project, ['cat-file','-t','HEAD:'+rel]).stdout?.trim()==='blob';
  const sources = [...new Set(performance.map(r=>r.source))];
  pass('性能历史读数每条都能在原项目按全路径取回', sources.length>0 && sources.every(hasSource),
    sources.filter(rel=>!hasSource(rel)).join(' , '));
  pass('历史读数不借同名回落', !hasSource('docs/../README.md')
    && !hasSource('docs/归档缺件-指针测试-000000.md'));
  const nFb = Object.keys(fb).length;
  const nHist = Object.keys(fb).reduce(function (a, s) {
    return a + fb[s].filter(function (h) { return !/-待核文件\//.test(h.got); }).length;
  }, 0);
  if (nFb) {
    lines.push('[OK] 现网 ' + nFb + ' 把套件的 ' + nHist + ' 处 docs 引用靠回落才解析到，'
      + '落点全是 docs/历史方案/（结案归档）——它们读的是归档件，不是根上现役稿；'
      + '这是登记在案的事实，不是缺陷。复核：本闸会逐处核回落记录');
  }


  return { ok: ok, lines: lines };
}

module.exports = { name: 'docs-fallback-audit', run: run, timeoutMs: 120000 };
