#!/usr/bin/env node
/* 运维门（tenonrail-ops-door）——搬 / 剪 / 上锁 走声明式入口，每个操作自带探针
 *
 * 2026-12-08 主人令：把"全程无旁路"的最后一层补上。
 *
 * 病：今天破坏力最大的动作全在门外——
 *   · robocopy /MOVE 搬机器账（6.3GB 决策）
 *   · 删 44 个 OTA 版本（2.7GB → 1.47GB）
 *   · 两次 Protect -Action Restore/Apply 改 ACL（翻车两次）
 * 它们比"改一个脚本"危险得多，却一行判据都没有：搬错地方、删多了、ACL 没退回来，
 * 全靠人肉核对。
 *
 * 治：三个声明式操作，**每个自带探针，探针不过就不开工**（不是可选，是内建）：
 *   --prune  按条数剪枝：保留最新 N 个，探针＝剪后条数等于 N 且保留集是最新 N
 *   --tidy   搬目录：探针＝目标存在、源已不存在、目标文件数等于源文件数
 *   --lock   上锁/解锁：探针＝Protect -Action Status 与本操作期望一致
 *
 * 用法：
 *   node scripts/tenonrail-ops-door.cjs --prune --dir=<目录> --keep=10 [--apply]
 *   node scripts/tenonrail-ops-door.cjs --tidy --src=<目录> --to=<目录> [--apply]
 *   node scripts/tenonrail-ops-door.cjs --lock --root=<目录> --action=Apply|Restore|Status
 *   node scripts/tenonrail-ops-door.cjs --self-check
 * 默认 dry-run；--apply 才动。任何操作打印 {ok, op, dryRun, steps, probe}。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const STATION = process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer';
const PROTECT = path.join(STATION, 'Protect-TenonRail.ps1');
const PWSH = '<PWSH_HOME>/pwsh.exe';

function argOf(argv, n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; }
function hasFlag(argv, n) { return argv.some(function (a) { return a === n || a.indexOf(n + '=') === 0; }); }
function countFiles(dir) {
  let n = 0;
  const walk = function (d) {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) { if (e.isDirectory()) walk(path.join(d, e.name)); else n++; });
  };
  walk(dir);
  return n;
}

/* ---------- 剪枝 ---------- */
function prune(o) {
  const dir = o.dir;
  const keep = Number(o.keep);
  const steps = [];
  if (!dir || !fs.existsSync(dir)) return { ok: false, op: 'prune', why: '目录不存在：' + dir };
  if (!Number.isInteger(keep) || keep < 1) return { ok: false, op: 'prune', why: '--keep 必须是 >=1 的整数' };
  const all = fs.readdirSync(dir, { withFileTypes: true }).filter(function (e) { return e.isDirectory(); })
    .map(function (e) { return e.name; }).sort();
  if (all.length <= keep) {
    return { ok: true, op: 'prune', dryRun: !o.apply, steps: ['条数 ' + all.length + ' 已 <= keep=' + keep + '，无需剪'], probe: { name: '条数不增', ok: true, reading: all.length } };
  }
  const del = all.slice(0, all.length - keep);
  const remaining = all.slice(all.length - keep);
  steps.push('待删 ' + del.length + ' 个：' + del.slice(0, 5).join(',') + (del.length > 5 ? '…' : ''));
  steps.push('保留 ' + remaining.length + ' 个（最新 ' + keep + '）');
  if (!o.apply) return { ok: true, op: 'prune', dryRun: true, steps: steps, probe: { name: '未执行（dry-run）', ok: null } };
  let failed = 0;
  del.forEach(function (n) { try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch (e) { failed++; } });
  /* 探针：剪后条数必须等于 keep，且剩下的必须正好是最新 N 个 */
  const after = fs.readdirSync(dir, { withFileTypes: true }).filter(function (e) { return e.isDirectory(); }).map(function (e) { return e.name; }).sort();
  const sameSet = after.length === remaining.length && after.every(function (n, i) { return n === remaining[i]; });
  return {
    ok: failed === 0 && after.length === keep && sameSet, op: 'prune', dryRun: false, steps: steps,
    probe: { name: '剪后条数=keep 且保留最新 N', ok: after.length === keep && sameSet, reading: 'after=' + after.length + ' keep=' + keep + ' sameSet=' + sameSet + ' failed=' + failed },
  };
}

/* ---------- 搬目录 ---------- */
function tidy(o) {
  const src = o.src, to = o.to;
  if (!src || !fs.existsSync(src)) return { ok: false, op: 'tidy', why: '源不存在：' + src };
  if (!to) return { ok: false, op: 'tidy', why: '缺 --to' };
  const before = countFiles(src);
  const steps = ['源 ' + src + '（' + before + ' 件）→ 目标 ' + to];
  if (!o.apply) return { ok: true, op: 'tidy', dryRun: true, steps: steps, probe: { name: '未执行（dry-run）', ok: null } };
  const r = cp.spawnSync('robocopy', [src, to, '/E', '/MOVE', '/NFL', '/NDL', '/NJH', '/NJS', '/R:1', '/W:1'], { encoding: 'utf8', windowsHide: true });
  const moved = r.status !== null && r.status < 8;
  const srcGone = !fs.existsSync(src) || countFiles(src) === 0;
  const after = fs.existsSync(to) ? countFiles(to) : 0;
  steps.push('robocopy exit=' + r.status + (moved ? '（成功）' : '（失败）'));
  return {
    ok: moved && srcGone && after >= before, op: 'tidy', dryRun: false, steps: steps,
    probe: { name: '目标存在、源已空、件数不减', ok: moved && srcGone && after >= before, reading: 'srcGone=' + srcGone + ' toFiles=' + after + ' srcFilesBefore=' + before },
  };
}

/* ---------- 上锁 / 解锁 ---------- */
function lock(o) {
  const root = o.root, action = o.action || 'Status';
  if (!root) return { ok: false, op: 'lock', why: '缺 --root' };
  if (['Apply', 'Restore', 'Status'].indexOf(action) < 0) return { ok: false, op: 'lock', why: '--action 只能是 Apply|Restore|Status' };
  const invoke = o.runProtect || (kind => cp.spawnSync(PWSH,
    ['-NoProfile','-File',PROTECT,'-Action',kind,'-Root',root], {encoding:'utf8',windowsHide:true}));
  const steps = [];
  function observe() {
    const r = invoke('Status');
    const output = String(r.stdout || '');
    const status = /^\s*status\s*:\s*(\w+)\s*$/im.exec(output)?.[1]?.toLowerCase();
    const drift = /^\s*drift\s*:\s*\{([^}]*)\}/im.exec(output);
    const target = /^\s*root\s*:\s*(.+?)\s*$/im.exec(output)?.[1];
    const targets = Number(/^\s*targets\s*:\s*(\d+)\s*$/im.exec(output)?.[1]);
    const same = target && path.resolve(target).toLowerCase() === path.resolve(root).toLowerCase();
    const initial = r.status === 0 && output.trim() === '尚未切换';
    const clean = r.status === 0 && same && targets > 0 && drift && !drift[1].trim()
      && ['applied','restored'].includes(status);
    steps.push('Status exit='+r.status+' status='+(status || (initial?'initial':'unknown')));
    return {status:status || (initial?'initial':'unknown'), ok:!!(clean || initial),
      knownDrift: !!(same && targets > 0 && drift && status==='drift' && r.status===3),
      drift:drift ? drift[1].trim() || '空' : '未报告'};
  }
  const expected = action === 'Apply' ? 'applied' : 'restored';
  let result = observe();
  if (action !== 'Status' && (result.ok || (action==='Restore' && result.knownDrift)) && result.status !== expected) {
    const run = invoke(action);
    steps.push(action+' exit='+run.status);
    result = observe();
    result.ok = result.ok && run.status === 0 && result.status === expected;
  }
  const ok = result.ok && (action==='Status' || result.status===expected);
  return {ok, op:'lock',dryRun:false,steps,probe:{name:'独立 Status 回读当前根的权限',ok,
    reading:'status='+result.status+' drift='+result.drift}};
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ n: n, ok: !!ok }); };
  const base = path.join(STATION, 'work-temp', 'tenonrail-ops-self-' + Date.now());
  try {
    /* prune：造 5 个目录，keep=2 */
    const d1 = path.join(base, 'p');
    fs.mkdirSync(d1, { recursive: true });
    ['1', '2', '3', '4', '5'].forEach(function (x) { fs.mkdirSync(path.join(d1, x), { recursive: true }); fs.writeFileSync(path.join(d1, x, 'f.txt'), 'x'); });
    const pr = prune({ dir: d1, keep: 2, apply: true });
    ck('剪枝后条数=keep', pr.ok === true && fs.readdirSync(d1).length === 2);
    ck('剪枝保留的是最新 N', pr.ok === true && fs.readdirSync(d1).sort().join(',') === '4,5');
    ck('剪枝 dry-run 不删', (function () { const d = path.join(base, 'p2'); fs.mkdirSync(d, { recursive: true }); ['1', '2', '3'].forEach(function (x) { fs.mkdirSync(path.join(d, x)); }); const r = prune({ dir: d, keep: 1, apply: false }); return r.dryRun === true && fs.readdirSync(d).length === 3; })());
    ck('剪枝拒绝非整数 keep', prune({ dir: d1, keep: 'x', apply: false }).ok === false);
    /* tidy */
    const d3 = path.join(base, 'src'), d4 = path.join(base, 'dst');
    fs.mkdirSync(d3, { recursive: true });
    fs.writeFileSync(path.join(d3, 'a.txt'), 'a');
    fs.writeFileSync(path.join(d3, 'b.txt'), 'b');
    const td = tidy({ src: d3, to: d4, apply: true });
    ck('搬后目标存在且件数相符', td.ok === true && countFiles(d4) === 2);
    ck('搬后源已空', !fs.existsSync(d3) || countFiles(d3) === 0);
    ck('搬 dry-run 不动', (function () { const s = path.join(base, 's2'); fs.mkdirSync(s, { recursive: true }); fs.writeFileSync(path.join(s, 'z'), 'z'); const r = tidy({ src: s, to: path.join(base, 'd2'), apply: false }); return r.dryRun === true && fs.existsSync(s); })());
    ck('搬缺 --to 即拒', tidy({ src: d3, apply: true }).ok === false);
    const sample = (status,code=0,drift='',target=base) => ({status:code,stdout:
      'root : '+target+'\nstatus : '+status+'\ntargets : 2\ndrift : {'+drift+'}\n'});
    function observed(action, responses) {
      const calls=[];
      const result=lock({root:base,action,runProtect:kind=>{calls.push(kind);return responses.shift();}});
      return {ok:result.ok,calls:calls.join(',')};
    }
    ck('漂移退出码不能报健康',!observed('Status',[sample('drift',3,'docs')]).ok);
    ck('拒绝异根或缺字段的状态证据',!observed('Status',[sample('applied',0,'',path.dirname(base))]).ok
      && !observed('Status',[{status:0,stdout:'ok'}]).ok);
    const held=observed('Apply',[sample('applied')]);
    ck('已保护原根重复接管不再更改权限',held.ok && held.calls==='Status');
    const initial={status:0,stdout:'尚未切换'};
    const switched=observed('Apply',[initial,{status:0,stdout:'目标 2 处'},sample('applied')]);
    ck('改变后另调 Status 回读，无状态输出的成功写入也可核验',
      switched.ok && switched.calls==='Status,Apply,Status');
    ck('更改返回成功但读回仍漂移必须拒绝',!observed('Apply',[initial,{status:0},sample('drift',3,'docs')]).ok);
    /* lock：非法 action 即拒 */
    ck('上锁拒绝非法 action', lock({ root: base, action: 'Drop' }).ok === false);
  } finally {
    try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
  }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) { const r = selfCheck(); r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); }); process.exit(r.ok ? 0 : 1); }
  const o = {
    apply: hasFlag(argv, '--apply'),
    dir: argOf(argv, 'dir'), keep: argOf(argv, 'keep'),
    src: argOf(argv, 'src'), to: argOf(argv, 'to'),
    root: argOf(argv, 'root'), action: argOf(argv, 'action'),
  };
  let r;
  if (hasFlag(argv, '--prune')) r = prune(o);
  else if (hasFlag(argv, '--tidy')) r = tidy(o);
  else if (hasFlag(argv, '--lock')) r = lock(o);
  else { console.log('用法：--prune --dir=<目录> --keep=N [--apply] | --tidy --src=<目录> --to=<目录> [--apply] | --lock --root=<目录> --action=Apply|Restore|Status | --self-check'); process.exit(2); }
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { prune: prune, tidy: tidy, lock: lock, selfCheck: selfCheck, countFiles: countFiles };
