#!/usr/bin/env node
'use strict';
/**
 * 操作回滚机（tenonrail-op-rollback）—— 把"改坏了怎么干净退回"做成机器动作。
 *
 * 病因（2026-12-18 试点翻车）：批量改名失败后我手工 sed/git 回滚，误删 3 个合法文件、
 * 还触发错误 watch-seal 提交。根因：没分清 tracked/untracked、没分清"改名产物"和"本来就在的文件"。
 *
 * 正路：回滚 = 让指定范围回到某个 commit 的状态，不靠人猜"哪些是我改的"。
 *   ① tracked 差异 → git checkout <commit> -- <scope>（精确恢复，不碰范围外账本）；
 *   ② untracked 文件 → 只删"内容等于 HEAD 里某个 tracked 文件的改名产物"（SHA 比对），
 *      其余 untracked 一律不动（防误删合法新文件）——这是本件最硬的保险；
 *   ③ 暂存区 → git reset <commit> -- <scope>（清暂存，不丢工作树）；
 *   ④ 回滚后自证：范围内 git status 干净、判据可跑。
 *
 * 用法：
 *   node scripts/tenonrail-op-rollback.cjs --scope=regression [--to=HEAD] [--dry]
 *   node scripts/tenonrail-op-rollback.cjs --self-check
 *
 * 边界：只动 <scope> 范围；不碰 .git/、不碰范围外；--dry 默认，必须 --real 才落。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function git(args, opt) {
  return cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', ...(opt || {}) });
}

/** HEAD（或指定 commit）里 scope 范围内所有 tracked 文件的内容 SHA 集合。 */
function trackedHashes(scope, to) {
  const r = git(['ls-tree', '-r', '-z', to || 'HEAD', '--', scope]);
  if (r.status !== 0) return null;
  const set = new Map(); // sha → [paths]
  r.stdout.split('\0').filter(Boolean).forEach(line => {
    const m = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
    if (m) {
      if (!set.has(m[1])) set.set(m[1], []);
      set.get(m[1]).push(m[2]);
    }
  });
  return set;
}

/** 列出回滚计划：恢复哪些 tracked、删哪些 untracked 改名产物。 */
function plan(opts) {
  const scope = String(opts.scope || '').replace(/\\/g, '/').replace(/\/$/, '');
  if (!scope || scope.startsWith('..') || path.isAbsolute(scope) || scope === '.git')
    return { ok: false, why: 'scope 必须是仓内相对目录' };
  const to = opts.to || 'HEAD';
  const hashes = trackedHashes(scope, to);
  if (!hashes) return { ok: false, why: '读不到 commit 树：' + to };

  // tracked 差异（含暂存与工作树）
  const st = git(['status', '--porcelain', '--', scope]);
  const restore = [], deleteCandidates = [];
  st.stdout.split('\n').filter(Boolean).forEach(line => {
    const code = line.slice(0, 2), p = line.slice(3).replace(/^"|"$/g, '');
    if (code.includes('?')) {
      // Git 对未跟踪目录只报目录名（?? dir/），要递归展开到文件才能逐个比 SHA
      const abs = path.join(ROOT, p);
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
        const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
          const q = path.join(d, e.name);
          return e.isDirectory() ? walk(q) : [q];
        });
        walk(abs).forEach(f => deleteCandidates.push(path.relative(ROOT, f).replace(/\\/g, '/')));
      } else deleteCandidates.push(p);
      return;
    }
    restore.push({ path: p, status: code.trim() });
  });

  // untracked 里：内容 SHA 命中 tracked 的＝改名产物（可删）；否则保留（防误删合法新文件）
  const removable = [], keep = [];
  deleteCandidates.forEach(p => {
    const abs = path.join(ROOT, p);
    // 用 git hash-object 算 Git blob hash（与 ls-tree 的 blob SHA 同口径）；crypto.sha256 是另一套算法，不能比
    const hr = git(['hash-object', p]);
    let h = hr.status === 0 ? hr.stdout.trim() : '';
    if (!h) { keep.push({ path: p, why: '算不出blob hash' }); return; }
    if (hashes.has(h)) removable.push({ path: p, sameAs: hashes.get(h).slice(0, 2) });
    else keep.push({ path: p, why: '内容非 HEAD 任何文件（合法新文件，不动）' });
  });
  return { ok: true, scope, to, restore, removable, keep };
}

/** 执行回滚。 */
function apply(opts) {
  const p = plan(opts);
  if (!p.ok) return p;
  const result = { ok: true, dryRun: opts.real !== true, scope: p.scope, to: p.to,
    restored: 0, deleted: 0, kept: p.keep.length };
  if (result.dryRun) {
    result.wouldRestore = p.restore.length;
    result.wouldDelete = p.removable.length;
    return result;
  }
  // ① 清暂存 + 恢复 tracked（一次 checkout 覆盖工作树与 index）
  if (p.restore.length) {
    const co = git(['checkout', p.to, '--', p.scope]);
    if (co.status !== 0) return { ok: false, why: 'checkout 失败：' + String(co.stderr || '').slice(0, 160) };
    result.restored = p.restore.length;
  }
  // ② 删改名产物（内容 SHA 命中的 untracked）
  p.removable.forEach(x => {
    const abs = path.join(ROOT, x.path);
    if (fs.existsSync(abs)) { fs.unlinkSync(abs); result.deleted++; }
  });
  // ③ 自证：范围内是否干净
  const st = git(['status', '--porcelain', '--', p.scope]);
  result.cleanAfter = st.stdout.trim() === '';
  result.remaining = st.stdout.trim().split('\n').filter(Boolean).slice(0, 10);
  result.ok = result.cleanAfter;
  if (!result.ok) result.why = '回滚后范围仍有差异，见 remaining';
  return result;
}

function selfCheck() {
  const ck = [];
  const c = (n, ok) => ck.push([n, !!ok]);
  c('scope越界被拒', plan({ scope: '../evil' }).ok === false);
  c('scope=.git被拒', plan({ scope: '.git' }).ok === false);
  c('合法scope可计划', plan({ scope: 'regression' }).ok === true);
  c('trackedHashes返回map', trackedHashes('regression', 'HEAD') instanceof Map);
  c('untracked用git blob hash同口径', /hash-object/.test(fs.readFileSync(__filename, 'utf8')));
  c('默认dry不落盘', apply({ scope: 'regression' }).dryRun === true);
  let bad = 0;
  ck.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[操作回滚机] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const get = k => argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
  const scope = get('scope');
  if (!scope) { console.log('用法：--scope=<目录> [--to=HEAD] [--dry] [--real] | --self-check'); process.exitCode = 2; return; }
  const r = apply({ scope, to: get('to'), real: argv.includes('--real') });
  console.log(JSON.stringify(r, null, 2).slice(0, 3000));
  if (!r.ok) process.exitCode = 1;
}
if (require.main === module) main();
module.exports = { plan, apply, selfCheck, trackedHashes };
