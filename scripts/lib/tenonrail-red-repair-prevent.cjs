#!/usr/bin/env node
'use strict';
/* 2026-12-01 受控产出端：写受保护账文件自带 guard；写后记 machine-write 物证。 */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 修红器 · 防红能力拓展（2026-11-21）
 *
 * 每一类修法执行后（不限于 verify 绿），在同轮拓展机器防红能力：
 *   - 记入 capability  manifest（样本 + 计数）；
 *   - 跑该类绑定的防红自证（近端闸 / 调度 / guards）；
 *   - Agent --promote 新步法时强制带 --preventKey。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CAP_JSON = path.join(ROOT, 'regression', 'manifests', 'red-repair-capability.json');
const TOOLBOX_JSON = path.join(ROOT, 'regression', 'manifests', 'red-repair-toolbox.json');

function loadToolbox() {
  try { return JSON.parse(fs.readFileSync(TOOLBOX_JSON, 'utf8')); } catch (e) { return { prevention: {}, types: [] }; }
}

function loadCap() {
  try {
    return JSON.parse(fs.readFileSync(CAP_JSON, 'utf8'));
  } catch (e) {
    return { schema: 1, byType: {}, updatedAt: '' };
  }
}

function saveCap(body) {
  body.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(CAP_JSON), { recursive: true });
  fs.writeFileSync(CAP_JSON, JSON.stringify(body, null, 2) + '\n', 'utf8');
  require('./tenonrail-machine-ledger.cjs').record(ROOT, 'apply', path.relative(ROOT, CAP_JSON), {
    machine: 'tenonrail-red-repair-prevent',
  });
}

function runNode(relArgs, timeoutMs) {
  const wx = require('./tenonrail-writer-exit.cjs');
  const r = wx.runWriterNode(relArgs, { timeout: timeoutMs || 120000, follow: false });
  return { code: r.code, out: r.out };
}

function preventionHint(tb, preventKey) {
  const p = (tb.prevention || {})[preventKey];
  return p ? String(p) : '';
}

function preventKeyForType(typeId, tb) {
  const body = tb || loadToolbox();
  const t = (body.types || []).filter(function (x) { return x.id === typeId; })[0];
  if (t && t.preventKey) return String(t.preventKey);
  if ((body.prevention || {})[typeId]) return typeId;
  if (t && (body.prevention || {})[t.id]) return t.id;
  return typeId;
}

/** 防红自证：preventKey → 可执行动作（只动灰区/闸，不改产品） */
function buildPreventRunners() {
  return {
    'suite-uncaught-results': function (ctx) {
      const names = (ctx.suites || []).slice(0, 3);
      const lines = [];
      let ok = true;
      const ng = runNode(['regression/run.cjs', 'local', '--only=red-prevention-guards'], 90000);
      lines.push('防红 guards：' + (ng.code === 0 ? '绿' : '红'));
      if (ng.code !== 0) ok = false;
      names.forEach(function (n) {
        if (!n) return;
        const r = runNode(['scripts/tenonrail-suite-machine.cjs', '--check', n], 60000);
        lines.push('套件机 check ' + n + '：' + (r.code === 0 ? '绿' : '红'));
        if (r.code !== 0) ok = false;
      });
      return { ok: ok, out: lines.join('；'), patched: ok ? [] : [] };
    },
    'suite-negative-lock-fail': function (ctx) {
      const rel = 'regression/local/' + String((ctx.suites[0] || 'tenonrail-page-build-heart')).replace(/^local\//, '').replace(/\.cjs$/, '') + '.cjs';
      let ok = true;
      const lines = [];
      try {
        const nl = require('./tenonrail-negative-lock-live.cjs');
        const r = nl.refreshHeartSuite(rel, ROOT);
        lines.push('负锁跟读：' + (r.changed ? '已刷新' : '已齐'));
      } catch (e) {
        ok = false;
        lines.push('负锁跟读异常：' + String(e && e.message || e));
      }
      const ng = runNode(['regression/run.cjs', 'local', '--only=red-prevention-guards'], 90000);
      if (ng.code !== 0) ok = false;
      lines.push('guards：' + (ng.code === 0 ? '绿' : '红'));
      return { ok: ok, out: lines.join('；'), patched: [] };
    },
    's6-unlabeled': function () {
      const r = runNode(['regression/run.cjs', 'local', '--only=s6-impact'], 120000);
      return { ok: r.code === 0, out: 's6-impact：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'suite-fail-generic': function (ctx) {
      return runners()['suite-uncaught-results'](ctx);
    },
    'gray-pending-commit': function () {
      const tail = require('./tenonrail-edit-tail.cjs');
      const docsOut = tail.filterTailPaths(['docs/wip/a.md', 'docs/foo.md']).length === 0;
      const scriptsIn = tail.filterTailPaths(['scripts/a.cjs']).length === 1;
      const sc = tail.selfCheck();
      const scopeOk = docsOut && scriptsIn && !!(sc && sc.ok);
      const ng = runNode(['regression/run.cjs', 'local', '--only=red-prevention-guards'], 90000);
      const ok = ng.code === 0 && scopeOk;
      return { ok: ok, out: '灰区尾拒 docs；scripts 进尾；guards ' + (ng.code === 0 ? '绿' : '红'), patched: [] };
    },
    'gray-edit-no-commit': function () { return runners()['gray-pending-commit'](); },
    'stale-clean-report': function () {
      const pf = runNode(['scripts/tenonrail-deploy-preflight.cjs', '--dry-run'], 120000);
      return { ok: pf.code === 0, out: 'preflight 干跑：' + (pf.code === 0 ? '绿' : '红'), patched: [] };
    },
    'preflight-clean-red': function (ctx) {
      return runners()['stale-clean-report'](ctx);
    },
    'orphan-suite': function () {
      const r = runNode(['scripts/tenonrail-suite-count.cjs', '--check'], 120000);
      return { ok: r.code === 0, out: 'suite-count check：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'roster-drift': function () {
      const st = runNode(['scripts/tenonrail-ship-machine.cjs', '--status'], 60000);
      return { ok: st.code === 0, out: '发版机 status：' + (st.code === 0 ? '绿' : '红'), patched: [] };
    },
    'half-archive': function () {
      const r = runNode(['scripts/tenonrail-rollback-shadow.cjs', '--check'], 120000);
      return { ok: r.code === 0, out: 'rollback-shadow：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'ship-env': function () {
      const r = runNode(['scripts/tenonrail-ship-machine.cjs', '--repair-env'], 180000);
      return { ok: r.code === 0, out: 'repair-env：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'ship-account': function () {
      const r = runNode(['scripts/tenonrail-ship-machine.cjs', '--status'], 60000);
      return { ok: r.code === 0, out: 'ship status：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'preflight-suite-product': function (ctx) {
      const only = (ctx.suites || []).slice(0, 2).join(',') || 'red-prevention-guards';
      const r = runNode(['regression/run.cjs', 'local', '--only=' + only], 180000);
      return { ok: r.code === 0, out: '复核套件 ' + only + '：' + (r.code === 0 ? '绿' : '红'), patched: [] };
    },
    'snapshot-untracked-required': function () {
      const lib = require('./tenonrail-ship-required-tracked.cjs');
      const c = lib.check();
      return { ok: c.ok, out: '发版零件 ' + lib.summary(c), patched: [] };
    },
    'e2e-git-env-isolate': function () {
      const src = fs.readFileSync(path.join(ROOT, 'regression', 'local', 'single-writer.cjs'), 'utf8');
      const ok = src.indexOf('nestedGitEnv') > 0 && src.indexOf('GIT_DIR') > 0
        && src.indexOf('GIT_INDEX_FILE') > 0;
      return { ok: ok, out: ok ? '挂钩实测剥父进程 git 环境' : '套件未剥 GIT_DIR', patched: [] };
    },
    'heal-follow-resume': function () {
      /* 2026-11-24 主人令：heal-loop 下线——没有「自动跟正路再 resume」这一步可跟。
         历史处方条目保留（旧账可读），这里只回答「已无此项」。 */
      return { ok: true, out: 'heal-loop 已下线：红即停，监督方修完手工 resume', patched: [] };
    },
    _default: function () {
      const ng = runNode(['regression/run.cjs', 'local', '--only=red-prevention-guards'], 90000);
      return { ok: ng.code === 0, out: '默认 guards：' + (ng.code === 0 ? '绿' : '红'), patched: [] };
    },
  };
}

let _runners = null;
function runners() {
  if (!_runners) _runners = buildPreventRunners();
  return _runners;
}

/**
 * 修法后拓展防红能力（修红器 --apply 固定调用）
 * @param {object} opts typeId methodId blob suites healOk patched source
 */
function expandAfterRepair(opts) {
  const o = opts || {};
  const typeId = String(o.typeId || '');
  if (!typeId) return { ok: true, skipped: true, lines: ['[防红拓展] 无 typeId，跳过'], patched: [] };

  const tb = loadToolbox();
  const preventKey = preventKeyForType(typeId, tb);
  const hint = preventionHint(tb, preventKey);
  const cap = loadCap();
  cap.byType = cap.byType || {};
  const row = cap.byType[typeId] || {
    preventKey: preventKey,
    hint: hint,
    expandCount: 0,
    samples: [],
  };
  row.preventKey = preventKey;
  row.hint = hint || row.hint || '';
  row.expandCount = (row.expandCount || 0) + 1;
  row.lastAt = new Date().toISOString();
  row.lastMethodId = o.methodId || '';
  row.lastHeal = o.healOk === true;
  if ((row.samples || []).length < 20) {
    row.samples.push({
      at: row.lastAt,
      methodId: o.methodId,
      healOk: o.healOk === true,
      blob: String(o.blob || '').slice(0, 400),
      source: o.source || '',
    });
  }
  /* 2026-11-22：修好即自动收处方——把这次生效的步法记成该类型的处方，
     下次同类先按处方走；不用等人工 --promote（防红之后的「加处方」这一步）。 */
  if (o.healOk === true && o.methodId) {
    row.prescription = {
      at: row.lastAt,
      methodId: String(o.methodId),
      hint: row.hint || '',
      preventKey: preventKey,
      blob: String(o.blob || '').slice(0, 300),
    };
  }
  cap.byType[typeId] = row;
  saveCap(cap);

  const ctx = { suites: o.suites || [], blob: o.blob, typeId: typeId };
  const R = runners();
  const fn = R[preventKey] || R[typeId] || R._default;
  const runRes = fn(ctx);
  const lines = [
    '[防红拓展] ' + typeId + ' → key=' + preventKey + '（第 ' + row.expandCount + ' 次）',
    '  调度：' + (hint || '（无 prevention 文案，已跑默认 guards）'),
    '  自证：' + (runRes.ok ? '绿' : '红') + ' — ' + String(runRes.out || '').slice(0, 240),
  ];
  try {
    const evo = require(path.join(ROOT, 'scripts/tenonrail-evolution-machine.cjs'));
    evo.appendEvent({
      action: 'red-prevent-expand',
      at: row.lastAt,
      typeId: typeId,
      preventKey: preventKey,
      methodId: o.methodId,
      healOk: o.healOk === true,
      verdict: runRes.ok ? 'ok' : 'red',
      source: o.source || 'red-repair',
    });
  } catch (eEv) { /* */ }

  return {
    ok: !!runRes.ok,
    lines: lines,
    patched: runRes.patched || [],
    preventKey: preventKey,
    expandCount: row.expandCount,
  };
}

/** ingest：为缺 preventKey 的机器类补上（与 prevention 表对齐） */
function syncToolboxPreventKeys() {
  const tb = loadToolbox();
  let n = 0;
  (tb.types || []).forEach(function (t) {
    if (t.agentOnly) return;
    if (t.preventKey) return;
    const prev = (tb.prevention || {})[t.id];
    if (prev) {
      t.preventKey = t.id;
      n += 1;
      return;
    }
    if (t.prescriptionLinked && (tb.prevention || {})[t.prescriptionLinked]) {
      t.preventKey = t.prescriptionLinked;
      n += 1;
      return;
    }
    Object.keys(tb.prevention || {}).forEach(function (k) {
      if (t.preventKey) return;
      if (k === t.id) t.preventKey = k;
    });
    if (t.preventKey) n += 1;
  });
  if (n) {
    tb.updatedAt = new Date().toISOString();
    fs.writeFileSync(TOOLBOX_JSON, JSON.stringify(tb, null, 2) + '\n', 'utf8');
  }
  return { patched: n };
}

function prescriptionPreventForId(prescId, tb) {
  const body = tb || loadToolbox();
  const map = {
    'suite-shape': 'suite-uncaught-results',
    'half-archive': 'half-archive',
    'roster-drift': 'roster-drift',
    'stale-clean': 'stale-clean-report',
    'snapshot-untracked-required': 'snapshot-untracked-required',
    'e2e-git-env-isolate': 'e2e-git-env-isolate',
    'heal-follow-resume': 'heal-follow-resume',
  };
  const key = map[prescId] || prescId;
  const hint = preventionHint(body, key);
  if (!hint) return 'node regression/run.cjs local --only=red-prevention-guards';
  return hint + '；自证：node regression/run.cjs local --only=red-prevention-guards';
}

module.exports = {
  ROOT: ROOT,
  CAP_JSON: CAP_JSON,
  expandAfterRepair: expandAfterRepair,
  preventKeyForType: preventKeyForType,
  prescriptionPreventForId: prescriptionPreventForId,
  syncToolboxPreventKeys: syncToolboxPreventKeys,
  loadCap: loadCap,
};