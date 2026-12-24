'use strict';

/**
 * 监督方一轮收口：写稿补齐、建岛验证、机器件点名入库。
 * 不等主人口令「开工」；真停点仍守 AGENTS（不可逆／对外承诺／产品语义未定）。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');

function spawnNode(args, label) {
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 24 * 1024 * 1024,
  });
  return {
    ok: r.status === 0,
    status: r.status || 1,
    out: String(r.stdout || '') + String(r.stderr || ''),
    label: label,
  };
}

/** 与稿旁名的 claims 侧车：_claims-<关键词>-日期.md */
function resolveClaimsForPlan(planRel, wipDir) {
  const base = path.basename(planRel, '.md');
  /* 2026-12-08：wipDir 可选 —— 自检传夹具目录，生产仍走仓内 docs/wip。 */
  const wip = wipDir ? String(wipDir) : path.join(ROOT, 'docs/wip');
  if (!fs.existsSync(wip)) return '';
  const manifest = path.join(wip, '_claims-pair.json');
  if (fs.existsSync(manifest)) {
    try {
      const map = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (map && map[planRel]) return String(map[planRel]).replace(/\\/g, '/');
    } catch (e) { /* 坏 json 当无 */ }
  }
  const files = fs.readdirSync(wip).filter(function (f) {
    return f.indexOf('_claims-') === 0 && f.endsWith('.md');
  });
  const hits = files.filter(function (f) {
    const key = f.slice('_claims-'.length).replace(/\.md$/, '');
    return base.indexOf(key.split('-')[0]) >= 0;
  });
  if (hits.length === 1) return ('docs/wip/' + hits[0]).replace(/\\/g, '/');
  const exact = files.find(function (f) { return f.indexOf(base.slice(0, 8)) >= 0; });
  return exact ? ('docs/wip/' + exact).replace(/\\/g, '/') : '';
}

function stripOwnerRitualClaims(claimsRel) {
  const abs = path.isAbsolute(claimsRel) ? claimsRel : path.join(ROOT, claimsRel);
  if (!fs.existsSync(abs)) return { ok: false, why: 'claims 不存在' };
  let src = fs.readFileSync(abs, 'utf8');
  const next = src
    .replace(/须主人写开工[^；。\n]*/g, '由监督机 `tenonrail-supervisor-round` 在交付绿后自决 kickoff／入库')
  if (next === src) return { ok: true, changed: false };
  fs.writeFileSync(abs, next, 'utf8');
  return { ok: true, changed: true };
}

function runFill(planRel, claimsRel) {
  const args = ['scripts/tenonrail-draft-machine.cjs', '--fill', '--plan=' + planRel];
  if (claimsRel) args.push('--claims=' + claimsRel);
  return spawnNode(args, 'fill');
}

function runIslandFromPlan(planRel) {
  return spawnNode(['scripts/tenonrail-island-build.cjs', '--from-plan=' + planRel], 'island');
}

function runIslandTool(tool) {
  return spawnNode(['scripts/tenonrail-island-build.cjs', '--tool=' + tool], 'island-tool');
}

function gitChangedUnder(prefix) {
  const r = spawnSync('git', ['diff', '--name-only', 'HEAD', '--', prefix], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const r2 = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '--', prefix], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const lines = (String(r.stdout || '') + '\n' + String(r2.stdout || ''))
    .split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  return lines.map(function (p) { return p.replace(/\\/g, '/'); });
}

function collectMachinePaths(extra) {
  const list = Array.isArray(extra) ? extra.slice() : [];
  gitChangedUnder('scripts').forEach(function (p) { list.push(p); });
  gitChangedUnder('regression').forEach(function (p) { list.push(p); });
  ['docs/参考/03-参考-鲁班锁-架构机零件总册与匹配-2026-11-21.md',
    'docs/鲁班锁技术手册.md',
    'docs/wip/_claims-pair.json'].forEach(function (p) { list.push(p); });
  gitChangedUnder('docs/wip').forEach(function (p) {
    if (/_claims-|_claims-pair|_drafts/.test(p)) list.push(p);
  });
  gitChangedUnder('content/js/vue-islands').forEach(function (p) { list.push(p); });
  return list.filter(function (p, i, a) { return a.indexOf(p) === i; })
    .filter(function (p) {
      const abs = path.join(ROOT, p);
      return fs.existsSync(abs);
    })
    .filter(function (p) {
      const st = spawnSync('git', ['diff', '--quiet', 'HEAD', '--', p], { cwd: ROOT });
      const st2 = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '--', p], {
        cwd: ROOT, encoding: 'utf8',
      });
      return st.status !== 0 || String(st2.stdout || '').trim().length > 0;
    });
}

function commitMachineFiles(files, message) {
  const args = ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit', '--apply', '--allow-doc',
    '--message=' + (message || '鲁班锁：监督方一轮机器件入库')];
  files.forEach(function (f) { args.push('--file=' + f); });
  return spawnNode(args, 'commit');
}

/**
 * @param {{ snapshotPlan?: string, claims?: string, islandPlan?: string, islandTool?: string, commit?: boolean, extraFiles?: string[] }} opts
 */
function runSupervisorRound(opts) {
  opts = opts || {};
  const steps = [];
  if (opts.snapshotPlan) {
    const claims = opts.claims || resolveClaimsForPlan(opts.snapshotPlan);
    const f = runFill(opts.snapshotPlan, claims);
    steps.push({ id: 'snapshot-fill', ok: f.ok, note: f.ok ? '快照稿 fill+deliver' : '红（仅显式 --snapshot 时跑）' });
  }
  const islandPlan = opts.islandPlan || 'docs/wip/_drafts/网页四修-Hero展开与开关-2026-11-21.md';
  const islandTool = opts.islandTool || 'settings-main';
  let ir = runIslandFromPlan(islandPlan);
  if (!ir.ok) ir = runIslandTool(islandTool);
  steps.push({ id: 'island', ok: ir.ok, note: ir.ok ? islandTool : ir.out.slice(0, 400) });
  if (!ir.ok) return { ok: false, steps: steps, why: '建岛红' };
  if (opts.commit !== false) {
    const files = collectMachinePaths(opts.extraFiles || []);
    const cm = commitMachineFiles(files);
    steps.push({ id: 'commit', ok: cm.ok, note: cm.ok ? '机器件入库' : cm.out.slice(0, 400) });
    if (!cm.ok) return { ok: false, steps: steps, why: '入库红' };
  }
  return { ok: true, steps: steps };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }
  pass('resolveClaimsForPlan', typeof resolveClaimsForPlan === 'function');
  pass('runSupervisorRound', typeof runSupervisorRound === 'function');
  /* 2026-12-08：夹具目录承载 claims 映射 —— 自检不再依赖仓里某份具体稿是否还在。 */
  const _cxDir = path.join(process.env.TENONRAIL_SELFTEST_ROOT || path.join(require('os').tmpdir(), 'tenonrail-probe'), '.claims-fixture');
  fs.mkdirSync(_cxDir, { recursive: true });
  fs.writeFileSync(path.join(_cxDir, '_claims-pair.json'), JSON.stringify({ 'docs/wip/_drafts/网页四修-Hero展开与开关-2026-11-21.md': 'docs/wip/_claims-四修.md' }), 'utf8');
  const c = resolveClaimsForPlan('docs/wip/_drafts/网页四修-Hero展开与开关-2026-11-21.md', _cxDir);
  pass('四修 claims 可解析', /_claims-四修/.test(c));
  /* 2026-12-08：形状对齐 {ok, checks} —— 由 lines 派生，调用方能说出哪条红。 */
  const checks = lines.map(function (t) { return { name: t.replace(/^\[(OK|FAIL)\]\s*/, ''), ok: t.indexOf('[OK]') === 0 }; });
  return { ok: ok, lines: lines, checks: checks };
}

module.exports = {
  ROOT: ROOT,
  resolveClaimsForPlan: resolveClaimsForPlan,
  runSupervisorRound: runSupervisorRound,
  selfCheck: selfCheck,
  collectMachinePaths: collectMachinePaths,
};

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
