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
const PEER_REPO = 'G:/TenonRail/scripts/tenonrail-inline-guard-hook.cjs';
const FREE_BUILD = 'G:/songduyun/tools/build-guard-free.cjs';
const FULL_BUILD = 'G:/songduyun/.tmp/pack-skill.cjs';

function targets() {
  return [
    { name: '本仓', path: PEER_REPO },
    { name: 'skill壳', path: SKILL_SHELL },
    { name: '本地插件dist', path: LOCAL_PLUGIN }
  ];
}
function status() {
  if (!fs.existsSync(SOURCE)) return { ok: false, why: '源不存在：' + SOURCE };
  const src = fs.readFileSync(SOURCE, 'utf8');
  const rows = targets().map(t => {
    const exists = fs.existsSync(t.path);
    const same = exists && fs.readFileSync(t.path, 'utf8') === src;
    return { name: t.name, path: t.path, exists, same };
  });
  return { ok: rows.every(r => r.same), src, rows };
}
function propagate(dry) {
  const s = status();
  if (!s.ok && !s.src) return { ok: false, why: s.why };
  const changed = [];
  for (const r of s.rows) {
    if (r.same) continue;
    changed.push(r.name + '（' + (r.exists ? '内容不同' : '不存在') + '）');
    if (!dry) {
      fs.mkdirSync(path.dirname(r.path), { recursive: true });
      fs.writeFileSync(r.path, s.src, 'utf8');
    }
  }
  const after = status();
  const out = { ok: after.ok, dry, changed, rows: after.rows };
  if (!dry && after.ok && changed.length) {
    // 源变了才重打两包；幂等（changed 为空）不重打。
    const packs = [];
    for (const [name, script, args] of [
      ['免费版', FREE_BUILD, []],
      ['完整版', FULL_BUILD, ['--out=G:/songduyun/.tmp/tenonrail-skill-0.6.0-final.zip']]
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
  ck('目标三处齐全', targets().length === 3);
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
