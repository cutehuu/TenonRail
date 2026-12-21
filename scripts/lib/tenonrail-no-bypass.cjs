/**
 * 逃生口拆除器：让 git commit --no-verify 在本仓不可用（2026-11-30 主人令）
 *
 * 病：--no-verify 绕过整个 pre-commit（出身闸/机器写账/自动登记/带戳/自证），
 *     今天一整天的红都源于它。git 层面禁不掉内置 flag，故用"双 hook 验证"：
 *     ① pre-commit 前置：本件 --mark 写一个 stamp（本次暂存树 hash）到本工作树的 Git 元数据目录；
 *     ② post-commit：本件 --check 校验 stamp 是否存在且对应本次提交；
 *        不存在/不匹配 ⇒ 本次提交走了 --no-verify（pre-commit 没跑）⇒
 *        报警 + 写红账 + --rollback 时 git reset --soft HEAD~1（提交作废，改动回暂存区）。
 *
 * 关键：Bypass 检测靠"pre-commit 有没有跑过"，不靠猜命令行。
 *   - 正常提交：hook 跑 → --mark 写 stamp → post-commit --check 匹配 → 放行。
 *   - --no-verify：pre-commit 整条跳过 → 无 stamp → post-commit --check 判绕过 → 回滚。
 *
 * 用法（钩子内部，人不直接调）：
 *   node scripts/lib/tenonrail-no-bypass.cjs --mark       pre-commit 前置
 *   node scripts/lib/tenonrail-no-bypass.cjs --check      post-commit 校验（默认只报警+记账）
 *   node scripts/lib/tenonrail-no-bypass.cjs --check --rollback  校验失败时回滚提交
 *   node scripts/lib/tenonrail-no-bypass.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const BOOK = path.join(ROOT, 'docs/_机器账本/册/bypass-log.jsonl');

function git(args) {
  try { return cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return ''; }
}
function stampPath() {
  const gitDir = git(['rev-parse', '--absolute-git-dir']).trim();
  return gitDir && path.isAbsolute(gitDir) ? path.join(gitDir, 'tenonrail-verify-stamp') : '';
}
function stagedHash() {
  return git(['write-tree']).trim();   /* 暂存树 hash，提交内容由它决定 */
}
function mark() {
  const h = stagedHash();
  const file = stampPath();
  if (!h || !file) throw new Error('当前工作树暂存树或 Git 元数据目录读不到，无法签验');
  fs.writeFileSync(file, JSON.stringify({ tree: h, at: new Date().toISOString() }) + '\n', 'utf8');
}
function readStamp() {
  try { return JSON.parse(fs.readFileSync(stampPath(), 'utf8').trim().split('\n').pop()); }
  catch (e) { return null; }
}
function check(opts) {
  const stamp = readStamp();
  const head = git(['rev-parse', 'HEAD']).trim();
  const parent = git(['rev-parse', 'HEAD~1']).trim();
  /* 正常提交：HEAD 的树 == stamp.tree；post-commit 时 stamp 仍在（下次 pre-commit 覆盖）。
     若 stamp 缺失，或 HEAD 树与 stamp 树不同 ⇒ 本次提交没有经过 pre-commit ⇒ --no-verify。 */
  const headTree = git(['rev-parse', 'HEAD^{tree}']).trim();
  const bypass = !stamp || !stamp.tree || stamp.tree !== headTree;
  if (!bypass) {
    console.log('[拆逃生口] OK：本次提交经 pre-commit 验证');
    return 0;
  }
  const why = !stamp ? 'pre-commit 未写 stamp（--no-verify 跳过钩子）'
    : '提交树 ' + headTree.slice(0, 10) + ' ≠ 验证 stamp ' + String(stamp.tree).slice(0, 10);
  console.error('[拆逃生口] 拒绝：检测到绕过 pre-commit 的提交（' + why + '）');
  /* 红账留痕 */
  try {
    fs.mkdirSync(path.dirname(BOOK), { recursive: true });
    fs.appendFileSync(BOOK, JSON.stringify({ at: new Date().toISOString(), head: head, parent: parent, why: why, rolledBack: !!opts.rollback }) + '\n', 'utf8');
  } catch (eLog) { /* 记账失败不挡回滚 */ }
  if (opts.rollback && parent) {
    try {
      cp.execFileSync('git', ['reset', '--soft', 'HEAD~1'], { cwd: ROOT, stdio: 'inherit' });
      console.error('[拆逃生口] 已回滚该提交（改动保留在暂存区）；请走正常提交路径。');
    } catch (eReset) { console.error('[拆逃生口] 回滚失败：' + eReset.message); }
  }
  return 2;
}
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const stamp = stampPath();
  ck('验签戳使用当前工作树的 Git 元数据目录', !!stamp && fs.statSync(path.dirname(stamp)).isDirectory());
  ck('bypass 账单路径合法', BOOK.indexOf(ROOT) === 0);
  ck('git write-tree 可用', !!stagedHash());
  ck('拆逃生口零件不在产品目录', /^scripts[\\/]lib[\\/]/.test(path.relative(ROOT, __filename).replace(/\\/g, '/')));
  const r = { ok: t.every(function (x) { return x.ok; }), checks: t };
  return r;
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[拆逃生口] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--mark') >= 0) { mark(); process.exit(0); }
  if (argv.indexOf('--check') >= 0) {
    process.exit(check({ rollback: argv.indexOf('--rollback') >= 0 }));
  }
  console.error('用法：--mark | --check [--rollback] | --self-check');
  process.exit(2);
}
main();
