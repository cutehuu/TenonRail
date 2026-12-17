#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 工作树并发护栏（2026-11-20）
 *
 * 事故：临窗在改造写稿机，我这边同时跑全量查明——套件读到半截文件，
 *      writing-machine 报红、账里记了一笔假红，我还据此判断「写稿机坏了」，白折腾两轮。
 *     全量查明要读工作树 500+ 文件，只要有人在改，结论就不可信。
 *
 * 两道判据（都不靠人记得）：
 *   ① 事前：工作树最近 N 秒内有没有外部写入 ⇒ 有就拒绝起跑（全量/发版才查，单套件不查）
 *   ② 事后：跑的过程中有没有套件文件被改（mtime > 起跑时刻）⇒ 有就标记「结果不可信」
 *
 * 边界：本机产物（clean 报告、挡灯账、发布记录）不算外部写入，否则自己把自己判死。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

/* 本机跑全量时会自己写的东西：不算「外部写入」 */
const OWN_PREFIX = [
  'regression/manifests/ci-clean-smoke.json',
  'regression/manifests/ship-block-lights.json',
  'regression/manifests/ship-chain-reds.json',
  'regression/manifests/ota-oss-keepset.json',
  /* 2026-11-27：打壳指纹基准是 release-auto 起链前 markBuilt 自己写的账，
     不是外部并发污染；它 mtime 本来就会晚于快照建树时刻。 */
  'regression/manifests/shell-built-fingerprint.json',
  'docs/plan-exec/发布记录/',
  'docs/wip/_机器写账.jsonl',
  'docs/wip/_三机事件账.jsonl',
];

function isOwn(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  for (let i = 0; i < OWN_PREFIX.length; i += 1) {
    if (p === OWN_PREFIX[i] || p.indexOf(OWN_PREFIX[i]) === 0) return true;
  }
  return false;
}

/** 脏件清单（已跟踪改动 ＋ 未跟踪；剔除本机产物）。 */
function dirtyList(root) {
  const r = cp.spawnSync('git', ['status', '--porcelain'], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const out = String(r.stdout || '');
  const rows = [];
  out.split(/\r?\n/).forEach(function (ln) {
    if (!ln || ln.length < 4) return;
    const code = ln.slice(0, 2);
    let p = ln.slice(3).trim();
    if (p.charAt(0) === '"' && p.charAt(p.length - 1) === '"') p = p.slice(1, -1);
    p = p.replace(/\\/g, '/');
    if (!p || isOwn(p)) return;
    rows.push({ code: code, path: p });
  });
  return rows;
}

/** 最近 withinMs 内被写过的脏件（事前拦）。 */
function recentWrites(root, withinMs) {
  const now = Date.now();
  const span = Number(withinMs || 90000);
  const out = [];
  dirtyList(root).forEach(function (d) {
    try {
      const st = fs.statSync(path.join(root, d.path));
      const ago = now - st.mtimeMs;
      if (ago <= span) out.push({ path: d.path, agoSec: Math.round(ago / 1000) });
    } catch (e) { /* 已删或读不到：不算 */ }
  });
  return out.sort(function (a, b) { return a.agoSec - b.agoSec; });
}

/**
 * 事前：安静才准起跑。返回 { ok, recent }。
 * 不安静时由调用方决定怎么拒绝（给正路：等另一窗口停手，或 --allow-concurrent 明示自担）。
 */
function assertQuiet(root, opts) {
  const o = opts || {};
  const recent = recentWrites(root, o.withinMs || 90000);
  if (!recent.length) return { ok: true, recent: [] };
  if (o.allow) return { ok: true, recent: recent, allowed: true };
  return { ok: false, recent: recent };
}

/**
 * 事后：跑的过程中哪些文件被改过（mtime > sinceMs）。
 * dirs 默认只扫 regression/local（套件本体）；也可传别的目录。
 */
function touchedSince(root, dirs, sinceMs) {
  const scan = (dirs && dirs.length) ? dirs : ['regression/local', 'regression/remote', 'scripts/lib'];
  const out = [];
  scan.forEach(function (rel) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    let names = [];
    try { names = fs.readdirSync(abs); } catch (e) { return; }
    names.forEach(function (n) {
      if (!/\.(cjs|js|json)$/.test(n)) return;
      const f = path.join(abs, n);
      try {
        /* 2026-11-27：用本文件自己的 OWN_PREFIX 白名单过滤——ci-clean-smoke/ota-oss-keepset
           等是链内步骤合法回写的账，不是"外部并发污染"。原来 touchedSince 只看 mtime、
           忘了 isOwn，导致每次发版都报"快照内污染：2个文件被改（结果不可信）"。
           白名单外的套件/cjs 仍照报——真并发不被掩盖。 */
        const relPath = rel.replace(/\\/g, '/') + '/' + n;
        if (isOwn(relPath)) return;
        const st = fs.statSync(f);
        if (st.mtimeMs > Number(sinceMs || 0)) {
          out.push({ path: relPath, agoSec: Math.round((Date.now() - st.mtimeMs) / 1000) });
        }
      } catch (e2) { /* 读不到跳过 */ }
    });
  });
  return out;
}

module.exports = {
  OWN_PREFIX: OWN_PREFIX, isOwn: isOwn, dirtyList: dirtyList,
  recentWrites: recentWrites, assertQuiet: assertQuiet, touchedSince: touchedSince,
};

if (require.main === module) {
  const root = path.resolve(__dirname, '..', '..');
  const argv = process.argv.slice(2);
  const within = Number((argv.filter(function (a) { return a.indexOf('--within=') === 0; })[0] || '').slice(9)) || 90000;
  const recent = recentWrites(root, within);
  if (!recent.length) {
    console.log('[worktree-guard] 安静：最近 ' + Math.round(within / 1000) + ' 秒没有外部写入');
    process.exit(0);
  }
  console.log('[worktree-guard] 最近 ' + Math.round(within / 1000) + ' 秒有 ' + recent.length + ' 件被改：');
  recent.slice(0, 12).forEach(function (x) { console.log('  ' + x.path + '（' + x.agoSec + 's 前）'); });
  console.log('[worktree-guard] 若另一窗口正在改，此刻跑全量会得到假红。等它停手，或起跑时加 --allow-concurrent 自担。');
  process.exit(0);
}
