#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 工作区「幻影脏件」机器识别与清理（2026-11-11 存量债清零，第一件）
 *
 * 病灶（真实现场，可复现）：
 *   core.autocrlf=true，索引里记的 blob 是 LF 版（size 13455），工作区落的是 CRLF 版
 *   （size 13718）。内容经 clean filter 归一后与索引逐字节相同，但**索引里记的 size
 *   还是旧值**，于是 `git status` 见 stat 不一致就报 ` M`。
 *   这不是「有改动没提交」，而是**统计缓存陈旧**：
 *     - `git diff`（真算内容）＝空；
 *     - `git update-index --refresh` / `--really-refresh` 只打印 "needs update"，
 *       **不会**把统计刷回去（它见到 size 不同就拒写，防止盖掉真改动）；
 *     - 只有 `git add`（内容相同 ⇒ 写回同一个 blob，只是顺带刷新 stat）能清掉。
 *
 * 危害：
 *   1. 人看见 15 个 ` M` 以为有活没干，反复核对、反复「收口」，白花时间（11-10 晚现场）；
 *   2. deploy-orchestrator 的 readShipChanged 把这些幽灵并入发布名单，
 *      每轮发版都要多跑一批无关的域套件；
 *   3. 脏件计数被灌水，真正的脏件（本轮该提交的）淹没在里面。
 *
 * 本件的判据只有一条，且可反证：
 *   phantoms[i] ⇔ `git status` 报它脏 ∧ `git diff --quiet -- <path>` 退出 0（内容逐字节相同）
 *   real[i]     ⇔ `git status` 报它脏 ∧ `git diff --quiet -- <path>` 退出 1（内容真不同）
 *
 * 用法：
 *   node scripts/tenonrail-git-hygiene.cjs                 只读体检（人看）
 *   node scripts/tenonrail-git-hygiene.cjs --json          机器可读
 *   node scripts/tenonrail-git-hygiene.cjs --check         有幻影 ⇒ 退出 1（供闸/验收）
 *   node scripts/tenonrail-git-hygiene.cjs --fix-phantom   逐件证明内容相同后 git add 刷 stat
 *
 * 安全边界：
 *   - 只对「已跟踪、非删除、`git diff --quiet` 退出 0」的件动手；
 *   - 动手前拒绝存在已暂存改动（否则 add 会把别人的暂存面搅浑）；
 *   - 逐件 add 后立刻回验：该件 status 必须变干净、`git diff --cached` 必须仍为空；
 *   - 任何一件回验不过 ⇒ 立刻停手并报红，不继续批量。
 *
 * 退出码：0＝无幻影／已清干净；1＝仍有幻影（或 --fix 失败）；2＝前置条件不满足（拒绝动手）。
 */
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');

function normRel(rel) {
  return String(rel || '').replace(/\\/g, '/');
}

function git(args, opts) {
  const o = opts || {};
  return spawnSync('git', args, {
    cwd: o.root || ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0' }),
    input: o.input,
  });
}

function argFlag(argv, name) {
  return argv.indexOf('--' + name) >= 0;
}

/** 解析 `git status --porcelain -z`：返回 [{x,y,path,orig}]（重命名吃掉第二个字段） */
function statusEntries(paths, opts) {
  /* 2026-11-25（进化清单 P1）：点名路径只查指定路径。
     原来 classifyPaths 虽不逐件 git diff，但仍跑一次全树 status -uall；
     大脏树下这本身就是主要耗时。全树 classify() 仍走无参（原行为）。 */
  const scoped = !!(paths && paths.length);
  const args = ['status', '--porcelain', '-z', '--untracked-files=all'];
  if (scoped) {
    /* 2026-11-25 修：`args.push(...).concat(...)` —— push 返回的是长度（number），
       对 number 调 .concat 必抛 TypeError，classifyPaths/buildPlanForListed 全挂。 */
    const extra = paths.map(function (p) { return normRel(p); });
    extra.unshift('--');
    extra.forEach(function (x) { args.push(x); });
  }
  const r = git(args, opts);
  if (!r || r.status !== 0) throw new Error('git status 失败：' + ((r && r.stderr) || '').slice(0, 200));
  const parts = String(r.stdout || '').split('\u0000');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (!rec || rec.length < 4) continue;
    const x = rec[0];
    const y = rec[1];
    const p = rec.slice(3);
    /* 带 pathspec 时 git 未必吐 rename 的 orig 记录，消费下一条会吃掉真记录；
       点名场景只需要状态码判桶，orig 可空。全树模式仍保留原解析。 */
    if (!scoped && (x === 'R' || x === 'C' || y === 'R' || y === 'C')) {
      const orig = parts[i + 1] || '';
      i += 1;
      out.push({ x: x, y: y, path: p, orig: orig });
      continue;
    }
    out.push({ x: x, y: y, path: p, orig: '' });
  }
  return out;
}

function isTracked(rel, opts) {
  const r = git(['ls-files', '--error-unmatch', '--', rel], opts);
  return !!(r && r.status === 0);
}

/** 内容级判定：true＝工作区与索引逐字节相同（幻影），false＝真不同 */
function contentSame(rel, opts) {
  /* 2026-11-25 修：幻影的判据必须对**HEAD**，不能只看「工作区 vs 暂存面」。
     原来只跑 `git diff --quiet`（工作区↔暂存面）：**已暂存的改动**工作区与暂存面相同 ⇒ 判成幻影，
     于是所有「staged-only」提交都被 seal-commit 分到 phantom 桶而拒收（今晚实测三件全中）。
     正确判据：工作区＝暂存面 **且** 暂存面＝HEAD，才叫幻影（status 脏但内容没变）。 */
  const w = git(['diff', '--quiet', '--', rel], opts);
  if (!w || w.error) return null;
  if (w.status !== 0) return false;          // 工作区真改
  const c = git(['diff', '--cached', '--quiet', '--', rel], opts);
  if (!c || c.error) return null;
  if (c.status !== 0) return false;          // 暂存面相对 HEAD 真改
  return true;
}

function cachedStagedSet() {
  const r = git(['diff', '--cached', '--name-only']);
  const set = {};
  if (!r || r.status !== 0) return set;
  String(r.stdout || '').split(/\r?\n/).filter(Boolean).forEach(function (p) {
    set[normRel(p)] = true;
  });
  return set;
}

function pushClassifyEntry(e, acc, opts) {
  const rel = e.path;
  if (e.x === '?' || e.y === '?') {
    acc.untracked.push(rel);
    return;
  }
  if (e.x !== ' ' && e.x !== '?' && e.x !== '!') {
    acc.staged.push(rel);
  }
  if (e.y === 'D' || e.x === 'D') {
    acc.real.push({ path: rel, kind: 'deleted', staged: e.x === 'D' });
    return;
  }
  if (!isTracked(rel, opts)) {
    acc.unknown.push({ path: rel, status: e.x + e.y });
    return;
  }
  const same = contentSame(rel, opts);
  if (same === true) acc.phantom.push(rel);
  else if (same === false) acc.real.push({ path: rel, kind: 'modified', staged: e.x !== ' ' });
  else acc.unknown.push({ path: rel, status: e.x + e.y });
}

function classifyRelPaths(relPaths, acc, seen) {
  const cached = cachedStagedSet();
  relPaths.forEach(function (p) {
    const nr = normRel(p);
    if (!nr || seen[nr]) return;
    const abs = path.join(ROOT, nr);
    if (!fs.existsSync(abs)) {
      acc.unknown.push({ path: nr, status: 'missing' });
      return;
    }
    if (!isTracked(nr)) {
      acc.untracked.push(nr);
      return;
    }
    if (cached[nr]) {
      acc.real.push({ path: nr, kind: 'modified', staged: true });
      acc.staged.push(nr);
      return;
    }
    const same = contentSame(nr);
    if (same === true) acc.phantom.push(nr);
    else if (same === false) acc.real.push({ path: nr, kind: 'modified', staged: false });
    else acc.unknown.push({ path: nr, status: 'clean?' });
  });
}

/** 只判点名路径（不扫全脏树）；供 buildPlanFromListed / explicit 分桶 */
function classifyPaths(relPaths) {
  const want = {};
  (relPaths || []).map(normRel).filter(Boolean).forEach(function (p) { want[p] = true; });
  const keys = Object.keys(want);
  if (!keys.length) return classify();
  const acc = { phantom: [], real: [], untracked: [], staged: [], unknown: [] };
  const seen = {};
  const entries = statusEntries(keys);
  entries.forEach(function (e) {
    const nr = normRel(e.path);
    if (!want[nr]) return;
    seen[nr] = true;
    pushClassifyEntry(e, acc);
  });
  const missed = keys.filter(function (k) { return !seen[k]; });
  if (missed.length) classifyRelPaths(missed, acc, seen);
  return Object.assign(acc, { scoped: true, scopedN: keys.length });
}

// 仍由全树 status 解析重命名、删除和暂存。点名提交只消费本单路径的细分结果，
// 不给无关改动逐个启动 ls-files 和 diff。全树调用者和清理流程不传第二个参数。
function classify(opts, named) {
  const entries = statusEntries(undefined, opts);
  const wanted=named?.length ? new Set(named.map(p=>path.posix.normalize(normRel(p)))) : null;
  const acc = { phantom: [], real: [], untracked: [], staged: [], unknown: [] };
  for(const entry of entries) {
    if(!wanted || wanted.has(path.posix.normalize(normRel(entry.path))))pushClassifyEntry(entry,acc,opts);
  }
  return acc;
}

function groupByTop(list) {
  const m = {};
  list.forEach(function (rel) {
    const top = String(rel).indexOf('docs/') === 0 ? 'docs' : String(rel).split('/')[0] || '.';
    m[top] = (m[top] || 0) + 1;
  });
  return m;
}

function fixPhantom(list) {
  if (!list.length) return { fixed: 0, failed: [] };
  const stagedNow = git(['diff', '--cached', '--name-only']);
  if (stagedNow && String(stagedNow.stdout || '').trim()) {
    return { fixed: 0, failed: [], aborted: '暂存面非空，拒绝批量刷新（先落或先撤暂存，别把别人的面搅浑）' };
  }
  const failed = [];
  let fixed = 0;
  for (let i = 0; i < list.length; i++) {
    const rel = list[i];
    // 动手前再证一次：内容必须与索引相同
    if (contentSame(rel) !== true) {
      failed.push({ path: rel, why: '再证发现内容不同（判定期间被改）' });
      break;
    }
    const add = git(['add', '--', rel]);
    if (!add || add.status !== 0) {
      failed.push({ path: rel, why: 'git add 失败：' + String((add && add.stderr) || '').slice(0, 120) });
      break;
    }
    const st = git(['status', '--porcelain', '--', rel]);
    if (st && String(st.stdout || '').trim()) {
      failed.push({ path: rel, why: 'add 后仍报脏（stat 刷新未生效）' });
      break;
    }
    const cached = git(['diff', '--cached', '--name-only', '--', rel]);
    if (cached && String(cached.stdout || '').trim()) {
      failed.push({ path: rel, why: 'add 产生了暂存内容（本不该有，立即停手）' });
      break;
    }
    fixed += 1;
  }
  return { fixed: fixed, failed: failed };
}

function main() {
  const argv = process.argv.slice(2);
  const asJson = argFlag(argv, 'json');
  const doFix = argFlag(argv, 'fix-phantom');
  const doCheck = argFlag(argv, 'check');
  let c;
  try {
    c = classify();
  } catch (e) {
    console.error('[git-hygiene] ' + ((e && e.message) || e));
    process.exit(2);
  }
  let fix = null;
  if (doFix) {
    fix = fixPhantom(c.phantom);
    if (!fix.aborted) {
      try { c = classify(); } catch (e) { /* 保持原分类，下面照实报 */ }
    }
  }
  const residual = c.phantom;
  const out = {
    ok: residual.length === 0 && !(fix && fix.aborted) && !(fix && fix.failed.length),
    phantom: residual,
    real: c.real,
    untracked: c.untracked,
    staged: c.staged,
    unknown: c.unknown,
    groups: { real: groupByTop(c.real.map(function (r) { return r.path; })), untracked: groupByTop(c.untracked) },
    fix: fix,
  };
  if (asJson) {
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    console.log('[git-hygiene] 幻影脏件 ' + residual.length + ' 件（内容与索引逐字节相同，只是统计缓存陈旧）');
    residual.slice(0, 20).forEach(function (p) { console.log('  ~ ' + p); });
    if (residual.length > 20) console.log('  ...（共 ' + residual.length + ' 件）');
    console.log('[git-hygiene] 真改动 ' + c.real.length + ' 件／未跟踪 ' + c.untracked.length
      + ' 件／暂存面 ' + c.staged.length + ' 件／读不清 ' + c.unknown.length + ' 件');
    if (c.real.length) {
      console.log('  真改动：');
      c.real.slice(0, 30).forEach(function (r) {
        console.log('    ' + (r.kind === 'deleted' ? 'D ' : 'M ') + r.path + (r.staged ? '（已暂存）' : ''));
      });
    }
    if (fix) {
      if (fix.aborted) console.log('[git-hygiene] 拒绝动手：' + fix.aborted);
      else console.log('[git-hygiene] 已刷新 ' + fix.fixed + ' 件' + (fix.failed.length ? '，失败 ' + fix.failed.length + ' 件' : ''));
      fix.failed.forEach(function (f) { console.log('  ! ' + f.path + ' — ' + f.why); });
    }
    if (residual.length && !doFix) {
      console.log('[git-hygiene] 修法：node scripts/tenonrail-git-hygiene.cjs --fix-phantom（逐件证明内容相同后才 add）');
    }
  }
  if (doFix && fix && (fix.aborted || fix.failed.length)) process.exit(2);
  if (doCheck && residual.length) process.exit(1);
  process.exit(0);
}

module.exports = {ROOT: ROOT,
  classify: classify,
  classifyPaths: classifyPaths,
  fixPhantom: fixPhantom,
  contentSame: contentSame, statusEntries: statusEntries
};

if (require.main === module) main();
