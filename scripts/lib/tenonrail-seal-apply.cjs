'use strict';
/**
 * 入库机 · 自动桶入库（阶段 B ledger/doc，阶段 C +machine-code）
 * 不直接 git commit；一律 spawn tenonrail-seal-commit --intent=explicit
 */
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function readStagedPaths() {
  try {
    const h = require('../tenonrail-git-hygiene.cjs').classify();
    return (h && h.staged) ? h.staged.map(function (p) { return String(p).replace(/\\/g, '/'); }) : [];
  } catch (e) {
    return [];
  }
}

function defaultAutoBucketIds() {
  const bucket = require('./tenonrail-seal-bucket.cjs');
  return bucket.bucketIds().filter(function (id) { return bucket.bucketMeta(id).autoApply; });
}

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function parseOnly(argv) {
  const allowed = defaultAutoBucketIds();
  const raw = argVal(argv, 'only');
  if (!raw) return { ids: allowed.slice(), dropped: [] };
  const want = raw.split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
  const ids = want.filter(function (id) { return allowed.indexOf(id) >= 0; });
  const dropped = want.filter(function (id) { return allowed.indexOf(id) < 0; });
  return { ids: ids, dropped: dropped };
}

function filterConcurrentSafe(paths) {
  /* 标准化：收拢到 tenonrail-deploy-commit-guard.filterConcurrentSafe（不再自带副本） */
  return require('./tenonrail-deploy-commit-guard.cjs').filterConcurrentSafe(paths);
}

function collectBatches(plan, onlyIds, maxBatches, concurrent) {
  const out = [];
  onlyIds.forEach(function (id) {
    const b = plan.buckets[id];
    if (!b || !b.autoApply || !b.batches || !b.batches.length) return;
    b.batches.forEach(function (batch) {
      let files = batch.files.slice();
      if (concurrent) {
        const before = files.length;
        files = filterConcurrentSafe(files);
        if (!files.length) return;
        if (files.length < before) {
          /* 并发入库：剔掉发版表面件，余件另成一批 */
        }
      }
      out.push({
        bucket: id,
        bucketLabel: b.label,
        n: batch.n,
        count: files.length,
        files: files,
        message: batch.message || ('docs: seal-machine ' + id + ' batch ' + batch.n),
      });
    });
  });
  if (maxBatches > 0) return out.slice(0, maxBatches);
  return out;
}

function verifyCodeBatch(files, skip) {
  if (skip) return { ok: true, lines: [] };
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const lines = [];
  let ok = true;
  const split = editGuard.splitVerifyFresh(files, { root: ROOT });
  const reuse = { verifiedPaths: split.need.length, reusedPaths: split.skipped.length,
    rate: files.length ? split.skipped.length / files.length : null };
  if (split.skipped.length) {
    lines.push('[skip] verify 账本已覆盖 ' + split.skipped.length + ' 件（与 pre-commit judge 同口径）');
  }
  const groups = {};
  split.need.forEach(function (f) {
    const s = editGuard.suggestVerify(f, { root: ROOT });
    const cmd = s.cmd || ('node --check ' + f);
    if (!groups[cmd]) groups[cmd] = [];
    groups[cmd].push(f);
  });
  if (!split.need.length) return { ok: true, lines: lines, reuse };
  const tasks = Object.keys(groups).map(function (cmd) {
    return {
      tag: cmd.slice(0, 80),
      argv: [
        'scripts/lib/tenonrail-edit-guard.cjs', '--verify',
        '--paths=' + groups[cmd].join(','), '--cmd=' + cmd,
      ],
      opts: { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    };
  });
  const parallel = require('./tenonrail-spawn-parallel.cjs');
  const maxPar = Number(process.env.TENONRAIL_VERIFY_PARALLEL_MAX || 3) || 3;
  const results = parallel.spawnSyncParallel(tasks, { max: maxPar });
  results.forEach(function (r) {
    if (r.status !== 0) {
      ok = false;
      lines.push('[FAIL] verify ' + String(r.tag || '').slice(0, 120));
      const tail = String(r.stderr || r.stdout || '').trim().split('\n').slice(-2).join(' ');
      if (tail) lines.push('  ' + tail.slice(0, 240));
    }
  });
  return { ok: ok, lines: lines, reuse };
}

function verifyLedgerBatch(files, skip, { root = ROOT } = {}) {
  if (skip) return { ok: true, lines: [] };
  const lines = [];
  let ok = true;
  files.forEach(function (f) {
    if (!/\.(json|jsonl)$/i.test(f)) return;
    /* 2026-11-25 修（实测事故）：原来对这些文件也跑 
ode --check——但 --check 只认 JS，
       JSON 一律被判语法错，于是**每一个 json 台账提交都被拒**（本笔就撞上）。
       正确判据：.json 用 JSON.parse；.jsonl 逐行 JSON.parse。 */
    const abs = require('path').join(root, f);
    try {
      const raw = require('fs').readFileSync(abs, 'utf8');
      if (/\.jsonl$/i.test(f)) {
        String(raw).split(/\r?\n/).filter(Boolean).forEach(function (ln, idx) {
          try { JSON.parse(ln); } catch (eL) { throw new Error('第 ' + (idx + 1) + ' 行：' + eL.message); }
        });
      } else {
        JSON.parse(raw);
      }
    } catch (e) {
      ok = false;
      lines.push('[FAIL] ledger ' + (/\.jsonl$/i.test(f) ? 'jsonl' : 'json') + ' 语法 ' + f + '（' + String(e.message || e).slice(0, 60) + '）');
    }
  });
  return { ok: ok, lines: lines };
}

function verifyDocBatch(files, skip) {
  if (skip) return { ok: true, lines: [] };
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const lines = [];
  let ok = true;
  files.forEach(function (f) {
    if (!/\.md$/i.test(f)) return;
    const cmd = 'node scripts/lib/tenonrail-edit-guard.cjs --doc-check ' + f;
    /* 2026-11-25（进化清单 L2/S4）：doc-check 原来不记账 ⇒ dispatch 与 seal-commit
       两进程各跑一遍。这里与 code verify 同口径：先查账，跑绿后写账。 */
    if (editGuard.hasFreshVerifyRecord(f, { root: ROOT, cmd: cmd })) {
      lines.push('[skip] doc-check 账本已覆盖 ' + f);
      return;
    }
    const r = spawnSync(process.execPath, ['scripts/lib/tenonrail-edit-guard.cjs', '--doc-check', f], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    if (r.status !== 0) {
      ok = false;
      lines.push('[FAIL] doc-check ' + f);
      const tail = String(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ');
      if (tail) lines.push('  ' + tail.slice(0, 240));
      return;
    }
    editGuard.appendLedger({
      at: new Date().toISOString(), action: 'verify', machine: 'tenonrail-seal-apply',
      cmd: cmd, paths: [f], exitCode: 0, out: '',
    }, ROOT);
  });
  return { ok: ok, lines: lines };
}

function runSealCommitBatch(batch, dryRun, skipVerify) {
  const cargs = [
    'scripts/tenonrail-seal-commit.cjs',
    '--intent=explicit',
    '--message=' + batch.message,
  ];
  if (batch.files.some(function (f) { return /\.md$/i.test(f); })) cargs.push('--allow-doc');
  batch.files.forEach(function (f) { cargs.push('--file=' + f); });
  /* 2026-11-25（进化清单 L1）：与 dispatch.sealCommitArgvFrom 同口径透传双钥匙。 */
  if (skipVerify) cargs.push('--skip-verify');
  if (!dryRun) cargs.push('--apply');
  const r = spawnSync(process.execPath, cargs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
  });
  return {
    ok: r.status === 0,
    status: r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
    cmd: 'node ' + cargs.join(' '),
  };
}

/**
 * @param {object} opts
 * @param {object} opts.plan from buildBuckets
 * @param {object} opts.deploy from deployContext
 * @param {string[]} opts.argv process.argv.slice(2) without machine name
 */
function runApply(opts) {
  const argv = (opts && opts.argv) || [];
  const plan = opts.plan;
  const deploy = opts.deploy || {};
  const dryRun = argv.indexOf('--dry-run') >= 0;
  const realApply = argv.indexOf('--apply') >= 0 && !dryRun;
  const svGate = require('./tenonrail-seal-verify-gate.cjs').resolveSkipVerify(argv);
  const concurrent = opts.mode === 'concurrent' || argv.indexOf('--concurrent') >= 0;
  const onlyParse = parseOnly(argv);
  const onlyIds = onlyParse.ids;
  const maxB = parseInt(argVal(argv, 'max-batches') || '0', 10) || 0;

  if (!plan || !plan.buckets) {
    return { ok: false, status: 2, lines: ['[FAIL] 缺 plan'], dryRun: dryRun, realApply: realApply };
  }
  if (!onlyIds.length) {
    return {
      ok: false,
      status: 2,
      lines: ['[FAIL] --only= 须含 auto 桶：' + defaultAutoBucketIds().join(',')],
      dryRun: dryRun,
      realApply: realApply,
    };
  }
  if (svGate.reject) {
    return {
      ok: false,
      status: 2,
      lines: svGate.lines.slice(),
      dryRun: dryRun,
      realApply: realApply,
    };
  }
  const skipVerify = svGate.skip;

  const batches = collectBatches(plan, onlyIds, maxB, concurrent);
  const lines = svGate.lines.slice();
  if (onlyParse.dropped.length) {
    lines.push('[warn] --only= 忽略非法桶：' + onlyParse.dropped.join(',') + '（合法：' + defaultAutoBucketIds().join(',') + '）');
  }
  lines.push('[入库机] ' + (concurrent ? '并发' : '正常') + '入库：桶 ' + onlyIds.join(',') +
    '　拟执行 ' + batches.length + ' 笔' +
    (dryRun ? '（dry-run）' : realApply ? '（真实 apply）' : '（须 --apply 或 --dry-run）'));

  const bulkBlocked = deploy.gitBusy || (deploy.applyBlocked && !concurrent);
  if (realApply && bulkBlocked) {
    lines.push('[FAIL] 禁止 apply：' + (deploy.applyBlockWhy || []).join('；'));
    return { ok: false, status: 2, lines: lines, dryRun: false, realApply: true };
  }
  if (concurrent && realApply) {
    const warn = judgePathsWarn(
      batches.reduce(function (acc, b) { return acc.concat(b.files); }, []));
    if (warn) lines.push('[warn] ' + warn);
  }
  if (realApply) {
    const stagedEarly = readStagedPaths();
    if (stagedEarly.length) {
      lines.push('[FAIL] 暂存面非空（' + stagedEarly.length + ' 件）——须先落盘或与点名集合完全一致后 --reuse-staged');
      stagedEarly.slice(0, 10).forEach(function (p) { lines.push('  - ' + p); });
      lines.push('　→ 清暂存：git restore --staged .');
      lines.push('　→ 点名已 stage：node scripts/tenonrail-seal-commit.cjs --intent=explicit --apply --reuse-staged --file=…');
      return { ok: false, status: 2, lines: lines, dryRun: false, realApply: true, done: 0 };
    }
  }
  if (realApply && !batches.length) {
    lines.push('[FAIL] 无可 apply 批次（桶空）；只读 --plan');
    return { ok: false, status: 2, lines: lines, dryRun: false, realApply: true };
  }
  if (!dryRun && !realApply) {
    lines.push('[FAIL] 请加 --dry-run 预演或 --apply 入库');
    return { ok: false, status: 2, lines: lines, dryRun: false, realApply: false };
  }

  if (!batches.length) {
    lines.push('[FAIL] 无可 apply 批次（桶空、并发已剔光，或仅 block 桶有件）；未入库');
    lines.push('　→ 先只读：node scripts/tenonrail-seal-machine.cjs --plan');
    lines.push('　→ 有点名件：node scripts/tenonrail-seal-commit.cjs --intent=explicit --file=…');
    return { ok: false, status: 2, lines: lines, dryRun: dryRun, realApply: realApply, done: 0 };
  }

  let done = 0;
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    lines.push('');
    lines.push('## ' + batch.bucketLabel + ' 第 ' + batch.n + ' 笔（' + batch.count + ' 件）');
    if (!skipVerify) {
      if (batch.bucket === 'ledger' && realApply) {
        const v = verifyLedgerBatch(batch.files, false);
        v.lines.forEach(function (ln) { lines.push(ln); });
        if (!v.ok) {
          lines.push('[FAIL] ledger 账本 json 语法未绿');
          return { ok: false, status: 1, lines: lines, dryRun: dryRun, realApply: realApply, done: done };
        }
      }
      if (batch.bucket === 'machine-doc') {
        const v = verifyDocBatch(batch.files, false);
        v.lines.forEach(function (ln) { lines.push(ln); });
        if (!v.ok) {
          lines.push('[FAIL] 施工口 doc-check 未绿，停止本笔（跳过须 TENONRAIL_SEAL_SKIP_VERIFY=1 且 --skip-verify）');
          return { ok: false, status: 1, lines: lines, dryRun: dryRun, realApply: realApply, done: done };
        }
      }
      if (batch.bucket === 'machine-code') {
        /* dry-run 只预演命令，不跑整包 regression（防 30s 闸超时） */
        const v = verifyCodeBatch(batch.files, skipVerify || dryRun);
        v.lines.forEach(function (ln) { lines.push(ln); });
        if (!v.ok) {
          lines.push('[FAIL] 施工口 verify 未绿，停止本笔（套件须绿；跳过须 TENONRAIL_SEAL_SKIP_VERIFY=1 且 --skip-verify）');
          return { ok: false, status: 1, lines: lines, dryRun: dryRun, realApply: realApply, done: done };
        }
      }
    }
    if (dryRun) {
      const preview = runSealCommitBatch(batch, true, skipVerify);
      lines.push('[dry-run] ' + preview.cmd);
      done += 1;
      continue;
    }
    const r = runSealCommitBatch(batch, false, skipVerify);
    if (r.out.trim()) {
      r.out.trim().split('\n').slice(-8).forEach(function (ln) { lines.push(ln); });
    }
    if (!r.ok) {
      lines.push('[FAIL] seal-commit exit ' + r.status);
      if (done > 0) {
        lines.push('[warn] 半成功：前 ' + done + ' 笔已入库，本笔未绿');
        lines.push('　→ 续跑：node scripts/tenonrail-seal-machine.cjs --apply --only=' + batch.bucket +
          ' --max-batches=1（或缩小 --plan 看余批次）');
        /* 2026-11-25（进化清单 L4）：原来印省略号，主人照抄必撞 exit 7。
           与 seal-commit.cjs keyOf 同算法（点名排序后 join）。 */
        const retryKey = 'seal-commit:explicit:' + batch.files.slice().sort().join(',');
        lines.push('　→ 若 loop-guard 拦重复入口：node scripts/tenonrail-loop-guard.cjs --reset --key=' + retryKey);
      }
      return { ok: false, status: r.status || 1, lines: lines, dryRun: false, realApply: true, done: done };
    }
    lines.push('[OK] 已入库 batch ' + batch.bucket + '-' + batch.n);
    done += 1;
  }

  lines.push('');
  lines.push('[入库机] 完成 ' + done + '/' + batches.length + ' 笔');
  return { ok: true, status: 0, lines: lines, dryRun: dryRun, realApply: realApply, done: done };
}

function judgePathsWarn(paths) {
  /* 标准化：收拢到 tenonrail-deploy-commit-guard.judgePathsWarn（不再自带副本） */
  return require('./tenonrail-deploy-commit-guard.cjs').judgePathsWarn(paths);
}

module.exports = {
  ROOT: ROOT,
  readStagedPaths: readStagedPaths,
  defaultAutoBucketIds: defaultAutoBucketIds,
  parseOnly: parseOnly,
  collectBatches: collectBatches,
  filterConcurrentSafe: filterConcurrentSafe,
  verifyDocBatch: verifyDocBatch,
  verifyCodeBatch: verifyCodeBatch,
  verifyLedgerBatch: verifyLedgerBatch,
  runApply: runApply,
  runSealCommitBatch: runSealCommitBatch,
};