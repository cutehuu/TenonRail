#!/usr/bin/env node
/**
 * 内联拦截钩传播机（tenonrail-guard-propagate）—— 把发布仓的 inline-guard 源
 * 自动同步到所有副本并逐字验，杜绝"改一处漏其他"（2026-12-19 主人令做自动钩子）。
 *
 * 背景：inline-guard 有四个落点——发布仓源、本仓、skill 壳、本地插件 dist；
 * 今晚反复出现"改发布仓忘同步其他三处"，靠人记必然漏。本件把同步做成机器机制：
 *   ① 源固定为发布仓 scripts/tenonrail-inline-guard-hook.cjs（本件所在仓）；
 *   ② 目标三处逐字复制，路径用 os.homedir() 定位（不写死用户名，换机可用）；
 *   ③ 写后逐字比对，任一不符即红（不是事后审）；
 *   ④ 顺带重打两个包（免费版 + 完整版 skill），让产物也跟源一致；
 *   ⑤ 幂等：四处已一致且包已是最新就不写不重打。
 *
 * 挂发布仓 .git/hooks/post-commit：改了源提交后自动跑。失败不静默吞——
 * 打印明确错误并 exit 1（post-commit 里不接 || true，让提交者看见）。
 *
 * 维护者用环境变量显式绑定四个绝对路径：TENONRAIL_GUARD_PEER_ROOT（主仓）、
 * TENONRAIL_GUARD_FREE_BUILD、TENONRAIL_GUARD_FULL_BUILD（两份打包脚本）、
 * TENONRAIL_GUARD_OUTPUT（目标 zip）。未配置时提交不跨仓、不打包。
 * 用法：
 *   node scripts/tenonrail-guard-propagate.cjs            传播+重打包
 *   node scripts/tenonrail-guard-propagate.cjs --dry      只报差异不写
 *   node scripts/tenonrail-guard-propagate.cjs --check     只验四处一致，不写不打包
 *   node scripts/tenonrail-guard-propagate.cjs --self-check 自检本件
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'scripts', 'tenonrail-inline-guard-hook.cjs');
const HOME = os.homedir();
const SKILL_SHELL = path.join(HOME, '.workbuddy', 'skills', 'tenonrail', 'scripts', 'inline-guard.cjs');
const LOCAL_PLUGIN = path.join(HOME, '.workbuddy', 'plugins', 'cache', 'tenonrail-local', 'tenonrail-guard', '0.1.0', 'dist', 'inline-guard.cjs');
function binding(env) {
  const values = ['PEER_ROOT', 'FREE_BUILD', 'FULL_BUILD', 'OUTPUT'].map(k => env['TENONRAIL_GUARD_' + k]);
  if (!values.some(Boolean)) return null;
  if (!values.every(v => v && path.isAbsolute(v))) throw Error('传播机配置不全，须绑定四个绝对路径');
  const [peer, free, full, output] = values.map(v => path.resolve(v));
  if (peer === ROOT || !/\.cjs$/i.test(free) || !/\.cjs$/i.test(full) || !/\.zip$/i.test(output))
    throw Error('请核对主仓、打包脚本和目标 zip');
  return { peer: path.join(peer, 'scripts', path.basename(SOURCE)), free, full, output };
}

function targets(cfg) {
  if (!cfg) return [];
  return [
    { name: '本仓', path: cfg.peer },
    { name: 'skill壳', path: SKILL_SHELL },
    { name: '本地插件dist', path: LOCAL_PLUGIN }
  ];
}
function status(cfg = binding(process.env)) {
  if (!cfg) return {ok:false, configured:false, rows:[], why:'未绑定维护者传播目标'};
  if (!fs.existsSync(SOURCE)) return { ok: false, why: '源不存在：' + SOURCE };
  const src = fs.readFileSync(SOURCE, 'utf8');
  const rows = targets(cfg).map(t => {
    const exists = fs.existsSync(t.path);
    const same = exists && fs.readFileSync(t.path, 'utf8') === src;
    return { name: t.name, path: t.path, exists, same };
  });
  return { ok: rows.every(r => r.same), src, rows };
}
function propagate(dry) {
  const cfg = binding(process.env);
  if (!cfg || process.env.TENONRAIL_PUBLISH_LOCAL_ONLY === '1')
    return {ok:true, skipped:true, changed:[], why:cfg ? '仅本地入库' : '未绑定维护者传播目标'};
  const s = status(cfg);
  if (!s.ok && !s.src) return { ok: false, why: s.why };
  const changed = [];
  if (!dry && !s.ok) {
    for (const f of [cfg.free, cfg.full]) {
      if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return {ok:false, why:'打包脚本不存在，请核对绑定'};
    }
    if (!fs.existsSync(path.dirname(cfg.peer))) return {ok:false, why:'主仓脚本目录不存在'};
  }
  for (const r of s.rows) {
    if (r.same) continue;
    changed.push(r.name + '（' + (r.exists ? '内容不同' : '不存在') + '）');
    if (!dry) {
      fs.mkdirSync(path.dirname(r.path), { recursive: true });
      fs.writeFileSync(r.path, s.src, 'utf8');
    }
  }
  const after = status(cfg);
  const out = { ok: after.ok, dry, changed, rows: after.rows };
  if (!dry && after.ok && changed.length) {
    // 源变了才重打两包；幂等（changed 为空）不重打。
    const packs = [];
    for (const [name, script, args] of [
      ['免费版', cfg.free, []],
      ['完整版', cfg.full, ['--out=' + cfg.output]]
    ]) {
      if (!fs.existsSync(script)) { out.ok = false; out.packError = (out.packError || '') + name + '打包脚本不存在：' + script + '；'; continue; }
      const r = cp.spawnSync(process.execPath, [script].concat(args), { encoding: 'utf8', timeout: 60000 });
      if (r.status !== 0) { out.ok = false; out.packError = (out.packError || '') + name + '打包失败：' + (r.stderr || r.stdout || '').slice(0, 200) + '；'; }
      else packs.push(name);
    }
    out.packs = packs;
  }
  return out;
}
function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push([n, !!ok]);
  ck('源存在', fs.existsSync(SOURCE));
  // 行为验证：两条用户目录路径必须落在 os.homedir() 之下（换机就自动跟到家目录），
  // 不做源码文本扫描——那会撞上断言自身的字面量（自指陷阱）。
  ck('用户目录路径基于homedir', [SKILL_SHELL, LOCAL_PLUGIN].every(p => p === path.join(HOME, path.relative(HOME, p)) && p.indexOf(HOME) === 0));
  const sample = {TENONRAIL_GUARD_PEER_ROOT: path.join(ROOT, 'peer'),
    TENONRAIL_GUARD_FREE_BUILD: path.join(ROOT, 'free.cjs'), TENONRAIL_GUARD_FULL_BUILD: path.join(ROOT, 'full.cjs'),
    TENONRAIL_GUARD_OUTPUT: path.join(ROOT, 'out.zip')};
  ck('无配置不写外部且不能报告四处一致', targets(binding({})).length === 0 && !status(null).ok);
  ck('目标三处齐全', targets(binding(sample)).length === 3 && targets(binding(sample))[0].path === path.join(ROOT, 'peer', 'scripts', path.basename(SOURCE)));
  let rejected = false;
  try { binding({TENONRAIL_GUARD_OUTPUT: 'out.zip'}); } catch { rejected = true; }
  ck('残缺绑定拒绝传播', rejected);
  if (binding(process.env))
  ck('发布仓post-commit已挂传播机', (function () {
    const h = path.join(ROOT, '.git', 'hooks', 'post-commit');
    return fs.existsSync(h) && /guard-propagate/.test(fs.readFileSync(h, 'utf8'));
  })());
  return t;
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) {
    const t = selfCheck();
    t.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    process.exit(t.every(c => c[1]) ? 0 : 1);
  }
  if (argv.includes('--check')) {
    const s = status();
    console.log(JSON.stringify({ ok: s.ok, rows: s.rows.map(r => ({ name: r.name, exists: r.exists, same: r.same })) }, null, 2));
    process.exit(s.ok ? 0 : 1);
  }
  const r = propagate(argv.includes('--dry'));
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
if (require.main === module) main();
module.exports = { status, propagate, selfCheck };
