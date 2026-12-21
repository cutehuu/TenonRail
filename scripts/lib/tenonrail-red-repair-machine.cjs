#!/usr/bin/env node
'use strict';
/**
 * 修红器（进化机固定零件，2026-11-21）
 *
 * 把处方库 + 自愈 + 监督修红 + 监督会话里已验证的手工修法，收成「一类红 → 多步法」：
 *   - 每轮 heal 只执行一步，且同指纹不重复同一步（防空转）；
 *   - 轮次 N 从该类的第 (N-1)%methods 步起，优先选本窗未试过的步。
 *
 * 边界：只改 regression/、scripts/、台账件；不改 content/api/includes/mobile 产品面。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const EVENT_LEDGER = path.join(ROOT, 'docs', 'wip', '_进化机事件账.jsonl');

function runNode(relArgs, opts) {
  const o = opts || {};
  const wx = require('./tenonrail-writer-exit.cjs');
  const r = wx.runWriterNode(relArgs, {
    timeout: o.timeout,
    env: o.env,
    follow: o.follow !== false,
  });
  return { code: r.code, out: r.out };
}

function redBlob(r) {
  /* 标准化：红单标识收拢到 tenonrail-red-ir.blob（红单 IR 单一读法） */
  return require('./tenonrail-red-ir.cjs').blob(r);
}

function suiteNames(blob) {
  const names = [];
  function add(n) {
    const s = String(n || '').replace(/\.cjs$/i, '').trim();
    if (!s || names.indexOf(s) >= 0) return;
    names.push(s);
  }
  const patterns = [
    /local\/([a-z0-9-]+)(?:\.cjs)?/gi,
    /suite FAIL:\s*([a-z0-9-]+)/gi,
    /套件红：\s*([a-z0-9-]+)/g,
    /套件\s+([a-z0-9-]+)\s*红/g,
  ];
  patterns.forEach(function (re) {
    let m;
    while ((m = re.exec(blob))) add(m[1]);
  });
  /* run.cjs 的汇总行 `FAIL list (1): a, b` 是五检聚合红里唯一的套件名来源；
     不认它，三条 [FAIL] 行就永远落成「红因不明」。 */
  const listRe = /FAIL list[^:]*:\s*([a-z0-9\-\/, ]+)/gi;
  let lm;
  while ((lm = listRe.exec(blob))) {
    String(lm[1]).split(',').forEach(function (n) { add(n); });
  }
  return names;
}

function readLedgerTail(n) {
  n = n || 400;
  let text = '';
  try { text = fs.readFileSync(EVENT_LEDGER, 'utf8'); } catch (e) { return []; }
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  return lines.slice(-n).map(function (ln) {
    try { return JSON.parse(ln); } catch (e) { return null; }
  }).filter(Boolean);
}

function triedMethodIds(fingerprint, sinceIso) {
  const since = sinceIso ? Date.parse(sinceIso) : 0;
  return readLedgerTail(800).filter(function (ev) {
    if (ev.action !== 'red-repair') return false;
    if (ev.fingerprint !== fingerprint) return false;
    if (since && ev.at && Date.parse(ev.at) < since) return false;
    return true;
  }).map(function (ev) { return ev.methodId; }).filter(Boolean);
}

function inferRound(opts) {
  const o = opts || {};
  const since = o.since || '';
  const sinceMs = since ? Date.parse(since) : 0;
  let n = 0;
  readLedgerTail(2000).forEach(function (ev) {
    if (ev.action !== 'red-repair') return;
    if (sinceMs && ev.at && Date.parse(ev.at) < sinceMs) return;
    if (o.source && ev.source && ev.source !== o.source) return;
    n += 1;
  });
  return Math.max(1, n + 1);
}

function fpOf(blob) {
  try {
    return require(path.join(ROOT, 'scripts', 'tenonrail-evolution-machine.cjs')).fingerprint({ message: blob });
  } catch (e) {
    const t = String(blob || '').slice(0, 240);
    return 'fp-manual-' + t.length;
  }
}

/* ── 具体修法（与监督会话已验证的手工修法对齐）────────────────── */

function fixPassScopeInSuite(suiteName) {
  const passScope = require('./tenonrail-suite-pass-scope.cjs');
  return passScope.fixPassScopeByName(ROOT, suiteName);
}

const GRAY_OK = /^(regression|scripts|docs\/|\.cursor\/)/;
const PRODUCT_FORBID = /^(content|api|includes|mobile|tools)\//;

function assertGrayPaths(paths) {
  const bad = (paths || []).map(function (p) { return String(p || '').replace(/\\/g, '/'); })
    .filter(function (p) { return p && PRODUCT_FORBID.test(p); });
  if (bad.length) {
    return { ok: false, out: '拒改产品面：' + bad.join('、') + '（须走写稿→落刀，修红器不碰 content/）' };
  }
  return { ok: true };
}

function syncHeartNegativeLocks(suiteName) {
  const rel = 'regression/local/' + String(suiteName || '').replace(/^local\//, '').replace(/\.cjs$/, '') + '.cjs';
  try {
    const nl = require('./tenonrail-negative-lock-live.cjs');
    const r = nl.refreshHeartSuite(rel, ROOT);
    let src = fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)))
      ? fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8') : '';
    const afterPass = src.replace(/pass\(([^,]+),\s*([^,]+),\s*lines\)/g, 'pass($1, $2)');
    if (afterPass !== src) {
      fs.writeFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), afterPass, 'utf8');
      r.changed = true;
    }
    return {
      ok: true,
      patched: r.changed ? [rel] : [],
      out: r.changed ? '负锁字面已跟读现网' : '负锁已齐',
    };
  } catch (e) {
    return { ok: false, out: String(e && e.message || e) };
  }
}

function suiteMachineRepair(names) {
  const patched = [];
  let last = '';
  /* 2026-11-22：组名（locks／local 等）不是套件名——--repair locks 会去找
     regression/local/locks.cjs 并报「文件不存在」。先展开成该组目录下的实际套件名。 */
  const expanded = [];
  (names || []).forEach(function (n) {
    const base = String(n).replace(/^(local|locks)\//, '').replace(/\.cjs$/, '');
    const dir = path.join(ROOT, 'regression', base);
    if (base && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
        expanded.push(f.replace(/\.cjs$/, ''));
      });
      return;
    }
    if (base) expanded.push(base);
  });
  expanded.slice(0, 8).forEach(function (n) {
    const r = runNode(['scripts/tenonrail-suite-machine.cjs', '--repair', n], { timeout: 120000 });
    last = r.out.slice(-300);
    if (r.code === 0) patched.push('regression/local/' + n + '.cjs');
  });
  return { ok: patched.length > 0 || /修完复查：形状齐/.test(last), patched: patched, out: last || 'suite-machine --repair' };
}

function labelUnlabeledBatch(limit) {
  const reads = require(path.join(ROOT, 'scripts/tenonrail-suite-reads.cjs'));
  const lblPath = path.join(ROOT, 'regression/suite-labels.json');
  const labels = JSON.parse(fs.readFileSync(lblPath, 'utf8'));
  const shelf = reads.readShelf();
  const cov = reads.coverage(labels, shelf);
  if (!cov || !cov.shelfKnown) return { ok: false, out: '货架取不到（run --list）' };
  const todo = cov.unlabeled.slice(0, limit || 40);
  if (!todo.length) return { ok: true, skipped: true, out: '无在册无标签套件' };
  todo.forEach(function (full) {
    const base = String(full).replace(/^local\//, '').replace(/\.cjs$/, '');
    const key = 'local/' + base;
    if (!labels[key]) {
      labels[key] = { always: true, reads: ['regression/local/' + base + '.cjs'] };
    }
  });
  fs.writeFileSync(lblPath, JSON.stringify(labels, null, 2) + '\n', 'utf8');
  return { ok: true, patched: ['regression/suite-labels.json'], out: '补 always 标签 ' + todo.length + ' 把' };
}

function rosterDriftRepair() {
  const r = runNode(['scripts/tenonrail-clean-roster-sync.cjs'], { timeout: 600000 });
  return { ok: r.code === 0 || r.code === 2, out: r.out.slice(-400) };
}

function halfArchiveRepair() {
  const hist = require(path.join(ROOT, 'scripts/ota-history.cjs'));
  const dropped = hist.sweepPartials(path.join(ROOT, '.ota-history'));
  const chk = runNode(['scripts/tenonrail-rollback-shadow.cjs', '--check'], { timeout: 120000 });
  return { ok: chk.code === 0, out: '清 partial ' + dropped.length + '；rollback-shadow=' + chk.code };
}

function shipRepairEnv() {
  const r = runNode(['scripts/tenonrail-ship-machine.cjs', '--repair-env'], { timeout: 300000 });
  return { ok: r.code === 0, out: r.out.slice(-400) };
}

function shipRepairAccount() {
  const r = runNode(['scripts/tenonrail-ship-machine.cjs', '--repair'], { timeout: 300000 });
  return { ok: r.code === 0, out: r.out.slice(-400) };
}

function registerUntrackedSuites() {
  const sup = require('./tenonrail-ship-supervisor-repair.cjs');
  const r = sup.runSupervisorShipRepair(ROOT);
  return { ok: !!r.ok, out: JSON.stringify(r.steps.map(function (s) { return s.id + ':' + s.ok; })), patched: r.pending || [] };
}

function sealOnlyIfCandidates() {
  const dry = runNode(['scripts/tenonrail-release-commit.cjs', '--json'], { timeout: 120000 });
  let cand = [];
  try {
    const j = JSON.parse(dry.out);
    cand = j.candidates || [];
  } catch (e) { /* */ }
  if (!cand.length) return { ok: true, skipped: true, out: '无收口候选，跳过 seal（防 HEAD 空转）' };
  return { ok:false, out:'缺本轮点名产物凭据，由实际产生端入库：'+cand.join('、') };
}

function rerunSuite(names) {
  const ids = Array.from(new Set((names || []).map(function (name) {
    const value = String(name || '').trim().replace(/^regression\//, '').replace(/\.cjs$/, '');
    if (/^(?:local|locks|domains|remote)\/[\w.-]+$/.test(value)) return value;
    if (['local', 'locks', 'domains', 'remote'].includes(value) || !/^[\w.-]+$/.test(value)) return '';
    return 'local/' + value;
  })));
  if (!ids.length || ids.includes('')) return { ok: false, out: '复验需要逐件套件名；目录或未辨明的失败不能当整组点名' };
  const local = ids.filter(id => !id.startsWith('remote/'));
  const remote = ids.filter(id => id.startsWith('remote/'));
  const runs = [];
  for (const [mode, selected] of [['local', local], ['remote', remote]]) {
    // 每个子进程保留原命名空间，避免同名套件串跑与 Windows 命令行过长。
    for (let start = 0; start < selected.length; start += 25) {
      runs.push(runNode(['regression/run.cjs', mode, '--only=' + selected.slice(start, start + 25).join(',')],
        { timeout: 120000 }));
    }
  }
  return { ok: runs.every(result => result.code === 0), out: runs.map(result => result.out.slice(-400)).join('\n') };
}

function refreshCleanReport() {
  const args = ['scripts/tenonrail-ci-clean-smoke.cjs'];
  const r = runNode(args,{timeout:0,env:require('./tenonrail-console-gate.cjs').cleanChildEnv(ROOT,args)});
  return { ok: r.code === 0, out: r.out.slice(-400), heavy: true };
}

function verifySuites(names) {
  return rerunSuite(names);
}

const toolbox = require('./tenonrail-red-repair-toolbox.cjs');

/** 可执行 handler：与工具箱 manifest 的 handler 字段对齐 */
function buildHandlers() {
  return {
    'nest-pass-fn': {
      run: function (ctx) { return fixPassScopeInSuite((ctx.suites[0] || '')); },
      verify: function (ctx) { return rerunSuite(ctx.suites); },
    },
    'suite-machine-shape': {
      run: function (ctx) { return suiteMachineRepair(ctx.suites); },
      verify: function (ctx) { return rerunSuite(ctx.suites); },
    },
    'sync-negative-lock': {
      run: function (ctx) { return syncHeartNegativeLocks(ctx.suites[0] || ''); },
      verify: function (ctx) { return rerunSuite(ctx.suites); },
    },
    'label-batch': {
      run: function () { return labelUnlabeledBatch(50); },
      verify: function () { return runNode(['regression/run.cjs', 'local', '--only=s6-impact'], { timeout: 120000 }); },
    },
    'suite-count-write': {
      run: function () { return runNode(['scripts/tenonrail-suite-count.cjs', '--write'], { timeout: 120000 }); },
      verify: function () { return runNode(['regression/run.cjs', 'local', '--only=s6-impact'], { timeout: 120000 }); },
    },
    /* 2026-11-22：镜像/账本过期类红（锁读 mobile/www 或 page-build 台账）——重建三镜像即可，
       不要再当「套件形状」去 --repair（本仓 ota-hotupdate-debt 就因此白停一轮）。 */
    'refresh-mirror': {
      run: function () {
        const r = runNode(['scripts/tenonrail-page-build.cjs', '--write'], { timeout: 240000 });
        return { ok: r.code === 0, out: (r.out || '').slice(-400), patched: ['regression/domains/page-build.json'] };
      },
      verify: function (ctx) { return rerunSuite(ctx.suites); },
    },
    'fix-before-refresh': {
      run: function (ctx) {
        const a = fixPassScopeInSuite(ctx.suites[0] || 'tenonrail-page-build-heart');
        const b = syncHeartNegativeLocks(ctx.suites[0] || 'tenonrail-page-build-heart');
        return { ok: a.ok === true && b.ok === true, out: (a.out || '') + '；' + (b.out || ''), patched: (a.patched || []).concat(b.patched || []) };
      },
      verify: function (ctx) {
        return rerunSuite(ctx.suites.length ? ctx.suites : ['tenonrail-page-build-heart', 'tenonrail-page-build-16f25a-heart']);
      },
    },
    'seal-if-needed': {
      run: function () { return sealOnlyIfCandidates(); },
      verify: function () { return { ok: true, noop: true, out: 'noop' }; },
    },
    'refresh-clean': {
      run: function () {
        if (process.env.TENONRAIL_DEPLOY_DAEMON === '1' || process.env.TENONRAIL_SHIP_MACHINE === '1') {
          return { ok: true, skipped: true, out: '发版链内不打全量 clean（正路是修根因后 resume）', patched: [] };
        }
        return refreshCleanReport();
      },
      verify: function () { return { ok: true, noop: true, out: 'noop-no-preflight' }; },
    },
    'roster-sync': { run: rosterDriftRepair, verify: function () { return runNode(['scripts/tenonrail-ship-machine.cjs', '--status'], { timeout: 60000 }); } },
    'sweep-partial': { run: halfArchiveRepair, verify: function () { return runNode(['scripts/tenonrail-rollback-shadow.cjs', '--check'], { timeout: 120000 }); } },
    'repair-env': { run: shipRepairEnv, verify: shipRepairEnv },
    'repair-account': { run: shipRepairAccount, verify: shipRepairAccount },
    'register-suites': { run: registerUntrackedSuites, verify: shipRepairAccount },
    'writer-flush': {
      run: function () {
        const tail = require('./tenonrail-edit-tail.cjs');
        const r = tail.sealGrayEdit({
          source: 'red-repair-writer-flush',
          allowDuringShip: process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1',
        });
        return {
          ok: r.ok === true && !r.skipped,
          out: r.why || r.sha || '',
          patched: r.sha ? (r.files || []) : [],
        };
      },
      verify: function () { return { ok: true, noop: true, out: 'noop' }; },
    },
    'commit-untracked-required': {
      run: function () {
        const lib = require('./tenonrail-ship-required-tracked.cjs');
        const h = lib.heal({ allowDuringShip: true, message: 'machine: 发版零件入库（防快照假红）' });
        return {
          ok: h.ok === true && !h.skipped,
          out: h.why || h.sha || lib.summary(),
          patched: h.committed || [],
        };
      },
      verify: function () {
        const lib = require('./tenonrail-ship-required-tracked.cjs');
        const c = lib.check();
        return { ok: c.ok, out: lib.summary(c) };
      },
    },
  };
}

let _programsCache = null;
function programs() {
  if (!_programsCache) _programsCache = toolbox.buildPrograms(buildHandlers());
  return _programsCache;
}

function invalidateProgramsCache() {
  _programsCache = null;
}

function classifyBlob(blob) {
  return toolbox.classifyBlob(blob, programs());
}

function collectBlobs(reds) {
  const out = [];
  (reds || []).forEach(function (r) {
    const b = redBlob(r);
    if (!b.trim()) return;
    out.push({ blob: b, red: r });
  });
  return out;
}

function pickMethod(program, round, fingerprint, sinceIso) {
  const tried = triedMethodIds(fingerprint, sinceIso);
  const start = Math.max(0, (Number(round) || 1) - 1);
  for (let i = 0; i < program.methods.length; i += 1) {
    const idx = (start + i) % program.methods.length;
    const m = program.methods[idx];
    if (tried.indexOf(m.id) >= 0) continue;
    return m;
  }
  return null;
}

function appendRepairEvent(ev) {
  try {
    const evo = require(path.join(ROOT, 'scripts/tenonrail-evolution-machine.cjs'));
    evo.appendEvent(Object.assign({ action: 'red-repair', at: new Date().toISOString() }, ev));
  } catch (e) { /* */ }
}

/**
 * @param {object} opts
 * @param {array} opts.reds
 * @param {boolean} opts.apply
 * @param {number} opts.round
 * @param {string} opts.source deploy|evolution|cli
 */
function stepConfirmed(result) {
  return !!result && !result.skipped && !result.noop && !result.error && !result.signal
    && (result.ok === true || result.code === 0)
    && (!Object.hasOwn(result,'ok') || result.ok === true)
    && (!Object.hasOwn(result,'code') || result.code === 0);
}

function run(opts) {
  const o = opts || {};
  const reds = Array.isArray(o.reds) ? o.reds : [];
  const apply = !!o.apply;
  const sinceIso = o.since || '';
  const round = Number(o.round) || inferRound({ source: o.source, since: sinceIso });
  const lines = [];
  const progList = programs();
  lines.push('[修红器] 轮=' + round + ' 红=' + reds.length + ' 程序=' + progList.length + '（' + (apply ? '真修' : '干跑') + '）');

  const blobs = collectBlobs(reds);
  if (!blobs.length) {
    return { ok: true, haltNoNewMethod: false, round: round, summary: '无红文本', lines: lines };
  }

  const seenProg = {};
  let executed = false;
  let confirmed = false;
  let event = null;
  let haltNoNewMethod = true;
  let patchedRound = [];

  for (let bi = 0; bi < blobs.length; bi += 1) {
    const blob = blobs[bi].blob;
    const program = classifyBlob(blob);
    if (program && (program.agentOnly || program.zone === 'agent')) {
      lines.push('  [Agent] ' + program.id + '：产品断言/棘轮/空 catch 不走修红器');
      if (apply) {
        const sum = toolbox.summonForRed({
          blob: blob,
          fingerprint: fpOf(blob),
          reason: program.agentOnly ? 'agent-only-type' : 'agent-zone',
          gate: blobs[bi].red && blobs[bi].red.gate,
          source: o.source || 'cli',
        });
        if (sum.summoned) lines.push('  [Agent钩子] → ' + toolbox.AGENT_QUEUE);
      }
      continue;
    }
    if (!program) {
      lines.push('  [未覆盖] 工具箱无匹配类型：' + blob.slice(0, 120));
      if (apply) {
        const sum = toolbox.summonForRed({
          blob: blob,
          fingerprint: fpOf(blob),
          reason: 'no-program-match',
          gate: blobs[bi].red && blobs[bi].red.gate,
          source: o.source || 'cli',
        });
        if (sum.summoned) {
          lines.push('  [Agent钩子] 已写入队列 → ' + toolbox.AGENT_QUEUE);
          /* 只记账不算「有新步法」：发版 heal-loop 须在此停，禁止又 resume 进 preflight 全量五检空转 */
        }
      }
      continue;
    }
    if (seenProg[program.id]) continue;
    seenProg[program.id] = true;
    const suites = suiteNames(blob);
    const ctx = { blob: blob, suites: suites, round: round };
    const fingerprint = fpOf(blob);
    if (/suite-fail|套件 FAIL|suite FAIL/i.test(program.id + ' ' + blob) && !suites.length) {
      lines.push('  [未点名] 套件红但解析不出套件名，不空跑步法');
      if (apply) {
        const sum = toolbox.summonForRed({
          force: true,
          blob: blob,
          fingerprint: fingerprint,
          reason: 'suite-name-unparsed',
          gate: blobs[bi].red && blobs[bi].red.gate,
          source: o.source || 'cli',
        });
        if (sum.summoned) lines.push('  [Agent钩子] 已写入队列 → ' + toolbox.AGENT_QUEUE);
      }
      continue;
    }
    const method = pickMethod(program, round, fingerprint, sinceIso);
    if (!method) {
      lines.push('  [跳过] ' + program.id + '：本窗步法已试尽（' + program.methods.length + '）');
      if (apply) {
        const tried = triedMethodIds(fingerprint, sinceIso);
        const sum = toolbox.summonForRed({
          blob: blob,
          fingerprint: fingerprint,
          triedMethods: tried,
          reason: 'methods-exhausted',
          gate: blobs[bi].red && blobs[bi].red.gate,
          source: o.source || 'cli',
        });
        if (sum.summoned) {
          lines.push('  [Agent钩子] 已写入队列 → ' + toolbox.AGENT_QUEUE);
        }
      }
      continue;
    }
    haltNoNewMethod = false;
    lines.push('  → ' + program.id + ' / 步=' + method.id + '（' + method.label + '）');
    if (!apply) {
      lines.push('    [干跑] 加 --apply 执行');
      continue;
    }
    const runRes = method.run(ctx);
    if (!stepConfirmed(runRes)) {
      lines.push('    [未完成] 施工未通过，不能以复验或入库代替施工结果');
      executed = true;
      appendRepairEvent({fingerprint,programId:program.id,methodId:method.id,verdict:'red',source:o.source || 'cli'});
      break;
    }
    const grayGuard = assertGrayPaths(runRes.patched || []);
    if (!grayGuard.ok) {
      lines.push('    [拒] ' + grayGuard.out);
      if (apply) {
        toolbox.summonForRed({
          blob: blob,
          fingerprint: fpOf(blob),
          reason: 'product-path-blocked',
          gate: blobs[bi].red && blobs[bi].red.gate,
          source: o.source || 'cli',
        });
      }
      continue;
    }
    const patched = runRes.patched || [];
    patchedRound = patched.slice();
    let verifyOk = false;
    if (method.verify) {
      const v = method.verify(ctx);
      /* 2026-11-25b（全机审查 C4）：noop 型 verify（结构性消除无可自动修对象）
         原来按 v.ok 算"绿"并 bumpStat(healed)，等于把"没跑自证"记成"修好了"。
         现在单列"省略"，不计入 healed 统计。 */
      const noop = !!(v && v.noop);
      verifyOk = stepConfirmed(v);
      lines.push('    自证：' + (noop ? '省略（无自证动作，不计已修）' : verifyOk ? '绿' : '仍红')
        + ' — ' + String((v && v.out) || '').slice(0, 200));
    }

  const prevent = require('./tenonrail-red-repair-prevent.cjs');
  const prev = prevent.expandAfterRepair({
    typeId: program.id,
    methodId: method.id,
    blob: blob,
    suites: suites,
    healOk: verifyOk,
    patched: patched,
    source: o.source || 'cli',
  });
  (prev.lines || []).forEach(function (ln) { lines.push('    ' + ln); });
  if (prev.patched && prev.patched.length) {
    prev.patched.forEach(function (p) {
      if (patchedRound.indexOf(p) < 0) patchedRound.push(p);
    });
  }
    executed = true;
    confirmed = verifyOk && prev.ok === true;
    event = {
      fingerprint: fingerprint,
      programId: program.id,
      methodId: method.id,
      verdict: 'red',
      source: o.source || 'cli',
      how: method.label,
      gate: blobs[bi].red && blobs[bi].red.gate,
      preventKey: prev.preventKey,
      preventOk: prev.ok === true,
    };
    break; /* 一轮只做一类红的一步 */
  }

  if (apply && confirmed && patchedRound.length) {
    confirmed = false;
    try {
      const admitted = assertGrayPaths(patchedRound);
      if (!admitted.ok) throw Error(admitted.out);
      const mcommit = require('./tenonrail-machine-commit.cjs');
      const cm = mcommit.commitMachineEdit({
        files: patchedRound,
        message: 'red-repair: r' + round + ' ' + (o.source || 'cli'),
        allowDuringShip: o.source === 'deploy' || o.source === 'evolution-summon',
      });
      if (cm.skipped) lines.push('    [入库] 跳过（' + (cm.why || '?') + '）');
      else if (cm.ok === true && /^[0-9a-f]{7,40}$/.test(cm.sha || '')) {
        confirmed = true;
        lines.push('    [入库] ' + cm.sha);
      }
      else lines.push('    [入库失败] ' + String(cm.out || '').slice(0, 160));
    } catch (eCm) {
      lines.push('    [入库失败] ' + String(eCm && eCm.message || eCm));
    }
  }

  if (event) {
    if (confirmed) {
      event.verdict = 'healed';
      toolbox.bumpStat(event.programId, 'healed');
    }
    appendRepairEvent(event);
  }

  if (apply && blobs.length && !executed) {
    haltNoNewMethod = true;
  }
  if (haltNoNewMethod && blobs.length) {
    lines.push('[修红器] 停：本窗无新步法可试（禁止同法空转）');
    /* 2026-11-25 自进化卡点修复：召唤前先筛掉"不是机器 bug"的信号。
       病：draft/fill 语义槽等待态（缺人/拍板提供的输入）被当成能力缺口召唤 Agent → 立刻修单在盘挡所有提交，
       而撤单又必须 --guard 证明防红（这类没有可防的红）⇒ 死锁。
       治：agentOnly / agent-zone 类型（如 draft-slot-needs-input）只留信息、不召唤、不出单；归进化机 --intake/--gap。 */
    const tb = require('./tenonrail-red-repair-toolbox.cjs');
    /* 2026-11-25 二次修复：不只排 agentOnly——**必须先命中一个已登记的可修类型**才召唤。
       2026-11-25 15:18 实测新单：`kickoff/apply commit 红`、`draft/deliver 取证不足` 等
       classifyTypeId 全命中 null（连类型目录都不认识，是并发/流程暂态），仍被召唤出单挡提交。
       修红器召唤只收"已登记、步法用尽的机器 bug"；未登记/等待态归进化机 --intake/--gap 或人。 */
    const summonsReady = blobs.filter(function (b) {
      const t = tb.classifyTypeId(String((b && b.blob) || b || ''), tb.load());
      return !!t && !t.agentOnly && t.zone !== 'agent' && (t.methods || []).length > 0;
    });
    const skipped = blobs.length - summonsReady.length;
    if (skipped) lines.push('    [不召唤] ' + skipped + ' 条未命中已登记的机器可修类型（等待态/并发暂态/产品决定），归进化机/人，不走修红器');
    try {
      if (summonsReady.length) {
        tb.appendAgentSummon({
          summon: '监督会话 Agent 当轮修（修红器步法已试尽，非无解）',
          gate: 'fix-exhausted',
          source: 'fix-exhausted',
          typeId: 'fix-exhausted',
          blob: summonsReady.map(function (b) { return String((b && b.blob) || b || ''); }).join(' | ').slice(0, 500),
        });
        lines.push('    [Agent钩子] 已升级召唤（步法试尽）');
      }
    } catch (eSum) { /* 召唤失败不挡 */ }
  }
  return {
    ok: confirmed, executed,
    haltNoNewMethod: haltNoNewMethod,
    round: round,
    patched: patchedRound,
    lines: lines,
    summary: lines.join('\n'),
  };
}

module.exports = {
  ROOT: ROOT,
  stepConfirmed, programs: programs,
  invalidateProgramsCache: invalidateProgramsCache,
  buildHandlers: buildHandlers,
  redBlob: redBlob,
  classifyBlob: classifyBlob,
  run: run,
  inferRound: inferRound,
  toolbox: toolbox,
  fixPassScopeInSuite: fixPassScopeInSuite,
  syncHeartNegativeLocks: syncHeartNegativeLocks,
  suiteNames: suiteNames,
};
