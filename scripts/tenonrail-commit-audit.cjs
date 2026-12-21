#!/usr/bin/env node
'use strict';
/**
 * 越权改动审计（2026-11-24 主人令：「权限层的问题，怎么用机器拦？之前直接动手改代码不是也能拦住吗？」）
 *
 * 先说清边界（不假称）：
 *   · 机器**拦不住"我还能用 pwsh"这件事**——hook 只装在 Cursor 通道，`git commit --no-verify`
 *     也能跳过 pre-commit。这在单用户仓库里靠"禁"是做不到的。
 *   · 但机器能做的更强一件事：**让越权改动留痕并可判**——产品件与刀面件只允许由机器写，
 *     机器写会落账（`_机器写账.jsonl` 里 action=apply/verify，带文件哈希）；于是「提交里出现的
 *     产品/刀面文件，台账里没有对应记录」就是**越权**，可以当场点名、可以拒发版、可以回滚。
 *
 * 判据（逐提交逐文件）：
 *   baseline：该文件在上一版台账里的 hash（没有＝从没由机器写过）
 *   now     ：该文件在当前 HEAD 的 blob hash
 *   → 台账里找不到「这个文件的 apply 记录且 hash 与 now 一致」 ⇒ 记一条 bypass
 *
 * 用法：
 *   node scripts/tenonrail-commit-audit.cjs [--since=<sha>] [--limit=N] [--json] [--strict]
 * 退出码：0 无越权；7 有越权（--strict 时）；2 用法错。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}
function git(args) {
  return cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** 受管面：产品件（只能 knife 写）＋刀面（稿）＋闸面（scripts/regression，要自证） */
function faceOf(rel) {
  const p = String(rel).replace(/\\/g, '/');
  if (/^(content|api|includes|mobile|pay|download|share|legal)\//.test(p)) return 'product';
  if (/^docs\/wip\/_drafts\/|^docs\/02-在途-/.test(p)) return 'draft';
  if (/^(scripts|regression)\//.test(p)) return 'machine';
  return '';
}

/** 该文件在台账里有没有"机器写过且 hash 与这份内容一致"的记录。
 *  注意：台账里的 hash 是**机器自己的 hash**（16 位截断），不是 git blob sha；
 *  所以这里用同一把尺子（tenonrail-machine-ledger.hashOfText）重算，而不是拿 blob sha 比。 */
function ledgerHas(rows, rel, contentHash) {
  const p = String(rel).replace(/\\/g, '/');
  return rows.some(function (r) {
    if (!r) return false;
    if (r.action !== 'apply') return false;
    const paths = String(r.path || '').replace(/\\/g, '/');
    if (paths !== p) return false;
    if (!contentHash) return true;
    if (!r.hash) return true;                 /* 老账没带 hash：宽松 */
    return String(r.hash) === String(contentHash);
  });
}

function main() {
  const argv = process.argv.slice(2);
  const since = argVal(argv, 'since') || '';
  const limit = Number(argVal(argv, 'limit')) || 50;
  const range = since ? (since + '..HEAD') : ('HEAD~' + limit + '..HEAD');
  const log = git(['log', '--format=%H|%s', range]);
  if (log.status !== 0) {
    console.error('[commit-audit] 取不到提交范围：' + String(log.stderr || '').slice(0, 160));
    return 2;
  }
  const commits = String(log.stdout || '').split(/\r?\n/).filter(Boolean);
  const mg = require('./lib/tenonrail-machine-ledger.cjs');
  const rows = mg.readLedger(ROOT) || [];
  const findings = [];

  commits.forEach(function (line) {
    const sha = line.split('|')[0];
    const subject = line.split('|').slice(1).join('|');
    const changed = git(['show', '--name-only', '--format=', sha]);
    const files = String(changed.stdout || '').split(/\r?\n/).filter(Boolean);
    files.forEach(function (f) {
      const face = faceOf(f);
      /* 2026-11-24：只审 product/draft 两面（machine 面由施工口自证管），避免把正常机器写当越权 */
      if (face !== 'product' && face !== 'draft') return;
      /* 取该文件在这次提交里的内容，用机器台账同一把尺子算 hash */
      const b = git(['show', sha + ':' + f]);
      const text = String(b.stdout || '');
      const mgl = require('./lib/tenonrail-machine-ledger.cjs');
      const hash = (typeof mgl.hashOfText === 'function') ? mgl.hashOfText(text) : '';
      if (!ledgerHas(rows, f, hash)) {
        findings.push({ sha: sha.slice(0, 9), subject: subject.slice(0, 60), file: f, face: face, hash: String(hash).slice(0, 12) });
      }
    });
  });

  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ range: range, commits: commits.length, findings: findings }, null, 2));
  } else {
    console.log('[commit-audit] 范围 ' + range + '，审 ' + commits.length + ' 个提交；越权件 ' + findings.length + ' 个');
    findings.slice(0, 20).forEach(function (f) {
      console.log('  ' + f.sha + ' [' + f.face + '] ' + f.file + '　（' + f.subject + '）');
    });
    if (findings.length > 20) console.log('  …其余 ' + (findings.length - 20) + ' 个略');
  }
  const strict = argv.indexOf('--strict') >= 0;
  return findings.length ? (strict ? 7 : 0) : 0;
}

module.exports = { faceOf: faceOf, ledgerHas: ledgerHas };
if (require.main === module) process.exit(main());
