#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版环境能力闸（2026-11-20 事故修复）
 *
 * 事故：发版链在受限环境（沙箱）里跑。实测单文件写盘 20 秒，非受限环境 3 毫秒。
 *      publish 阶段要复制 785 个文件 ⇒ 4 小时。日志停在 publish 第一行，看起来像「卡死」，
 *      连续两轮被误判成「子进程崩了」，白耗两小时。
 *
 * 纪律：发版是「大量写盘 ＋ 联网上传」的重活，**只准在正常环境跑**。
 *      这里不是「慢了才拦」——链一步都还没跑，先验能力，不合格直接不进链。
 *
 * 落点：tenonrail-release-guard.enter()（第 0 道）与 deploy-orchestrator.runPipeline()（链首），
 *      两条路都过这里。链内子进程靠环境变量 TENONRAIL_ENV_PROBED_OK=1 免重复探（父进程已验）。
 *
 * 用法：
 *   node scripts/lib/tenonrail-env-capability.cjs --probe    体检并打印读数（只读，不拦）
 *   node scripts/lib/tenonrail-env-capability.cjs            同 --probe
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

/* 正常环境实测 3ms；机械盘/杀毒最慢也就几十毫秒。400ms 已经极宽松，
   越过它只能是「写入被拦截」，不是「磁盘慢」。 */
const DEFAULT_MAX_MS = Number(process.env.TENONRAIL_ENV_PROBE_MAX_MS || 400);

function writeProbe(root, bytes) {
  /* 写系统临时目录：慢的是「写入被拦截」这件事本身（跟路径无关，实测 TMP 与仓内同为 19s），
     但放 TMP 不会往工作树丢未跟踪文件，preflight 的脏件面不被探针干扰。 */
  const f = path.join(os.tmpdir(), '.tenonrail-env-probe-' + process.pid + '-' + Date.now() + '.tmp');
  const buf = Buffer.alloc(bytes || 64, 65);
  const t0 = Date.now();
  try {
    fs.writeFileSync(f, buf);
  } finally {
    try { fs.unlinkSync(f); } catch (eUn) { /* 探针文件删不掉不改变判定 */ }
  }
  return Date.now() - t0;
}

function readProbe(root) {
  const f = path.join(root, 'package.json');
  if (!fs.existsSync(f)) return -1;
  const t0 = Date.now();
  try { fs.readFileSync(f); } catch (eRead) { return -1; }
  return Date.now() - t0;
}

/** 纯判定：给三个数字，返回是否合格。反锁用它，不依赖当次计时抖动。 */
function judge(writeMs, readMs, maxMs) {
  const w = Number(writeMs);
  const r = Number(readMs);
  const m = Number(maxMs);
  if (!(w <= m)) return false;
  if (r < 0) return true;
  return r <= m;
}

/** 直接测（同步写一次）：只能在子进程里用，受限环境下它会卡到分钟级。 */
function probeDirect(root, maxMs) {
  const r0 = { ok: false, writeMs: -1, readMs: -1, maxMs: maxMs, root: root, at: new Date().toISOString() };
  r0.writeMs = writeProbe(root, 64);
  r0.readMs = readProbe(root);
  r0.ok = judge(r0.writeMs, r0.readMs, maxMs);
  return r0;
}

/**
 * 只读体检：返回读数，不判生死。
 * 2026-11-20：改成「子进程探针 + 2 秒硬超时」——受限环境里同步写一次要 188 秒，
 * 入口闸不能陪着等。超时本身就是最强证据：正常环境写 64 字节是毫秒级。
 */
function probe(opts) {
  const o = opts || {};
  const root = o.root || path.resolve(__dirname, '..', '..');
  const maxMs = Number(o.maxMs || DEFAULT_MAX_MS);
  if (o.direct) return probeDirect(root, maxMs);
  /* 2026-11-20 自查：超时可能只是本机负载高、node 启动慢（一次 2 秒判死会误伤正常环境）。
     超时重试一次，两次都超时才认定「写入被拦截」。 */
  const tries = Number(o.tries || 2);
  let last = null;
  for (let i = 0; i < tries; i += 1) {
    last = probeOnce(root, maxMs);
    if (!last.timedOut) return last;
  }
  return last;
}

function probeOnce(root, maxMs, timeoutMs) {
  const child = cp.spawnSync(process.execPath, [__filename, '--child-probe', root, String(maxMs)], {
    encoding: 'utf8',
    timeout: Number(timeoutMs || 2000),
    maxBuffer: 1024 * 1024,
  });
  if (child.error && String(child.error.code || '') === 'ETIMEDOUT') {
    return {
      ok: false, writeMs: -1, readMs: -1, maxMs: maxMs, root: root,
      timedOut: true, at: new Date().toISOString(),
    };
  }
  const out = String(child.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  try {
    return JSON.parse(out);
  } catch (eParse) {
    return {
      ok: false, writeMs: -1, readMs: -1, maxMs: maxMs, root: root,
      error: 'probe-child-failed', detail: String((child.error && child.error.code) || child.stderr || '').slice(0, 120),
      at: new Date().toISOString(),
    };
  }
}

function advice(r) {
  const measured = r.timedOut
    ? '写 64 字节超过 ' + Math.round((r.maxMs || 0) / 1000) + ' 秒仍未返回（探针被硬超时打断）'
    : '写盘 ' + r.writeMs + 'ms／读盘 ' + r.readMs + 'ms（阈值 ' + r.maxMs + 'ms）';
  const lines = [
    '当前环境：' + measured + '。',
    '这是**写入被拦截**的环境（常见于沙箱），不是发版机慢，也不是磁盘慢。',
    '在这种环境里跑，publish 阶段会把 785 个文件的复制拖成数小时，链看起来像卡死。',
    '',
    '发版只留一条正路：在正常环境（非沙箱）运行',
    '  node scripts/deploy-orchestrator.cjs ota_fast',
  ];
  return lines.join('\n');
}

/**
 * 入口断言：不合格就抛 err.code=TENONRAIL_ENV_INCAPABLE。
 * 合格的读数写进环境变量，链内子进程不再重探（否则每个子进程都要再等一次探针）。
 */
function assertCapable(opts) {
  const o = opts || {};
  /* 2026-11-25b：裸 TENONRAIL_ENV_PROBED_OK=1 曾在受限环境里直接放行发版链。
     缓存必须带父进程真探出来的写盘耗时（>=0 的数）；只设 OK 而没读数＝没探过，重探。
     跨进程继承刻意保留（链内几十个子进程不该各等一次探针）。 */
  if (String(process.env.TENONRAIL_ENV_PROBED_OK || '') === '1') {
    const cachedMs = Number(process.env.TENONRAIL_ENV_PROBED_WRITE_MS);
    if (Number.isFinite(cachedMs) && cachedMs >= 0) {
      return { ok: true, cached: true, writeMs: cachedMs, readMs: -1 };
    }
  }
  const r = probe(o);
  if (!r.ok) {
    const err = new Error(advice(r));
    err.code = 'TENONRAIL_ENV_INCAPABLE';
    err.probe = r;
    throw err;
  }
  process.env.TENONRAIL_ENV_PROBED_OK = '1';
  process.env.TENONRAIL_ENV_PROBED_WRITE_MS = String(r.writeMs);
  return r;
}

module.exports = {
  DEFAULT_MAX_MS: DEFAULT_MAX_MS,
  probe: probe,
  probeDirect: probeDirect,
  judge: judge,
  advice: advice,
  assertCapable: assertCapable,
};

if (require.main === module && process.argv[2] === '--child-probe') {
  /* 子进程直测：父进程 2 秒超时后 SIGTERM 它，读数不回也不影响判定。 */
  const r = probeDirect(process.argv[3] || path.resolve(__dirname, '..', '..'),
    Number(process.argv[4] || DEFAULT_MAX_MS));
  process.stdout.write(JSON.stringify(r) + '\n');
  process.exit(0);
}

if (require.main === module) {
  const r = probe({});
  console.log('[环境能力] 写盘 ' + r.writeMs + 'ms／读盘 ' + r.readMs + 'ms（阈值 ' + r.maxMs + 'ms）'
    + ' ⇒ ' + (r.ok ? '合格，可发版' : '不合格'));
  if (!r.ok) {
    console.error(advice(r));
    process.exit(3);
  }
}
