'use strict';
/**
 * 取证加强（2026-11-21）：一级工具只产 attempts；heart 仍走 fill-heart 正式路径。
 * 三轮后 verdict=exhausted-rounds，退 3（不与 C 层退 4 混码）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const MAX_ROUNDS = 3;

function logPath(planRel) {
  const base = path.basename(String(planRel || 'plan'), '.md');
  const dir = path.join(ROOT, 'docs/wip/_evidence-attempts');
  return { dir: dir, file: path.join(dir, base + '.jsonl') };
}

function appendAttempt(planRel, entry) {
  const lp = logPath(planRel);
  try { fs.mkdirSync(lp.dir, { recursive: true }); } catch (e) { /* 目录在则跳过 */ }
  const line = JSON.stringify(Object.assign({ at: new Date().toISOString() }, entry)) + '\n';
  fs.appendFileSync(lp.file, line, 'utf8');
}

/** 套件名只认稿内硬锚；猜不出就不跑 probe */
function resolveSuiteFromPlan(md) {
  const src = String(md || '');
  const mGate = src.match(/本刀闸\/规范文件清单：[^\n]*regression\/local\/([\w.-]+)\.cjs/);
  if (mGate) return mGate[1].replace(/\.cjs$/, '');
  const mNeighbor = src.match(/邻居套件须仍绿\s+`regression\/local\/([\w.-]+)\.cjs`/);
  if (mNeighbor) return mNeighbor[1].replace(/\.cjs$/, '');
  const mSelf = src.match(/regression\/local\/([\w.-]+-heart)\.cjs/);
  if (mSelf) return mSelf[1].replace(/\.cjs$/, '');
  const mAny = src.match(/`regression\/local\/([\w.-]+)\.cjs`/);
  if (mAny) return mAny[1].replace(/\.cjs$/, '');
  return '';
}

function collectTier1Attempts(planRel, md) {
  const attempts = [];
  const scope = require('./tenonrail-plan-deep-root.cjs').productScopePaths(md);
  const file = scope && scope[0] ? scope[0] : '';
  if (file) {
    const brief = require('./tenonrail-draft-brief.cjs');
    const b = brief.briefOf({ file: file, plan: planRel, term: '' });
    attempts.push({ kind: 'brief', tier: 1, autoFill: false, note: '函数清单仅进 attempts', file: file, ok: !!b.functions });
    if (b.history && b.history.commits && b.history.commits.length) {
      attempts.push({
        kind: 'git-log-S', tier: 1, autoFill: false,
        note: 'git log -S 不自动填 heart', file: file, commits: b.history.commits.slice(0, 5),
      });
    }
  } else {
    attempts.push({ kind: 'brief', tier: 1, autoFill: false, note: '无产品路径，未跑 brief' });
  }
  const suiteKey = resolveSuiteFromPlan(md);
  if (suiteKey) {
    const r = spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=' + suiteKey], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
      timeout: 120000,
    });
    attempts.push({
      kind: 'probe', tier: 1, autoFill: false, suite: suiteKey,
      exit: r.status, note: '套件读数不进 heart', tail: String(r.stdout || r.stderr || '').slice(-400),
    });
  } else {
    attempts.push({ kind: 'probe', tier: 1, autoFill: false, suite: '', note: '套件名无确定来源，未跑 probe' });
  }
  return attempts;
}

/** 多槽争用只读统计（上线前置门） */
function slotContentionStats(md) {
  const a = require('./tenonrail-draft-anchors.cjs').auditAnchors(md, ROOT);
  const byKey = {};
  (a.anchors || []).forEach(function (row) {
    if (!row.file || !row.line) return;
    const k = row.file + ':' + row.line;
    if (!byKey[k]) byKey[k] = [];
    if (row.quote) byKey[k].push(row.quote.slice(0, 40));
  });
  const rows = [];
  Object.keys(byKey).forEach(function (k) {
    const qs = byKey[k];
    const uniq = qs.filter(function (q, i, a) { return a.indexOf(q) === i; });
    if (uniq.length > 1) rows.push({ key: k, quotes: uniq.length, samples: uniq.slice(0, 3) });
  });
  return { contested: rows.length, rows: rows.slice(0, 20) };
}

function stillGap(res) {
  return res.exitCode === 3
    || (Array.isArray(res.unfillable) && res.unfillable.length > 0)
    || (res.after && res.after.nonWallGapCount > 0);
}

/**
 * @param {string} planRel
 * @param {object} res fillCell 读数（就地改）
 * @param {{ dryRun?: boolean, probePlan?: Function }} opts
 */
function supplementRounds(planRel, res, opts) {
  opts = opts || {};
  if (opts.dryRun || res.frozen || res.exitCode === 4) return res;
  if (!stillGap(res) && res.exitCode !== 3) return res;

  /* 2026-11-25b（第四轮自查）：加 root 边界，--plan=../../敏感文件 不再被读进证据账。 */
  const rel = String(planRel || '').replace(/\\/g, '/');
  const norm = path.posix.normalize(rel);
  if (!rel || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || norm === '..' || norm === '.'
    || norm.indexOf('../') === 0) {
    return Object.assign(res, { exitCode: 2, why: '越权 plan 路径（不许越出仓库根）' });
  }
  const full = path.resolve(ROOT, norm.split('/').join(path.sep));
  const back = path.relative(ROOT, full);
  if (back === '..' || back.indexOf('..' + path.sep) === 0 || path.isAbsolute(back)) {
    return Object.assign(res, { exitCode: 2, why: '越权 plan 路径（不许越出仓库根）' });
  }
  let round = 0;
  const allAttempts = [];
  res.contentionStats = slotContentionStats(fs.readFileSync(full, 'utf8'));

  while (round < MAX_ROUNDS && stillGap(res)) {
    round += 1;
    const md = fs.readFileSync(full, 'utf8');
    const attempts = collectTier1Attempts(planRel, md);
    attempts.forEach(function (a) {
      appendAttempt(planRel, Object.assign({ round: round, plan: planRel }, a));
    });
    allAttempts.push.apply(allAttempts, attempts);

    /* 一级只补机械引文；heart 走 fill-heart 正式取证，不用 log/brief 自动填语义槽 */
    const anchors = require('./tenonrail-draft-anchors.cjs');
    const q = anchors.fillBareQuotes(md, ROOT);
    if (q.filled > 0 && q.src !== md) {
      fs.writeFileSync(full, q.src, 'utf8');
      res.written = true;
      res.filledQuotes = (res.filledQuotes || 0) + q.filled;
    }
    const heart = require('./tenonrail-draft-fill-heart.cjs').applyPlan(planRel, { dryRun: false, root: ROOT });
    if (heart.wrote) res.written = true;
    res.filledHeart = heart.filled || res.filledHeart;
    res.heartUnfillable = heart.unfillable || res.heartUnfillable;

    if (typeof opts.probePlan === 'function') {
      const after = opts.probePlan(planRel);
      res.after = {
        draftExit: after.draftExit, checkExit: after.checkExit,
        failCount: after.failCount, writingGapCount: after.writingGapCount,
        nonWallGapCount: after.nonWallGapCount,
        draftGreen: after.draftGreen,
      };
      res.unfillable = (after.nonWallGaps || res.unfillable || []).slice();
      if (after.draftGreen) {
        res.ok = true;
        res.exitCode = 0;
        res.verdict = 'green';
        break;
      }
      if (!after.nonWallGapCount && after.writingGapCount === 0) {
        res.exitCode = 1;
        break;
      }
      res.exitCode = 3;
    }
  }

  res.evidenceRound = round;
  res.attempts = allAttempts;

  if (round >= MAX_ROUNDS && stillGap(res)) {
    res.verdict = 'exhausted-rounds';
    res.exitCode = 3;
    res.reason = (res.reason || '') + '；补证 ' + MAX_ROUNDS + ' 轮仍缺槽（verdict=exhausted-rounds，非 C 层退 4）';
  }
  return res;
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('resolveSuiteFromPlan 邻居套件', resolveSuiteFromPlan('邻居套件须仍绿 `regression/local/foo.cjs`') === 'foo');
  t('resolveSuiteFromPlan 无来源', resolveSuiteFromPlan('# t\n') === '');
  const md = '# t\n本刀产品文件清单：content/js/a.js\n';
  t('productScopePaths 有路径', (require('./tenonrail-plan-deep-root.cjs').productScopePaths(md) || []).indexOf('content/js/a.js') >= 0);
  t('productScopePaths 无清单', require('./tenonrail-plan-deep-root.cjs').productScopePaths('本刀产品文件清单：无（纯闸刀）\n') === null);
  const anchors = require('./tenonrail-draft-anchors.cjs');
  const ar = anchors.auditAnchors(
    '# t\n\n`scripts/tenonrail-draft-machine.cjs:2-999999` `0123456789abcdefgh`\n', ROOT);
  t('区间超界 missing', (ar.missing || []).some(function (r) { return /区间超界/.test(r.why); }));
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rail-anchor-'));
  try {
    const rel = 'content/js/other.js';
    const code = 'const separateTarget = 42;';
    fs.mkdirSync(path.join(dir, 'content/js'), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), code + '\n');
    const oos = '# t\n本刀产品文件清单：content/js/only.js\n\n`' + rel + ':1` `' + code + '`\n';
    const ar2 = anchors.auditAnchors(oos, dir);
    t('out-of-scope 档', ar2.outOfScopeCount === 1 && ar2.missing.length === 0);
    t('同一引用换成在册路径后必须命中', anchors.auditAnchors(oos.replace('content/js/only.js', rel), dir).okCount === 1);
  } finally { fs.rmSync(dir, {recursive:true,force:true}); }
  t('MAX_ROUNDS 为 3', MAX_ROUNDS === 3);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module) {
  const r = selfCheck();
  (r.checks || []).forEach(function (c) {
    process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n');
  });
  process.exit(r.ok ? 0 : 1);
}

module.exports = {
  ROOT: ROOT,
  MAX_ROUNDS: MAX_ROUNDS,
  resolveSuiteFromPlan: resolveSuiteFromPlan,
  collectTier1Attempts: collectTier1Attempts,
  slotContentionStats: slotContentionStats,
  supplementRounds: supplementRounds,
  appendAttempt: appendAttempt,
  selfCheck: selfCheck,
};