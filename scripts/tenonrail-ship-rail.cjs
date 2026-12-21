#!/usr/bin/env node
'use strict';
/**
 * 发版三轨（2026-11-24 主人令：账本/废稿/与产品无关的不该挡发版）
 *
 * 病根：`qa_local` 的 `regression-local` 是**聚合门**——clean 跑 630 把，任何一把红就停发版，
 * 不区分「这条红会不会改变发出去的东西 / 会不会改变'怎么验证'的结论」。
 * 2026-11-24 夜 7 条红因里 5 条与产品无关（账本、新件登记、判据面自改），共烧 5 轮。
 *
 * 三轨（由套件 reads 推导，不手点名）：
 *   ship     —— 阻塞发版：读产品面（content/api/includes/mobile/pay/...）；没有 reads 或只声明自身
 *               （不可证 ⇒ 保守算 ship）；以及在 forceShip 名单里的（它们决定「发什么/怎么验」）。
 *   machine  —— 不阻塞发版：只读 scripts/、regression/ 的机器件一致性（仍然挡提交／记债）。
 *   hygiene  —— 不阻塞发版：只读 docs/、账本、废稿（仍然挡提交／记债）。
 *
 * 防「卫生轨变成垃圾桶」：
 *   ① 每条 hygiene/machine 红都记进 `docs/plan-exec/发布记录/ship-hygiene.json`（firstSeen/count）；
 *   ② **老化**：同一条红超过 agingHours（默认 24h）⇒ 自动升回 ship 轨，发版重新挡住；
 *   ③ 判据件 `regression/local/ship-rail.cjs` 钉住：推导规则、forceShip 覆盖关键件、老化在场。
 *
 * 用法：
 *   node scripts/tenonrail-ship-rail.cjs --write            重算并写 regression/manifests/ship-rail.json
 *   node scripts/tenonrail-ship-rail.cjs --check            派生件新鲜？不新鲜＝红（修法 --write）
 *   node scripts/tenonrail-ship-rail.cjs --classify=a,b,c   把红套件分成三轨（外加老化升级）
 *   node scripts/tenonrail-ship-rail.cjs --debt=a,b,c       记账（firstSeen/at/count），供老化用
 *   node scripts/tenonrail-ship-rail.cjs --json             打印派生结果
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
/* 2026-11-28：卫生债账是 gitignored，日常 clean 建 worktree 跑套件时拷不进去。
   与 tenonrail-machine-books/memory 同正路：快照/隔离树里的债账读写回主树（TENONRAIL_CLEAN_GIT_ROOT）。
   主树直跑时 LIVE_ROOT='' ⇒ 全用 ROOT，行为不变。 */
const LIVE_ROOT = process.env.TENONRAIL_CLEAN_GIT_ROOT ? path.resolve(process.env.TENONRAIL_CLEAN_GIT_ROOT) : '';
const DEBT_FILE = path.join(LIVE_ROOT || ROOT, 'docs/plan-exec/发布记录/ship-hygiene.json');
const OUT_REL = 'regression/manifests/ship-rail.json';
const DEBT_REL = 'docs/plan-exec/发布记录/ship-hygiene.json';
const COVERAGE_SELF_DEBT = 'red-prevention-coverage-selfdebt';
const PRODUCT_RE = /^(content|api|includes|mobile|pay|download|share|legal)\//;
const MACHINE_RE = /^(scripts|regression)\//;
const DOCS_RE = /^(docs\/|AGENTS\.md|\.cursor\/)/;

/** 静态读集兜底（2026-11-25 残余①②）：读集记录器抓不到经 helper 间接读的路径时，
    套件读数会是空/极窄，按 reads 分轨会把它误判成 machine（漏放风险）。
    这里从套件源码里扫产品路径字面量，作为**保守的补充读集**：
      - 只有 recorder 完全没读到（reads 为空）时才启用；
      - 扫到产品路径 ⇒ 归 ship（宁可多跑）。
    另记 `suspects`：reads 里没有产品路径但源码里出现产品字面量 ≥3 处的套件——提示读集记录有漏。 */
const PRODUCT_LITERAL_RE = /['"`]((?:content|api|includes|mobile|pay|download|share|legal)\/[^'"`\s]{3,120})['"`]/g;

function suiteSourcePath(name) {
  const bare = String(name).replace(/^local\//, '');
  const p = path.join(ROOT, 'regression', 'local', bare + '.cjs');
  try { if (fs.existsSync(p)) return p; } catch (e) { /* */ }
  return '';
}

function staticProductLiterals(name, product) {
  const p = suiteSourcePath(name);
  if (!p) return [];
  let src = '';
  try { src = fs.readFileSync(p, 'utf8'); } catch (e) { return []; }
  const out = {};
  let m;
  PRODUCT_LITERAL_RE.lastIndex = 0;
  while ((m = PRODUCT_LITERAL_RE.exec(src)) !== null) {
    const rel = m[1].replace(/\\n[\s\S]*$/, '');   /* 有些断言把多行拼进一个字面量 */
    /* 2026-11-25 §2c：夹具假路径（a.js/x.php/zz-fake-）不算产品依赖。
       实测 local/process-watchdog 的三条全是夹具，把夹具当产品读＝suspects 永不清零。 */
    if (!product || !fs.existsSync(path.join(product, rel.replace(/\\/g, path.sep)))) continue;
    out[rel] = 1;
  }
  return Object.keys(out);
}


function derive(manifest) {
  // 机器仓的 content 可能只是联接，隔离克隆没有该联接。与实际运行套件共用所选产品根。
  const product=require('./lib/tenonrail-paths.cjs').projectHome();
  if (!product) throw Error('缺已接管产品根，不能派生三轨表');
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'));
  /* forceShip 允许写短名：exact 命中，或 `…/短名` 后缀命中（套件键有 `local/` 前缀与无前缀两种历史形态）。 */
  const force = {};
  ((manifest && manifest.forceShip) || []).forEach(function (x) {
    const fn = String(x && x.suite ? x.suite : x || '').trim();
    if (!fn) return;
    /* exact 与后缀**都要收**：历史上同名套件既有 `x` 也有 `local/x` 两种键，exact 命中就 return
       会漏掉 `local/x`（2026-11-24 实测：release-red-open 就漏成 hygiene 轨）。 */
    if (Object.prototype.hasOwnProperty.call(labels, fn)) force[fn] = 1;
    Object.keys(labels).forEach(function (k) {
      if (k.length > fn.length && k.slice(-(fn.length + 1)) === '/' + fn) force[k] = 1;
    });
  });
  /* 2026-11-24 夜（自查残余，第二严格轮修正）：machine 轨里「读**验证输入表**」的套件自动升 ship。
     注意**不能**按 `regression/manifests/` 一刀切——那会把读报告/台账的流程套件
     （red-prevention-coverage、tool-registry 等）也抬成 ship，等于又把「与产品无关的红」放回挡版位置。
     只认真正决定「发什么/怎么验」的输入表。 */
  const VERIFY_TABLES = [
    /^regression\/ci-subset\.json$/,
    /^regression\/domains\/path-map\.json$/,
    /^regression\/manifests\/web-hotfiles\.cjs$/,
    /^regression\/manifests\/(quality-|arch-parts|seal-|ship-|apk-|ota-)/,
  ];
  const rail = {};
  const suspects = [];
  /* 2026-11-25 §2c 第三步（准备态）：rail 读数字段可切——默认仍读旧 `reads`，
     只有 TENONRAIL_RAIL_READS=reads2 才采信旁听字段（reads2 ∪ productProbes 判 ship）。
     对比表没核完前不许翻默认值；这个开关只切「读哪个字段」，不关三轨本身。 */
  /* 2026-11-25 §2c 第三步已切：默认改读 reads2（无则退 reads），老口径用 TENONRAIL_RAIL_READS=reads 回退。
     切换前已核：三字段入账 728/350/20、suspects 8→0、翻轨 3 把逐个有理由、危险降轨 0。 */
  const READ_FIELD = String(process.env.TENONRAIL_RAIL_READS || 'reads2') === 'reads' ? 'reads' : 'reads2';
  const NEW_RAIL = READ_FIELD === 'reads2';
  Object.keys(labels).forEach(function (n) {
    const e = labels[n] || {};
    const rawReads = (e[READ_FIELD] || e.reads || []);
    const declared = String(e.line || '').trim();
    /* 新口径：productProbes 命中产品路径 ⇒ ship（旁听证据，不进 reads）；
       generated 也是产品侧读，同样升 ship。旧口径完全忽略这两个字段。 */
    const probeShip = NEW_RAIL && ((e.productProbes || []).some(function (x) { return PRODUCT_RE.test(x); })
      || (e.generated || []).length > 0);
    /* 读集为空（记录器没抓到）时用静态产品字面量兜底：扫到产品路径 ⇒ 保守归 ship。 */
    const stat = rawReads.length ? [] : staticProductLiterals(n,product);
    const reads = rawReads.length ? rawReads : stat;
    const selfOnly = reads.length === 1 && reads[0] === 'regression/local/' + n + '.cjs';
    let r;
    if (declared === 'product') r = 'ship';
    else if (declared === 'machine') r = 'machine';
    else if (declared === 'hygiene') r = 'hygiene';
    else if (probeShip) r = 'ship';
    else if (!reads.length || selfOnly) r = 'ship';
    else if (reads.some(function (x) { return PRODUCT_RE.test(x); })) r = 'ship';
    else if (reads.every(function (x) { return DOCS_RE.test(x); })) r = 'hygiene';
    else if (reads.every(function (x) { return MACHINE_RE.test(x) || DOCS_RE.test(x); })) r = 'machine';
    else r = 'ship';
    /* 2026-11-25（主人令：发版就是 ship 链，机器和产品分开算，否则是过度审查）：
       显式申报 `line` 是**决定**，粗粒度启发式（读表升级／可疑读集）不许再把它推翻；
       只有 `forceShip`（决定发什么/怎么验的关键件）仍压在它上面。
       起因：unregistered-suite-gate 已被申报 machine，却因为「读过 ci-subset」又被抬回 ship，
       于是它的账务红（14 件存量套件例外到期）挡住整轮发版——典型的过度审查。 */
    const explicit = declared === 'product' || declared === 'machine' || declared === 'hygiene';
    if (!explicit && r === 'machine' && reads.some(function (x) { return VERIFY_TABLES.some(function (re) { return re.test(x); }); })) r = 'ship';
    if (force[n]) r = 'ship';
    /* 读集可疑：读数里没有产品路径，但源码里产品字面量 ≥3 处 ⇒ 记录器漏读。
       这类一律保守归 ship（多跑一轮换不漏放），并列进 suspects 供判据盯着。
       2026-11-25：清账机已给 46 把宽读者标了 `line`（实录依据比静态扫强），有 line 的不再进 suspects。 */
    if (!declared && !probeShip && r !== 'ship' && rawReads.length && !rawReads.some(function (x) { return PRODUCT_RE.test(x); })) {
      const lits = staticProductLiterals(n,product);
      if (lits.length >= 3) { r = 'ship'; suspects.push({ suite: n, literals: lits.length }); }
    }
    rail[n] = r;
  });
  lastSuspects = suspects;
  return rail;
}

let lastSuspects = [];
function suspects() { return lastSuspects.slice(); }

function counts(rail) {
  const c = { ship: 0, machine: 0, hygiene: 0 };
  Object.keys(rail).forEach(function (k) { c[rail[k]] = (c[rail[k]] || 0) + 1; });
  return c;
}

function readDebt(file = DEBT_FILE) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || (value.items && (typeof value.items !== 'object' || Array.isArray(value.items)))) {
      throw new Error('发布卫生债账格式无效');
    }
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return { items: {} };
    throw error;
  }
}

function writeDebt(d, file = DEBT_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = JSON.stringify(d, null, 2) + '\n';
  if (file === DEBT_FILE) require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
  fs.writeFileSync(file, text, 'utf8');
  if (file !== DEBT_FILE) return;
  /* 2026-11-27：ship-hygiene 取消 git 跟踪后，未来版本不再进 git ⇒ 变更留痕进账本馆。
     只记指纹/时间/摘要不记全文（册 coverage-log），追溯走 books.query 不靠 git。
     失败不挡记债（账已写盘是主事实）。 */
  try {
    const books = require('./lib/tenonrail-machine-books.cjs');
    const head = require('child_process').execFileSync('git', ['rev-parse', '--short', 'HEAD'],
      { cwd: ROOT, encoding: 'utf8' }).trim();
    books.append('coverage-log', {
      kind: '变更', ledger: DEBT_REL, fingerprint: books.fpOf(text), head: head,
      at: new Date().toISOString(),
      summary: '债条目 ' + Object.keys(d.items || {}).length + ' 条',
      raw: { ledger: DEBT_REL, fingerprint: books.fpOf(text), head: head, summary: '债条目 ' + Object.keys(d.items || {}).length + ' 条' }
    });
  } catch (eHistory) { /* 变更日志失败不挡债账主写入 */ }
}

/** 记债：firstSeen 不重置，count 累加；返回老化升级的套件名。 */
function recordDebt(names, agingHours, file = DEBT_FILE) {
  if (!names.length) return [];
  const d = readDebt(file);
  d.items = d.items || {};
  const now = new Date();
  const aged = [];
  names.forEach(function (n) {
    const cur = d.items[n] || {};
    const first = cur.firstSeen ? Date.parse(cur.firstSeen) : now.getTime();
    const bare = String(n).replace(/^local\//, '').replace(/\.cjs$/, '');
    // 覆盖检查自身的账项用已登记的结构类；实际失败断言仍逐条归类。
    const debtClass = bare === 'red-prevention-coverage' ? COVERAGE_SELF_DEBT : '';
    d.items[n] = {
      firstSeen: new Date(first).toISOString(),
      lastSeen: now.toISOString(),
      count: (cur.count || 0) + 1,
      class: cur.class || debtClass,
    };
    if (agingHours > 0 && (now.getTime() - first) > agingHours * 3600 * 1000) aged.push(n);
  });
  d.at = now.toISOString();
  writeDebt(d, file);
  return aged;
}

/** 只用新一轮的实际执行名单销账，保留复用证据和并发新记的红。 */
function settleVerifiedDebt(report, file = DEBT_FILE) {
  const started = Date.parse(report?.startedAt);
  const ended = Date.parse(report?.at);
  if (report?.executionProof !== 1 || !Array.isArray(report.executed)
      || !Array.isArray(report.fail) || !Array.isArray(report.incompleteChunks)
      || report.incompleteChunks.length || !Number.isFinite(started) || !(ended >= started)) return [];

  const bare = name => String(name).replace(/^local\//, '').replace(/\.cjs$/, '');
  const ran = new Set(report.executed.map(bare));
  const failed = new Set(report.fail.map(bare));
  const debt = readDebt(file);
  const cleared = [];
  for (const [name, entry] of Object.entries(debt.items || {})) {
    if (ran.has(bare(name)) && !failed.has(bare(name))
        && Date.parse(entry?.lastSeen) <= started) {
      delete debt.items[name];
      cleared.push(name);
    }
  }
  if (cleared.length) {
    debt.at = new Date().toISOString();
    writeDebt(debt, file);
  }
  return cleared;
}

/** 卫生债里**没挂防红类**的条目（软轨红不许绕过「红必配防红」）。 */
function unclassifiedDebt() {
  const d = readDebt();
  return Object.keys(d.items || {}).filter(function (n) {
    const it = d.items[n] || {};
    return !String(it.class || '').trim();
  });
}

/** 卫生债里**超期**的条目（老化必须是硬判据：不靠它再次复发才触发）。 */
function staleDebt(manifest) {
  const d = readDebt();
  const limit = agingHours(manifest) * 3600 * 1000;
  const now = Date.now();
  return Object.keys(d.items || {}).filter(function (n) {
    const first = Date.parse(String((d.items[n] || {}).firstSeen || ''));
    return Number.isFinite(first) && (now - first) > limit;
  });
}

/** 给一条卫生债挂上防红类（ack 之后由会话执行；缺类时判据红）。 */
function setDebtClass(name, cls) {
  const d = readDebt();
  d.items = d.items || {};
  if (!d.items[name]) d.items[name] = { firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString(), count: 1 };
  d.items[name].class = String(cls || '');
  d.at = new Date().toISOString();
  writeDebt(d);
  return d.items[name];
}

function agingHours(manifest) {
  const h = manifest && Number(manifest.agingHours);
  return Number.isFinite(h) && h > 0 ? h : 24;
}

function classify(names, manifest) {
  const rail = (manifest && manifest.rail) || derive(manifest);
  const out = { ship: [], machine: [], hygiene: [] };
  names.forEach(function (n) {
    /* 2026-11-24 夜（自查残余）：套件名有两种历史形态（`x` / `local/x`），rail 键也两种都有。
       精确命中失败时按「去前缀 / 加前缀」再试，避免裸名被默认判成 ship（过度阻塞）。 */
    const bare = String(n).replace(/^local\//, '');
    const forms = [n, bare, 'local/' + bare];
    let r = 'ship';
    for (let i = 0; i < forms.length; i++) {
      if (rail[forms[i]]) { r = rail[forms[i]]; break; }
    }
    out[r].push(n);
  });
  return out;
}

/** 判红：分轨 + 记债 + 老化升级。返回 {ship, machine, hygiene, soft, aged}。 */
function judge(names, manifest, options = {}) {
  const out = classify(names, manifest);
  const soft = out.machine.concat(out.hygiene);
  const aged = recordDebt(soft, agingHours(manifest), options.debtFile);
  aged.forEach(function (n) {
    const i = out.machine.indexOf(n); if (i >= 0) out.machine.splice(i, 1);
    const j = out.hygiene.indexOf(n); if (j >= 0) out.hygiene.splice(j, 1);
    out.ship.push(n);
  });
  out.aged = aged;
  out.soft = out.machine.concat(out.hygiene);
  return out;
}

function writePlan(manifest) {
  const base = manifest || {};
  const rail = derive(base);
  const countsNow = counts(rail);
  const contentChanged = JSON.stringify(base.rail || {}) !== JSON.stringify(rail)
    || JSON.stringify(base.counts || {}) !== JSON.stringify(countsNow)
    || base.agingHours !== agingHours(base);
  return { changed: contentChanged, payload: {
    at: require('./lib/tenonrail-derived-pen.cjs').stableAt(OUT_REL, contentChanged),
    note: '派生件：由 scripts/tenonrail-ship-rail.cjs --write 生成；推导规则＝读产品面/不可证⇒ship，只读机器件⇒machine，只读文档账本⇒hygiene；forceShip 可点名升回 ship',
    agingHours: agingHours(base),
    forceShip: base.forceShip || [],
    counts: countsNow,
    rail,
  } };
}

function main() {
  const argv = process.argv.slice(2);
  const manifest = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, OUT_REL), 'utf8')); } catch (e) { return null; }
  })();
  if (!argv.length || argv.indexOf('--help') >= 0) {
    console.log('用法：node scripts/tenonrail-ship-rail.cjs [--write|--check|--json]');
    console.log('      --classify=a,b        把红套件分轨（含记债与老化升级）');
    console.log('      --debt=a,b            只记债（firstSeen/count）');
    console.log('      --set-class=<件>=<类>  给卫生债挂防红类（红必配防红，软轨红同样适用）');
    return 0;
  }
  const argOf = function (k) {
    const hit = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
    return hit ? hit.slice(k.length + 3) : '';
  };
  if (argv.indexOf('--write') >= 0) {
    const pen = require('./lib/tenonrail-derived-pen.cjs');
    const { payload } = writePlan(manifest);
    const wr = pen.writeIfChanged(OUT_REL, payload);
    console.log('[ship-rail] 已重生成：ship ' + payload.counts.ship + ' / machine ' + payload.counts.machine
      + ' / hygiene ' + payload.counts.hygiene + (wr.changed ? '' : '（内容未变，at 保持，幂等）'));
    return 0;
  }
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify({ counts: counts(derive(manifest)), sample: classify(Object.keys(derive(manifest)).slice(0, 0), manifest) }, null, 2) + '\n');
    return 0;
  }
  if (argOf('classify')) {
    const names = argOf('classify').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    const out = classify(names, manifest);
    const aged = recordDebt(out.machine.concat(out.hygiene), agingHours(manifest));
    /* 老化：超过 agingHours 的同一条红升回 ship 轨（垃圾桶上限） */
    aged.forEach(function (n) {
      const i = out.machine.indexOf(n);
      if (i >= 0) out.machine.splice(i, 1);
      const j = out.hygiene.indexOf(n);
      if (j >= 0) out.hygiene.splice(j, 1);
      out.ship.push(n);
    });
    out.aged = aged;
    process.stdout.write(JSON.stringify(out) + '\n');
    return out.ship.length ? 0 : 0;
  }
  if (argOf('set-line')) {
    /* 2026-11-25（主人令：机器和产品分开算）：给套件**显式申报**轨道，并写明理由。
       优先级：forceShip（决定发什么/怎么验的关键件）> line 申报 > 读集推导。
       申报写进 regression/suite-labels.json 的 `line`/`lineWhy`，之后 --write 重生成即生效。 */
    const pair = argOf('set-line').split('=');
    if (pair.length < 2 || ['product', 'machine', 'hygiene'].indexOf(pair[1].trim()) < 0) {
      console.error('[ship-rail] 用法 --set-line=<套件>=machine|hygiene|product --why="…"'); return 2;
    }
    const why = String(argOf('why') || '').trim();
    if (why.length < 8) { console.error('[ship-rail] 拒绝：--why 必填且至少 8 字（申报要能自证）'); return 2; }
    const rel = path.join(ROOT, 'regression', 'suite-labels.json');
    const before = fs.readFileSync(rel, 'utf8');
    const db = JSON.parse(before);
    const table = db.suites || db;
    const name = pair[0].trim().replace(/^local\//, '');
    const key = Object.keys(table).filter(function (k) { return k === name || k === 'local/' + name; })[0];
    if (!key) { console.error('[ship-rail] 拒绝：labels 里没有这件 ' + name + '（先跑一次 clean 让它有标签）'); return 2; }
    table[key].line = pair[1].trim();
    table[key].lineWhy = why;
    const next = JSON.stringify(db, null, 2).replace(/\n/g,before.includes('\r\n')?'\r\n':'\n') + (before.endsWith('\r\n')?'\r\n':before.endsWith('\n')?'\n':'');
    // 标签及派生件都由分轨机受控写入，沿用机器只读保护和回读凭据。
    require('./lib/tenonrail-ro-guard.cjs').install(module,__filename);
    const ledger = require('./lib/tenonrail-machine-ledger.cjs');
    const writeLabels = (expected, value) => {
      if (fs.readFileSync(rel,'utf8')!==expected) throw Error('标签已有并行改动');
      fs.writeFileSync(rel,value,'utf8');
      if (fs.readFileSync(rel,'utf8')!==value) throw Error('标签回读不一致');
      const row=ledger.record(ROOT,'apply','regression/suite-labels.json',{machine:'tenonrail-ship-rail',why:'tenonrail-ship-rail',lineWhy:why});
      if (row?.hash!==ledger.hashOfText(value)) throw Error('标签凭据不符');
    };
    if (next!==before) {
      try { writeLabels(before,next); }
      catch (error) {
        if (fs.readFileSync(rel,'utf8')===next) writeLabels(next,before);
        throw error;
      }
    }
    console.log('[ship-rail] 已申报：' + name + ' → ' + table[key].line + '（' + why.slice(0, 60) + '）');
    /* 2026-11-27 主人令「工具主动完成工作，不指路」：申报改了 labels（源），
       派生表 ship-rail.json 立刻重生成——工具自己做，不再让人记着跑 --write。
       重生成幂等、可重算，是机械动作；失败如实报红。 */
    const cp = require('child_process');
    const w = cp.spawnSync(process.execPath, [path.join(__dirname, 'tenonrail-ship-rail.cjs'), '--write'], {
      cwd: ROOT, encoding: 'utf8', timeout: 120000,
    });
    if (w.status !== 0) {
      if (next!==before) writeLabels(next,before);
      console.error('[ship-rail] 自动重生成失败，已还原本次申报：' + String((w && w.stderr) || '').slice(-160));
      return 1;
    }
    console.log('[ship-rail] 已自动重生成派生表（源申报已同步入表）');
    return 0;
  }
  if (argOf('set-class')) {
    /* --set-class=<套件>=<防红类>：给卫生债挂类（「红必配防红」对软轨红同样成立）。 */
    const pair = argOf('set-class').split('=');
    if (pair.length < 2) { console.error('[ship-rail] 用法 --set-class=<套件>=<防红类>'); return 2; }
    const it = setDebtClass(pair[0].trim(), pair[1].trim());
    console.log('[ship-rail] 已挂类：' + pair[0] + ' → ' + it.class);
    return 0;
  }
  if (argOf('debt')) {
    const names = argOf('debt').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    const aged = recordDebt(names, agingHours(manifest));
    console.log('[ship-rail] 记债 ' + names.length + ' 条；老化升级 ' + aged.length + ' 条');
    return 0;
  }
  /* 默认/--check：派生件新鲜度 + 约束 */
  if (!manifest) { console.error('[ship-rail] 红：派生件不存在 → node scripts/tenonrail-ship-rail.cjs --write'); return 1; }  const fresh = derive(manifest);
  const prior=manifest.rail || {};
  const diffs = [...new Set([...Object.keys(fresh),...Object.keys(prior)])].filter(k=>prior[k]!==fresh[k]);
  if (JSON.stringify(manifest.counts)!==JSON.stringify(counts(fresh))) diffs.push('counts');
  if (diffs.length) {
    console.error('[ship-rail] 红：派生件不新鲜（' + diffs.length + ' 个套件轨道变了，例：' + diffs.slice(0, 5).join(',') + '）');
    console.error('  唯一修法：node scripts/tenonrail-ship-rail.cjs --write');
    return 1;
  }
  const hy = Object.keys(fresh).filter(function (k) { return fresh[k] === 'hygiene'; });
  const badHy = hy.filter(function (n) {
    const reads = (JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'))[n] || {}).reads || [];
    return reads.some(function (x) { return PRODUCT_RE.test(x); });
  });
  if (badHy.length) {
    console.error('[ship-rail] 红：卫生轨里有读产品件的套件（会漏真红）：' + badHy.join(','));
    return 1;
  }
  console.log('[ship-rail] 绿：ship ' + counts(fresh).ship + ' / machine ' + counts(fresh).machine + ' / hygiene ' + counts(fresh).hygiene
    + '；老化 ' + agingHours(manifest) + 'h');
  return 0;
}

module.exports = { writePlan, derive: derive, classify: classify, judge: judge, recordDebt: recordDebt, settleVerifiedDebt, agingHours: agingHours, unclassifiedDebt: unclassifiedDebt, staleDebt: staleDebt, setDebtClass: setDebtClass, suspects: suspects, OUT_REL: OUT_REL, DEBT_REL: DEBT_REL, DEBT_FILE: DEBT_FILE };
if (require.main === module) process.exit(main());
