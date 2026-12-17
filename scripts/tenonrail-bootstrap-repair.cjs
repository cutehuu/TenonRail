#!/usr/bin/env node
/* 引导件复活通道（P2-9 ⑥ 的前置）。
 *
 * 为什么需要它：`tenonrail-machine-edit.cjs` 是唯一写入口，`tenonrail-edit-tail.cjs` 是收口。
 * 两者坏掉时，**没有任何东西能修它们**——2026-12-08 真的发生了一次（`preexistingFails`
 * 作用域错误），全系统停摆近一小时，最后靠人在工作树里改好。
 *
 * 本件**故意不 require** machine-edit / edit-tail：它们可能正是坏的。
 *
 * 边界（窄，不是后门）：
 *   - 只允许恢复白名单里的两份引导件
 *   - 内容必须与 `git show HEAD:<rel>` 逐字节相同，或与显式 --sha256= 匹配
 *   - 必须过中控令牌门（走启动器身份；agent 直接跑会因为 ACL DENY 写不进去）
 *   - 每次恢复写一条账，记前后 sha
 *
 *   node scripts/tenonrail-bootstrap-repair.cjs --rel=scripts/lib/tenonrail-edit-tail.cjs --from-head
 *   node scripts/tenonrail-bootstrap-repair.cjs --rel=<白名单件> --file=<候选> --sha256=<期望>
 *   node scripts/tenonrail-bootstrap-repair.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

/* 只放这两份：它们在引导链上，坏了就没人能修。别往里加别的。 */
const WHITELIST = [
  'scripts/lib/tenonrail-machine-edit.cjs',
  'scripts/lib/tenonrail-edit-tail.cjs',
];

const LEDGER_REL = 'docs/plan-exec/发布记录/.bootstrap-repair.jsonl';

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
    if (argv[i] === '--' + name) return argv[i + 1] || '';
  }
  return '';
}
function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function gitOut(args) {
  return cp.spawnSync('git', ['-c', 'safe.directory=*'].concat(args),
    { cwd: ROOT, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
}

/** 取指定修订里该件的原始字节。默认 HEAD。
 *  为什么不是只认 HEAD：真实事故是坏版本【已经提交】，从 HEAD 恢复等于恢复坏版本；
 *  必须能退到人指定的已知好版本。 */
function revBytes(rel, rev) {
  const r = gitOut(['show', String(rev || 'HEAD') + ':' + rel]);
  if (r.status !== 0) return null;
  return r.stdout;
}

/** 解 444 锁 → 写 → 锁回。失败要如实报，不能假装写成功。 */
function writeLocked(abs, bytes) {
  const had = fs.existsSync(abs);
  const oldMode = had ? (fs.statSync(abs).mode & 0o777) : null;
  try { fs.chmodSync(abs, 0o644); } catch (e) {
    return { ok: false, why: '解不开写保护（ACL DENY）：' + e.code + '——须由中控/启动器身份跑' };
  }
  try {
    fs.writeFileSync(abs, bytes);
  } catch (e) {
    try { if (oldMode != null) fs.chmodSync(abs, oldMode); } catch (e2) { /* 尽力 */ }
    return { ok: false, why: '写入失败：' + e.code + ' ' + String(e.message).slice(0, 80) };
  }
  try { if (oldMode != null) fs.chmodSync(abs, oldMode); } catch (e) { /* 尽力 */ }
  return { ok: true };
}

function appendLedger(row) {
  const abs = path.join(ROOT, LEDGER_REL.split('/').join(path.sep));
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.appendFileSync(abs, JSON.stringify(row) + '\n', 'utf8');
    return true;
  } catch (e) { return false; }
}

function repair(o) {
  const rel = String(o.rel || '').replace(/\\/g, '/');
  if (WHITELIST.indexOf(rel) < 0) {
    return { ok: false, code: 'not-whitelisted', why: '只允许恢复白名单里的引导件：' + WHITELIST.join('、') };
  }
  const abs = path.join(ROOT, rel.split('/').join(path.sep));

  let bytes = null;
  let source = '';
  /* 2026-12-08：来源优先级 file > from(修订) > 默认 HEAD。
     --from 由人指定已知好版本（如坏版本的前一笔），恢复后回读校验。 */
  const rev = String(o.from || o.rev || 'HEAD');
  if (!o.file) {
    bytes = revBytes(rel, rev);
    if (!bytes) return { ok: false, code: 'rev-missing', why: rev + ' 里没有这个件：' + rel };
    source = 'git-show:' + rev;
  } else if (o.file) {
    try { bytes = fs.readFileSync(o.file); } catch (e) {
      return { ok: false, code: 'candidate-unreadable', why: '候选读不到：' + e.message };
    }
    source = 'file:' + o.file;
  } else {
    return { ok: false, code: 'usage', why: '要么 --from=<修订>（默认 HEAD），要么 --file=<候选> --sha256=<期望>' };
  }

  const got = sha(bytes);
  if (o.sha256) {
    if (String(o.sha256).toLowerCase() !== got) {
      return { ok: false, code: 'sha-mismatch', why: '候选 sha256 与 --sha256 不符：' + got };
    }
  } else if (o.file) {
    return { ok: false, code: 'sha-required', why: '从文件恢复必须带 --sha256= 绑定期望字节' };
  }

  const before = fs.existsSync(abs) ? sha(fs.readFileSync(abs)) : null;
  if (before === got) {
    return { ok: true, changed: false, why: '目标已是该字节，无需恢复', sha: got };
  }

  const w = writeLocked(abs, bytes);
  if (!w.ok) return { ok: false, code: 'write-failed', why: w.why };
  const after = sha(fs.readFileSync(abs));
  if (after !== got) return { ok: false, code: 'verify-failed', why: '写后 sha 与期望不符：' + after };

  const logged = appendLedger({
    at: new Date().toISOString(), rel: rel, source: source,
    beforeSha: before, afterSha: after, consoleRunId: process.env.TENONRAIL_CONSOLE_RUNID || '',
  });
  return { ok: true, changed: true, sha: after, beforeSha: before, logged: logged };
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  ck('白名单恰好两份引导件', WHITELIST.length === 2
    && WHITELIST.indexOf('scripts/lib/tenonrail-machine-edit.cjs') >= 0
    && WHITELIST.indexOf('scripts/lib/tenonrail-edit-tail.cjs') >= 0);
  ck('不依赖 machine-edit / edit-tail', (function () {
    const src = fs.readFileSync(__filename, 'utf8');
    /* 只认真正的 require 调用，不认注释里的名字 */
    return !/require\('\.\/lib\/tenonrail-machine-edit\.cjs'\)/.test(src)
      && !/require\('\.\/lib\/tenonrail-edit-tail\.cjs'\)/.test(src);
  })());
  ck('白名单外一律拒', repair({ rel: 'scripts/tenonrail-console.cjs', fromHead: true }).code === 'not-whitelisted');
  ck('候选不带来 --sha256 时拒', repair({ rel: WHITELIST[0], file: __filename }).code === 'sha-required');
  ck('sha 不符时拒', (function () {
    const r = repair({ rel: WHITELIST[0], file: __filename, sha256: 'f'.repeat(64) });
    return r.code === 'sha-mismatch';
  })());
  ck('HEAD 字节取得到', (function () { return !!revBytes(WHITELIST[1], 'HEAD'); })());
  /* SELFCHECK_PARENT_AWARE：仓库可能只有一笔提交（例如刚 git init 的安装副本），
     那时 HEAD~1 取不到是正确行为，不能因此判红。 */
  ck('能按指定修订取字节（有父提交时 HEAD~1 也可）', (function () {
    const a = revBytes(WHITELIST[1], 'HEAD');
    const b = revBytes(WHITELIST[1], 'HEAD~1');
    const hasParent = require('node:child_process').spawnSync('git', ['rev-parse', '--verify', 'HEAD~1'],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }).status === 0;
    return !!a && (hasParent ? !!b : b === null);
  })());
  return { ok: t.every((x) => x.ok), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach((c) => process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'));
    process.exit(r.ok ? 0 : 1);
  }
  const gate = require('./lib/tenonrail-console-gate.cjs');
  const v = gate.verify(process.env, 'tenonrail-bootstrap-repair');
  if (!v.ok) {
    console.error('[引导件复活·令牌门] ' + v.why + '　正路：node scripts/tenonrail-console.cjs "<意图>" --exec');
    process.exit(7);
  }
  const r = repair({ rel: argVal(argv, 'rel'), from: argVal(argv, 'from') || '',
    file: argVal(argv, 'file'), sha256: argVal(argv, 'sha256') });
  if (r.ok) console.log(JSON.stringify(r));
  else { console.error('[引导件复活] 拒：' + (r.code || '') + ' ' + r.why); process.exit(r.code === 'usage' ? 2 : 1); }
}

module.exports = { WHITELIST: WHITELIST, repair: repair, revBytes: revBytes, selfCheck: selfCheck, sha: sha };
