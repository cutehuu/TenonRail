'use strict';

/**
 * 三审三核硬闸（规范 §4.2-712）。
 * 锁件必须在。字面 3/3 不是六轮审结。
 * 开刀 commit 晚于 scripts/lib/tenonrail-knife-review.cjs 入库那一笔时，
 * 还须有审结，且每节原文对得上磁盘。
 * 开刀前 R1–R3 与落刀后 C1–C3 必须各落一份 3/3 锁件；
 * 锁件里 plan_blob 必须等于方案正文（「## 变更日志」节不计）当前的 git hash-object ——
 * 正文改过而锁没重写即红；只追加变更日志不失效（降锁税）。
 * 生效范围：开刀 commit 晚于本库被加入仓库那一笔的方案（从此刻起，旧刀不追溯）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const KINDS = ['gap3', 'check3'];

function planVer(md) {
  const m = String(md || '').match(/文档版本：\s*([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]*)/);
  return m ? m[1] : '';
}

/** 本库被加入仓库的那一笔的时间戳；0 表示还没提交（此时一律不核）。 */
function enforceFromCt(root) {
  const r = spawnSync('git', ['log', '--diff-filter=A', '--format=%ct', '-1', '--', 'scripts/lib/tenonrail-knife-process.cjs'], {
    cwd: root,
    encoding: 'utf8'
  });
  return Number(String(r.stdout || '').trim()) || 0;
}

/** 方案钉住的开刀 commit 时间戳；未钉返回 0。 */
function cutCt(root, md) {
  const m = String(md || '').match(/开刀 commit[^\n`]{0,10}`([a-f0-9]{7,40})`/);
  if (!m) return 0;
  const r = spawnSync('git', ['show', '-s', '--format=%ct', m[1]], { cwd: root, encoding: 'utf8' });
  return Number(String(r.stdout || '').trim()) || 0;
}

function cutAfterEnforce(cut, enforce) {
  return cut > 0 && enforce > 0 && cut > enforce;
}

function needsProcess(root, md) {
  return cutAfterEnforce(cutCt(root, md), enforceFromCt(root));
}

/**
 * 「已开刀」的申报只认**表头行首**那一行（STATE-DECL-ANCHOR，规范 §4.2-712 的适用范围口径）。
 * 正文里引用别的稿的 `状态：已开刀`（台账/看板的上一班记录）不算申报——判定只此一家，
 * checkPlan 与在册扫描都从这一枚取，不许再留第二份正则（全角／半角冒号同形；行首后的括注长尾照收）。
 */
function declaresOpened(md) {
  const t = String(md == null ? '' : md);
  return /^状态：\s*已开刀/m.test(t) || /^状态:\s*已开刀/m.test(t);
}

function lockSatisfies(text, planRel, blob, kind) {
  const t = String(text || '');
  if (!/3\/3/.test(t)) return false;
  if (t.indexOf('plan=' + planRel) < 0) return false;
  const m = t.match(/plan_blob=([a-f0-9]{40})/);
  if (!m || m[1] !== String(blob || '')) return false;
  if (!/conclusion=\S/.test(t)) return false;
  if (!/at=\S/.test(t)) return false;
  if (kind === 'check3') {
    const e = t.match(/^evidence=(.+)$/m);
    if (!e) return false;
    if (e[1].indexOf('exit=0') < 0) return false;
    if (e[1].indexOf('suites=') < 0) return false;
  }
  return true;
}

/**
 * 忽略节清单（判据本体只此一家）：节名取自 tenonrail-review-chain.cjs 导出的 CHAIN_HEAD，
 * 不另写第二份「轮次链」字面。轮次链节里每轮追加 findings/closed 不进 plan_blob，
 * 但链收敛判据仍由 chainSink 从完整 md 审 —— 忽略哈希 ≠ 忽略判据。
 */
const IGNORE_SECTION_NAMES = [
  '变更日志',
  String(require('../tenonrail-review-chain.cjs').CHAIN_HEAD).replace(/^##[ \t]*/, '')
];

/** 去掉忽略节后的正文；plan_blob 只钉正文，往日志/轮次链里追记不失效。 */
function planBody(md) {
  const src = String(md == null ? '' : md);
  const spans = [];
  IGNORE_SECTION_NAMES.forEach(function (name) {
    const re = new RegExp('^##[ \\t]*' + name + '[^\\n]*(?:\\n|$)', 'm');
    const m = re.exec(src);
    if (!m || m.index == null) return;
    const start = m.index;
    const rest = src.slice(start + m[0].length);
    const nxt = rest.search(/^##[ \t]/m);
    const end = nxt < 0 ? src.length : start + m[0].length + nxt;
    spans.push([start, end]);
  });
  /* 没有任何忽略节 ⇒ 逐字返回原串（存量稿零影响的机械保证，不是靠推理）。 */
  if (!spans.length) return src;
  spans.sort(function (a, b) { return a[0] - b[0]; });
  /* 区间一次性算完再合并删除：避免「先删一节改了索引，另一节误吞正文」的顺序依赖。 */
  let out = '';
  let at = 0;
  spans.forEach(function (s) {
    if (s[0] < at) return;
    out += src.slice(at, s[0]);
    at = s[1];
  });
  return out + src.slice(at);
}

function planBlob(root, planRel, md) {
  let src = md;
  if (src == null) {
    const abs = path.join(root, String(planRel || '').replace(/\//g, path.sep));
    src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  }
  const r = spawnSync('git', ['hash-object', '--stdin', '--path=' + String(planRel || '')], {
    cwd: root,
    encoding: 'utf8',
    input: planBody(src)
  });
  return String(r.stdout || '').trim();
}

function locksFor(root, kind, planRel) {
  const dir = path.join(root, 'docs', 'wip');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (f) { return f.endsWith('-' + kind + '.lock'); })
    .map(function (f) {
      return { file: 'docs/wip/' + f, text: fs.readFileSync(path.join(dir, f), 'utf8') };
    })
    .filter(function (l) { return l.text.indexOf('plan=' + planRel) >= 0; });
}

function checkPlan(root, planRel, md) {
  const fails = [];
  if (!needsProcess(root, md)) return fails;
  if (!declaresOpened(md)) return fails;
  const blob = planBlob(root, planRel, md);
  require('./tenonrail-plan-door3.cjs').checkDoor3Lock(root, planRel, md).forEach(function (f) {
    fails.push(f);
  });
  KINDS.forEach(function (kind) {
    const locks = locksFor(root, kind, planRel);
    if (!locks.length) {
      fails.push('三审三核：缺 ' + kind + ' 锁件（docs/wip/*-' + kind + '.lock 内须 plan=' + planRel + '）（规范 §4.2-712）');
      return;
    }
    if (!locks.some(function (l) { return lockSatisfies(l.text, planRel, blob, kind); })) {
      fails.push('三审三核：' + kind + ' 锁件不成立（' + locks.map(function (l) { return l.file; }).join('、')
        + '；须 3/3 + plan_blob=当前正文哈希（变更日志节不计）+ conclusion= + at=）（规范 §4.2-712）');
    }
  });
  require('./tenonrail-knife-review.cjs').checkPlanReview(root, planRel, md).forEach(function (f) {
    fails.push(f);
  });
  return fails;
}

/* ── 自检单点（SSOT）：每条都是行为断言，逐条在 2026-12-07 先用探针验过成立 ── */
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const ROOT = require("path").resolve(__dirname, "..", "..");
  const rel = "docs/02-在途-夹具-2099-01-01.md";
  const md = "# 夹具稿\n\n## 步骤\n\n" + "```json\n[]\n```\n";
  let b1 = "";
  try {
    b1 = planBlob(ROOT, rel, md);
    ck("planBlob 对同一正文稳定", b1 === planBlob(ROOT, rel, md));
    ck("planBlob 随正文变化", b1 !== planBlob(ROOT, rel, md + "\n多一行"));
    ck("planBlob 是 40 位十六进制", /^[a-f0-9]{40}$/.test(b1));
    const okLock = "3/3\nplan=" + rel + "\nplan_blob=" + b1 + "\nconclusion=通过\nat=2026-12-07 21:00\n";
    ck("lockSatisfies 认成立锁", lockSatisfies(okLock, rel, b1, "gap3") === true);
    ck("lockSatisfies 拒错 plan_blob", lockSatisfies(okLock, rel, "0".repeat(40), "gap3") === false);
    ck("lockSatisfies 拒 2/3", lockSatisfies(okLock.replace("3/3", "2/3"), rel, b1, "gap3") === false);
    ck("lockSatisfies 拒缺 conclusion", lockSatisfies(okLock.replace("conclusion=通过", "conclusion="), rel, b1, "gap3") === false);
    ck("declaresOpened 认已开刀", declaresOpened("状态：已开刀") === true);
    ck("declaresOpened 拒未开刀", declaresOpened("状态：未开刀") === false);
    ck("planBody 去变更日志", planBody("## 变更日志\n- x\n\n## 步骤\n- y").indexOf("变更日志") < 0);
    /* 注意：此处 module.exports 还没赋值，只能查本作用域。 */
    ck("导出齐全（本作用域函数齐全）", [cutAfterEnforce, cutCt, enforceFromCt, needsProcess, declaresOpened, lockSatisfies, planBody, planBlob, checkPlan]
      .every(function (f) { return typeof f === "function"; }));
  } catch (e) { ck("自检不抛异常：" + (e && e.message), false); }
  return { ok: t.length > 0 && t.every(function (c) { return c.ok; }), checks: t };
}

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? "[OK] " : "[FAIL] ") + c.name + "\n"); });
  process.exit(r.ok ? 0 : 1);
}
module.exports = { selfCheck, cutAfterEnforce, cutCt, enforceFromCt, needsProcess, declaresOpened, lockSatisfies, planBody, planBlob, checkPlan, planVer };

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
