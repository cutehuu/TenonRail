'use strict';

/**
 * 鲁班锁 · 写完方案的复盘出口（docs/鲁班锁-写方案耗时复盘自迭代实施方案.md 刀 B）
 *
 * 用法：node scripts/tenonrail-plan-retro.cjs --plan=docs/某实施方案.md [--from=ISO --to=ISO]
 *        [--session=<文件>] [--json] [--write] [--verify]
 *
 * 三态（§逻辑链 B 环）：本轮真写过方案 ⇒ 产件；没写方案 ⇒ skip 且**不产件**；
 * 会话件取不到 ⇒ 红并打印两份候选目录，不静默跳过（`ship-native-app.cjs:140` 那次无 else 枝的教训）。
 * 件里的秒数一律由 scripts/lib/tenonrail-session-trace.cjs 现算，`--verify` 按件头三锚重算比对 ⇒ 数字抄不出来。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const trace = require('./lib/tenonrail-session-trace.cjs');
const harden = require('./lib/tenonrail-plan-harden.cjs');
const { resolveDocsMdReal } = require('./lib/tenonrail-docs-rel.cjs');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const ROOT = path.join(__dirname, '..');
const OUT_DIR = 'docs/plan-exec/耗时复盘';
const PLAN_RE = /实施方案\.md$/;
const RETRO_FROM = '2026-10-17c';   // 版本门：文档版本 ≥ 此才要求复盘件（不追溯旧稿）

function nowIso() {
  return new Date().toISOString();
}

function arg(argv, key) {
  const pre = '--' + key + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(pre) === 0) return argv[i].slice(pre.length);
  }
  return '';
}
function hasFlag(argv, key) {
  return argv.indexOf('--' + key) >= 0;
}

function planShortName(planRel) {
  return path.basename(String(planRel || '')).replace(/\.md$/i, '');
}

function outRel(planRel) {
  return OUT_DIR + '/' + planShortName(planRel) + '.md';
}

function firstCommitOf(root, planRel) {
  try {
    const out = execFileSync('git', ['log', '--format=%aI', '--', planRel], { cwd: root, encoding: 'utf8' });
    const lines = out.split('\n').filter(Boolean);
    return lines.length ? lines[lines.length - 1] : '';
  } catch (e) {
    return '';
  }
}

function evolveKeep(prevMs, nextMs) {
  if (!(prevMs > 0) || !(nextMs >= 0)) return '无对照';
  return nextMs < prevMs ? '留' : '撤';
}

/** 窗口起点＝点名方案短名的那句，没有则用第一次写入；终点＝这份 md 最后一次写入 */
function resolveWindow(root, recs, planRel) {
  const short = planShortName(planRel);
  const prompts = trace.humanPrompts(recs);
  let from = '';
  for (let i = 0; i < prompts.length; i++) {
    if (prompts[i].text.indexOf(short) >= 0) {
      from = prompts[i].timestamp;
      break;
    }
  }
  const calls = trace.callsOf(recs);
  let firstWrite = '';
  let lastWrite = '';
  calls.forEach(function (c) {
    const fp = String((c.input && (c.input.file_path || c.input.path)) || '').replace(/\\/g, '/');
    const cmd = String((c.input && c.input.command) || '');
    if (fp.indexOf(short) < 0 && cmd.indexOf(short) < 0) return;
    if (!firstWrite) firstWrite = c.timestamp;
    lastWrite = c.timestamp;
  });
  if (!from) from = firstWrite;
  const to = lastWrite || from;
  const firstCommit = firstCommitOf(root, planRel);
  if (!from && !to) return { from: '1970-01-01T00:00:00.000Z', to: '1970-01-01T00:00:00.000Z', firstCommit: firstCommit };
  return { from: from, to: to, firstCommit: firstCommit };
}

function prevStampedActiveMs(root, planRel) {
  const dir = path.join(root, OUT_DIR.replace(/\//g, path.sep));
  if (!fs.existsSync(dir)) return 0;
  const self = planShortName(planRel) + '.md';
  let newest = 0;
  let ms = 0;
  fs.readdirSync(dir).forEach(function (name) {
    if (name === self || !/\.md$/i.test(name)) return;
    const abs = path.join(dir, name);
    const src = fs.readFileSync(abs, 'utf8');
    if (src.indexOf('窗口口径：方案名') < 0) return;
    const st = fs.statSync(abs);
    if (st.mtimeMs < newest) return;
    const m = src.match(/活跃\s+([0-9.]+)\s+分钟/);
    newest = st.mtimeMs;
    ms = m ? Math.round(parseFloat(m[1]) * 60000) : 0;
  });
  return ms;
}

function collect(root, opts) {
  opts = opts || {};
  let recs = [];
  let sessionName = '';
  if (opts.session) {
    const found = trace.findSessionFile(root, opts.session);
    if (!found.ok) return { ok: false, reason: '指定的会话件不在目录里', tried: found.tried, want: opts.session };
    if (found.compaction) recs = trace.parseCompactionDir(found.file.abs, planShortName(opts.plan || ''));
    else recs = trace.parseFile(found.file.abs);
    if (found.cursor && !found.compaction) recs = trace.stampCursor(recs);
    sessionName = found.file.name;
  } else {
    const loaded = trace.loadForPlan(root, planShortName(opts.plan || ''));
    if (!loaded.ok) return { ok: false, reason: '会话件不可得', tried: loaded.tried || [] };
    recs = loaded.recs;
    sessionName = loaded.sessionName;
  }
  const win = (opts.from && opts.to)
    ? { from: opts.from, to: opts.to }
    : resolveWindow(root, recs, opts.plan);
  const rows = trace.pickWindow(recs, win.from, win.to);
  const calls = trace.callsOf(rows);
  const segs = trace.segments(rows);
  const cost = trace.costByKind(rows);
  return {
    ok: true,
    plan: opts.plan,
    rows: rows,
    sessionName: sessionName,
    recordCount: recs.length,
    windowCount: rows.length,
    from: win.from,
    to: win.to,
    firstCommit: win.firstCommit || '',
    segs: segs,
    cost: cost,
    calls: calls,
  };
}

function peelLedgerFail(text) {
  const s = String(text || '');
  const m = s.match(/^(\s*\[(?:FAIL|regression)\]\s*)?(开工门：台账有补句未点名|写方案门：这面墙还没变成检查)(?:\s+\S[\s\S]*)?$/);
  if (!m) return s;
  return (m[1] || '') + m[2];
}
function wallNeedle(text) {
  return peelLedgerFail(String(text || ''))
    .replace(/^\s*\[(?:FAIL|regression)\]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}
function wallAnchor(text) {
  const s = peelLedgerFail(String(text || ''));
  const re = /(?:scripts|regression|docs|content|api|includes|mobile)\/[A-Za-z0-9_\-./\u4e00-\u9fff]+\.(?:cjs|js|mjs|php|java|md)/g;
  let m;
  while ((m = re.exec(s))) {
    const p = m[0].replace(/\\/g, '/');
    if (fs.existsSync(path.join(ROOT, p.split('/').join(path.sep)))) return p;
  }
  const suite = s.match(/local\/[A-Za-z0-9_.\-]+/);
  if (suite) {
    const p = 'regression/' + suite[0] + '.cjs';
    if (fs.existsSync(path.join(ROOT, p.split('/').join(path.sep)))) return p;
  }
  return '';
}
function redSamples(got) {
  const pits = harden.pitNames('2026-10-17a');
  const out = [];
  (got.calls || []).forEach(function (c) {
    const cmd = String((c.input && c.input.command) || '');
    if (!/--check|--lint-draft|preflight|run\.cjs local/.test(cmd)) return;
    const body = trace.resultOf(got.rows || [], c.timestamp);
    if (!/FAIL|RED\]/.test(body)) return;
    (body.split('\n').filter(function (l) { return /FAIL|RED\]/.test(l); }).slice(0, 3)).forEach(function (l) {
      const r = trace.classifyFail(l, pits, {});
      out.push({ kind: r.kind, spec: r.spec || '', candidate: r.candidate === true, text: l.trim().slice(0, 110) });
    });
  });
  const n = {};
  out.forEach(function (s) { n[s.text] = (n[s.text] || 0) + 1; });
  out.forEach(function (s) { s.candidate = s.candidate && n[s.text] >= 2; });
  const self = planShortName(got.plan) + '.md';
  const prev = readJsonl(ROOT).filter(function (r) {
    return r && r.plan === self && r.samples && r.samples.length;
  }).pop();
  const prevFps = ((prev && prev.samples) || []).map(function (s) { return s.fp; });
  const prevWin = prev ? { from: prev.from, to: prev.to } : null;
  const curWin = { from: got.from, to: got.to };
  out.forEach(function (s) {
    if (trace.knifeHit(prevFps, s.text, prevWin, curWin) === '锁未覆盖') s.candidate = true;
  });
  const seen = {};
  return out.filter(function (x) {
    const k = x.kind + '|' + x.text;
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  }).map(function (x) {
    x.anchor = wallAnchor(x.text);
    x.needle = wallNeedle(x.text);
    /* §4.2-678：没有路径锚的红样只记账、不立墙——闸与回归自己的汇总句一旦落成墙，下一份方案就被逼逐字引用上一轮的报错文案，红样自增殖。 */
    x.wall = (x.candidate && x.anchor) ? '1' : '';
    if (x.candidate && !x.anchor) x.noAnchorReason = '无锚红样不立墙（§4.2-678）';
    return x;
  });
}

function buildDoc(planRel, got, samples) {
  const kinds = got.cost.rows;
  const span = got.cost.span;
  const L = [];
  L.push('# 写方案轮耗时复盘 · ' + planShortName(planRel));
  L.push('');
  L.push('会话件：' + got.sessionName);
  L.push('窗口：' + got.from + ' → ' + got.to + '（窗口内 ' + got.windowCount + ' 条，会话件共 ' + got.recordCount + ' 条）');
  L.push('分段表（每次调用认领它到下一次调用之间那段，单条超过 90 秒算挂机截断；生成：scripts/tenonrail-plan-retro.cjs，`--verify` 可重算）：');
  L.push('');
  L.push('| 段类 | 段数 | 调用数 | 活跃分钟 | 红返回数 |');
  L.push('|---|---|---|---|---|');
  kinds.forEach(function (s) {
    L.push('| ' + s.kind + ' | ' + s.runs + ' | ' + s.n + ' | ' + (s.ms / 60000).toFixed(2) + ' | ' + s.reds + ' |');
  });
  const activeMs = kinds.reduce(function (a, s) { return a + s.ms; }, 0);
  const reds = kinds.reduce(function (a, s) { return a + s.reds; }, 0);
  L.push('');
  L.push('合计：调用 ' + span.calls + ' 次，活跃 ' + (activeMs / 60000).toFixed(2)
    + ' 分钟，首末调用跨度 ' + ((span.lastMs - span.firstMs) / 60000).toFixed(2) + ' 分钟，红返回 ' + reds + ' 次。');
  L.push('窗口口径：方案名');
  L.push('进化：' + evolveKeep(got.prevMs || 0, activeMs));
  L.push('');
  L.push('## 红归因与可吸纳候选');
  L.push('');
  if (!samples.length) {
    L.push('本轮没有闸红记录（或红样本文本未落在会话件里）。');
  } else {
    L.push('| 类 | §4.2 号 | 是否新候选 | 红字样 |');
    L.push('|---|---|---|---|');
    samples.forEach(function (x) {
      L.push('| ' + x.kind + ' | ' + (x.spec || '—') + ' | ' + (x.candidate ? '是' : '否') + ' | ' + x.text + ' |');
    });
  }
  const cands = samples.filter(function (x) { return x.candidate; });
  L.push('');
  L.push('结论：' + (cands.length
    ? ('有候选 ' + cands.length + ' 条 —— 逐条由主人判落不落到规范/闸；本轮不自动加条（§4.2-424 要新增拦截）。')
    : '本轮无可吸纳（读现网与跑邻居套件两段属必要核验，按不可违背 1 永不算可删项）。'));
  L.push('');
  return L.join('\n');
}

function runRetro(root, opts) {
  const got = collect(root, opts);
  if (!got.ok) {
    return { ok: false, fails: ['会话轨迹取不到（' + got.reason + '）；候选目录：' + (got.tried || []).join('、')
      + '。给动作：显式传 --session=<会话件> 或 --from/--to=ISO 后重跑 --write。'] };
  }
  const writeDoc = (got.segs || []).filter(function (s) { return s.kind === 'write-doc'; })[0];
  const gateDoc = (got.segs || []).filter(function (s) { return s.kind === 'write-gate'; })[0];
  if (!writeDoc && !gateDoc && got.from === '1970-01-01T00:00:00.000Z') {
    return { ok: true, skip: true, reason: '窗口内没有方案正文或预写闸的写改动作，本轮没写方案 ⇒ 跳过复盘且不产件' };
  }
  got.prevMs = prevStampedActiveMs(root, opts.plan);
  const samples = redSamples(got);
  const doc = buildDoc(opts.plan, got, samples);
  return { ok: true, doc: doc, outRel: outRel(opts.plan), segs: got.segs, cost: got.cost, samples: samples };
}

/** --verify：按件头三锚重算，件里数字与现算不一致即红（数字不可抄） */
function verifyRetro(root, planRel) {
  const fails = [];
  const abs = path.join(root, outRel(planRel).replace(/\//g, path.sep));
  const src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  if (!src) {
    fails.push('复盘件不存在：' + outRel(planRel) + '。跑 node scripts/tenonrail-plan-retro.cjs --plan=' + planRel + ' --write');
    return fails;
  }
  const sess = (src.match(/^会话件：(.+)$/m) || [])[1] || '';
  const winLine = (src.match(/^窗口：(\S+) → (\S+)（窗口内 (\d+) 条/m) || []);
  if (!sess || !winLine[1]) {
    fails.push('复盘件缺窗口锚（会话件 / 窗口起止 / 记录条数）——无锚即不可复算，重跑 --write');
    return fails;
  }
  const got = collect(root, { plan: planRel, session: sess, from: winLine[1], to: winLine[2] });
  if (!got.ok) {
    fails.push('复算取不到会话件（' + got.reason + '）：' + (got.tried || []).join('、'));
    return fails;
  }
  if (String(got.windowCount) !== String(winLine[3])) {
    fails.push('复盘件窗口内条数 ' + winLine[3] + ' 与现算 ' + got.windowCount + ' 都不符 ⇒ 数字被手改过，重跑 --write');
  }
  got.cost.rows.forEach(function (s) {
    const row = src.match(new RegExp('\\|\\s*' + s.kind + '\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|\\s*([0-9.]+)', ''));
    if (!row) {
      fails.push('复盘件缺段行：' + s.kind + '（现算有这段）');
      return;
    }
    if (String(row[1]) !== String(s.runs)) fails.push('段 ' + s.kind + ' 段数不符：件 ' + row[1] + ' vs 现算 ' + s.runs);
    if (String(row[2]) !== String(s.n)) fails.push('段 ' + s.kind + ' 调用数不符：件 ' + row[2] + ' vs 现算 ' + s.n);
    if (String(row[3]) !== (s.ms / 60000).toFixed(2)) fails.push('段 ' + s.kind + ' 活跃分钟不符：件 ' + row[3] + ' vs 现算 ' + (s.ms / 60000).toFixed(2));
  });
  return fails;
}

/** 翻面门转调：只 push 红，绝不 console.warn、绝不 return ok（§4.2-638） */
function retroArtifact(md, planRel, root, fails) {
  root = root || process.cwd();
  fails = fails || [];
  if (!PLAN_RE.test(String(planRel || ''))) return;
  if (!/状态：\s*已开刀/.test(String(md || ''))) return;
  // 版本门（§4.2-635/636/637 同一口径）：本条 2026-10-17c 起才生效。落刀轮实测——不追旧稿
  // 就等于给现存 11 份已开刀方案各添一条它们没法过的红。
  const ver = require('./lib/tenonrail-impl-audit.cjs').planDocVer(md);
  if (!ver || String(ver) < RETRO_FROM) return;
  const rel = outRel(planRel);
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) {
    fails.push('开刀守卫：缺写方案轮复盘件 ' + rel + '。跑 node scripts/tenonrail-plan-retro.cjs --plan=' + planRel + ' --write（规范 §4.2-638）');
    return;
  }
  adoptReverify(md, root, fails);
  const src = fs.readFileSync(abs, 'utf8');
  ['会话件：', '窗口：', '分段表', '结论：'].forEach(function (k) {
    if (src.indexOf(k) < 0) {
      fails.push('开刀守卫：复盘件 ' + rel + ' 缺字段「' + k + '」（无锚即不可复算，重跑 --write；规范 §4.2-638）');
    }
  });
  if (!/^\| (trace|write-doc|lint|check) \|/m.test(src)) {
    fails.push('开刀守卫：复盘件 ' + rel + ' 的分段表没有段行（空表冒充复盘，重跑 --write；规范 §4.2-638）');
  }
  verifyRetro(root, planRel).forEach(function (f) {
    fails.push('开刀守卫：' + f + '（规范 §4.2-638）');
  });
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const fx = [
    { type: 'user', timestamp: '2026-10-17T09:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text: '继续写下一刀的方案' }] } },
    { type: 'active-leaf', timestamp: 1792182267168 },
    { type: 'assistant', timestamp: '2026-10-17T09:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:02:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --lint-draft docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T09:02:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[lint 告警] 共 3 条\n[FAIL] 实现审计缺环' }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:40:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:41:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/某实施方案.md' } }] } },
  ];
  const rows = trace.pickWindow(fx, '2026-10-17T09:00:00.000Z', '2026-10-17T09:59:59.000Z');
  const segs = trace.segments(rows);
  const cost = trace.costByKind(rows);
  const rowOf = function (k) { return cost.rows.filter(function (r) { return r.kind === k; })[0]; };
  pass('复盘夹具：毫秒型记录被剔除', rows.length === 6);
  pass('复盘夹具：write-doc 与 lint 两段分开', segs.length === 4 && segs[0].kind === 'write-doc' && segs[1].kind === 'lint');
  pass('复盘夹具：lint 段带上那次红返回', segs[1].reds === 1);
  pass('复盘归账：段类切换不丢时间（写稿→查闸→再写稿仍按段类各一行，调用数与红数都对得上）',
    cost.rows.length === 3 && rowOf('write-doc').n === 2 && rowOf('write-doc').runs === 2
      && rowOf('lint').n === 1 && rowOf('lint').reds === 1 && rowOf('check').n === 1);
  pass('复盘归账：单条间隔超过 90 秒的按封顶计（挂机不记成干活）',
    rowOf('lint').ms === 90000 && rowOf('write-doc').ms === 120000 && rowOf('check').ms === 0
      && cost.span.lastMs - cost.span.firstMs === 2400000);
  pass('复盘护栏：读现网与跑套件永不算候选', trace.classifyFail('[OK] 读现网 trace 60 次', [], {}).candidate === false
    && trace.classifyFail('全量 local all passed', [], {}).candidate === false);
  pass('复盘护栏：没见过的报错算新候选', trace.classifyFail('[FAIL] 从没见过的形状', [], {}).candidate === true);
  pass('复盘护栏：闸的汇总行不算独立坑（只有节名或结尾冒号）', (function () {
    const a = trace.classifyFail('preflight      [FAIL] 预演红 4 条：', [], {});
    const b = trace.classifyFail('[FAIL] 鲁班锁-某实施方案.md 逻辑链', [], {});
    return a.candidate === false && b.candidate === false && /汇总行/.test(a.kind) && /汇总行/.test(b.kind);
  })());
  pass('复盘护栏：红样自带 §4.2 号算已有条文拦截（不许淹成真候选）', (function () {
    const r = trace.classifyFail('[FAIL] 某件 L2 必须从原句禁止列来（规范 §4.2-119 C）', [], {});
    return r.candidate === false && r.spec === '§4.2-119' && /已有条文拦截/.test(r.kind);
  })());
  pass('复盘护栏：两道门的裁决句是抬头不算独立坑（真红在下一行）', (function () {
    const a = trace.classifyFail('[FAIL] 第二道门闸未过，按闸改方案，禁止退回改回归', [], {});
    const b = trace.classifyFail('[FAIL] 第一道门回归未过，先按回归改产品或停方案，禁止改旧套件', [], {});
    return a.candidate === false && b.candidate === false && /汇总行/.test(a.kind);
  })());
  pass('复盘护栏：工具缺旗标的用法红不算工程坑', (function () {
    const r = trace.classifyFail('[FAIL] --write 须带 --plan=', [], {});
    return r.candidate === false && /用法错误/.test(r.kind);
  })());
  const fxNoAnchor = [
    { type: 'assistant', timestamp: '2026-10-17T10:00:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T10:00:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[FAIL] 写方案门：这面墙还没变成检查' }] } },
    { type: 'assistant', timestamp: '2026-10-17T10:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T10:01:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[FAIL] 写方案门：这面墙还没变成检查' }] } },
  ];
  const fxWithAnchor = [
    { type: 'assistant', timestamp: '2026-10-17T10:00:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T10:00:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[FAIL] scripts/tenonrail-plan-retro.cjs 第 208 行的墙取样口径没对上' }] } },
    { type: 'assistant', timestamp: '2026-10-17T10:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T10:01:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[FAIL] scripts/tenonrail-plan-retro.cjs 第 208 行的墙取样口径没对上' }] } },
  ];
  const pick = function (fx) {
    return redSamples({ plan: 'docs/某实施方案.md', calls: trace.callsOf(trace.pickWindow(fx, '2026-10-17T10:00:00.000Z', '2026-10-17T10:59:59.000Z')), rows: trace.pickWindow(fx, '2026-10-17T10:00:00.000Z', '2026-10-17T10:59:59.000Z') });
  };
  const noAnchor = pick(fxNoAnchor);
  const withAnchor = pick(fxWithAnchor);
  pass('墙必须带真锚：闸自己的汇总句只记账不立墙（§4.2-678）',
    noAnchor.length >= 1 && noAnchor.every(function (s) { return s.anchor === '' && s.wall !== '1'; }));
  pass('同一条红句出现两次仍立墙（锚在盘上时照旧武装）',
    withAnchor.length >= 1 && withAnchor.some(function (s) { return s.anchor === 'scripts/tenonrail-plan-retro.cjs' && s.wall === '1'; }));
  pass('反向：去掉锚这道门，无锚汇总句又会武装成墙',
    noAnchor.length >= 1 && noAnchor.every(function (s) { return s.candidate === true; }));
  pass('失败行带路径时剥回原句', peelLedgerFail('[FAIL] 开工门：台账有补句未点名 regression/local/ship-spec-lock.cjs') === '[FAIL] 开工门：台账有补句未点名');
  pass('带路径的台账失败行不另立墙', wallAnchor('[FAIL] 开工门：台账有补句未点名 regression/local/ship-spec-lock.cjs') === '');
  pass('别的失败行仍能取出路径锚', wallAnchor('[FAIL] scripts/tenonrail-plan-retro.cjs 第 208 行的墙取样口径没对上') === 'scripts/tenonrail-plan-retro.cjs');
  const held = fillFromRows('前文 写方案门：这面墙还没变成检查\n',[
    {fileFace:[],samples:[{wall:'1',needle:'写方案门：这面墙还没变成检查'}]}
  ]);
  pass('正文已有的墙句不自动不采纳', held.hold.indexOf('写方案门：这面墙还没变成检查') >= 0 && held.md.indexOf('不采纳：`写方案门：这面墙还没变成检查`') < 0);
  pass('非路径后缀也剥回原句', peelLedgerFail('写方案门：这面墙还没变成检查 不是路径的墙句') === '写方案门：这面墙还没变成检查');
  return { ok: ok, lines: lines };
}

function ledgerKey(basename, cutSha) {
  return String(basename || '') + '|' + String(cutSha || '');
}
// 复盘的规则版本与发布代码一同发布。文稿是输入，不承担版本登记。
const RULE_VERSION = '2026-11-23b';
function readStamp() { return RULE_VERSION; }
function consumeVer(planVer, stamp) {
  if (stamp == null || stamp === '') return 'missing';
  if (!planVer) return 'skip';
  if (planVer > stamp) return 'report';
  if (planVer < stamp) return 'skip';
  return 'check';
}
function readJsonl(root) {
  const abs = path.join(root, 'docs/plan-exec/耗时复盘/_台账.jsonl');
  if (!fs.existsSync(abs)) return [];
  return fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
    try { return JSON.parse(l); } catch (e) { return null; }
  }).filter(Boolean);
}
function upsertLedger(root, row) {
  const miss = ledgerShapeMiss(row);
  if (miss.length) return { ok: false, why: '台账行缺格：' + miss.join(',') };
  const abs = path.join(root, 'docs/plan-exec/耗时复盘/_台账.jsonl');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const rows = readJsonl(root).filter(function (r) { return r && r.key !== row.key; });
  rows.push(row);
  /* 只替换同 key 的新行；其它行原样 stringify，不补 fileFace／ledgerFields */
  fs.writeFileSync(abs, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
  return { ok: true };
}
function checkSpecLive(spec, needle) {
  const raw = String(spec || '');
  const hash = raw.indexOf('#');
  if (hash < 1 || raw.indexOf('/') < 0) return false;
  const file = raw.slice(0, hash);
  const fn = raw.slice(hash + 1);
  if (!fn || !/^[A-Za-z0-9_]+$/.test(fn)) return false;
  const abs = path.join(ROOT, file.split('/').join(path.sep));
  let src = '';
  try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { src = ''; }
  const bodyAt = src.indexOf('function ' + fn);
  if (bodyAt < 0) return false;
  const bit = String(needle || '').slice(0, 12);
  if (!bit || src.slice(bodyAt, bodyAt + 1200).indexOf(bit) < 0) return false;
  const gate = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');
  let g = '';
  try { g = fs.readFileSync(gate, 'utf8'); } catch (e2) { g = ''; }
  return g.indexOf(fn) >= 0;
}
function planFileFace(md) {
  const text = String(md || '').replace(/\r/g, '');
  const face = [];
  function add(raw) {
    let p = String(raw || '').trim();
    if (p.charAt(0) === '`') p = p.slice(1);
    if (p.charAt(p.length - 1) === '`') p = p.slice(0, -1);
    p = p.replace(/:\d+$/, '');
    if (p.indexOf('a/') === 0 || p.indexOf('b/') === 0) p = p.slice(2);
    if (!p || p === '/dev/null' || p.indexOf('/') < 0) return;
    if (face.indexOf(p) < 0) face.push(p);
  }
  let inDiff = false;
  const fence = '`' + '`' + '`';
  text.split('\n').forEach(function (line) {
    if (line.indexOf(fence + 'diff') === 0) { inDiff = true; return; }
    if (inDiff && line.indexOf(fence) === 0) { inDiff = false; return; }
    if (inDiff) {
      const m = /^(?:---|\+\+\+)\s+(\S+)/.exec(line);
      if (m) add(m[1]);
    }
    const list = /^本刀产品文件清单：\s*(.*)$/.exec(line);
    if (list) String(list[1] || '').split(/[\s,，]+/).forEach(add);
  });
  return face;
}
function ledgerShapeMiss(row) {
  const miss = [];
  ['fileFace', 'ledgerFields'].forEach(function (k) {
    if (!row || !Array.isArray(row[k])) miss.push(k);
  });
  return miss;
}
function legacyFaceCount(rows) {
  let n = 0;
  (rows || []).forEach(function (r) {
    if (ledgerShapeMiss(r).length) n += 1;
  });
  return n;
}
function ancPathOf(anc) {
  return String(anc || '').replace(/:\d+$/, '');
}
function splitLedgerFace(md, rows) {
  const face = planFileFace(md);
  const seenA = {};
  const seenW = {};
  const onA = [];
  const offA = [];
  const onW = [];
  const offW = [];
  (rows || []).forEach(function (row) {
    if (!row || !Array.isArray(row.samples)) return;
    const rowHasFace = Array.isArray(row.fileFace);
    row.samples.forEach(function (s) {
      if (!s) return;
      const anc = String(s.anchor || '');
      const p = ancPathOf(anc);
      function anchorOn() {
        if (rowHasFace) {
          if (row.fileFace.indexOf(p) < 0) return false;
          return !face.length || face.indexOf(p) >= 0;
        }
        return !!(face.length && face.indexOf(p) >= 0);
      }
      function wallOn() {
        if (rowHasFace) {
          if (!anc) return true;
          if (row.fileFace.indexOf(p) < 0) return false;
          return !face.length || face.indexOf(p) >= 0;
        }
        return !anc || !!(face.length && face.indexOf(p) >= 0);
      }
      if (anc && !seenA[anc]) {
        seenA[anc] = 1;
        if (anchorOn()) onA.push(anc);
        else offA.push(anc);
      }
      if (String(s.wall || '') !== '1') return;
      const needle = String(s.needle || '');
      const key = needle + '\n' + anc;
      if (seenW[key]) return;
      seenW[key] = 1;
      const item = { needle: needle, anchor: anc };
      if (wallOn()) onW.push(item);
      else offW.push(item);
    });
  });
  return { face: face, onA: onA, offA: offA, onW: onW, offW: offW };
}
function bindWalls(md, fails) {
  const rows = readJsonl(ROOT).filter(function (r) {
    return r && Array.isArray(r.samples) && r.samples.length > 0;
  });
  const text = String(md || '');
  const split = splitLedgerFace(text, rows);
  split.onW.forEach(function (item) {
    const needle = String(item.needle || '');
    if (!needle) {
      fails.push('写方案门：红样没有路径锚');
      return;
    }
      const mark = '采纳：`' + needle + '`';
      let at = -1;
      for (let from = 0; from < text.length; ) {
        const hit = text.indexOf(mark, from);
        if (hit < 0) break;
        if (text.charAt(hit - 1) !== '不') { at = hit; break; }
        from = hit + mark.length;
      }
      const drop = text.indexOf('不采纳：`' + needle + '`') >= 0;
      if (at < 0 && !drop) {
        fails.push('写方案门：这面墙还没变成检查 ' + needle);
        return;
      }
      if (at < 0) return;
      const win = text.slice(at, at + needle.length + 200);
      const spec = win.match(/检查：`([^`]+)`/);
      if (!spec || !checkSpecLive(spec[1], needle)) fails.push('写方案门：采纳未变成检查');
  });
}

function fillLedgerNames(md) {
  return fillFromRows(md,readJsonl(ROOT));
}
function fillFromRows(md,sourceRows) {
  const text = String(md || '').replace(/\r/g, '');
  const rows = sourceRows.filter(r=>r && Array.isArray(r.samples) && r.samples.length>0);
  const split = splitLedgerFace(text, rows);
  const bare = text.split('\n').filter(function (l) {
    return l.indexOf('采纳：') !== 0 && l.indexOf('不采纳：') !== 0;
  }).join('\n');
  const hold = [];
  const addWall = [];
  const addAnchor = [];
  split.onW.forEach(function (item) {
    const n = String(item.needle || '');
    if (!n) return;
    if (text.indexOf('采纳：`' + n + '`') >= 0 || text.indexOf('不采纳：`' + n + '`') >= 0) return;
    if (bare.indexOf(n) >= 0) { hold.push(n); return; }
    if (addWall.indexOf(n) < 0) addWall.push(n);
  });
  split.onA.forEach(function (a) {
    if (text.indexOf('采纳：' + a) >= 0 || text.indexOf('不采纳：' + a) >= 0) return;
    if (bare.indexOf(a) >= 0) { hold.push(a); return; }
    addAnchor.push(a);
  });
  let out = text;
  if (addWall.length || addAnchor.length) {
    const block = [];
    if (out.indexOf('## 台账点名') < 0) block.push('', '## 台账点名', '');
    addWall.forEach(function (n) { block.push('不采纳：`' + n + '`'); });
    if (out.indexOf('## 台账锚') < 0) block.push('', '## 台账锚', '');
    addAnchor.forEach(function (a) { block.push('不采纳：' + a); });
    if (!/\n$/.test(out)) out += '\n';
    out += block.join('\n') + '\n';
  }
  if (split.offA.length) {
    process.stdout.write('[report] 台账未点名 ' + split.offA.length + ' 枚（不在本稿件面）\n');
  }
  return { md: out, hold: hold, addedWall: addWall.length, addedAnchor: addAnchor.length };
}
function consumeLedger(md, fails) {
  const planVer = require('./lib/tenonrail-impl-audit.cjs').planDocVer(md);
  const ver = consumeVer(planVer, readStamp());
  if (ver === 'missing') {
    fails.push('开工门：盖章行缺失');
    return;
  }
  if (ver === 'skip') return;
  const legacyN = legacyFaceCount(readJsonl(ROOT));
  if (legacyN) process.stdout.write('[report] 旧账 ' + legacyN + ' 行无件面\n');
  if (ver === 'report') {
    process.stdout.write('[report] 高于盖章只报不拦：' + planVer + '\n');
  } else {
    const rows = readJsonl(ROOT).filter(function (r) {
      return r && Array.isArray(r.samples) && r.samples.length > 0;
    });
    const split = splitLedgerFace(md, rows);
    if (split.offA.length) {
      process.stdout.write('[report] 台账未点名 ' + split.offA.length + ' 枚（不在本稿件面）\n');
    }
    split.onA.forEach(function (anc) {
      if (md.indexOf('采纳：' + anc) < 0 && md.indexOf('不采纳：' + anc) < 0) {
        fails.push('开工门：台账有补句未点名 ' + anc);
      }
    });
  }
  bindWalls(md, fails);
}
function parseAdoptAnchors(md) {
  const out = [];
  const re = /(?<!不)采纳：`([A-Za-z0-9_./\\:-]+)`/g;
  let m;
  while ((m = re.exec(String(md || '')))) {
    const p = String(m[1] || '').replace(/:\d+$/, '');
    if (p.indexOf('/') < 0) continue;
    if (p) out.push(p);
  }
  return out;
}
function adoptReverify(md, root, fails) {
  const anchors = parseAdoptAnchors(md);
  if (!anchors.length) return;
  const parent = (String(md || '').match(/开刀父提交 = HEAD：\s*`?([0-9a-f]{7,40})/) || [])[1];
  if (!parent) { fails.push('翻面门：开刀父提交未钉'); return; }
  const names = String(execFileSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only', parent + '..HEAD'], { cwd: root || ROOT, encoding: 'utf8' })).split(/\r?\n/);
  anchors.forEach(function (a) {
    if (names.indexOf(a) < 0) fails.push('翻面门：未回验');
  });
}
function verifyLedger(root, planRel) {
  const fails = [];
  const abs = path.join(root, outRel(planRel).replace(/\//g, path.sep));
  const src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  const base = path.basename(planRel);
  const row = readJsonl(root).filter(function (r) { return r && r.plan === base; }).pop();
  if (!row) { fails.push('台账无此方案行，重跑 --write'); return fails; }
  const win = (src.match(/窗口内 (\d+) 条/) || [])[1];
  const calls = (src.match(/合计：调用 (\d+) 次/) || [])[1];
  const mins = (src.match(/活跃 ([0-9.]+) 分钟/) || [])[1];
  if (String(row.window_count) !== String(win) || String(row.calls) !== String(calls) || String(row.active_min) !== String(mins)) {
    fails.push('台账与件数字不符，重跑 --write');
  }
  return fails;
}
function main() {
  const evolve = require('./lib/tenonrail-evolve-skip.cjs');
  const jumped = evolve.shouldSkip(process.argv);
  if (jumped) {
    process.stdout.write('[进化] 这条命令跑过，所读文件未变，直接停，不再重跑。要重跑：TENONRAIL_EVOLVE_RERUN=1\n');
    process.exit(jumped.code);
  }
  evolve.armExit(process.argv);
  const root = ROOT;
  const argv = process.argv.slice(2);
  const plan = arg(argv, 'plan');
  if (!plan) {
    process.stderr.write('[tenonrail-plan-retro] 用法：--plan=docs/某实施方案.md [--from --to --session --write --verify --json --fill-names --dry-run]\n');
    process.exit(2);
  }
  const planRel = plan.replace(/\\/g, '/');
  if (hasFlag(argv, 'fill-names')) {
    const abs = resolveDocsMdReal(planRel, root);
    const srcMd = fs.readFileSync(abs, 'utf8');
    const filled = fillLedgerNames(srcMd);
    const dry = hasFlag(argv, 'dry-run');
    if (!dry) {
      fs.writeFileSync(abs, filled.md);
      /* 机器写账：补墙也是机器改稿（主人 2026-11-16 令「堵死手动改稿」）。
         干跑不写盘不记账；真写才记，pre-commit 据此认它是机器产物。 */
      try {
        const led = require('./lib/tenonrail-machine-ledger.cjs');
        led.record(led.ROOT, 'fill', path.relative(led.ROOT, abs));
      } catch (e) { /* 记账失败由 pre-commit 兜底拦 */ }
    }
    filled.hold.forEach(function (h) { process.stderr.write('[待人判] ' + h + '\n'); });
    process.stdout.write((dry ? '[DRY-RUN] ' : '[OK] ') + '补了墙 ' + filled.addedWall + ' 条、锚 ' + filled.addedAnchor + ' 条\n');
    process.exit(filled.hold.length ? 2 : 0);
  }
  if (hasFlag(argv, 'verify')) {
    const f = verifyRetro(root, planRel);
    verifyLedger(ROOT, planRel).forEach(function (x) { f.push(x); });
    if (f.length) {
      f.forEach(function (x) { process.stderr.write('[FAIL] ' + x + '\n'); });
      process.exit(1);
    }
    process.stdout.write('[OK] 复盘件与现算一致（' + outRel(planRel) + '）\n');
    process.exit(0);
  }
  const r = runRetro(root, {
    plan: planRel,
    from: arg(argv, 'from'),
    to: arg(argv, 'to'),
    session: arg(argv, 'session'),
  });
  if (!r.ok) {
    (r.fails || []).forEach(function (x) { process.stderr.write('[FAIL] ' + x + '\n'); });
    process.exit(1);
  }
  if (r.skip) {
    process.stdout.write('[skip] ' + r.reason + '\n');
    process.exit(0);
  }
  if (hasFlag(argv, 'write')) {
    const abs = path.join(root, r.outRel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, r.doc, 'utf8');
    const cutSha = String(execFileSync('git', ['-c', 'core.quotepath=false', 'rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })).trim();
    const base = path.basename(planRel);
    let planMd = '';
    try { planMd = fs.readFileSync(resolveDocsMdReal(planRel, root), 'utf8'); } catch (ePlan) { planMd = ''; }
    const up = upsertLedger(ROOT, {
      key: ledgerKey(base, cutSha),
      plan: base,
      cut_sha: cutSha,
      from: (r.doc.match(/窗口：(\S+)/) || [])[1] || '',
      to: (r.doc.match(/→ (\S+)（/) || [])[1] || '',
      window_count: Number((r.doc.match(/窗口内 (\d+) 条/) || [])[1] || 0),
      calls: Number((r.doc.match(/合计：调用 (\d+) 次/) || [])[1] || 0),
      active_min: (r.doc.match(/活跃 ([0-9.]+) 分钟/) || [])[1] || '',
      fileFace: planFileFace(planMd),
      ledgerFields: ['key', 'plan', 'cut_sha', 'from', 'to', 'window_count', 'calls', 'active_min', 'samples', 'fileFace', 'ledgerFields'],
      samples: (r.samples || []).map(function (s) {
        return { fp: s.fp || trace.redFp(s.text || ''), kind: s.kind || '', anchor: s.anchor || '', needle: s.needle || '', wall: s.wall || '' };
      })
    });
    if (!up || up.ok !== true) {
      process.stderr.write('[FAIL] ' + ((up && up.why) || '台账行缺格') + '\n');
      process.exit(1);
    }
    process.stdout.write('[写] 复盘件：' + r.outRel + '\n');
  }
  if (hasFlag(argv, 'json')) {
    process.stdout.write(JSON.stringify({ segs: r.segs, totals: r.totals, samples: r.samples }, null, 2) + '\n');
  } else {
    process.stdout.write(r.doc);
  }
  process.exit(0);
}

module.exports = {
  OUT_DIR: OUT_DIR,
  RETRO_FROM: RETRO_FROM,
  runRetro: runRetro,
  verifyRetro: verifyRetro,
  verifyLedger: verifyLedger,
  retroArtifact: retroArtifact,
  outRel: outRel,
  selfCheck: selfCheck,
  planFileFace: planFileFace,
  ledgerShapeMiss: ledgerShapeMiss,
  legacyFaceCount: legacyFaceCount,
  splitLedgerFace: splitLedgerFace,
  consumeLedger: consumeLedger,
  peelLedgerFail: peelLedgerFail,
  fillFromRows, fillLedgerNames: fillLedgerNames,
  readStamp: readStamp,
  readJsonl: readJsonl,
  adoptReverify: adoptReverify,
  upsertLedger: upsertLedger,
  ledgerKey: ledgerKey,
  RULE_VERSION,
  consumeVer: consumeVer,
};

if (require.main === module) main();
