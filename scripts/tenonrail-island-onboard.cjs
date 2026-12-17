#!/usr/bin/env node
'use strict';
/**
 * 岛接入自检（2026-11-12 第 5 座岛之后加）
 *
 * 为什么要有它：加一座岛要往 **六个地方** 各登记一行，而每一个登记都住在不同的工具里：
 *   域映射 path-map / 契约 contracts.json / VIP 产物登记 / version-lists 基线 /
 *   套件 reads / 反证册。
 * 漏一个的代价是「全量 clean 跑 9 分钟，最后红一条」，然后重跑。第 5 座岛就吃了三轮（27 分钟）。
 *
 * 这里把六件事收成一次秒级检查，并且分开两类：
 *   **记账**（机器能确定的）→ `--write` 直接补；
 *   **判断**（只有人知道归哪个域、该挂哪把套件）→ 只报，并写明「改哪个文件、加什么」。
 *
 * 用法：
 *   node scripts/tenonrail-island-onboard.cjs            # 只检查（ship-ready 前置用这个）
 *   node scripts/tenonrail-island-onboard.cjs --write    # 自动补记账类并由入库机点名收口
 *   node scripts/tenonrail-island-onboard.cjs --json
 *   node scripts/tenonrail-island-onboard.cjs --self-check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
function islandSource() { return require('../regression/lib/product-root.cjs').productRoot(ROOT); }
function islandDir() { return path.join(islandSource(), 'content', 'js', 'vue-islands'); }
const PATH_MAP = path.join(ROOT, 'regression', 'domains', 'path-map.json');
const VIP = path.join(ROOT, 'regression', 'local', 'vip-pay-free-strip.cjs');
const BASELINE = path.join(ROOT, 'scripts', 'data', 'version-lists-baseline.json');
const LABELS = path.join(ROOT, 'regression', 'suite-labels.json');
/* 2026-12-10 主人令（反证件要读得到）：拆家后 `docs/wip/_int` 在**产品仓**（<PROJECT_HOME>），
   机器仓/发版快照里没有它。旧写法只认 ROOT ⇒ 11 座岛全被判「缺反证件」（盘上其实都在产品仓，
   实测 11 份）。正路：机器仓有就用机器仓，没有回落产品仓（读写同一条路）。 */
function intDir() {
  const candidates = [path.join(ROOT, 'docs', 'wip', '_int')];
  try {
    const h = require('./lib/tenonrail-paths.cjs').projectHome();
    if (h) candidates.push(path.join(h, 'docs', 'wip', '_int'));
  } catch (eHome) { /* 回落机器仓 */ }
  for (const d of candidates) {
    try { if (fs.existsSync(d)) return d; } catch (eEx) { /* 下一个 */ }
  }
  return candidates[0];
}
function ledgerPath() { return path.join(intDir(), '_counterproof-ledger.json'); }
const ONBOARD_BASE = path.join(ROOT, 'regression', 'manifests', 'island-onboard-baseline.json');

const rel = function (abs) { return path.relative(ROOT, abs).replace(/\\/g, '/'); };
function readText(abs, plan) {
  if (plan && plan.has(abs)) return plan.get(abs).next;
  try { return fs.readFileSync(abs, 'utf8'); } catch (_) { return ''; }
}
function readJson(abs, plan) {
  try { return JSON.parse(readText(abs, plan)); } catch (_) { return null; }
}

function stageReceipt(plan, file, next) {
  const previous = plan.get(file);
  plan.set(file, { before: previous ? previous.before : fs.readFileSync(file, 'utf8'), next });
}

function applyOnboardReceipts(plan) {
  for (const [file, row] of plan) {
    if (fs.readFileSync(file, 'utf8') !== row.before) throw new Error('岛接入台账已变动：' + rel(file));
  }
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const attempted = [];
  try {
    for (const [file, row] of plan) {
      if (fs.readFileSync(file, 'utf8') !== row.before) throw new Error('岛接入台账刚被其他操作改动：' + rel(file));
      attempted.push([file, row]);
      fs.writeFileSync(file, row.next, 'utf8');
      const written = ledger.record(ROOT, 'apply', rel(file), { machine: 'tenonrail-island-onboard', why: 'tenonrail-island-onboard' });
      if (!written || written.hash !== ledger.hashOfFile(ROOT, rel(file))) throw new Error('岛接入凭据缺失：' + rel(file));
    }
  } catch (error) {
    const pending = [];
    for (const [file, row] of attempted.reverse()) {
      try {
        const current = fs.readFileSync(file, 'utf8');
        if (current === row.next) {
          fs.writeFileSync(file, row.before, 'utf8');
          const restored = ledger.record(ROOT, 'apply', rel(file),
            { machine: 'tenonrail-island-onboard', why: 'island-onboard-rollback' });
          if (!restored || restored.hash !== ledger.hashOfFile(ROOT, rel(file))) pending.push(rel(file));
        } else if (current !== row.before) pending.push(rel(file));
      } catch (_) { pending.push(rel(file)); }
    }
    throw new Error(error.message + (pending.length ? '；以下路径待核：' + pending.join('、') : '；已恢复原台账'));
  }
}

function producerIntakeArgs(files) {
  const title = '产生端入库：' + files[0] + (files.length > 1 ? ' 等 ' + files.length + ' 件' : '');
  return ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit']
    .concat(files.map(function (file) { return '--file=' + file; }))
    .concat(['--message=' + title, '--wait-producer', '--apply']);
}

function runProducerIntake(root, files, spawnImpl) {
  const named = Array.from(new Set(files || [])).sort();
  if (!named.length) return { ok: true, files: [], status: 0, stdout: '', stderr: '' };
  const run = spawnImpl || require('child_process').spawnSync;
  const result = run(process.execPath, producerIntakeArgs(named), {
    cwd: root,
    env: gitTargetEnv(),
    encoding: 'utf8',
    timeout: 600000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return {
    ok: result.status === 0,
    files: named,
    status: result.status == null ? 1 : result.status,
    stdout: String(result.stdout || ''),
    stderr: String(result.stderr || ''),
  };
}

// 正常岛接入在主仓；隔离演练在传入的 root。Git 的索引、入库子进程与回读均属于该仓，不借用调用方的快照或索引。
const {gitTargetEnv, gitAt} = require('./lib/tenonrail-project-git.cjs');

function atHead(root, file, text) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const head = gitAt(root, ['rev-parse','--verify','HEAD:' + rel]);
  if (head.status !== 0) return false;
  const expected = gitAt(root, ['hash-object','--stdin','--path=' + rel], text);
  return expected.status === 0 && head.stdout.trim() === expected.stdout.trim();
}

function rollbackUnsealedPlan(root, plan, record) {
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const recordWrite = record || ledger.record;
  const restored = [];
  const pending = [];
  Array.from(plan.entries()).reverse().forEach(function (entry) {
    const file = entry[0];
    const row = entry[1];
    const relative = path.relative(root, file).replace(/\\/g, '/');
    try {
      const current = fs.readFileSync(file, 'utf8');
      if (current === row.before) return;
      if (current !== row.next) { pending.push(relative); return; }
      if (atHead(root, file, row.next)) return;
      if (!atHead(root, file, row.before)) { pending.push(relative); return; }
      fs.writeFileSync(file, row.before, 'utf8');
      const receipt = recordWrite(root, 'apply', relative,
        { machine: 'tenonrail-island-onboard', why: 'island-onboard-intake-rollback' });
      if (!receipt || receipt.hash !== ledger.hashOfFile(root, relative)) { pending.push(relative); return; }
      restored.push(relative);
    } catch (_) { pending.push(relative); }
  });
  return { restored: restored, pending: pending };
}

function selfCheck() {
  return require('../regression/local/version-lists-recursion.cjs').checkIslandIntake({
    runProducerIntake, gitAt, atHead, rollbackUnsealedPlan,
  });
}

/* 已知接受缺口（存量岛的历史债）。新岛若也进这张表，必须写 why —— 别把基线当垃圾桶。 */
function acceptedFor(isl, item) {
  const b = readJson(ONBOARD_BASE);
  if (!b || !Array.isArray(b.accepted)) return null;
  return b.accepted.filter(function (x) { return x.island === isl.dist && x.item === item; })[0] || null;
}

/* ---------------- 扫盘：有哪些岛 ---------------- */
function islands() {
  let files = [];
  try { files = fs.readdirSync(islandDir()); } catch (e) { return []; }
  return files.filter(function (f) { return /-island\.js$/.test(f); }).sort().map(function (f) {
    const base = f.replace(/-island\.js$/, '');
    const trio = ['-bridge.js', '-host.js', '-island.js'].map(function (suf) { return base + suf; })
      .filter(function (x) { return fs.existsSync(path.join(islandDir(), x)); });
    return {
      base: base,
      dist: f,
      host: base + '-host.js',
      files: trio,
      abs: trio.map(function (x) { return path.join(islandDir(), x); }),
    };
  });
}

/* ---------------- 1. 域映射（判断类，只报） ---------------- */
function checkPathMap(isl, map) {
  if (!map || !Array.isArray(map.domains)) return { level: 'judge', msg: 'path-map 读不到' };
  let exact = null;
  let prefix = null;
  map.domains.forEach(function (d) {
    (d.paths || []).forEach(function (p) {
      const norm = String(p).replace(/\\/g, '/');
      if (norm.endsWith('/')) {
        if (!prefix && (('content/js/vue-islands/' + isl.dist).indexOf(norm) === 0)) prefix = { domain: d.id, p: norm };
      } else if (norm === 'content/js/vue-islands/' + isl.dist) {
        exact = { domain: d.id, p: norm };
      }
    });
  });
  if (exact) return { level: 'ok', msg: '→ ' + exact.domain };
  if (prefix) {
    /* 前缀兜住**可能是对的**：关于/联系/设置三座岛服务的页面本就在 profile 域，
       加精确条目反而是多此一举。错的只有「服务 home/square 这类业务域却落在 profile」，
       那种错会以跨域边数异常上升的形式暴露（首页、发现两刀都是 +1，一眼能看出）。
       所以这里只提示，不判红。 */
    return {
      level: 'warn',
      msg: '落在「' + prefix.p + '」前缀（' + prefix.domain + ' 域）—— 若它服务的是业务域，应加精确条目',
      hint: 'regression/domains/path-map.json → 业务域的 paths 加 content/js/vue-islands/' + isl.dist,
    };
  }
  return {
    level: 'judge',
    msg: '没有任何条目（会被算成未映射）',
    hint: 'regression/domains/path-map.json → 加精确条目到它服务的业务域',
  };
}

/* ---------------- 2. 契约（判断类，只报） ---------------- */
/* 2026-11-12：原来只有符号名，无法判断「这条依赖是不是跨域」。
   于是 settings-main-host 读同域的 SdyIslandHost 也被要求写进 profile/contracts.json，
   而 contract-registry 的僵尸判据立刻报「图上无此跨域边」——两边互相打脸。
   contracts.json 的语义只有一条：**跨域**符号依赖才登记。所以这里补 writer，
   同域的直接放过（域内依赖由 dep-graph 环/SCC 管，不进契约表）。 */
const KNOWN_CROSS = [
  { symbol: 'SdyIslandHost', writer: 'content/js/vue-islands/island-host.js' },
  { symbol: 'TenonRailCrashLog', writer: 'content/js/tenonrailCrashLog.js' },
  { symbol: 'SdyStateWrite', writer: 'content/js/tenonrailStateWrite.js' },
  /* 下面几个是多 writer 或未核定 writer 的符号：writer 留空＝按跨域处理（宁可要求登记，不可漏） */
  { symbol: 'TENONRAIL_SERVER_BOOT', writer: '' },
  { symbol: 'SdyVipGate', writer: '' },
  { symbol: 'SdyFetchLane', writer: '' },
  { symbol: 'SdyOverlayStack', writer: '' },
];

/* 最长前缀匹配：文件的域（与 qa 侧 domainsFor 同口径，够用即可） */
function domainOfFile(map, rel) {
  const target = String(rel || '').replace(/\\/g, '/');
  let best = '';
  let bestLen = -1;
  if (!map || !Array.isArray(map.domains)) return '';
  map.domains.forEach(function (d) {
    (d.paths || []).forEach(function (p) {
      const pre = String(p).replace(/\\/g, '/');
      if (target.indexOf(pre) === 0 && pre.length > bestLen) {
        bestLen = pre.length;
        best = d.id;
      }
    });
  });
  return best;
}

function checkContracts(isl) {
  const hostSrc = readText(path.join(islandDir(), isl.host));
  if (!hostSrc) return { level: 'skip', msg: '无宿主' };
  const used = KNOWN_CROSS.filter(function (e) {
    return hostSrc.indexOf(e.symbol + '.') >= 0 || hostSrc.indexOf(e.symbol + ' ') >= 0;
  });
  if (!used.length) return { level: 'ok', msg: '宿主无已知跨域符号' };

  /* 找出这个岛落在哪个域（用产物文件的域映射结果），再看那个域的 contracts.json 有没有登记 */
  const map = readJson(PATH_MAP);
  let domain = null;
  if (map) {
    map.domains.forEach(function (d) {
      (d.paths || []).forEach(function (p) {
        if (String(p).replace(/\\/g, '/') === 'content/js/vue-islands/' + isl.dist) domain = d.id;
      });
    });
  }
  if (!domain) return { level: 'skip', msg: '宿主读 ' + used.map(function (e) { return e.symbol; }).join(',') + '；域未核定（前缀兜住即可，跨域边由 dep-graph 看）' };

  /* 同域依赖不是契约：域内耦合由 dep-graph 的环/SCC 负责 */
  const cross = used.filter(function (e) {
    if (!e.writer) return true;
    return domainOfFile(map, e.writer) !== domain;
  });
  if (!cross.length) {
    return { level: 'ok', msg: domain + ' 域内依赖（' + used.map(function (e) { return e.symbol; }).join(',') + '），不占契约表' };
  }

  const cf = path.join(ROOT, 'regression', 'domains', domain, 'contracts.json');
  const c = readJson(cf);
  if (!c) return { level: 'judge', msg: '宿主读 ' + cross.map(function (e) { return e.symbol; }).join(',') + '；' + domain + '/contracts.json 读不到' };
  const inbound = c.inbound || [];
  const missing = cross.filter(function (e) {
    return !inbound.some(function (x) {
      return x.symbol === e.symbol && String(x.reader || '').endsWith('js/vue-islands/' + isl.host);
    });
  }).map(function (e) { return e.symbol; });
  if (!missing.length) return { level: 'ok', msg: domain + ' 域已登记（' + cross.map(function (e) { return e.symbol; }).join(',') + '）' };
  return {
    level: 'judge',
    msg: domain + ' 域缺登记：' + missing.join(','),
    hint: 'regression/domains/' + domain + '/contracts.json → inbound 加 {"symbol":"' + missing[0]
      + '","writer":"<写入方路径>","reader":"content/js/vue-islands/' + isl.host + '"}',
  };
}

/* ---------------- 3. VIP 产物登记（记账类，可自动补） ---------------- */
function checkVip(isl, plan) {
  const distSrc = readText(path.join(islandDir(), isl.dist));
  if (distSrc.indexOf('is-vip') < 0) return { level: 'skip', msg: '产物无 is-vip，无需登记' };
  const src = readText(VIP, plan);
  const needle = "'content/js/vue-islands/" + isl.dist + "'";
  if (src.indexOf(needle) >= 0) return { level: 'ok', msg: '已登记为构建产物' };
  if (!plan) {
    return {
      level: 'fixable',
      msg: '产物含 is-vip 但未登记（会被判成「免费域出现付费字样」）',
      hint: 'node scripts/tenonrail-island-onboard.cjs --write（自动加进 vip-pay-free-strip 的 BUILD_ARTIFACTS）',
    };
  }
  const at = src.indexOf('var BUILD_ARTIFACTS = [');
  if (at < 0) return { level: 'judge', msg: 'BUILD_ARTIFACTS 定位失败，需人工加 ' + needle };
  const lineEnd = src.indexOf('\n', at) + 1;
  const ins = "  " + needle + ", /* " + isl.dist + "：卡片 class 需与老渲染器一致，构建产物 */\n";
  const out = src.slice(0, lineEnd) + ins + src.slice(lineEnd);
  stageReceipt(plan, VIP, out);
  return { level: 'healed', msg: '已自动登记为构建产物' };
}

/* ---------------- 4. version-lists 基线（记账类，可自动补） ---------------- */
function firstScreenFiles() {
  const out = {};
  const man = readText(path.join(islandSource(), 'content', 'version-lists', 'manifest.php'));
  const lists = man.match(/'js-\d+-[a-z-]+\.php'/g) || [];
  lists.forEach(function (q) {
    const src = readText(path.join(islandSource(), 'content', 'version-lists', q.slice(1, -1)));
    (src.match(/'([^']+\.js)'/g) || []).forEach(function (s) { out[s.slice(1, -1)] = 1; });
  });
  return out;
}
function checkVersionLists(isl, inList, plan) {
  const need = isl.files.map(function (f) { return 'js/vue-islands/' + f; });
  const unlisted = need.filter(function (p) { return !inList[p]; });
  if (!unlisted.length) return { level: 'ok', msg: '全部在清单里（' + need.length + ' 件）' };
  const base = readJson(BASELINE, plan);
  if (!base || !Array.isArray(base.unregistered)) return { level: 'judge', msg: 'version-lists 基线读不到' };
  const missing = unlisted.filter(function (p) { return base.unregistered.indexOf(p) < 0; });
  if (!missing.length) return { level: 'ok', msg: unlisted.length + ' 件按需注入、已在基线登记' };
  if (!plan) {
    return {
      level: 'fixable',
      msg: '不在清单又未进基线：' + missing.join(', '),
      hint: 'node scripts/tenonrail-island-onboard.cjs --write（自动加进 version-lists 基线的 unregistered）',
    };
  }
  missing.forEach(function (p) { base.unregistered.push(p); });
  base.unregistered = Array.from(new Set(base.unregistered)).sort();
  stageReceipt(plan, BASELINE, JSON.stringify(base, null, 2) + '\n');
  return { level: 'healed', msg: '已自动登记 ' + missing.length + ' 件到基线 unregistered' };
}

/* ---------------- 5. reads 覆盖（判断类，只报） ---------------- */
function checkReads(isl) {
  const labels = readJson(LABELS);
  if (!labels) return { level: 'judge', msg: 'suite-labels 读不到' };
  const want = isl.files.map(function (f) { return 'content/js/vue-islands/' + f; });
  const hitters = [];
  Object.keys(labels).forEach(function (k) {
    const reads = (labels[k] || {}).reads || [];
    if (want.some(function (w) { return reads.indexOf(w) >= 0; })) hitters.push(k);
  });
  if (hitters.length) return { level: 'ok', msg: hitters.length + ' 把套件读过（' + hitters.slice(0, 3).join(',') + '）' };
  return {
    level: 'judge',
    msg: '没有任何套件读过它（改它时收窄只能退回整域）',
    hint: '找一把本来就管这块的套件 → 加 2-3 条真读断言 → node regression/run.cjs local --only=<套件> --record-reads=tmp.json → 写进 regression/suite-labels.json',
  };
}

/* ---------------- 6. 反证册（记账类，可自动补） ---------------- */
function checkLedger(isl, plan) {
  const cpName = '_' + isl.base + '-island-counterproof.cjs';
  const cpAbs = path.join(intDir(), cpName);
  if (!fs.existsSync(cpAbs)) {
    const acc = acceptedFor(isl, '反证册');
    if (acc) return { level: 'accepted', msg: '缺反证件（基线已接受：' + String(acc.why).slice(0, 60) + '…）' };
    return { level: 'judge', msg: '缺反证件 ' + cpName, hint: 'docs/wip/_int/' + cpName + '：按别的岛那套写（jsdom 真挂载 + 失败降级 + 骨架不动）' };
  }
  const led = readJson(ledgerPath(), plan);
  if (!led || !Array.isArray(led.active)) return { level: 'judge', msg: '反证册读不到' };
  const hit = led.active.filter(function (x) { return x.file === cpName; })[0];
  if (hit && hit.live === true) return { level: 'ok', msg: cpName + '（live）' };
  if (!plan) {
    return { level: 'fixable', msg: '反证件在盘上但未登记进册', hint: 'node scripts/tenonrail-island-onboard.cjs --write' };
  }
  if (hit) { hit.live = true; } else {
    led.active.push({ file: cpName, topic: 'ISLAND-' + isl.base.toUpperCase(), ms: 8000, live: true });
  }
  led.generatedAt = new Date().toISOString().slice(0, 10);
  stageReceipt(plan, ledgerPath(), JSON.stringify(led, null, 2) + '\n');
  return { level: 'healed', msg: '已自动登记进反证册' };
}

/* ---------------- 主流程 ---------------- */
function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (line) { console.log(line); });
    process.exit(r.ok ? 0 : 1);
  }
  const write = argv.indexOf('--write') >= 0;
  const asJson = argv.indexOf('--json') >= 0;
  const plan = write ? new Map() : null;

  const map = readJson(PATH_MAP);
  const inList = firstScreenFiles();
  const list = islands();
  const results = [];
  let red = 0;
  let fixed = 0;
  let intakeFailure = '';

  list.forEach(function (isl) {
    const rows = [
      ['域映射', checkPathMap(isl, map)],
      ['契约', checkContracts(isl)],
      ['VIP 产物', checkVip(isl, plan)],
      ['版本清单', checkVersionLists(isl, inList, plan)],
      ['套件 reads', checkReads(isl)],
      ['反证册', checkLedger(isl, plan)],
    ];
    rows.forEach(function (r) {
      const lv = r[1].level;
      if (lv === 'judge' || lv === 'fixable') red += 1;
      if (lv === 'healed') fixed += 1;
    });
    results.push({ island: isl.dist, base: isl.base, rows: rows.map(function (r) { return { item: r[0], level: r[1].level, msg: r[1].msg, hint: r[1].hint || '' }; }) });
  });

  if (plan && plan.size) {
    if (!red) {
      try { applyOnboardReceipts(plan); } catch (error) { intakeFailure = error.message; }
    }
    if (red || intakeFailure) {
      for (const result of results) {
        for (const row of result.rows) {
          if (row.level !== 'healed') continue;
          row.level = 'fixable';
          row.msg = intakeFailure || '同轮尚有其它登记项未确认，本批暂未写入';
          red++;
        }
      }
      fixed = 0;
    }
  }

  let sealedFiles = [];
  if (plan && plan.size && !red) {
    sealedFiles = Array.from(plan.keys()).map(function (file) {
      return path.relative(ROOT, file).replace(/\\/g, '/');
    });
    const sealed = runProducerIntake(ROOT, sealedFiles);
    const landed = Array.from(plan).every(([file,row]) => atHead(ROOT,file,row.next));
    if (!sealed.ok && landed) {
      console.warn('[入库机] 进程回执非零，但点名产物均已在 HEAD 精确收口；按 HEAD 读回判定提交成功');
    } else if (!landed) {
      const rolled = rollbackUnsealedPlan(ROOT, plan);
      intakeFailure = '产物已写并有字节凭据，但入库机未收口（exit=' + sealed.status + '）：'
        + [sealed.stdout,sealed.stderr].map(s => s.trim().slice(-850)).filter(Boolean).join('\n')
        + (rolled.pending.length ? '；恢复未完整，待核路径：' + rolled.pending.join('、')
          : '；本批产物已回滚，可重试');
      for (const result of results) {
        for (const row of result.rows) {
          if (row.level !== 'healed') continue;
          row.level = 'fixable';
          row.msg = intakeFailure;
          red++;
        }
      }
      fixed = 0;
    } else if (!asJson) {
      process.stdout.write(sealed.stdout);
      process.stderr.write(sealed.stderr);
      console.log('[岛接入] 本轮 ' + sealedFiles.length + ' 件产物已由入库机点名收口');
    }
  }

  if (asJson) {
    console.log(JSON.stringify({ islands: results, red: red, fixed: fixed,
      intake: { ok: !!(sealedFiles.length && !intakeFailure), files: sealedFiles, failure: intakeFailure } }, null, 2));
    process.exit(red ? 1 : 0);
  }

  const mark = { ok: '[ OK ]', skip: '[ -- ]', warn: '[提示]', accepted: '[已接受]', judge: '[需判断]', fixable: '[可自动补]', healed: '[已补]' };
  results.forEach(function (r) {
    console.log('\n' + r.island + '（' + r.rows.filter(function (x) { return x.level !== 'skip'; }).length + ' 项）');
    r.rows.forEach(function (row) {
      console.log('  ' + (mark[row.level] || row.level) + ' ' + row.item + '：' + row.msg);
      if (row.hint && row.level !== 'ok' && row.level !== 'skip') console.log('           → ' + row.hint);
    });
  });

  console.log('\n[岛接入] ' + list.length + ' 座岛，需处理 ' + red + ' 项'
    + (fixed ? '，本次自动补 ' + fixed + ' 项（' + (write ? '已写入' : '干跑') + '）' : ''));
  if (red) {
    console.log('[岛接入] 记账类可跑 --write 自动补；判断类按上面的 → 提示改。'
      + '\n             这一步秒级，别留到全量 clean（那样是 9 分钟后才红）。');
  }
  process.exit(red ? 1 : 0);
}

if (require.main === module) main();
module.exports = { islands: islands, checkPathMap: checkPathMap, checkReads: checkReads,
  producerIntakeArgs: producerIntakeArgs, runProducerIntake: runProducerIntake, gitAt, gitTargetEnv, atHead, selfCheck: selfCheck };
