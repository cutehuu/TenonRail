'use strict';
/**
 * 鲁班锁 · 施工顺序图（`--order`，2026-11-20，第十一零件）
 *
 * 只读产物：`isArtifact: false`，与 `--analyze`／`--brief` 同口径。不写稿、不写产品、不判绿。
 * 拆步**只**转调 `tenonrail-knife-machine.cjs` 的 `parseLand`／`parseExactDiffSteps`，不自造第二套文法。
 *
 * 输出行 schema（字段固定，不许边写边加）：
 *   step        序号，从 1 起
 *   action      落刀机手册 §4.1 动作名（含 exact-diff）
 *   target      目标文件路径（须在清单内；无则空）
 *   fn          函数名（replace-fn 等）
 *   dependsOn   依赖的 step 号数组（只许更小）
 *   mode        parallel | serial
 *   anchor      预期锚 path:line + 反引号原文（bare 时留空，不冒充已验）
 *   anchorStatus ok | drift | ambiguous | bare | missing | stale-cite（与 auditAnchors 六档一致）
 *   note        给人读的一句（机器不解析）
 */
/** 与落刀机 §4.1 表一致的动作名 + 精确实现 diff 步 */
const VALID_ACTIONS = Object.freeze({
  'write-new': true,
  'replace-fn': true,
  'insert-before': true,
  'insert-before-fn': true,
  'insert-after': true,
  'replace': true,
  'replace-head': true,
  'delete-until': true,
  'suite-swap': true,
  'exact-diff': true,
});

const ANCHOR_STATUSES = Object.freeze({
  ok: true,
  drift: true,
  ambiguous: true,
  bare: true,
  missing: true,
  'stale-cite': true,
});

function listAfter(md, label) {
  const m = String(md || '').match(new RegExp(label + '[：:]\\s*([^\\n]+)'));
  if (!m) return [];
  return m[1].split(/[、,，]/).map(function (s) {
    return s.trim().replace(/[。．.]+$/, '');
  }).filter(Boolean);
}

/** 本刀产品＋闸清单（同落刀机 listAfter 口径） */
function allowedSet(md) {
  const set = {};
  listAfter(md, '本刀产品文件清单').filter(function (s) {
    return /^(content|api|includes|mobile|pay|download|tools|share|legal)\//.test(s);
  }).forEach(function (rel) { set[rel] = true; });
  listAfter(md, '本刀闸/规范文件清单').filter(function (s) {
    return /^(scripts|regression|docs)\//.test(s);
  }).forEach(function (rel) { set[rel] = true; });
  return set;
}

/** 从稿拆可执行步（转调落刀机件，不另写文法） */
function stepsFromLand(md) {
  const km = require('./tenonrail-knife-machine.cjs');
  const land = km.parseLand(String(md || ''), []);
  const ex = km.parseExactDiffSteps(String(md || ''));
  return {
    steps: land.steps.concat(ex.steps),
    parseProblems: land.problems.concat(ex.problems),
  };
}

function citeInText(text) {
  const re = /((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)/g;
  const out = [];
  let m;
  while ((m = re.exec(String(text || '')))) {
    out.push({ file: m[1], line: Number(m[2]) });
  }
  return out;
}

function anchorKey(anchor) {
  const m = String(anchor || '').match(/^([^:\s]+:\d+)/);
  return m ? m[1] : '';
}

function matchAnchorForStep(step, auditRows) {
  const from = step.from || '';
  const file = step.file || '';
  let best = null;
  (auditRows || []).forEach(function (a) {
    if (file && a.file && file !== a.file) return;
    if (a.quote && from.indexOf(a.quote) >= 0) best = a;
  });
  if (!best) {
    const cites = citeInText(from);
    cites.forEach(function (c) {
      (auditRows || []).forEach(function (a) {
        if (a.file === c.file && a.line === c.line) best = a;
      });
    });
  }
  if (!best && file) {
    const hits = (auditRows || []).filter(function (a) { return a.file === file; });
    if (hits.length === 1) best = hits[0];
  }
  if (!best) {
    return { anchor: '', anchorStatus: 'bare' };
  }
  const st = best.status || 'bare';
  if (!ANCHOR_STATUSES[st]) return { anchor: '', anchorStatus: 'bare' };
  const quote = best.quote ? ' `' + best.quote + '`' : '';
  if (st === 'bare' || !quote.trim()) {
    return { anchor: '', anchorStatus: 'bare' };
  }
  return { anchor: best.file + ':' + best.line + quote, anchorStatus: st };
}

/**
 * @param {{steps:Array, parseProblems?:Array}} stepsInput
 * @param {{anchors?:Array}} anchorAudit  auditAnchors 读数
 * @param {{allowed?:Object}} opts
 */
function buildOrder(stepsInput, anchorAudit, opts) {
  opts = opts || {};
  const allowed = opts.allowed || {};
  const haveAllow = Object.keys(allowed).length > 0;
  const rows = [];
  const skipped = [];
  const extraProblems = [];

  (stepsInput.steps || []).forEach(function (step, idx) {
    const action = step.op;
    if (!VALID_ACTIONS[action]) {
      skipped.push({
        index: idx + 1,
        action: action || '',
        reason: '认不出动作',
        message: '[order] 第 ' + (idx + 1) + ' 句认不出动作，跳过',
      });
      return;
    }
    const anch = matchAnchorForStep(step, (anchorAudit && anchorAudit.anchors) || []);
    const target = String(step.file || '').replace(/\\/g, '/');
    const row = {
      step: rows.length + 1,
      action: action,
      target: target,
      fn: step.name || '',
      dependsOn: [],
      mode: 'serial',
      anchor: anch.anchor,
      anchorStatus: anch.anchorStatus,
      note: String(step.from || step.op || '').slice(0, 200),
    };
    if (haveAllow && target && !allowed[target]) {
      extraProblems.push({ kind: 'target-not-in-list', step: row.step, target: target });
    }
    rows.push(row);
  });

  rows.forEach(function (row, i) {
    if (i === 0) return;
    const prev = rows[i - 1];
    let parallelOk = !!(row.target && prev.target && row.target !== prev.target);
    const tok = anchorKey(row.anchor);
    if (parallelOk && tok) {
      for (let j = 0; j < i; j++) {
        if (tok && tok === anchorKey(rows[j].anchor)) parallelOk = false;
      }
    }
    if (parallelOk) {
      for (let j = 0; j < i; j++) {
        if (rows[j].target === row.target) parallelOk = false;
      }
    }
    if (parallelOk) {
      row.mode = 'parallel';
      row.dependsOn = [];
    } else {
      row.mode = 'serial';
      row.dependsOn = [prev.step];
    }
  });

  const problems = orderProblems({ rows: rows, skipped: skipped, problems: extraProblems });

  const summary = {
    steps: rows.length,
    skipped: skipped.length,
    drift: rows.filter(function (r) { return r.anchorStatus === 'drift'; }).length,
    missing: rows.filter(function (r) { return r.anchorStatus === 'missing'; }).length,
    ambiguous: rows.filter(function (r) { return r.anchorStatus === 'ambiguous'; }).length,
    bare: rows.filter(function (r) { return r.anchorStatus === 'bare'; }).length,
    staleCite: rows.filter(function (r) { return r.anchorStatus === 'stale-cite'; }).length,
  };

  return {
    command: '--order',
    isArtifact: false,
    rows: rows,
    skipped: skipped,
    parseProblems: stepsInput.parseProblems || [],
    problems: problems,
    summary: summary,
    boundary: '只读施工顺序图：不写稿、不判绿；拆步转调 parseLand／parseExactDiffSteps',
  };
}

function orderProblems(order) {
  const out = (order && order.problems ? order.problems.slice() : []);
  const rows = (order && order.rows) || [];
  rows.forEach(function (r) {
    (r.dependsOn || []).forEach(function (d) {
      if (d >= r.step) out.push({ kind: 'depends-forward', step: r.step, dependsOn: d });
    });
  });
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].step !== i + 1) {
      out.push({ kind: 'step-gap', expected: i + 1, got: rows[i].step });
    }
  }
  return out;
}

function orderExitCode(order) {
  if (!order || !Array.isArray(order.rows)) return 2;
  const sum = order.summary || {};
  if ((sum.missing || 0) > 0 || (sum.ambiguous || 0) > 0) return 3;
  if ((sum.drift || 0) > 0 || (sum.staleCite || 0) > 0 || (sum.bare || 0) > 0) return 1;
  return 0;
}

/** 组装：入参整稿 md + 锚体检读数 */
function orderOf(md, anchorAudit) {
  const stepsInput = stepsFromLand(md);
  const allowed = allowedSet(md);
  return buildOrder(stepsInput, anchorAudit, { allowed: allowed });
}

function stepFingerprint(step) {
  const file = String(step.file || '').replace(/\\/g, '/');
  return String(step.op || '') + '\t' + file + '\t' + String(step.name || '');
}

function rowFingerprint(row) {
  return String(row.action || '') + '\t' + String(row.target || '') + '\t' + String(row.fn || '');
}

/** 落刀 steps 与 buildOrder 读数逐步对齐（纯函数，供 §6 第 6 步与自检）。 */
function landOrderAlignGaps(steps, built) {
  const gaps = [];
  const rows = (built && built.rows) || [];
  const skipped = (built && built.skipped) || [];
  const list = steps || [];
  if (list.length !== rows.length + skipped.length) {
    gaps.push({
      item: '步数对不上：parseLand 拆出 ' + list.length + ' 步，--order 表 '
        + rows.length + ' 行＋' + skipped.length + ' 跳过',
      n: 0,
    });
  }
  let rowI = 0;
  let skipI = 0;
  list.forEach(function (step, landIdx) {
    if (!VALID_ACTIONS[step.op]) {
      const sk = skipped[skipI];
      if (!sk || sk.index !== landIdx + 1) {
        gaps.push({
          item: '第 ' + (landIdx + 1) + ' 句认不出动作，但 --order 跳过表对不上',
          n: 0,
        });
      }
      skipI += 1;
      return;
    }
    const row = rows[rowI];
    rowI += 1;
    if (!row) {
      gaps.push({ item: '落刀第 ' + (landIdx + 1) + ' 步在 --order 表缺行', n: 0 });
      return;
    }
    if (stepFingerprint(step) !== rowFingerprint(row)) {
      gaps.push({
        item: '第 ' + row.step + ' 步不一致：落刀「' + (step.op || '') + ' ' + (step.file || '') + '」'
          + ' ↔ order「' + row.action + ' ' + row.target + '」',
        n: 0,
      });
    }
  });
  if (rowI !== rows.length || skipI !== skipped.length) {
    gaps.push({
      item: 'order 表多出行：消费 ' + rowI + '／' + skipI + ' 跳过，表上 ' + rows.length + '／' + skipped.length,
      n: 0,
    });
  }
  return gaps;
}

/**
 * §6 第 6 步：落刀正文拆步序列与当场摊出的 --order 表逐步对齐（纯函数，不写盘）。
 * 零步体裁跳过；不一致归 A 层差格（由 draft-selfcheck orderalign 面计入 exit 1）。
 */
function checkLandOrderAlign(md, opts) {
  opts = opts || {};
  const stepsInput = (opts && opts.stepsInput) ? opts.stepsInput : stepsFromLand(md);
  const steps = stepsInput.steps || [];
  if (!steps.length) {
    return {
      ok: true,
      skipped: true,
      gaps: [],
      note: '零步（不核 order 表）',
      boundary: '落刀正文无步时不做 order 对表',
    };
  }
  const audit = require('./tenonrail-draft-anchors.cjs').auditAnchors(md, opts.root);
  const built = buildOrder(stepsInput, audit, { allowed: allowedSet(md) });
  const gaps = landOrderAlignGaps(steps, built);
  const rows = built.rows || [];
  return {
    ok: gaps.length === 0,
    skipped: false,
    gaps: gaps,
    note: '落刀 ' + steps.length + ' 步 ↔ order ' + rows.length + ' 行',
    stepsN: steps.length,
    rowsN: rows.length,
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const fakeAudit = {
    anchors: [
      { file: 'content/js/a.js', line: 10, quote: 'function foo()', status: 'ok' },
      { file: 'api/b.php', line: 5, quote: '<?php', status: 'drift', suggestLine: 8 },
      { file: 'content/js/c.js', line: 1, quote: '', status: 'bare' },
      { file: 'content/js/d.js', line: 2, quote: 'x', status: 'ambiguous' },
      { file: 'content/js/e.js', line: 99, quote: 'gone', status: 'missing' },
      { file: 'content/js/f.js', line: 7, quote: 'staleRef()', status: 'stale-cite' },
    ],
  };

  const stepsInput = {
    steps: [
      { op: 'replace-fn', file: 'content/js/a.js', name: 'foo', from: '在 `foo` 整段换成： `content/js/a.js:10` `function foo()`' },
      { op: 'write-new', file: 'content/js/z.js', from: '引号里是路径，同一句有「全文」' },
      { op: 'not-a-real-action', file: 'x.js', from: '乱写' },
    ],
  };
  const allow = { 'content/js/a.js': true, 'api/b.php': true, 'nowhere/x.js': true };
  const built = buildOrder(stepsInput, fakeAudit, { allowed: allow });
  pass('认不出动作 → skipped、不猜', built.skipped.length === 1 && built.rows.length === 2);
  pass('anchor 空 → bare，不许冒充 ok', built.rows.some(function (r) {
    return r.action === 'write-new' && r.anchorStatus === 'bare' && r.anchor === '';
  }));
  pass('dependsOn 指后 → problems', (function () {
    const bad = buildOrder({
      steps: [{ op: 'write-new', file: 'content/js/a.js', from: 'a' }],
    }, fakeAudit, { allowed: allow });
    bad.rows[0].dependsOn = [9];
    return orderProblems(bad).some(function (p) { return p.kind === 'depends-forward'; });
  })());
  pass('orderExitCode：0／1／3／2 各一例（stale-cite 与 drift 同退 1，口径对齐 anchors）',
    orderExitCode(null) === 2 &&
    orderExitCode({ rows: [], summary: { missing: 0, ambiguous: 0, drift: 0, staleCite: 0, bare: 0 } }) === 0 &&
    orderExitCode({ rows: [{}], summary: { missing: 1, ambiguous: 0, drift: 0, staleCite: 0, bare: 0 } }) === 3 &&
    orderExitCode({ rows: [{}], summary: { missing: 0, ambiguous: 0, drift: 1, staleCite: 0, bare: 0 } }) === 1 &&
    orderExitCode({ rows: [{}], summary: { missing: 0, ambiguous: 0, drift: 0, staleCite: 1, bare: 0 } }) === 1 &&
    orderExitCode({ rows: [{}], summary: { missing: 0, ambiguous: 0, drift: 0, staleCite: 0, bare: 2 } }) === 1);
  pass('stale-cite 行写入 summary.staleCite 且 anchorStatus 透传',
    (function () {
      const inp = {
        steps: [{ op: 'replace-fn', file: 'content/js/f.js', name: 'staleRef', from: 'f `content/js/f.js:7` `staleRef()`' }],
      };
      const o = buildOrder(inp, fakeAudit, { allowed: { 'content/js/f.js': true } });
      return o.summary.staleCite === 1 && o.rows[0] && o.rows[0].anchorStatus === 'stale-cite';
    })());
  pass('parallel 只在 target 不同且锚不重叠', (function () {
    const inp = {
      steps: [
        { op: 'write-new', file: 'content/js/a.js', from: 'a' },
        { op: 'write-new', file: 'api/b.php', from: 'b' },
      ],
    };
    const o = buildOrder(inp, fakeAudit, { allowed: allow });
    return o.rows.length === 2 && o.rows[1].mode === 'parallel';
  })());
  pass('JSON 往返无 undefined', (function () {
    const j = JSON.parse(JSON.stringify(built));
    return j.isArtifact === false && !/\bundefined\b/.test(JSON.stringify(j));
  })());
  pass('输出 isArtifact:false', built.isArtifact === false);
  pass('buildOrder 纯函数不调 fs', !/\brequire\s*\(\s*['"]fs['"]\s*\)/.test(buildOrder.toString()));
  pass('landOrderAlignGaps：逐步一致则零差格', (function () {
    const inp = {
      steps: [
        { op: 'write-new', file: 'content/js/a.js', from: 'a' },
        { op: 'replace-fn', file: 'content/js/a.js', name: 'foo', from: 'b' },
      ],
    };
    const built = buildOrder(inp, { anchors: [] }, { allowed: { 'content/js/a.js': true } });
    return landOrderAlignGaps(inp.steps, built).length === 0;
  })());
  pass('landOrderAlignGaps：order 多一行则红', (function () {
    const inp = { steps: [{ op: 'write-new', file: 'content/js/a.js', from: 'a' }] };
    const built = buildOrder(inp, { anchors: [] }, { allowed: { 'content/js/a.js': true } });
    built.rows.push({
      step: 2, action: 'write-new', target: 'content/js/b.js', fn: '',
      dependsOn: [], mode: 'serial', anchor: '', anchorStatus: 'bare', note: '',
    });
    return landOrderAlignGaps(inp.steps, built).length > 0;
  })());
  pass('checkLandOrderAlign：零步跳过', (function () {
    const r = checkLandOrderAlign('', { stepsInput: { steps: [], parseProblems: [] } });
    return r.ok && r.skipped;
  })());

  return { ok: ok, lines: lines };
}

module.exports = {
  VALID_ACTIONS: VALID_ACTIONS,
  allowedSet: allowedSet,
  stepsFromLand: stepsFromLand,
  buildOrder: buildOrder,
  orderExitCode: orderExitCode,
  orderProblems: orderProblems,
  orderOf: orderOf,
  landOrderAlignGaps: landOrderAlignGaps,
  checkLandOrderAlign: checkLandOrderAlign,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  (r.lines || []).forEach(function (ln) { console.log(ln); });
  process.exit(r.ok ? 0 : 1);
}